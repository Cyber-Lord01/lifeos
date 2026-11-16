import { Task, TaskTombstone } from '../types';
import {
  BackendTaskResponse,
  classifySyncError,
  remoteTaskToLocalTask,
  SyncErrorCategory,
  TaskService,
  taskService,
} from './taskService';

export interface FullSyncInput {
  localTasks: Task[];
  tombstones: TaskTombstone[];
  isFreshWorkspace?: boolean;
  service?: Pick<
    TaskService,
    'fetchTasks' | 'syncTasksBatch' | 'upsertTask' | 'patchTaskByClientId' | 'deleteTaskByClientId'
  >;
  maxServerRetries?: number;
  retryDelayMs?: number;
}

export interface FullSyncResult {
  status: 'synced' | 'offline' | 'auth_error' | 'validation_error' | 'server_error';
  tasks: Task[];
  tombstones: TaskTombstone[];
  errorCategory?: SyncErrorCategory;
  errorMessage?: string;
}

export interface SingleTaskSyncResult {
  status: 'synced' | 'pending' | 'auth_error' | 'validation_error';
  task: Task;
  errorMessage?: string;
}

export interface DeleteTaskSyncResult {
  status: 'deleted' | 'pending' | 'auth_error';
  removeTombstone: boolean;
  errorMessage?: string;
}

/**
 * Generates a permanently stable client-side identifier for newly created tasks.
 * Once created, `Task.id` must never be replaced by backend integer primary keys.
 */
export function generateStableTaskId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `task-${Date.now()}-${rand}`;
}

/**
 * Normalizes pre-sync tasks loaded from legacy AsyncStorage so tasks without a
 * `backendId` or `syncStatus` are explicitly marked as needing initial upload.
 */
export function getPendingTasksForPush(localTasks: Task[]): Task[] {
  return localTasks.filter(
    (task) =>
      task.syncStatus === 'pending' ||
      task.syncStatus === 'error' ||
      (task.syncStatus === undefined && task.backendId === undefined)
  );
}

/**
 * Appends a deletion tombstone idempotently without duplicating client IDs.
 */
export function addTaskTombstone(
  tombstones: TaskTombstone[],
  clientId: string,
  deletedAt: string = new Date().toISOString()
): TaskTombstone[] {
  if (!clientId) return tombstones;
  if (tombstones.some((item) => item.clientId === clientId)) {
    return tombstones;
  }
  return [...tombstones, { clientId, deletedAt }];
}

/**
 * Removes confirmed tombstones after server acknowledgment.
 */
export function pruneConfirmedTombstones(
  tombstones: TaskTombstone[],
  confirmedDeletedIds: string[]
): TaskTombstone[] {
  if (confirmedDeletedIds.length === 0) return tombstones;
  const confirmedSet = new Set(confirmedDeletedIds);
  return tombstones.filter((item) => !confirmedSet.has(item.clientId));
}

/**
 * Reconciles local tasks against authoritative server tasks and local deletion tombstones.
 *
 * Conflict & state rules:
 * 1. Tasks in `tombstones` are strictly excluded so offline deletions cannot resurrect.
 * 2. Tasks with local dirty edits (`pending` / `error`) preserve local state while
 *    retaining `backendId` from the server match.
 * 3. Clean (`synced`) local tasks accept server updates and are removed if absent on server
 *    (deleted on another client).
 * 4. Remote-only tasks are added cleanly with `syncStatus: 'synced'`.
 */
