const test = require('node:test');
const assert = require('node:assert');

const mockAsyncStorage = require('./mockAsyncStorage');
require('./mockSecureStore');

const { ApiError } = require('../build-tests/src/services/apiClient');
const {
  localEventToRemotePayload,
  remoteEventToLocalEvent,
  CalendarService,
} = require('../build-tests/src/services/calendarService');
const {
  generateStableEventId,
  addEventTombstone,
  pruneConfirmedEventTombstones,
  reconcileEventsWithServer,
  performFullEventSync,
  syncSingleEventMutation,
  syncSingleEventDeletion,
} = require('../build-tests/src/services/calendarSyncEngine');
const {
  loadPersistedState,
  savePersistedState,
  CURRENT_SCHEMA_VERSION,
} = require('../build-tests/src/services/persistenceService');
const { getInitialAppState } = require('../build-tests/src/data/seedData');
const {
  calculateBookedAndFreeHours,
  deriveUpcomingDashboardEvents,
} = require('../build-tests/src/utils/dateUtils');

test('Calendar Synchronization Service & Engine Suite', async (t) => {
  await t.test('1. Stable Identity & Bidirectional Adapter Mapping', () => {
    const localEvent = {
      id: 'event-1731420000-x1y2',
      title: 'Design Sprint Review',
      calendarTitle: 'Design Sprint Review: Mobile App',
      description: 'Focus session with studio team',
      date: '2024-10-24',
      startTime: '11:30 AM',
      endTime: '12:30 PM',
      displayStartTime: '11:30',
      displayEndTime: '12:30 PM',
      durationMinutes: 60,
      category: 'product',
      tagLabel: 'Product',
      location: 'Meet / Studio A',
      roomLabel: 'Room 402 · Hybrid Meet',
      headerRightLabel: 'Design Lab',
      footerLeftLabel: 'Meet / Studio A',
      footerRightLabel: 'Focus Mode On',
      hasVideoCall: true,
      videoProvider: 'Zoom',
      attendees: ['Marcus L.', 'Elena V.'],
      attendeeAvatars: ['https://example.com/1.png'],
      extraAttendeesCount: 2,
      isDeepWork: true,
      focusModeOn: true,
      isTennisHabit: false,
    };

    const payload = localEventToRemotePayload(localEvent);
    assert.strictEqual(payload.client_id, localEvent.id);
    assert.strictEqual(payload.date, '2024-10-24');
    assert.deepStrictEqual(payload.attendees, ['Marcus L.', 'Elena V.']);
    assert.strictEqual(payload.room_label, 'Room 402 · Hybrid Meet');
    assert.strictEqual(payload.is_deep_work, true);
    assert.strictEqual(payload.focus_mode_on, true);

    const roundTripped = remoteEventToLocalEvent({
      id: 42,
      user_id: 1,
      ...payload,
      created_at: '2024-10-24T08:00:00Z',
      updated_at: '2024-10-24T09:00:00Z',
    });

    assert.strictEqual(roundTripped.id, 'event-1731420000-x1y2');
    assert.strictEqual(roundTripped.backendId, 42);
    assert.strictEqual(roundTripped.syncStatus, 'synced');
    assert.strictEqual(roundTripped.monthShort, 'OCT');
    assert.strictEqual(roundTripped.dayNumber, '24');
    assert.strictEqual(roundTripped.durationMinutes, 60);
    assert.deepStrictEqual(roundTripped.attendees, ['Marcus L.', 'Elena V.']);
    assert.strictEqual(roundTripped.roomLabel, 'Room 402 · Hybrid Meet');
  });

  await t.test('2. Stable Event ID generation & Tombstone lifecycle', () => {
    const id1 = generateStableEventId();
    const id2 = generateStableEventId();
    assert.ok(id1.startsWith('event-'));
    assert.notStrictEqual(id1, id2);

    const t1 = addEventTombstone([], 'e-1', '2026-11-12T10:00:00Z');
    const t1Dup = addEventTombstone(t1, 'e-1', '2026-11-12T11:00:00Z');
    assert.strictEqual(t1Dup.length, 1, 'Tombstone insertion must be idempotent');

    const t2 = addEventTombstone(t1Dup, 'e-2', '2026-11-12T12:00:00Z');
    const pruned = pruneConfirmedEventTombstones(t2, ['e-1']);
    assert.strictEqual(pruned.length, 1);
    assert.strictEqual(pruned[0].clientId, 'e-2');
  });

  await t.test('3. Reconciliation handles offline edits, tombstones, remote deletions, and new remote items', () => {
    const localEvents = [
      {
        id: 'e-clean-match',
        backendId: 10,
        syncStatus: 'synced',
        title: 'Old Server Title',
        date: '2024-10-24',
        startTime: '9:00 AM',
        endTime: '10:00 AM',
        category: 'work',
      },
      {
        id: 'e-dirty-local',
        backendId: 11,
        syncStatus: 'pending',
        title: 'Locally Edited Offline Title',
        date: '2024-10-24',
        startTime: '11:00 AM',
        endTime: '12:00 PM',
        category: 'product',
      },
      {
        id: 'e-deleted-remotely',
        backendId: 12,
        syncStatus: 'synced',
        title: 'Deleted On Another Device',
        date: '2024-10-24',
        startTime: '1:00 PM',
        endTime: '2:00 PM',
        category: 'work',
      },
      {
        id: 'e-local-only-offline',
        syncStatus: 'pending',
        title: 'Created Offline Never Uploaded',
        date: '2024-10-25',
        startTime: '3:00 PM',
        endTime: '4:00 PM',
        category: 'health',
      },
      {
        id: 'e-tombstoned-local',
        backendId: 13,
        syncStatus: 'synced',
        title: 'Deleted Locally',
        date: '2024-10-24',
        startTime: '5:00 PM',
        endTime: '6:00 PM',
        category: 'work',
      },
    ];

    const remoteEvents = [
      {
        id: 'e-clean-match',
        backendId: 10,
        syncStatus: 'synced',
        title: 'Updated From Another Device',
        date: '2024-10-24',
        startTime: '9:00 AM',
        endTime: '10:00 AM',
        category: 'work',
      },
      {
        id: 'e-dirty-local',
        backendId: 11,
        syncStatus: 'synced',
        title: 'Stale Remote Version',
        date: '2024-10-24',
        startTime: '11:00 AM',
        endTime: '12:00 PM',
        category: 'product',
      },
      {
        id: 'e-tombstoned-local',
        backendId: 13,
        syncStatus: 'synced',
        title: 'Should Never Resurrect',
        date: '2024-10-24',
        startTime: '5:00 PM',
        endTime: '6:00 PM',
        category: 'work',
      },
      {
        id: 'e-remote-only',
        backendId: 14,
        syncStatus: 'synced',
        title: 'Created On Desktop',
        date: '2024-10-26',
        startTime: '10:00 AM',
        endTime: '11:00 AM',
        category: 'finance',
      },
    ];

    const tombstones = addEventTombstone([], 'e-tombstoned-local');
    const merged = reconcileEventsWithServer(localEvents, remoteEvents, tombstones);

    assert.strictEqual(merged.find((e) => e.id === 'e-clean-match').title, 'Updated From Another Device');
    assert.strictEqual(merged.find((e) => e.id === 'e-dirty-local').title, 'Locally Edited Offline Title');
    assert.strictEqual(merged.find((e) => e.id === 'e-dirty-local').backendId, 11);
    assert.strictEqual(merged.find((e) => e.id === 'e-deleted-remotely'), undefined);
    assert.strictEqual(merged.find((e) => e.id === 'e-tombstoned-local'), undefined);
    assert.strictEqual(merged.find((e) => e.id === 'e-local-only-offline').syncStatus, 'pending');
    assert.strictEqual(merged.find((e) => e.id === 'e-remote-only').syncStatus, 'synced');
  });

  await t.test('4. Fresh Workspace Login adopts server events instead of pushing seed events', async () => {
    let batchCalled = false;
    const mockService = {
      fetchEvents: async () => [
        {
          id: 'server-ev-1',
          backendId: 77,
          syncStatus: 'synced',
          title: 'Existing Account Event',
          date: '2024-10-24',
          startTime: '9:00 AM',
          endTime: '10:00 AM',
          category: 'work',
        },
      ],
      syncEventsBatch: async () => {
        batchCalled = true;
        return { events: [], deletedClientIds: [] };
      },
    };

    const seedEvents = getInitialAppState().events;
    const res = await performFullEventSync({
      localEvents: seedEvents,
      tombstones: [],
      isFreshWorkspace: true,
      service: mockService,
      retryDelayMs: 0,
    });

    assert.strictEqual(res.status, 'synced');
    assert.strictEqual(batchCalled, false);
    assert.strictEqual(res.events.length, 1);
    assert.strictEqual(res.events[0].id, 'server-ev-1');
  });

  await t.test('5. Network Failure & 503 Recovery: preserves local events & tombstones offline', async () => {
    const localEvents = [
      {
        id: 'ev-offline-1',
        syncStatus: 'pending',
        title: 'Offline Focus Block',
        date: '2024-10-24',
        startTime: '3:00 PM',
        endTime: '4:30 PM',
        category: 'finance',
        isDeepWork: true,
      },
    ];
    const tombstones = addEventTombstone([], 'ev-offline-deleted');

    const offlineService = {
      fetchEvents: async () => [],
      syncEventsBatch: async () => {
        throw new ApiError({
          message: 'Network down',
          status: 0,
          statusText: 'Network Error',
          isNetworkError: true,
        });
      },
    };

    const offlineRes = await performFullEventSync({
      localEvents,
      tombstones,
      service: offlineService,
      retryDelayMs: 0,
    });
    assert.strictEqual(offlineRes.status, 'offline');
    assert.strictEqual(offlineRes.events.length, 1);
    assert.strictEqual(offlineRes.tombstones.length, 1);

    let attempts = 0;
    const flakyService = {
      fetchEvents: async () => [],
      syncEventsBatch: async (pending, deleted) => {
        attempts += 1;
        if (attempts < 2) {
          throw new ApiError({
            message: 'Temporary 503',
            status: 503,
            statusText: 'Service Unavailable',
          });
        }
        return {
          events: pending.map((ev, i) => ({ ...ev, backendId: 300 + i, syncStatus: 'synced' })),
          deletedClientIds: deleted,
        };
      },
    };

    const recovered = await performFullEventSync({
      localEvents,
      tombstones,
      service: flakyService,
      maxServerRetries: 2,
      retryDelayMs: 0,
    });
    assert.strictEqual(attempts, 2);
    assert.strictEqual(recovered.status, 'synced');
    assert.strictEqual(recovered.tombstones.length, 0);
    assert.strictEqual(recovered.events[0].backendId, 300);
  });

  await t.test('6. Single Mutation, Validation Error, 404 Patch->Upsert Fallback & Deletion', async () => {
    const ev = {
      id: 'ev-val-1',
      title: 'Meeting',
      date: '2024-10-24',
      startTime: '9:00 AM',
      endTime: '10:00 AM',
      category: 'work',
      syncStatus: 'pending',
    };

    const rejectingService = {
      upsertEvent: async () => {
        throw new ApiError({
          message: 'Invalid date',
          status: 422,
          statusText: 'Unprocessable Entity',
        });
      },
      patchEventByClientId: async () => {
        throw new ApiError({
          message: 'Invalid date',
          status: 422,
          statusText: 'Unprocessable Entity',
        });
      },
    };

    const res = await syncSingleEventMutation(ev, 'create', {
      service: rejectingService,
      retryDelayMs: 0,
    });
    assert.strictEqual(res.status, 'validation_error');
    assert.strictEqual(res.event.syncStatus, 'error');
    assert.strictEqual(res.event.id, 'ev-val-1');

    let upsertedClientId = null;
    const calSvc = new CalendarService({
      get: async () => [],
      post: async (_url, body) => {
        upsertedClientId = body.client_id;
        return {
          id: 88,
          ...body,
          created_at: '2024-10-24T08:00:00Z',
          updated_at: '2024-10-24T08:00:00Z',
        };
      },
      patch: async () => {
        throw new ApiError({
          message: 'Not found',
          status: 404,
          statusText: 'Not Found',
        });
      },
      delete: async () => ({ message: 'ok' }),
    });

    const patched = await calSvc.patchEventByClientId('ev-404-fallback', {
      id: 'ev-404-fallback',
      title: 'Edited Before Upload',
      date: '2024-10-24',
      startTime: '2:00 PM',
      endTime: '3:00 PM',
      category: 'work',
    });
    assert.strictEqual(upsertedClientId, 'ev-404-fallback');
    assert.strictEqual(patched.backendId, 88);
    assert.strictEqual(patched.syncStatus, 'synced');

    const delRes = await syncSingleEventDeletion('ev-gone', {
      service: { deleteEventByClientId: async () => ({ deleted: true }) },
      retryDelayMs: 0,
    });
    assert.strictEqual(delRes.status, 'deleted');
    assert.strictEqual(delRes.removeTombstone, true);
  });

  await t.test('7. Persistence Isolation, Restart Tombstone Flush & Calendar Metrics Integrity', async () => {
    mockAsyncStorage.clearStorage();

    const guestSeed = getInitialAppState();
    await savePersistedState(
      {
        ...guestSeed,
        version: CURRENT_SCHEMA_VERSION,
        lastSavedAt: new Date().toISOString(),
        events: [
          {
            id: 'guest-ev-1',
            title: 'Guest Local Event',
            date: '2024-10-24',
            startTime: '9:00 AM',
            endTime: '10:00 AM',
            category: 'work',
          },
        ],
        eventTombstones: [],
      },
      null
    );

    const userSeed = getInitialAppState();
    await savePersistedState(
      {
        ...userSeed,
        version: CURRENT_SCHEMA_VERSION,
        lastSavedAt: new Date().toISOString(),
        events: [
          {
            id: 'user9-ev-1',
            title: 'Leadership Meeting',
            date: '2024-10-24',
            startTime: '9:00 AM',
            endTime: '10:30 AM',
            category: 'work',
            syncStatus: 'pending',
          },
          {
            id: 'user9-ev-2',
            title: 'Deep Work Block',
            date: '2024-10-24',
            startTime: '3:00 PM',
            endTime: '4:30 PM',
            category: 'finance',
            isDeepWork: true,
            focusModeOn: true,
            syncStatus: 'pending',
          },
        ],
        eventTombstones: [
          { clientId: 'user9-deleted-offline', deletedAt: '2026-11-12T10:00:00Z' },
          { clientId: '', deletedAt: '2026-11-12T10:00:00Z' },
        ],
      },
      9
    );

    const loadedGuest = await loadPersistedState(null);
    const loadedUser9 = await loadPersistedState(9);

    assert.strictEqual(loadedGuest.state.events[0].id, 'guest-ev-1');
    assert.deepStrictEqual(loadedGuest.state.eventTombstones, []);
    assert.deepStrictEqual(loadedUser9.state.eventTombstones, [
      { clientId: 'user9-deleted-offline', deletedAt: '2026-11-12T10:00:00Z' },
    ]);

    const flushedDeletes = [];
    const syncRes = await performFullEventSync({
      localEvents: loadedUser9.state.events,
      tombstones: loadedUser9.state.eventTombstones,
      isFreshWorkspace: false,
      service: {
        fetchEvents: async () => [],
        syncEventsBatch: async (pending, deleted) => {
          flushedDeletes.push(...deleted);
          return {
            events: pending.map((p, idx) => ({
              ...p,
              backendId: 400 + idx,
              syncStatus: 'synced',
              monthShort: 'OCT',
              dayNumber: '24',
            })),
            deletedClientIds: deleted,
          };
        },
      },
    });

    assert.strictEqual(syncRes.status, 'synced');
    assert.deepStrictEqual(flushedDeletes, ['user9-deleted-offline']);
    assert.deepStrictEqual(syncRes.tombstones, []);
    assert.strictEqual(syncRes.events.length, 2);

    const hours = calculateBookedAndFreeHours(syncRes.events);
    assert.strictEqual(hours.bookedHours, 3);
    assert.strictEqual(hours.freeHours, 6);

    const upcoming = deriveUpcomingDashboardEvents(syncRes.events, '2024-10-24', 500);
    assert.strictEqual(upcoming.nextMeeting.id, 'user9-ev-1');
    assert.strictEqual(upcoming.focusBlock.id, 'user9-ev-2');
  });
});
