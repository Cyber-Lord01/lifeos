const test = require('node:test');
const assert = require('node:assert');

const mockAsyncStorage = require('./mockAsyncStorage');
require('./mockSecureStore');

const {
  loadPersistedState,
  savePersistedState,
  CURRENT_SCHEMA_VERSION,
} = require('../build-tests/src/services/persistenceService');
const { getInitialAppState } = require('../build-tests/src/data/seedData');

const { ApiError } = require('../build-tests/src/services/apiClient');
const {
  localTaskToRemotePayload,
  remoteTaskToLocalTask,
  classifySyncError,
  normalizeToIsoDateTime,
  TaskService,
} = require('../build-tests/src/services/taskService');
const {
  generateStableTaskId,
  addTaskTombstone,
  pruneConfirmedTombstones,
  reconcileTasksWithServer,
  performFullSync,
  syncSingleTaskMutation,
  syncSingleTaskDeletion,
} = require('../build-tests/src/services/taskSyncEngine');

test('Task Synchronization Service & Sync Engine Suite', async (t) => {
  await t.test('1. Stable Task Identity & Round-Trip Adapter Mapping', () => {
    const localTask = {
      id: 'task-1731420000-k9m2',
      title: 'Prepare Board Presentation',
      description: 'Include Q4 revenue metrics',
      domain: 'work',
      projectTag: 'Design Strategy',
      priority: 'high',
      ritualTime: 'morning',
      scheduleBucket: 'today',
      showOnTodayView: true,
      isDailyGoal: true,
      isRoutine: false,
      isPriority: true,
      completed: true,
      completedAt: '9:30 AM',
      dueDate: '2026-11-15',
      timeSlot: '10:00 AM',
      checklist: [
        { id: 'c1', title: 'Export charts', completed: true },
        { id: 'c2', title: 'Write speaker notes', completed: false },
      ],
    };

    const payload = localTaskToRemotePayload(localTask);
    assert.strictEqual(payload.client_id, 'task-1731420000-k9m2');
    assert.strictEqual(payload.is_completed, true);
    assert.strictEqual(payload.domain, 'work');
    assert.strictEqual(payload.ritual_time, 'morning');
    assert.strictEqual(payload.schedule_bucket, 'today');
    assert.strictEqual(payload.due_date, '2026-11-15T00:00:00');
    assert.ok(
      typeof payload.completed_at === 'string' && payload.completed_at.includes('T'),
      'Clock string completedAt must normalize to valid ISO DateTime'
    );
    assert.strictEqual(payload.checklist.length, 2);

    const serverResponse = {
      id: 42,
      user_id: 7,
      ...payload,
      created_at: '2026-11-12T08:00:00Z',
      updated_at: '2026-11-12T09:30:00Z',
    };

    const reconstructed = remoteTaskToLocalTask(serverResponse);
    assert.strictEqual(
      reconstructed.id,
      'task-1731420000-k9m2',
      'Frontend Task.id must remain permanent client_id, never replaced with integer 42'
    );
    assert.strictEqual(reconstructed.backendId, 42);
    assert.strictEqual(reconstructed.syncStatus, 'synced');
    assert.strictEqual(reconstructed.checklistTotal, 2);
    assert.strictEqual(reconstructed.checklistCompleted, 1);
    assert.strictEqual(reconstructed.dueDate, '2026-11-15');
    assert.strictEqual(reconstructed.dueLabel, 'Today, 10:00 AM');
    assert.ok(reconstructed.completedAt, 'completedAt display formatted');
  });

  await t.test('2. normalizeToIsoDateTime safely handles ISO, YYYY-MM-DD, clock, and invalid strings', () => {
    assert.strictEqual(normalizeToIsoDateTime('2026-11-12'), '2026-11-12T00:00:00');
    assert.strictEqual(
      normalizeToIsoDateTime('2026-11-12T14:00:00Z'),
      '2026-11-12T14:00:00Z'
    );
    assert.ok(normalizeToIsoDateTime('8:15 PM').endsWith('Z'));
    assert.strictEqual(normalizeToIsoDateTime('not-a-date'), null);
    assert.strictEqual(normalizeToIsoDateTime(null), null);
  });

  await t.test('3. classifySyncError distinguishes network, auth, validation, 404, and 5xx', () => {
    const netErr = new ApiError({
      message: 'Offline',
      status: 0,
      statusText: 'Network Error',
      isNetworkError: true,
    });
    assert.strictEqual(classifySyncError(netErr).category, 'network');
    assert.strictEqual(classifySyncError(netErr).retryable, true);

    const authErr = new ApiError({
      message: 'Expired',
      status: 401,
      statusText: 'Unauthorized',
    });
    assert.strictEqual(classifySyncError(authErr).category, 'auth');
    assert.strictEqual(classifySyncError(authErr).retryable, false);

    const valErr = new ApiError({
      message: 'Title too long',
      status: 422,
      statusText: 'Unprocessable Entity',
    });
    assert.strictEqual(classifySyncError(valErr).category, 'validation');
    assert.strictEqual(classifySyncError(valErr).retryable, false);

    const notFoundErr = new ApiError({
      message: 'Not found',
      status: 404,
      statusText: 'Not Found',
    });
    assert.strictEqual(classifySyncError(notFoundErr).category, 'not_found');

    const srvErr = new ApiError({
      message: 'DB busy',
      status: 503,
      statusText: 'Service Unavailable',
    });
    assert.strictEqual(classifySyncError(srvErr).category, 'server');
    assert.strictEqual(classifySyncError(srvErr).retryable, true);
  });

  await t.test('4. Reconciliation: handles local pending edits, tombstones, remote deletions & new remote tasks', () => {
    const localTasks = [
      {
        id: 'task-pending-edit',
        backendId: 10,
        syncStatus: 'pending',
        title: 'Local Unsynced Edit',
        domain: 'work',
        priority: 'high',
        ritualTime: 'morning',
        completed: true,
      },
      {
        id: 'task-clean-synced',
        backendId: 11,
        syncStatus: 'synced',
        title: 'Old Server Title',
        domain: 'personal',
        priority: 'low',
        ritualTime: 'evening',
        completed: false,
      },
      {
        id: 'task-deleted-remotely',
        backendId: 12,
        syncStatus: 'synced',
        title: 'Deleted On Other Device',
        domain: 'work',
        priority: 'medium',
        ritualTime: 'afternoon',
        completed: false,
      },
      {
        id: 'task-new-offline',
        syncStatus: 'pending',
        title: 'Created Offline',
        domain: 'health',
        priority: 'medium',
        ritualTime: 'morning',
        completed: false,
      },
    ];

    const remoteTasks = [
      {
        id: 'task-pending-edit',
        backendId: 10,
        syncStatus: 'synced',
        title: 'Stale Server Title',
        domain: 'work',
        priority: 'high',
        ritualTime: 'morning',
        completed: false,
      },
      {
        id: 'task-clean-synced',
        backendId: 11,
        syncStatus: 'synced',
        title: 'Updated From Web Client',
        domain: 'personal',
        priority: 'low',
        ritualTime: 'evening',
        completed: true,
      },
      {
        id: 'task-tombstoned-locally',
        backendId: 13,
        syncStatus: 'synced',
        title: 'Must Not Resurrect',
        domain: 'finance',
        priority: 'high',
        ritualTime: 'afternoon',
        completed: false,
      },
      {
        id: 'task-brand-new-remote',
        backendId: 14,
        syncStatus: 'synced',
        title: 'Created On Other Device',
        domain: 'finance',
        priority: 'medium',
        ritualTime: 'afternoon',
        completed: false,
      },
    ];

    const tombstones = [{ clientId: 'task-tombstoned-locally', deletedAt: '2026-11-12T10:00:00Z' }];

    const merged = reconcileTasksWithServer(localTasks, remoteTasks, tombstones);
    const byId = Object.fromEntries(merged.map((task) => [task.id, task]));

    assert.strictEqual(byId['task-pending-edit'].title, 'Local Unsynced Edit');
    assert.strictEqual(byId['task-pending-edit'].completed, true);
    assert.strictEqual(byId['task-clean-synced'].title, 'Updated From Web Client');
    assert.strictEqual(byId['task-clean-synced'].completed, true);
    assert.strictEqual(byId['task-deleted-remotely'], undefined, 'Remotely deleted synced task must be removed');
    assert.strictEqual(byId['task-tombstoned-locally'], undefined, 'Tombstoned task must NEVER resurrect');
    assert.strictEqual(byId['task-new-offline'].title, 'Created Offline');
    assert.strictEqual(byId['task-brand-new-remote'].backendId, 14);
  });

  await t.test('5. Fresh Workspace Migration: downloads existing backend tasks without pushing seed data', async () => {
    let batchCalled = false;
    const mockService = {
      fetchTasks: async () => [
        {
          id: 'server-real-1',
          backendId: 101,
          syncStatus: 'synced',
          title: 'Existing Cloud Task',
          domain: 'work',
          priority: 'high',
          ritualTime: 'morning',
          completed: false,
        },
      ],
      syncTasksBatch: async () => {
        batchCalled = true;
        return { tasks: [], deletedClientIds: [] };
      },
    };

    const seedTasks = [
      {
        id: 't-m1',
        title: 'Default Seed Task',
        domain: 'health',
        priority: 'medium',
        ritualTime: 'morning',
        completed: true,
      },
    ];

    const res = await performFullSync({
      localTasks: seedTasks,
      tombstones: [],
      isFreshWorkspace: true,
      service: mockService,
      retryDelayMs: 0,
    });

    assert.strictEqual(res.status, 'synced');
    assert.strictEqual(batchCalled, false);
    assert.strictEqual(res.tasks.length, 1);
    assert.strictEqual(res.tasks[0].id, 'server-real-1');
  });

  await t.test('6. Network Failure & Server Retry: preserves local tasks and tombstones offline', async () => {
    const localTasks = [
      {
        id: generateStableTaskId(),
        syncStatus: 'pending',
        title: 'Offline Task',
        domain: 'personal',
        priority: 'medium',
        ritualTime: 'evening',
        completed: false,
      },
    ];
    const tombstones = addTaskTombstone([], 't-offline-deleted');

    const offlineService = {
      fetchTasks: async () => [],
      syncTasksBatch: async () => {
        throw new ApiError({
          message: 'No internet',
          status: 0,
          statusText: 'Network Error',
          isNetworkError: true,
        });
      },
    };

    const res = await performFullSync({
      localTasks,
      tombstones,
      isFreshWorkspace: false,
      service: offlineService,
      retryDelayMs: 0,
    });

    assert.strictEqual(res.status, 'offline');
    assert.strictEqual(res.tasks.length, 1, 'Offline failure must NEVER discard local tasks');
    assert.strictEqual(res.tasks[0].title, 'Offline Task');
    assert.strictEqual(res.tombstones.length, 1, 'Offline tombstones must stay queued');

    // Transient 503 followed by 200 recovery
    let attempts = 0;
    const flakyService = {
      fetchTasks: async () => [],
      syncTasksBatch: async (pending, deleted) => {
        attempts += 1;
        if (attempts < 2) {
          throw new ApiError({
            message: 'Temporary 503',
            status: 503,
            statusText: 'Service Unavailable',
          });
        }
        return {
          tasks: pending.map((p, idx) => ({ ...p, backendId: 50 + idx, syncStatus: 'synced' })),
          deletedClientIds: deleted,
        };
      },
    };

    const recovered = await performFullSync({
      localTasks,
      tombstones,
      service: flakyService,
      maxServerRetries: 2,
      retryDelayMs: 0,
    });
    assert.strictEqual(attempts, 2);
    assert.strictEqual(recovered.status, 'synced');
    assert.strictEqual(recovered.tombstones.length, 0);
    assert.strictEqual(recovered.tasks[0].backendId, 50);
  });

  await t.test('7. Single Mutation & Validation Error: keeps task with syncStatus error, never deletes', async () => {
    const task = {
      id: 'task-val-1',
      title: 'A',
      domain: 'work',
      priority: 'high',
      ritualTime: 'morning',
      completed: false,
      syncStatus: 'pending',
    };

    const rejectingService = {
      upsertTask: async () => {
        throw new ApiError({
          message: 'Validation rejected',
          status: 422,
          statusText: 'Unprocessable Entity',
        });
      },
      patchTaskByClientId: async () => {
        throw new ApiError({
          message: 'Validation rejected',
          status: 422,
          statusText: 'Unprocessable Entity',
        });
      },
    };

    const res = await syncSingleTaskMutation(task, 'create', {
      service: rejectingService,
      retryDelayMs: 0,
    });

    assert.strictEqual(res.status, 'validation_error');
    assert.strictEqual(res.task.id, 'task-val-1');
    assert.strictEqual(res.task.syncStatus, 'error');
    assert.strictEqual(res.task.syncError, 'Validation rejected');

    // Delete 404 retires tombstone cleanly
    const deleteRes = await syncSingleTaskDeletion('task-gone', {
      service: {
        deleteTaskByClientId: async () => ({ deleted: true }),
      },
      retryDelayMs: 0,
    });
    assert.strictEqual(deleteRes.status, 'deleted');
    assert.strictEqual(deleteRes.removeTombstone, true);

    assert.deepStrictEqual(
      pruneConfirmedTombstones(
        [
          { clientId: 'a', deletedAt: '1' },
          { clientId: 'b', deletedAt: '2' },
        ],
        ['a']
      ),
      [{ clientId: 'b', deletedAt: '2' }]
    );
  });

  await t.test('8. TaskService patches fall back to upsert on 404', async () => {
    let upsertedClientId = null;
    const mockTransport = {
      get: async () => [],
      post: async (_url, body) => {
        upsertedClientId = body.client_id;
        return {
          id: 99,
          ...body,
          created_at: '2026-11-12T10:00:00Z',
          updated_at: '2026-11-12T10:00:00Z',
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
    };

    const service = new TaskService(mockTransport);
    const updated = await service.patchTaskByClientId('task-offline-404', {
      id: 'task-offline-404',
      title: 'Edited Before First Upload',
      domain: 'work',
      priority: 'medium',
      ritualTime: 'afternoon',
      completed: false,
    });

    assert.strictEqual(upsertedClientId, 'task-offline-404');
    assert.strictEqual(updated.id, 'task-offline-404');
    assert.strictEqual(updated.backendId, 99);
    assert.strictEqual(updated.syncStatus, 'synced');
  });

  await t.test('9. Persistence Service: preserves tombstones per user and isolates guest vs auth storage', async () => {
    mockAsyncStorage.clearStorage();

    const guestSeed = getInitialAppState();
    const guestOnlyTask = {
      ...guestSeed.tasks[0],
      id: 'task-guest-only',
      title: 'Guest Local Task',
    };
    await savePersistedState(
      {
        ...guestSeed,
        version: CURRENT_SCHEMA_VERSION,
        lastSavedAt: new Date().toISOString(),
        tasks: [guestOnlyTask],
        taskTombstones: [],
      },
      null
    );

    const userSeed = getInitialAppState();
    await savePersistedState(
      {
        ...userSeed,
        version: CURRENT_SCHEMA_VERSION,
        lastSavedAt: new Date().toISOString(),
        tasks: [
          {
            id: 'task-user7-1',
            title: 'User 7 Synced Task',
            domain: 'work',
            priority: 'high',
            ritualTime: 'morning',
            scheduleBucket: 'today',
            showOnTodayView: true,
            isDailyGoal: true,
            completed: false,
            syncStatus: 'pending',
          },
        ],
        taskTombstones: [
          { clientId: 'task-user7-deleted', deletedAt: '2026-11-12T10:00:00Z' },
          // Malformed entry should be sanitized out cleanly
          { clientId: '', deletedAt: '2026-11-12T10:00:00Z' },
        ],
      },
      7
    );

    const loadedGuest = await loadPersistedState(null);
    const loadedUser7 = await loadPersistedState(7);

    assert.strictEqual(loadedGuest.state.tasks.length, 1);
    assert.strictEqual(loadedGuest.state.tasks[0].id, 'task-guest-only');
    assert.deepStrictEqual(loadedGuest.state.taskTombstones, []);

    assert.strictEqual(loadedUser7.state.tasks.length, 1);
    assert.strictEqual(loadedUser7.state.tasks[0].id, 'task-user7-1');
    assert.deepStrictEqual(loadedUser7.state.taskTombstones, [
      { clientId: 'task-user7-deleted', deletedAt: '2026-11-12T10:00:00Z' },
    ]);
  });

  await t.test('10. Offline Delete -> Persisted Tombstone -> Reconnect Flush & Dashboard Counters', async () => {
    mockAsyncStorage.clearStorage();
    const initial = getInitialAppState();

    // User edits checklist & toggles a task, deletes another offline
    const taskKeep = {
      id: 'task-keep-today',
      title: 'Checklist Task',
      domain: 'work',
      priority: 'high',
      ritualTime: 'morning',
      scheduleBucket: 'today',
      showOnTodayView: true,
      isDailyGoal: true,
      completed: false,
      checklist: [
        { id: 'c1', title: 'Step 1', completed: true },
        { id: 'c2', title: 'Step 2', completed: false },
      ],
      checklistTotal: 2,
      checklistCompleted: 1,
      syncStatus: 'pending',
    };
    const taskCompletedToday = {
      id: 'task-done-today',
      title: 'Finished Today',
      domain: 'health',
      priority: 'medium',
      ritualTime: 'morning',
      scheduleBucket: 'today',
      showOnTodayView: true,
      isDailyGoal: true,
      completed: true,
      completedAt: '8:30 AM',
      syncStatus: 'pending',
    };

    const tombstones = addTaskTombstone([], 'task-deleted-offline', '2026-11-12T09:00:00Z');
    await savePersistedState(
      {
        ...initial,
        tasks: [taskKeep, taskCompletedToday],
        taskTombstones: tombstones,
      },
      12
    );

    // Reload after simulated restart and run sync against mock backend still containing deleted task
    const reloaded = await loadPersistedState(12);
    const serverDeletedIds = [];
    const syncRes = await performFullSync({
      localTasks: reloaded.state.tasks,
      tombstones: reloaded.state.taskTombstones,
      isFreshWorkspace: false,
      service: {
        fetchTasks: async () => [],
        syncTasksBatch: async (pending, deleted) => {
          serverDeletedIds.push(...deleted);
          return {
            tasks: pending.map((p, i) => ({
              ...p,
              backendId: 200 + i,
              syncStatus: 'synced',
            })),
            deletedClientIds: deleted,
          };
        },
      },
    });

    assert.strictEqual(syncRes.status, 'synced');
    assert.deepStrictEqual(serverDeletedIds, ['task-deleted-offline']);
    assert.deepStrictEqual(syncRes.tombstones, []);
    assert.strictEqual(syncRes.tasks.length, 2);

    const syncedChecklistTask = syncRes.tasks.find((item) => item.id === 'task-keep-today');
    assert.strictEqual(syncedChecklistTask.checklistCompleted, 1);
    assert.strictEqual(syncedChecklistTask.checklistTotal, 2);
    assert.strictEqual(syncedChecklistTask.syncStatus, 'synced');

    // Verify Dashboard-derived Today counters match LifeOSContext formulas
    const todayGoals = syncRes.tasks.filter(
      (task) => task.scheduleBucket === 'today' || task.isDailyGoal
    );
    const remainingTodayCount = todayGoals.filter((task) => !task.completed).length;
    const completedTodayCount = todayGoals.filter((task) => task.completed).length;
    const momentumPercentage =
      todayGoals.length === 0 ? 0 : Math.round((completedTodayCount / todayGoals.length) * 100);

    assert.strictEqual(remainingTodayCount, 1);
    assert.strictEqual(momentumPercentage, 50);
  });
});