export function reconcileTasksWithServer(
  localTasks: Task[],
  remoteTasks: Task[],
  tombstones: TaskTombstone[]
): Task[] {
  const tombstoneSet = new Set(tombstones.map((t) => t.clientId));
  const filteredRemote = remoteTasks.filter((t) => !tombstoneSet.has(t.id));

  const remoteById = new Map<string, Task>();
  for (const remote of filteredRemote) {
    remoteById.set(remote.id, remote);
  }

  const seenIds = new Set<string>();
  const reconciled: Task[] = [];

  for (const local of localTasks) {
    if (tombstoneSet.has(local.id)) {
      continue;
    }

    const remote = remoteById.get(local.id);
    if (remote) {
      seenIds.add(local.id);
      const hasPendingLocalChanges =
        local.syncStatus === 'pending' || local.syncStatus === 'error';

      if (hasPendingLocalChanges) {
        reconciled.push({
          ...local,
          backendId: remote.backendId ?? local.backendId,
        });
      } else {
        reconciled.push({
          ...remote,
          syncStatus: 'synced',
          syncError: undefined,
        });
      }
      continue;
    }

    // Absent from remote server:
    // Keep if it is a pending/local-only task; drop if it was previously synced and deleted elsewhere.
    const wasSyncedAndDeletedRemotely =
      local.syncStatus === 'synced' && local.backendId !== undefined;
    if (!wasSyncedAndDeletedRemotely) {
      seenIds.add(local.id);
      reconciled.push({
        ...local,
        syncStatus: local.syncStatus || 'pending',
      });
    }
  }

  for (const remote of filteredRemote) {
    if (!seenIds.has(remote.id)) {
      reconciled.push({
        ...remote,
        syncStatus: 'synced',
        syncError: undefined,
      });
    }
  }

  return reconciled;
}

async function waitMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithServerRetry<T>(
  operation: () => Promise<T>,
  maxServerRetries: number,
  retryDelayMs: number
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      const classified = classifySyncError(err);
      if (classified.category === 'server' && attempt < maxServerRetries) {
        attempt += 1;
        await waitMs(retryDelayMs * attempt);
        continue;
      }
      throw err;
    }
  }
}

/**
 * Performs an initial or reconnect synchronization pass for an authenticated user's tasks.
 */
export async function performFullSync(input: FullSyncInput): Promise<FullSyncResult> {
  const {
    localTasks,
    tombstones,
    isFreshWorkspace = false,
    service = taskService,
    maxServerRetries = 2,
    retryDelayMs = 300,
  } = input;

  try {
    // On a brand-new local workspace (no prior user AsyncStorage snapshot),
    // check server first so we don't overwrite an existing account's remote tasks with seed data.
    if (isFreshWorkspace && tombstones.length === 0) {
      const serverTasks = await runWithServerRetry(
        () => service.fetchTasks(),
        maxServerRetries,
        retryDelayMs
      );
      if (serverTasks.length > 0) {
        return {
          status: 'synced',
          tasks: serverTasks,
          tombstones: [],
        };
      }
    }

    const pendingTasks = getPendingTasksForPush(localTasks);
    const deletedClientIds = tombstones.map((t) => t.clientId);

    const syncResponse = await runWithServerRetry(
      () => service.syncTasksBatch(pendingTasks, deletedClientIds),
      maxServerRetries,
      retryDelayMs
    );

    const remainingTombstones = pruneConfirmedTombstones(
      tombstones,
      syncResponse.deletedClientIds
    );
    const mergedTasks = reconcileTasksWithServer(
      localTasks.map((task) => {
        const wasPushed = pendingTasks.some((p) => p.id === task.id);
        return wasPushed
          ? { ...task, syncStatus: 'synced' as const, syncError: undefined }
          : task;
      }),
      syncResponse.tasks,
      remainingTombstones
    );

    return {
      status: 'synced',
      tasks: mergedTasks,
      tombstones: remainingTombstones,
    };
  } catch (err) {
    const classified = classifySyncError(err);

    if (classified.category === 'auth') {
      return {
        status: 'auth_error',
        tasks: localTasks,
        tombstones,
        errorCategory: classified.category,
        errorMessage: classified.message,
      };
    }

    if (classified.category === 'validation') {
      const pendingIds = new Set(getPendingTasksForPush(localTasks).map((t) => t.id));
      return {
        status: 'validation_error',
        tasks: localTasks.map((task) =>
          pendingIds.has(task.id)
            ? { ...task, syncStatus: 'error', syncError: classified.message }
            : task
        ),
        tombstones,
        errorCategory: classified.category,
        errorMessage: classified.message,
      };
    }

    // Network / Server failure: strictly preserve all local tasks and tombstones
    return {
      status: classified.category === 'network' ? 'offline' : 'server_error',
      tasks: localTasks,
      tombstones,
      errorCategory: classified.category,
      errorMessage: classified.message,
    };
  }
}

