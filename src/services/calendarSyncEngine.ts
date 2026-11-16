import { CalendarEvent, EventTombstone } from '../types';
import {
  BackendCalendarEventResponse,
  CalendarService,
  calendarService,
  remoteEventToLocalEvent,
} from './calendarService';
import {
  addSyncTombstone,
  classifySyncError,
  generateStableClientId,
  getPendingItemsForPush,
  pruneConfirmedSyncTombstones,
  reconcileSyncEntities,
  runWithServerRetry,
  SyncErrorCategory,
} from './syncUtils';

export interface FullEventSyncInput {
  localEvents: CalendarEvent[];
  tombstones: EventTombstone[];
  isFreshWorkspace?: boolean;
  excludedClientIds?: ReadonlySet<string> | string[];
  service?: Pick<
    CalendarService,
    | 'fetchEvents'
    | 'syncEventsBatch'
    | 'upsertEvent'
    | 'patchEventByClientId'
    | 'deleteEventByClientId'
  >;
  maxServerRetries?: number;
  retryDelayMs?: number;
}

export interface FullEventSyncResult {
  status: 'synced' | 'offline' | 'auth_error' | 'validation_error' | 'server_error';
  events: CalendarEvent[];
  tombstones: EventTombstone[];
  errorCategory?: SyncErrorCategory;
  errorMessage?: string;
}

export interface SingleEventSyncResult {
  status: 'synced' | 'pending' | 'auth_error' | 'validation_error';
  event: CalendarEvent;
  errorMessage?: string;
}

export interface DeleteEventSyncResult {
  status: 'deleted' | 'pending' | 'auth_error';
  removeTombstone: boolean;
  errorMessage?: string;
}

export function generateStableEventId(): string {
  return generateStableClientId('event');
}

export function addEventTombstone(
  tombstones: EventTombstone[],
  clientId: string,
  deletedAt?: string
): EventTombstone[] {
  return addSyncTombstone(tombstones, clientId, deletedAt);
}

export function pruneConfirmedEventTombstones(
  tombstones: EventTombstone[],
  confirmedDeletedIds: string[]
): EventTombstone[] {
  return pruneConfirmedSyncTombstones(tombstones, confirmedDeletedIds);
}

export function reconcileEventsWithServer(
  localEvents: CalendarEvent[],
  remoteEvents: CalendarEvent[],
  tombstones: EventTombstone[]
): CalendarEvent[] {
  return reconcileSyncEntities(localEvents, remoteEvents, tombstones);
}

/**
 * Full bi-directional synchronization between local AsyncStorage events and the FastAPI backend.
 * Preserves local changes on network/server failure and prevents seed data from overwriting
 * existing accounts on fresh device logins.
 */
export async function performFullEventSync(
  input: FullEventSyncInput
): Promise<FullEventSyncResult> {
  const {
    localEvents,
    tombstones,
    isFreshWorkspace = false,
    excludedClientIds,
    service = calendarService,
    maxServerRetries = 2,
    retryDelayMs = 500,
  } = input;

  const excludedSet =
    excludedClientIds instanceof Set
      ? excludedClientIds
      : Array.isArray(excludedClientIds)
        ? new Set(excludedClientIds)
        : new Set<string>();

  try {
    if (isFreshWorkspace && tombstones.length === 0) {
      const serverEvents = await runWithServerRetry(
        () => service.fetchEvents(),
        maxServerRetries,
        retryDelayMs,
        'calendar event'
      );
      if (serverEvents.length > 0) {
        return {
          status: 'synced',
          events: serverEvents,
          tombstones: [],
        };
      }
    }

    const pendingEvents = getPendingItemsForPush(localEvents).filter(
      (ev) => !excludedSet.has(ev.id)
    );
    const deletedClientIds = tombstones.map((t) => t.clientId);

    const syncResponse = await runWithServerRetry(
      () => service.syncEventsBatch(pendingEvents, deletedClientIds),
      maxServerRetries,
      retryDelayMs,
      'calendar event'
    );

    const remainingTombstones = pruneConfirmedEventTombstones(
      tombstones,
      syncResponse.deletedClientIds
    );
    const mergedEvents = reconcileEventsWithServer(
      localEvents.map((ev) => {
        const wasPushed = pendingEvents.some((p) => p.id === ev.id);
        return wasPushed
          ? { ...ev, syncStatus: 'synced' as const, syncError: undefined }
          : ev;
      }),
      syncResponse.events,
      remainingTombstones
    );

    return {
      status: 'synced',
      events: mergedEvents,
      tombstones: remainingTombstones,
    };
  } catch (err) {
    const classified = classifySyncError(err, 'calendar event');

    if (classified.category === 'auth') {
      return {
        status: 'auth_error',
        events: localEvents,
        tombstones,
        errorCategory: classified.category,
        errorMessage: classified.message,
      };
    }

    if (classified.category === 'validation') {
      const pendingIds = new Set(
        getPendingItemsForPush(localEvents)
          .filter((e) => !excludedSet.has(e.id))
          .map((e) => e.id)
      );
      return {
        status: 'validation_error',
        events: localEvents.map((ev) =>
          pendingIds.has(ev.id)
            ? { ...ev, syncStatus: 'error', syncError: classified.message }
            : ev
        ),
        tombstones,
        errorCategory: classified.category,
        errorMessage: classified.message,
      };
    }

    return {
      status: classified.category === 'network' ? 'offline' : 'server_error',
      events: localEvents,
      tombstones,
      errorCategory: classified.category,
      errorMessage: classified.message,
    };
  }
}

