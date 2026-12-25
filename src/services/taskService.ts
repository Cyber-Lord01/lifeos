import { API_ENDPOINTS } from '../constants/api';
import { apiClient, ApiError } from './apiClient';
import {
  ChecklistItem,
  LifeDomain,
  RitualTime,
  Task,
  TaskPriority,
  TaskScheduleBucket,
} from '../types';

export interface BackendChecklistItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface BackendTaskCreatePayload {
  client_id: string;
  title: string;
  description: string | null;
  priority: string;
  category: string | null;
  domain: string;
  project_tag: string | null;
  ritual_time: string;
  schedule_bucket: string;
  show_on_today_view: boolean;
  is_daily_goal: boolean;
  is_routine: boolean;
  is_priority: boolean;
  due_date: string | null;
  time_slot: string | null;
  is_completed: boolean;
  completed_at: string | null;
  checklist: BackendChecklistItem[];
}

export type BackendTaskUpdatePayload = Partial<BackendTaskCreatePayload>;

export interface BackendTaskResponse {
  id: number;
  user_id?: number | null;
  client_id: string;
  title: string;
  description?: string | null;
  priority: string;
  category?: string | null;
  domain?: string;
  project_tag?: string | null;
  ritual_time?: string;
  schedule_bucket?: string;
  show_on_today_view?: boolean;
  is_daily_goal?: boolean;
  is_routine?: boolean;
  is_priority?: boolean;
  due_date?: string | null;
  time_slot?: string | null;
  is_completed: boolean;
  completed_at?: string | null;
  checklist?: BackendChecklistItem[] | null;
  created_at: string;
  updated_at?: string;
}

export interface BackendTaskSyncRequest {
  tasks: BackendTaskCreatePayload[];
  deleted_client_ids: string[];
}

export interface BackendTaskSyncResponse {
  tasks: BackendTaskResponse[];
  deleted_client_ids: string[];
}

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

export interface TaskApiTransport {
  get<T = any>(endpoint: string): Promise<T>;
  post<T = any>(endpoint: string, body?: any): Promise<T>;
  patch<T = any>(endpoint: string, body?: any): Promise<T>;
  delete<T = any>(endpoint: string): Promise<T>;
}

const VALID_DOMAINS: ReadonlySet<string> = new Set([
  'work',
  'personal',
  'health',
  'finance',
  'growth',
]);
const VALID_PRIORITIES: ReadonlySet<string> = new Set([
  'low',
  'medium',
  'high',
  'urgent',
]);
const VALID_RITUALS: ReadonlySet<string> = new Set([
  'morning',
  'afternoon',
  'evening',
  'anytime',
]);
const VALID_BUCKETS: ReadonlySet<string> = new Set([
  'today',
  'upcoming',
  'someday',
]);

function normalizeTaskEnumPreserve<T extends string>(
  raw: unknown,
  validSet: ReadonlySet<string>,
  defaultWhenEmpty: T,
  fieldLabel: string
): T {
  if (typeof raw !== 'string') {
    if (raw === undefined || raw === null) {
      return defaultWhenEmpty;
    }
    throw new Error(`Invalid non-string value for task ${fieldLabel}.`);
  }
  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return defaultWhenEmpty;
  }
  if (!validSet.has(normalized)) {
    // Preserve unknown backend values rather than silently downgrading their meaning
    return normalized as T;
  }
  return normalized as T;
}

/**
 * Converts a frontend date or clock string into an ISO 8601 datetime string
 * accepted by FastAPI / Pydantic DateTime fields, or null if not parseable.
 */
