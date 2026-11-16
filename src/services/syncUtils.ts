import { TaskSyncStatus } from '../types';

export type SyncErrorCategory =
  | 'network'
  | 'auth'
  | 'validation'
  | 'not_found'
  | 'server'
  | 'unknown';

export interface ClassifiedSyncError {
  category: SyncErrorCategory;
  message: string;
  status?: number;
  retryable: boolean;
}

export interface SyncApiTransport {
  get<T = any>(endpoint: string): Promise<T>;
  post<T = any>(endpoint: string, body?: any): Promise<T>;
  patch<T = any>(endpoint: string, body?: any): Promise<T>;
  delete<T = any>(endpoint: string): Promise<T>;
}

export interface SyncTombstone {
  clientId: string;
  deletedAt: string;
}

export interface SyncableEntity {
  id: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  lastSyncedAt?: string;
  syncError?: string;
}

export function generateStableClientId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

interface ApiErrorLike {
  name?: string;
  message?: string;
  status?: number;
  isNetworkError?: boolean;
  isTimeout?: boolean;
}

function isApiErrorLike(error: unknown): error is ApiErrorLike {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as ApiErrorLike;
  return (
    candidate.name === 'ApiError' ||
    typeof candidate.status === 'number' ||
    typeof candidate.isNetworkError === 'boolean' ||
    typeof candidate.isTimeout === 'boolean'
  );
}

export function classifySyncError(
  error: unknown,
  entityLabel: string = 'item'
): ClassifiedSyncError {
  if (isApiErrorLike(error)) {
    const status = typeof error.status === 'number' ? error.status : 0;
    if (error.isNetworkError || error.isTimeout || status === 0) {
      return {
        category: 'network',
        message: error.message || 'Network unavailable. Changes saved locally.',
        status,
        retryable: true,
      };
    }
    if (status === 401 || status === 403) {
      return {
        category: 'auth',
        message: error.message || `Authentication required for ${entityLabel} sync.`,
        status,
        retryable: false,
      };
    }
    if (status === 404) {
      return {
        category: 'not_found',
        message: error.message || `${entityLabel} not found on server.`,
        status,
        retryable: false,
      };
    }
    if (status === 400 || status === 422) {
      return {
        category: 'validation',
        message: error.message || `${entityLabel} failed server validation.`,
        status,
        retryable: false,
      };
    }
    if (status >= 500) {
      return {
        category: 'server',
        message: error.message || `Server error while syncing ${entityLabel}.`,
        status,
        retryable: true,
      };
    }
  }

  return {
    category: 'unknown',
    message: error instanceof Error ? error.message : 'Unexpected sync error.',
    retryable: true,
  };
}

export function sanitizeTombstones(raw: unknown): SyncTombstone[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is SyncTombstone =>
      Boolean(
        item &&
          typeof item === 'object' &&
          typeof (item as SyncTombstone).clientId === 'string' &&
          (item as SyncTombstone).clientId.trim() !== '' &&
          typeof (item as SyncTombstone).deletedAt === 'string'
      )
  );
}

export function addSyncTombstone(
  tombstones: SyncTombstone[],
  clientId: string,
  deletedAt: string = new Date().toISOString()
): SyncTombstone[] {
  if (!clientId) return tombstones;
  if (tombstones.some((item) => item.clientId === clientId)) {
    return tombstones;
  }
  return [...tombstones, { clientId, deletedAt }];
}

export function pruneConfirmedSyncTombstones(
  tombstones: SyncTombstone[],
  confirmedDeletedIds: string[]
): SyncTombstone[] {
  if (confirmedDeletedIds.length === 0) return tombstones;
  const confirmedSet = new Set(confirmedDeletedIds);
  return tombstones.filter((item) => !confirmedSet.has(item.clientId));
}

export function getPendingItemsForPush<T extends SyncableEntity>(items: T[]): T[] {
  return items.filter(
    (item) =>
      item.syncStatus === 'pending' ||
      item.syncStatus === 'error' ||
      (item.syncStatus === undefined && item.backendId === undefined)
  );
}

/**
 * Reconciles local entities with authoritative remote entities and deletion tombstones.
 * - Tombstoned IDs are excluded so offline deletions never resurrect.
 * - Pending/error local items retain their local fields while adopting `backendId` if matched.
 * - Clean local items absent from server are removed (deleted on another device).
 * - Remote-only items are added as `synced`.
 */
export function reconcileSyncEntities<T extends SyncableEntity>(
  localItems: T[],
  remoteItems: T[],
  tombstones: SyncTombstone[]
): T[] {
  const tombstoneSet = new Set(tombstones.map((t) => t.clientId));
  const filteredRemote = remoteItems.filter((item) => !tombstoneSet.has(item.id));

  const remoteById = new Map<string, T>();
  for (const remote of filteredRemote) {
    remoteById.set(remote.id, remote);
  }

  const seenIds = new Set<string>();
  const reconciled: T[] = [];

  for (const local of localItems) {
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

export async function runWithServerRetry<T>(
  operation: () => Promise<T>,
  maxServerRetries: number,
  retryDelayMs: number,
  entityLabel: string = 'item'
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      const classified = classifySyncError(err, entityLabel);
      if (classified.category !== 'server' || attempt >= maxServerRetries) {
        throw err;
      }
      attempt += 1;
      await waitMs(retryDelayMs * attempt);
    }
  }
}