export async function syncSingleEventMutation(
  event: CalendarEvent,
  mode: 'create' | 'update',
  options?: {
    service?: Pick<CalendarService, 'upsertEvent' | 'patchEventByClientId'>;
    maxServerRetries?: number;
    retryDelayMs?: number;
  }
): Promise<SingleEventSyncResult> {
  const service = options?.service || calendarService;
  const maxServerRetries = options?.maxServerRetries ?? 2;
  const retryDelayMs = options?.retryDelayMs ?? 300;

  try {
    const remoteEvent = await runWithServerRetry(
      () =>
        mode === 'create'
          ? service.upsertEvent(event)
          : service.patchEventByClientId(event.id, event),
      maxServerRetries,
      retryDelayMs,
      'calendar event'
    );
    return {
      status: 'synced',
      event: remoteEvent,
    };
  } catch (err) {
    const classified = classifySyncError(err, 'calendar event');

    if (classified.category === 'auth') {
      return {
        status: 'auth_error',
        event: { ...event, syncStatus: 'pending' },
        errorMessage: classified.message,
      };
    }

    if (classified.category === 'validation') {
      return {
        status: 'validation_error',
        event: {
          ...event,
          syncStatus: 'error',
          syncError: classified.message,
        },
        errorMessage: classified.message,
      };
    }

    return {
      status: 'pending',
      event: {
        ...event,
        syncStatus: 'pending',
        syncError: classified.message,
      },
      errorMessage: classified.message,
    };
  }
}

export async function syncSingleEventDeletion(
  clientId: string,
  options?: {
    service?: Pick<CalendarService, 'deleteEventByClientId'>;
    maxServerRetries?: number;
    retryDelayMs?: number;
  }
): Promise<DeleteEventSyncResult> {
  const service = options?.service || calendarService;
  const maxServerRetries = options?.maxServerRetries ?? 1;
  const retryDelayMs = options?.retryDelayMs ?? 300;

  try {
    await runWithServerRetry(
      () => service.deleteEventByClientId(clientId),
      maxServerRetries,
      retryDelayMs,
      'calendar event'
    );
    return {
      status: 'deleted',
      removeTombstone: true,
    };
  } catch (err) {
    const classified = classifySyncError(err, 'calendar event');
    if (classified.category === 'not_found') {
      return { status: 'deleted', removeTombstone: true };
    }
    if (classified.category === 'auth') {
      return {
        status: 'auth_error',
        removeTombstone: false,
        errorMessage: classified.message,
      };
    }
    return {
      status: 'pending',
      removeTombstone: false,
      errorMessage: classified.message,
    };
  }
}

export interface ReconcileConfirmedEventResult {
  event: CalendarEvent;
  events: CalendarEvent[];
  tombstones: EventTombstone[];
  eventSyncStatus: 'synced' | 'offline' | 'error';
  preservedPendingLocalChanges: boolean;
}

/**
 * Reconciles a single server-authoritative CalendarEvent created via confirmed AI action
 * into local Calendar state without duplicating events or dropping existing items.
 */