export function normalizeToIsoDateTime(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD -> midnight ISO datetime
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00`;
  }

  // Already looks like ISO datetime (YYYY-MM-DDTHH:MM...)
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : trimmed;
  }

  // Handle display clock strings like "8:00 AM" or "09:30 PM"
  const clockMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (clockMatch) {
    let hours = parseInt(clockMatch[1], 10);
    const minutes = parseInt(clockMatch[2], 10);
    const meridiem = clockMatch[3].toUpperCase();
    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;

    const now = new Date();
    const localClock = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      hours,
      minutes,
      0,
      0
    );
    return localClock.toISOString();
  }

  const fallbackParsed = new Date(trimmed);
  if (!Number.isNaN(fallbackParsed.getTime())) {
    return fallbackParsed.toISOString();
  }

  return null;
}

/**
 * Formats an ISO timestamp returned by backend into UI-friendly clock display (e.g. "9:30 AM").
 */
export function formatCompletedAtDisplay(isoValue?: string | null): string | undefined {
  if (!isoValue) return undefined;
  const trimmed = isoValue.trim().replace(' ', 'T');
  const hasZone = /[Zz]|[+-]\d{2}:?\d{2}$/.test(trimmed);
  const parsed = new Date(hasZone ? trimmed : `${trimmed}Z`);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Derives UI dueLabel from persisted scheduling attributes without storing redundant display text on backend.
 */
export function deriveDueLabel(params: {
  scheduleBucket: TaskScheduleBucket;
  isRoutine: boolean;
  timeSlot?: string;
  dueDate?: string;
}): string | undefined {
  const { scheduleBucket, isRoutine, timeSlot, dueDate } = params;
  if (isRoutine && timeSlot) {
    return `Due ${timeSlot}`;
  }
  if (scheduleBucket === 'today' && timeSlot) {
    return `Today, ${timeSlot}`;
  }
  if (dueDate) {
    return timeSlot ? `${dueDate}, ${timeSlot}` : dueDate;
  }
  if (timeSlot) {
    return timeSlot;
  }
  return scheduleBucket === 'today' ? 'Today' : undefined;
}

/**
 * Maps a frontend Task entity to the backend TaskCreate payload.
 */
export function localTaskToRemotePayload(task: Task): BackendTaskCreatePayload {
  const safeTitle = (task.title || '').trim().slice(0, 120) || 'Untitled Task';
  const safeDescription =
    task.description !== undefined ? task.description.slice(0, 500) : null;
  const scheduleBucket = task.scheduleBucket || 'today';
  const checklist: BackendChecklistItem[] = (task.checklist || []).map((item) => ({
    id: String(item.id).slice(0, 100),
    title: (item.title || '').trim().slice(0, 200) || 'Subtask',
    completed: Boolean(item.completed),
  }));

  const normalizedCompletedAt = task.completed
    ? normalizeToIsoDateTime(task.completedAt) || new Date().toISOString()
    : null;

  return {
    client_id: task.id,
    title: safeTitle,
    description: safeDescription,
    priority: task.priority || 'medium',
    category: task.projectTag || 'General',
    domain: task.domain || 'work',
    project_tag: task.projectTag || 'General',
    ritual_time: task.ritualTime || 'anytime',
    schedule_bucket: scheduleBucket,
    show_on_today_view:
      task.showOnTodayView !== undefined
        ? Boolean(task.showOnTodayView)
        : scheduleBucket === 'today',
    is_daily_goal:
      task.isDailyGoal !== undefined
        ? Boolean(task.isDailyGoal)
        : scheduleBucket === 'today',
    is_routine: Boolean(task.isRoutine),
    is_priority: Boolean(
      task.isPriority ?? (task.priority === 'high' || task.priority === 'urgent')
    ),
    due_date: normalizeToIsoDateTime(task.dueDate),
    time_slot: task.timeSlot ? task.timeSlot.slice(0, 50) : null,
    is_completed: Boolean(task.completed),
    completed_at: normalizedCompletedAt,
    checklist,
  };
}

/**
 * Maps a backend TaskResponse record into the canonical frontend Task object,
 * strictly preserving `client_id` as the permanent frontend `Task.id`.
 */
export function remoteTaskToLocalTask(remote: BackendTaskResponse): Task {
  const domain = normalizeTaskEnumPreserve<LifeDomain>(
    remote.domain,
    VALID_DOMAINS,
    'work',
    'domain'
  );
  const priority = normalizeTaskEnumPreserve<TaskPriority>(
    remote.priority,
    VALID_PRIORITIES,
    'medium',
    'priority'
  );
  const ritualTime = normalizeTaskEnumPreserve<RitualTime>(
    remote.ritual_time,
    VALID_RITUALS,
    'anytime',
    'ritual_time'
  );
  const scheduleBucket = normalizeTaskEnumPreserve<TaskScheduleBucket>(
    remote.schedule_bucket,
    VALID_BUCKETS,
    'today',
    'schedule_bucket'
  );

  const checklist: ChecklistItem[] | undefined =
    Array.isArray(remote.checklist) && remote.checklist.length > 0
      ? remote.checklist.map((item) => ({
          id: String(item.id),
          title: String(item.title),
          completed: Boolean(item.completed),
        }))
      : undefined;

  const dueDate = remote.due_date ? String(remote.due_date).slice(0, 10) : undefined;
  const timeSlot = remote.time_slot || undefined;
  const isRoutine = Boolean(remote.is_routine);

  return {
    id: remote.client_id,
    backendId: remote.id,
    syncStatus: 'synced',
    lastSyncedAt: remote.updated_at || remote.created_at || new Date().toISOString(),
    syncError: undefined,
    title: remote.title,
    description: remote.description || undefined,
    domain,
    projectTag: remote.project_tag || remote.category || 'General',
    priority,
    ritualTime,
    scheduleBucket,
    showOnTodayView:
      remote.show_on_today_view !== undefined ? Boolean(remote.show_on_today_view) : true,
    isDailyGoal:
      remote.is_daily_goal !== undefined ? Boolean(remote.is_daily_goal) : false,
    isRoutine,
    completed: Boolean(remote.is_completed),
    completedAt: remote.is_completed
      ? formatCompletedAtDisplay(remote.completed_at)
      : undefined,
    dueDate,
    dueLabel: deriveDueLabel({
      scheduleBucket,
      isRoutine,
      timeSlot,
      dueDate,
    }),
    timeSlot,
    checklist,
    checklistTotal: checklist ? checklist.length : undefined,
    checklistCompleted: checklist
      ? checklist.filter((item) => item.completed).length
      : undefined,
    isPriority: Boolean(remote.is_priority),
    createdAt: remote.created_at,
    updatedAt: remote.updated_at || remote.created_at,
  };
}

/**
 * Classifies an API error into clear operational categories so synchronization logic
 * can differentiate offline retries, auth expiration, validation rejections, and server errors.
 */
export function classifySyncError(error: unknown): ClassifiedSyncError {
  if (error instanceof ApiError) {
    if (error.isNetworkError || error.isTimeout || error.status === 0) {
      return {
        category: 'network',
        message: error.message || 'Network unavailable. Changes saved locally.',
        status: error.status,
        retryable: true,
      };
    }
    if (error.status === 401 || error.status === 403) {
      return {
        category: 'auth',
        message: error.message || 'Authentication required for task sync.',
        status: error.status,
        retryable: false,
      };
    }
    if (error.status === 404) {
      return {
        category: 'not_found',
        message: error.message || 'Task not found on server.',
        status: error.status,
        retryable: false,
      };
    }
    if (error.status === 400 || error.status === 422) {
      return {
        category: 'validation',
        message: error.message || 'Task failed server validation.',
        status: error.status,
        retryable: false,
      };
    }
    if (error.status >= 500) {
      return {
        category: 'server',
        message: error.message || 'Server error while syncing task.',
        status: error.status,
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

export class TaskService {
  private readonly transport: TaskApiTransport;

  constructor(transport: TaskApiTransport = apiClient) {
    this.transport = transport;
  }

  async fetchTasks(): Promise<Task[]> {
    const response = await this.transport.get<BackendTaskResponse[]>(API_ENDPOINTS.TASKS);
    return Array.isArray(response) ? response.map(remoteTaskToLocalTask) : [];
  }

  async upsertTask(task: Task): Promise<Task> {
    const payload = localTaskToRemotePayload(task);
    const response = await this.transport.post<BackendTaskResponse>(
      API_ENDPOINTS.TASKS,
      payload
    );
    return remoteTaskToLocalTask(response);
  }

  async patchTaskByClientId(clientId: string, fullTask: Task): Promise<Task> {
    const payload = localTaskToRemotePayload(fullTask);
    try {
      const response = await this.transport.patch<BackendTaskResponse>(
        API_ENDPOINTS.TASK_BY_CLIENT_ID(clientId),
        payload
      );
      return remoteTaskToLocalTask(response);
    } catch (err) {
      const classified = classifySyncError(err);
      if (classified.category === 'not_found') {
        // Task had not reached backend yet; fall back to idempotent upsert
        return this.upsertTask(fullTask);
      }
      throw err;
    }
  }

  async deleteTaskByClientId(clientId: string): Promise<{ deleted: boolean }> {
    try {
      await this.transport.delete(API_ENDPOINTS.TASK_BY_CLIENT_ID(clientId));
      return { deleted: true };
    } catch (err) {
      const classified = classifySyncError(err);
      if (classified.category === 'not_found') {
        // Already absent on server -> tombstone is safe to retire
        return { deleted: true };
      }
      throw err;
    }
  }

  async syncTasksBatch(
    pendingTasks: Task[],
    deletedClientIds: string[]
  ): Promise<{ tasks: Task[]; deletedClientIds: string[] }> {
    const requestPayload: BackendTaskSyncRequest = {
      tasks: pendingTasks.map(localTaskToRemotePayload),
      deleted_client_ids: deletedClientIds,
    };
    const response = await this.transport.post<BackendTaskSyncResponse>(
      API_ENDPOINTS.TASKS_SYNC,
      requestPayload
    );
    return {
      tasks: Array.isArray(response?.tasks)
        ? response.tasks.map(remoteTaskToLocalTask)
        : [],
      deletedClientIds: Array.isArray(response?.deleted_client_ids)
        ? response.deleted_client_ids
        : deletedClientIds,
    };
  }
}

export const taskService = new TaskService();