/**
 * Synchronizes a single newly created or locally modified task to the backend.
 * Never discards local task state on network, server, or validation failure.
 */
export async function syncSingleTaskMutation(
  task: Task,
  mode: 'create' | 'update',
  options?: {
    service?: Pick<TaskService, 'upsertTask' | 'patchTaskByClientId'>;
    maxServerRetries?: number;
    retryDelayMs?: number;
  }
): Promise<SingleTaskSyncResult> {
  const service = options?.service || taskService;
  const maxServerRetries = options?.maxServerRetries ?? 2;
  const retryDelayMs = options?.retryDelayMs ?? 300;

  try {
    const syncedTask = await runWithServerRetry(
      () =>
        mode === 'create'
          ? service.upsertTask(task)
          : service.patchTaskByClientId(task.id, task),
      maxServerRetries,
      retryDelayMs
    );

    return {
      status: 'synced',
      task: {
        ...syncedTask,
        id: task.id, // Guarantee client identity invariance
        syncStatus: 'synced',
        syncError: undefined,
      },
    };
  } catch (err) {
    const classified = classifySyncError(err);

    if (classified.category === 'auth') {
      return {
        status: 'auth_error',
        task: { ...task, syncStatus: 'pending' },
        errorMessage: classified.message,
      };
    }

    if (classified.category === 'validation') {
      return {
        status: 'validation_error',
        task: {
          ...task,
          syncStatus: 'error',
          syncError: classified.message,
        },
        errorMessage: classified.message,
      };
    }

    return {
      status: 'pending',
      task: { ...task, syncStatus: 'pending' },
      errorMessage: classified.message,
    };
  }
}

/**
 * Synchronizes a local task deletion using the task's permanent clientId.
 * Returns `removeTombstone: true` when server confirms deletion or returns 404.
 */
export async function syncSingleTaskDeletion(
  clientId: string,
  options?: {
    service?: Pick<TaskService, 'deleteTaskByClientId'>;
    maxServerRetries?: number;
    retryDelayMs?: number;
  }
): Promise<DeleteTaskSyncResult> {
  const service = options?.service || taskService;
  const maxServerRetries = options?.maxServerRetries ?? 2;
  const retryDelayMs = options?.retryDelayMs ?? 300;

  try {
    await runWithServerRetry(
      () => service.deleteTaskByClientId(clientId),
      maxServerRetries,
      retryDelayMs
    );
    return {
      status: 'deleted',
      removeTombstone: true,
    };
  } catch (err) {
    const classified = classifySyncError(err);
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

export interface ReconcileConfirmedTaskResult {
  task: Task;
  tasks: Task[];
  tombstones: TaskTombstone[];
  taskSyncStatus: 'synced' | 'offline' | 'error';
  preservedPendingLocalChanges?: boolean;
}

/**
 * Reconciles a single server-authoritative Task created via confirmed AI action
 * into local Task state without duplicating Tasks or dropping existing items.
 */
export function reconcileConfirmedRemoteTask(
  localTasks: Task[],
  tombstones: TaskTombstone[],
  remoteTask: BackendTaskResponse
): ReconcileConfirmedTaskResult {
  const converted = remoteTaskToLocalTask(remoteTask);
  const nextTombstones = tombstones.some((item) => item.clientId === converted.id)
    ? tombstones.filter((item) => item.clientId !== converted.id)
    : tombstones;

  let matchedExisting = false;
  let preservedPendingLocalChanges = false;
  const nextTasks = localTasks.map((local) => {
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
    nextTasks.unshift(converted);
  }

  const hasError = nextTasks.some((t) => t.syncStatus === 'error');
  const hasPending = nextTasks.some(
    (t) =>
      t.syncStatus === 'pending' ||
      (t.syncStatus === undefined && t.backendId === undefined)
  );
  const taskSyncStatus: 'synced' | 'offline' | 'error' = hasError
    ? 'error'
    : hasPending
      ? 'offline'
      : 'synced';

  return {
    task: converted,
    tasks: nextTasks,
    tombstones: nextTombstones,
    taskSyncStatus,
    preservedPendingLocalChanges,
  };
}