export function reconcileConfirmedRemoteEvent(
  localEvents: CalendarEvent[],
  tombstones: EventTombstone[],
  remoteEvent: BackendCalendarEventResponse
): ReconcileConfirmedEventResult {
  const converted = remoteEventToLocalEvent(remoteEvent);
  const nextTombstones = tombstones.some((item) => item.clientId === converted.id)
    ? tombstones.filter((item) => item.clientId !== converted.id)
    : tombstones;

  let matchedExisting = false;
  let preservedPendingLocalChanges = false;
  const nextEvents = localEvents.map((local) => {
    const sameClientId = local.id === converted.id;
    const sameBackendId =
      converted.backendId !== undefined && local.backendId === converted.backendId;
    if (!sameClientId && !sameBackendId) {
      return local;
    }
    matchedExisting = true;
    const hasPendingLocalChanges =
      local.syncStatus === 'pending' || local.syncStatus === 'error';
    if (hasPendingLocalChanges) {
      preservedPendingLocalChanges = true;
      return {
        ...local,
        backendId: converted.backendId ?? local.backendId,
      };
    }
    return converted;
  });

  if (!matchedExisting) {
    nextEvents.unshift(converted);
  }

  const hasError = nextEvents.some((ev) => ev.syncStatus === 'error');
  const hasPending = nextEvents.some(
    (ev) =>
      ev.syncStatus === 'pending' ||
      (ev.syncStatus === undefined && ev.backendId === undefined)
  );
  const eventSyncStatus: 'synced' | 'offline' | 'error' = hasError
    ? 'error'
    : hasPending
      ? 'offline'
      : 'synced';

  return {
    event: converted,
    events: nextEvents,
    tombstones: nextTombstones,
    eventSyncStatus,
    preservedPendingLocalChanges,
  };
}

export interface ReconcileConfirmedCalendarDeletionInput {
  targetClientId: string;
  targetBackendId?: number;
  currentEvents: CalendarEvent[];
  tombstones: EventTombstone[];
  snapshotAtDispatch?: CalendarEvent;
}

export interface ReconcileConfirmedCalendarDeletionResult {
  events: CalendarEvent[];
  tombstones: EventTombstone[];
  eventSyncStatus: 'synced' | 'offline' | 'error';
  discardedConcurrentLocalEdit: boolean;
  removedCount: number;
}

function didLocalEventChangeSinceDispatch(
  liveEvent: CalendarEvent,
  snapshotAtDispatch: CalendarEvent
): boolean {
  return (
    liveEvent.updatedAt !== snapshotAtDispatch.updatedAt ||
    liveEvent.title !== snapshotAtDispatch.title ||
    liveEvent.description !== snapshotAtDispatch.description ||
    liveEvent.date !== snapshotAtDispatch.date ||
    liveEvent.startTime !== snapshotAtDispatch.startTime ||
    liveEvent.endTime !== snapshotAtDispatch.endTime ||
    liveEvent.category !== snapshotAtDispatch.category ||
    liveEvent.location !== snapshotAtDispatch.location ||
    liveEvent.isDeepWork !== snapshotAtDispatch.isDeepWork
  );
}

/**
 * Reconcile a backend-confirmed AI calendar deletion into live local state.
 * Confirmed server deletion is authoritative and always removes the deleted
 * event from active state so stale local edits are never re-uploaded.
 */
export function reconcileConfirmedCalendarDeletion({
  targetClientId,
  targetBackendId,
  currentEvents,
  tombstones,
  snapshotAtDispatch,
}: ReconcileConfirmedCalendarDeletionInput): ReconcileConfirmedCalendarDeletionResult {
  const matchesDeletedTarget = (event: CalendarEvent): boolean =>
    event.id === targetClientId ||
    (typeof targetBackendId === 'number' && event.backendId === targetBackendId);

  const matchingEvents = currentEvents.filter(matchesDeletedTarget);
  const discardedConcurrentLocalEdit = matchingEvents.some(
    (event) =>
      event.syncStatus === 'pending' ||
      event.syncStatus === 'error' ||
      (snapshotAtDispatch !== undefined &&
        didLocalEventChangeSinceDispatch(event, snapshotAtDispatch))
  );

  const nextEvents = currentEvents.filter((event) => !matchesDeletedTarget(event));
  const removedIds = Array.from(
    new Set([targetClientId, ...matchingEvents.map((event) => event.id)])
  );
  const prunedTombstones = pruneConfirmedEventTombstones(tombstones, removedIds);
  const nextTombstones =
    prunedTombstones.length === tombstones.length ? tombstones : prunedTombstones;
  const hasError = nextEvents.some((event) => event.syncStatus === 'error');

  return {
    events: nextEvents,
    tombstones: nextTombstones,
    eventSyncStatus: hasError ? 'error' : 'synced',
    discardedConcurrentLocalEdit,
    removedCount: matchingEvents.length,
  };
}
