import {
  Task,
  CalendarEvent,
  CalendarEventCategory,
  Bill,
  SubscriptionService,
  ChatMessage,
  BentoAction,
  AIActionType,
  AIPendingAction,
  AICalendarEventSnapshotState,
  AIPendingCalendarConflictItem,
  AIPendingCalendarEventProposal,
  AIPendingCalendarEventUpdateProposal,
  AIPendingCalendarEventDeleteProposal,
  AIPendingChecklistItem,
  AIPendingTaskProposal,
  AIProposedTaskPriority,
  AIProposedRitualTime,
  AIProposedScheduleBucket,
  CopilotPendingActionState,
  AIPermissionField,
  AIPermissions,
  AIPermissionsUpdate,
  UserAIPreferences,
  UserTimezoneUpdate,
  ProfileModalType,
  PROFILE_MODAL_TYPES,
  isValidProfileModalType,
  TaskSyncStatus,
  TaskSyncState,
  TaskTombstone,
  EventTombstone,
  CopilotSyncDomain,
  DomainSyncState,
  DomainSyncFeedback,
  CopilotSyncFeedback,
} from '../types';
export {
  ProfileModalType,
  PROFILE_MODAL_TYPES,
  isValidProfileModalType,
  TaskSyncState,
  CopilotSyncDomain,
  DomainSyncState,
  DomainSyncFeedback,
  CopilotSyncFeedback,
};
import { AI_CHAT_REQUEST_TIMEOUT_MS, API_ENDPOINTS } from '../constants/api';
import { formatCurrency, calculateSubscriptionsSummary } from '../utils/financeUtils';
import {
  formatPendingTaskDueSummary,
  isPendingActionExpired,
  normalizeOptionalActionString as normalizeOptionalString,
} from '../utils/aiActionUtils';
export { formatPendingTaskDueSummary, isPendingActionExpired };
import {
  AIApprovalPromptState,
  AIRecommendationState,
  parseBackendApprovalPrompt,
  parseBackendRecommendation,
} from '../utils/aiCards';
import {
  AIActiveTaskDraftPayload,
  AITaskComposerDraftPayload,
  AITaskComposerProposeRequestPayload,
  parseBackendTaskComposer,
} from '../utils/aiTaskComposer';
import { apiClient, ApiError, RequestOptions } from './apiClient';
import type { BackendCalendarEventResponse } from './calendarService';
import type { BackendTaskResponse } from './taskService';

export type AssistantIntent =
  | 'organize_week'
  | 'summarize_priorities'
  | 'explain_progress'
  | 'upcoming_commitments'
  | 'plan_lunch_break'
  | 'optimize_deep_work'
  | 'spending_and_budget'
  | 'review_subscriptions'
  | 'upcoming_bills'
  | 'propose_complete_task'
  | 'propose_reschedule_event'
  | 'propose_pay_bill'
  | 'propose_create_reminder'
  | 'lifeos_help'
  | 'general_assistance';

export interface AssistantContextSnapshot {
  userName: string;
  tasks: Task[];
  priorityTasks: Task[];
  activeTasksCount: number;
  completedTasksCount: number;
  totalTasksCount: number;
  momentumPercentage: number;
  events: CalendarEvent[];
  meetingsCount: number;
  bills: Bill[];
  subscriptions: SubscriptionService[];
  budgetLimit: number;
  currentSpending: number;
  monthlyIncome: number;
  netSavings: number;
  taskTombstones?: TaskTombstone[];
  eventTombstones?: EventTombstone[];
  taskSyncStatus?: TaskSyncState;
  eventSyncStatus?: TaskSyncState;
  isTaskSyncing?: boolean;
  isEventSyncing?: boolean;
  isAuthenticated?: boolean;
  isHydrated?: boolean;
  aiPermissions?: AIPermissions;
}

export interface AssistantQuickPrompt {
  id: string;
  label: string;
  query: string;
  iconName: 'timeline' | 'restaurant' | 'card' | 'hourglass' | 'check' | 'wallet';
}

export const SUGGESTED_COMPANION_PROMPTS: AssistantQuickPrompt[] = [
  {
    id: 'qp-1',
    label: 'Help me organise my week',
    query: 'Help me organise my week.',
    iconName: 'timeline',
  },
  {
    id: 'qp-2',
    label: 'Plan lunch break around meetings',
    query: 'Plan lunch break around meetings.',
    iconName: 'restaurant',
  },
  {
    id: 'qp-3',
    label: 'Help me plan my priorities for this week',
    query: 'Help me plan my priorities for this week.',
    iconName: 'timeline',
  },
  {
    id: 'qp-4',
    label: 'Optimize deep work hours',
    query: 'Optimize deep work hours.',
    iconName: 'hourglass',
  },
];

export const AI_MAX_MESSAGE_LENGTH = 4000;
export const PINNED_AI_PROVIDER = 'groq' as const;
export const PINNED_AI_MODEL = 'openai/gpt-oss-20b' as const;
export const PINNED_AI_CONTEXT_SCOPES = ['general'] as const;

export type AIContextScope = 'general';

export interface AIChatRequestPayload {
  message: string;
  provider: typeof PINNED_AI_PROVIDER;
  model: typeof PINNED_AI_MODEL;
  context_scopes: AIContextScope[];
  active_task_draft?: AIActiveTaskDraftPayload;
  conversation_id?: string;
  voice_mode?: boolean;
}

export interface AIUsagePayload {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  total_tokens?: number | null;
}

export interface AIChatResponsePayload {
  request_id: string;
  user_id: number;
  provider: string;
  model: string;
  reply: string;
  finish_reason: string;
  privacy_level: number;
  privacy_sanitized: boolean;
  ephemeral_mode: boolean;
  persisted: boolean;
  usage?: AIUsagePayload | null;
  latency_ms: number;
  is_mock: boolean;
  created_at: string;
  pending_action?: AIPendingAction | null;
  pending_actions?: AIPendingAction[] | null;
  task_composer?: AITaskComposerDraftPayload | null;
  recommendation?: AIRecommendationState | null;
  approval_prompt?: AIApprovalPromptState | null;
  conversation_id?: string | null;
}

export interface AIActionConfirmResponsePayload {
  action_id: string;
  action_type: AIActionType;
  status: 'executed';
  confirmed_at: string;
  executed_entity_client_id: string;
  task?: BackendTaskResponse | null;
  calendar_event?: BackendCalendarEventResponse | null;
  approved_draft?: Record<string, unknown> | null;
}

export interface AIActionCancelResponsePayload {
  action_id: string;
  action_type: AIActionType;
  status: 'cancelled';
}

export type AIActionErrorOutcome =
  | 'pending_retryable'
  | 'expired'
  | 'unavailable'
  | 'auth_required'
  | 'permission_denied'
  | 'aborted';

export interface ClassifiedAiActionError extends ClassifiedAiError {
  actionOutcome: AIActionErrorOutcome;
}

export const AI_PERMISSION_LABELS: Readonly<Record<AIPermissionField, string>> =
  Object.freeze({
    allow_tasks_context: 'Task-Context Access',
    allow_tasks_write: 'AI Task Write Access',
    allow_calendar_context: 'Calendar-Context Access',
    allow_calendar_write: 'AI Calendar Proposals',
    allow_personal_context: 'Personal-Context Access',
    allow_finance_context: 'Finance-Context Access',
    allow_private_notes: 'Private-Notes Access',
  });

const AI_PERMISSION_BLOCKED_MESSAGES: Readonly<Record<AIPermissionField, string>> =
  Object.freeze({
    allow_tasks_context:
      'Blocked by LifeOS privacy policy: Task-Context Access is currently disabled. Review your AI privacy settings if you want Copilot to access your tasks.',
    allow_tasks_write:
      'Blocked by LifeOS privacy policy: AI Task Write Access is currently disabled. Review your AI privacy settings if you want Copilot to propose creating or completing tasks.',
    allow_calendar_context:
      'Blocked by LifeOS privacy policy: Calendar-Context Access is currently disabled. Review your AI privacy settings if you want Copilot to access your calendar.',
    allow_calendar_write:
      'Blocked by LifeOS privacy policy: AI Calendar Proposals is currently disabled. Review your AI privacy settings if you want Copilot to prepare, update, or delete calendar events.',
    allow_personal_context:
      'Blocked by LifeOS privacy policy: Personal-Context Access is currently disabled. Review your AI privacy settings if you want Copilot to use personal context.',
    allow_finance_context:
      'Blocked by LifeOS privacy policy: Finance-Context Access is currently disabled. Review your AI privacy settings if you want Copilot to access financial context.',
    allow_private_notes:
      'Blocked by LifeOS privacy policy: Private-Notes Access is currently disabled. Review your AI privacy settings if you want Copilot to access private notes.',
  });

const NON_TOGGLEABLE_PRIVACY_POLICY_PATTERN =
  /\b(ephemeral mode|cannot be transmitted to external ai providers|must be explicitly minimized|appears to contain unminimized|lack(?:ed)? required cryptographic provenance|general ai chat context is disabled|allow_general_context)\b/i;

const AI_PERMISSION_DOMAIN_MENTION_PATTERNS: ReadonlyArray<{
  field: AIPermissionField;
  pattern: RegExp;
}> = [
  {
    field: 'allow_tasks_write',
    pattern:
      /\b(allow_tasks_write|tasks?_write|task creation by ai|task completion by ai(?!\s+requires\s+(?:tasks?[-\s]+context|context))|ai task write|propose_(?:create|complete)_task(?!\s+requires\s+(?:tasks?[-\s]+context|context)))\b/i,
  },
  {
    field: 'allow_tasks_context',
    pattern:
      /\b(allow_tasks_context|task-context|tasks?(?!\s+(?:creation|completion)\s+by\s+ai\b|\s+write\b))\b/i,
  },
  {
    field: 'allow_calendar_write',
    pattern:
      /\b(allow_calendar_write|calendar_write|calendar(?:\s+event)?\s+(?:creation|updates?|deletions?)\s+by\s+ai(?!\s+requires\s+(?:calendar[-\s]+context|context))|ai\s+calendar\s+(?:write|proposals?)|propose_(?:create|update|delete)_calendar_event(?!\s+requires\s+(?:calendar[-\s]+context|context)))\b/i,
  },
  {
    field: 'allow_calendar_context',
    pattern:
      /\b(allow_calendar_context|calendar-context|calendar(?!\s+(?:event\s+)?(?:creation|updates?|deletions?)\s+by\s+ai\b|\s+(?:write|proposals?)\b))\b/i,
  },
  {
    field: 'allow_personal_context',
    pattern:
      /\b(allow_personal_context|personal-context|personal\s+(?:context|data|information|permissions?|access)|(?:tasks?|calendar|finance|financial|private[- ]notes)\s*(?:,\s*|\s+(?:and|or)\s+)personal|personal\s*(?:,\s*|\s+(?:and|or)\s+)(?:tasks?|calendar|finance|financial|private[- ]notes))\b/i,
  },
  {
    field: 'allow_finance_context',
    pattern: /\b(allow_finance_context|finance-context|financ(?:e|ial))\b/i,
  },
  {
    field: 'allow_private_notes',
    pattern: /\b(allow_private_notes|private-notes|private\s+notes)\b/i,
  },
];

const PERMISSION_RESTRICTION_CONTEXT_PATTERN =
  /\b(context|access|permissions?|consent|disabled|restricted|blocked|allow_tasks_context|allow_tasks_write|allow_calendar_context|allow_calendar_write|allow_personal_context|allow_finance_context|allow_private_notes)\b/i;

const AI_PERMISSION_MATCHERS: ReadonlyArray<{
  field: AIPermissionField;
  pattern: RegExp;
}> = [
  {
    field: 'allow_tasks_write',
    pattern:
      /\b(allow_tasks_write|tasks?_write|task creation by ai|task completion by ai(?!\s+requires\s+(?:tasks?[-\s]+context|context))|ai task write permission|consent for ['"]tasks_write['"]|execute ['"]propose_(?:create|complete)_task['"]|propose_(?:create|complete)_task(?!\s+requires\s+(?:tasks?[-\s]+context|context)))\b/i,
  },
  {
    field: 'allow_tasks_context',
    pattern:
      /\b(allow_tasks_context|task-context access|tasks?\s+context|tasks?\s+references?|context source ['"]tasks['"]|consent for ['"]tasks['"]|execute ['"](?:list_tasks|get_task|create_task|update_task|complete_task|delete_task)['"]|tasks?\s+(?:and|or)\s+(?:calendar|finance|financial|personal|private)|tasks?\s+(?:access|permission))\b/i,
  },
  {
    field: 'allow_calendar_write',
    pattern:
      /\b(allow_calendar_write|calendar_write|calendar(?:\s+event)?\s+(?:creation|updates?|deletions?)\s+by\s+ai(?!\s+requires\s+(?:calendar[-\s]+context|context))|ai\s+calendar\s+(?:write|proposals?)\s+permission|consent for ['"]calendar_write['"]|execute ['"]propose_(?:create|update|delete)_calendar_event['"]|propose_(?:create|update|delete)_calendar_event(?!\s+requires\s+(?:calendar[-\s]+context|context)))\b/i,
  },
  {
    field: 'allow_calendar_context',
    pattern:
      /\b(allow_calendar_context|calendar-context access|calendar\s+context|calendar\s+references?|context source ['"]calendar['"]|consent for ['"]calendar['"]|execute ['"](?:list_calendar_events|get_calendar_event|create_calendar_event|update_calendar_event|delete_calendar_event)['"]|calendar\s+(?:and|or)\s+(?:tasks?|finance|financial|personal|private)|calendar\s+(?:access|permission))\b/i,
  },
  {
    field: 'allow_personal_context',
    pattern:
      /\b(allow_personal_context|personal-context access|personal\s+context|detected personal information|uncertain regarding personal data|context source ['"]personal['"]|consent for ['"]personal['"]|personal\s+(?:and|or)\s+(?:tasks?|calendar|finance|financial|private)|personal\s+(?:access|permission))\b/i,
  },
  {
    field: 'allow_finance_context',
    pattern:
      /\b(allow_finance_context|finance-context access|finance\s+context|financial\s+context|sensitive financial|uncertain regarding sensitive or financial data|context source ['"]finance(?:_transactions|_bills|_subscriptions|_budgets)?['"]|consent for ['"]finance(?:_transactions|_bills|_subscriptions|_budgets)?['"]|financ(?:e|ial)\s+(?:access|permission))\b/i,
  },
  {
    field: 'allow_private_notes',
    pattern:
      /\b(allow_private_notes|private-notes access|private[- ]notes\s+context|explicit private[- ]notes consent|context source ['"]private_notes['"]|consent for ['"]private_notes['"]|private[- ]notes\s+(?:access|permission))\b/i,
  },
];

const EXPLICIT_PRIVACY_ERROR_CODES = new Set([
  'privacy_policy_blocked',
  'privacy_blocked',
]);

const GENERIC_AUTH_ERROR_CODES = new Set([
  'permission_denied',
  'forbidden',
  'access_denied',
  'http_403',
]);

const PRIVACY_POLICY_DETAIL_SIGNAL_PATTERN =
  /\b(privacy policy|privacy settings|ai privacy settings|privacy ceiling|privacy level|privacylevel|ephemeral mode|private[- ]notes consent|user consent|server-verified user permission|context permission|context source|allow_tasks_context|allow_tasks_write|tasks_write|task creation by ai|task completion by ai|propose_create_task|propose_complete_task|allow_calendar_context|allow_calendar_write|calendar_write|calendar(?:\s+event)?\s+(?:creation|updates?|deletions?)\s+by\s+ai|propose_create_calendar_event|propose_update_calendar_event|propose_delete_calendar_event|allow_personal_context|allow_finance_context|allow_private_notes|allow_general_context|zero data retention|zdr)\b/i;

const INTERNAL_TRACE_PATTERN =
  /(traceback \(most recent call last\)|[\r\n]\s*at\s+\S+|\bFile\s+"[^"]+",\s+line\s+\d+|\bsqlalchemy\.|\bpsycopg2\.|\bsqlite3\.|\bstack\s*trace\b)/i;

const BEARER_OR_JWT_PATTERN =
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*|\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gi;

const PROVIDER_KEY_PREFIX_PATTERN =
  /(^|[^A-Za-z0-9])((?:gsk_|sk-or-v1-|sk-or-|sk-proj-|sk-|AIza|xai-|hf_)[A-Za-z0-9_-]{6,})/gi;

const SENSITIVE_KV_ASSIGNMENT_PATTERN =
  /(^|[\s,{([;'"])(['"]?(?:groq_api_key|openrouter_api_key|gemini_api_key|api[_-]?key|secret[_-]?key|access_token|refresh_token|password)['"]?\s*[:=]\s*['"]?)([^\s"',;}]+)/gi;

export type AiErrorCategory =
  | 'aborted'
  | 'validation'
  | 'auth'
  | 'privacy_blocked'
  | 'rate_limited'
  | 'provider_error'
  | 'timeout'
  | 'network'
  | 'server'
  | 'unknown';

export interface ClassifiedAiError {
  category: AiErrorCategory;
  message: string;
  errorCode?: string;
  status?: number;
  retryable: boolean;
  isAborted: boolean;
  requiredPermission?: AIPermissionField;
  requiredPermissionLabel?: string;
  canOpenPrivacySettings?: boolean;
}

export interface AiChatApiTransport {
  post<T = any>(endpoint: string, body?: any, options?: RequestOptions): Promise<T>;
}

export interface SendAiChatOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  transport?: AiChatApiTransport;
  activeTaskDraft?: AIActiveTaskDraftPayload;
  conversationId?: string;
  voiceMode?: boolean;
}

export class AiChatValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiChatValidationError';
  }
}

function createAbortError(): Error {
  const err = new Error('AI chat request aborted.');
  err.name = 'AbortError';
  return err;
}

function extractErrorCode(data: any): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  if (typeof data.error_code === 'string' && data.error_code.trim()) {
    return data.error_code.trim();
  }
  if (typeof data.code === 'string' && data.code.trim()) {
    return data.code.trim();
  }
  if (data.detail && typeof data.detail === 'object' && !Array.isArray(data.detail)) {
    if (typeof data.detail.error_code === 'string' && data.detail.error_code.trim()) {
      return data.detail.error_code.trim();
    }
    if (typeof data.detail.code === 'string' && data.detail.code.trim()) {
      return data.detail.code.trim();
    }
  }
  return undefined;
}

function extractValidationDetail(data: any): string | undefined {
  if (!data) return undefined;
  if (typeof data.detail === 'string' && data.detail.trim()) {
    return data.detail.trim();
  }
  if (data.detail && typeof data.detail === 'object' && !Array.isArray(data.detail)) {
    if (typeof data.detail.message === 'string' && data.detail.message.trim()) {
      return data.detail.message.trim();
    }
    if (typeof data.detail.detail === 'string' && data.detail.detail.trim()) {
      return data.detail.detail.trim();
    }
  }
  if (Array.isArray(data.detail) && data.detail.length > 0) {
    const first = data.detail[0];
    if (first && typeof first.msg === 'string' && first.msg.trim()) {
      return first.msg.trim();
    }
  }
  if (typeof data.message === 'string' && data.message.trim()) {
    return data.message.trim();
  }
  return undefined;
}

export function sanitizePublicAiErrorDetail(rawDetail?: string): string | undefined {
  if (typeof rawDetail !== 'string') return undefined;
  const trimmed = rawDetail.trim();
  if (!trimmed) return undefined;
  if (INTERNAL_TRACE_PATTERN.test(trimmed)) {
    return undefined;
  }
  const redacted = trimmed
    .replace(BEARER_OR_JWT_PATTERN, '[redacted]')
    .replace(PROVIDER_KEY_PREFIX_PATTERN, '$1[redacted]')
    .replace(SENSITIVE_KV_ASSIGNMENT_PATTERN, '$1$2[redacted]')
    .replace(/\bProvider\s+['"]?(?:groq|openrouter|gemini)['"]?/gi, 'LifeOS Copilot')
    .replace(/\b(?:Groq|OpenRouter|Google\s+Gemini|Gemini)\s+Console\b/gi, 'LifeOS Copilot')
    .replace(/\b(?:Groq|OpenRouter|Google\s+Gemini|Gemini)\b/gi, 'LifeOS Copilot')
    .replace(/\bopenai\/gpt-oss-[a-z0-9.-]+/gi, 'LifeOS Copilot')
    .replace(/\s+/g, ' ')
    .trim();
  if (!redacted) return undefined;
  if (redacted.length > 260) {
    return `${redacted.slice(0, 257).trimEnd()}...`;
  }
  return redacted;
}

function countReferencedAiPermissionDomains(detail?: string): number {
  if (typeof detail !== 'string' || !detail.trim()) return 0;
  if (!PERMISSION_RESTRICTION_CONTEXT_PATTERN.test(detail)) return 0;
  let count = 0;
  for (const item of AI_PERMISSION_DOMAIN_MENTION_PATTERNS) {
    if (item.pattern.test(detail)) {
      count += 1;
    }
  }
  return count;
}

export function detectRequiredAiPermission(
  detail?: string
): { field: AIPermissionField; label: string } | null {
  if (typeof detail !== 'string' || !detail.trim()) return null;
  if (NON_TOGGLEABLE_PRIVACY_POLICY_PATTERN.test(detail)) {
    return null;
  }
  if (countReferencedAiPermissionDomains(detail) > 1) {
    return null;
  }

  const matched: AIPermissionField[] = [];
  for (const matcher of AI_PERMISSION_MATCHERS) {
    if (matcher.pattern.test(detail)) {
      matched.push(matcher.field);
    }
  }

  // Only attribute a specific permission when exactly one domain is unambiguous.
  if (matched.length !== 1) {
    return null;
  }

  const field = matched[0];
  return {
    field,
    label: AI_PERMISSION_LABELS[field],
  };
}

function hasExplicitPrivacyDetailEvidence(detail?: string): boolean {
  if (typeof detail !== 'string' || !detail.trim()) return false;
  if (detectRequiredAiPermission(detail) !== null) {
    return true;
  }
  if (
    countReferencedAiPermissionDomains(detail) > 1 &&
    /\b(context|ai\s+privacy|privacy\s+settings|(?:access|permissions?)\s+(?:is|are)\s+(?:disabled|restricted|blocked))\b/i.test(
      detail
    )
  ) {
    return true;
  }
  return PRIVACY_POLICY_DETAIL_SIGNAL_PATTERN.test(detail);
}

function isPrivacyPolicyBlockedError(
  status: number,
  errorCode?: string,
  detail?: string
): boolean {
  const normalizedCode = (errorCode || '').trim().toLowerCase();
  if (EXPLICIT_PRIVACY_ERROR_CODES.has(normalizedCode)) {
    return true;
  }

  if (normalizedCode.length > 0 && !GENERIC_AUTH_ERROR_CODES.has(normalizedCode)) {
    return false;
  }

  if (status === 403 || normalizedCode === 'permission_denied') {
    return hasExplicitPrivacyDetailEvidence(detail);
  }

  return false;
}

/**
 * Map API, timeout, privacy, provider, validation, or cancellation errors
 * into clear user-facing Copilot error states without silent fallbacks.
 */
export function classifyAiChatError(
  err: unknown,
  options?: { signal?: AbortSignal }
): ClassifiedAiError {
  // Check cancellation first because ApiClient wraps aborted signals into ApiError(isTimeout=true).
  if (
    options?.signal?.aborted ||
    (err instanceof Error && err.name === 'AbortError')
  ) {
    return {
      category: 'aborted',
      message: 'Request cancelled.',
      retryable: false,
      isAborted: true,
    };
  }

  if (err instanceof AiChatValidationError) {
    return {
      category: 'validation',
      message: err.message,
      retryable: false,
      isAborted: false,
    };
  }

  const isApiErrLike =
    err instanceof ApiError ||
    (typeof err === 'object' &&
      err !== null &&
      ('status' in err || 'isNetworkError' in err || 'isTimeout' in err));

  if (isApiErrLike) {
    const apiErr = err as ApiError;
    const status = typeof apiErr.status === 'number' ? apiErr.status : 0;
    const data = apiErr.data;
    const errorCode = extractErrorCode(data);
    const detail = extractValidationDetail(data);
    const safeDetail = sanitizePublicAiErrorDetail(detail);

    if (apiErr.isTimeout || status === 504 || errorCode === 'provider_timeout') {
      return {
        category: 'timeout',
        message: 'LifeOS took too long to respond. Please try again in a moment.',
        errorCode,
        status: status || undefined,
        retryable: true,
        isAborted: false,
      };
    }

    if (apiErr.isNetworkError || status === 0) {
      return {
        category: 'network',
        message: 'Could not reach LifeOS servers. Check your connection and try again.',
        errorCode,
        status: status || undefined,
        retryable: true,
        isAborted: false,
      };
    }

    if (
      status === 401 ||
      errorCode === 'authentication_required' ||
      errorCode === 'unauthorized'
    ) {
      return {
        category: 'auth',
        message: 'Your session expired. Please sign in again to continue.',
        errorCode,
        status: status || undefined,
        retryable: false,
        isAborted: false,
        canOpenPrivacySettings: false,
      };
    }

    if (isPrivacyPolicyBlockedError(status, errorCode, detail)) {
      const detectedPermission = detectRequiredAiPermission(detail);
      if (detectedPermission) {
        return {
          category: 'privacy_blocked',
          message: AI_PERMISSION_BLOCKED_MESSAGES[detectedPermission.field],
          errorCode,
          status: status || undefined,
          retryable: false,
          isAborted: false,
          requiredPermission: detectedPermission.field,
          requiredPermissionLabel: detectedPermission.label,
          canOpenPrivacySettings: true,
        };
      }

      return {
        category: 'privacy_blocked',
        message: safeDetail
          ? /^blocked by lifeos privacy policy:/i.test(safeDetail)
            ? safeDetail
            : `Blocked by LifeOS privacy policy: ${safeDetail}`
          : 'Blocked by LifeOS privacy policy: personal or sensitive details are not permitted in general chat.',
        errorCode,
        status: status || undefined,
        retryable: false,
        isAborted: false,
        canOpenPrivacySettings: true,
      };
    }

    const normalizedErrorCode = (errorCode || '').trim().toLowerCase();
    if (
      status === 403 ||
      normalizedErrorCode === 'permission_denied' ||
      normalizedErrorCode === 'forbidden' ||
      normalizedErrorCode === 'access_denied'
    ) {
      return {
        category: 'auth',
        message:
          safeDetail && !/^forbidden$/i.test(safeDetail)
            ? `Access denied: ${safeDetail}`
            : 'You do not have permission to perform this request.',
        errorCode,
        status: status || undefined,
        retryable: false,
        isAborted: false,
        canOpenPrivacySettings: false,
      };
    }

    if (status === 429 || errorCode === 'rate_limit_exceeded') {
      return {
        category: 'rate_limited',
        message:
          'LifeOS is handling too many requests right now. Please wait a moment and try again.',
        errorCode,
        status,
        retryable: true,
        isAborted: false,
      };
    }

    if (
      status === 400 ||
      status === 422 ||
      errorCode === 'invalid_ai_request' ||
      errorCode === 'invalid_provider' ||
      errorCode === 'model_not_allowed'
    ) {
      return {
        category: 'validation',
        message:
          safeDetail ||
          `Please enter a valid message under ${AI_MAX_MESSAGE_LENGTH.toLocaleString()} characters and try again.`,
        errorCode,
        status,
        retryable: false,
        isAborted: false,
      };
    }

    if (
      status === 502 ||
      status === 503 ||
      errorCode === 'provider_auth_error' ||
      errorCode === 'ai_disabled' ||
      errorCode === 'provider_not_configured' ||
      errorCode === 'provider_not_implemented' ||
      errorCode === 'provider_unavailable' ||
      errorCode === 'tool_execution_failed'
    ) {
      let message =
        'The AI service is temporarily unavailable. Please try again in a moment.';
      let retryable = true;

      if (errorCode === 'ai_disabled') {
        message = 'LifeOS AI is currently disabled by server configuration.';
        retryable = false;
      } else if (
        errorCode === 'provider_not_configured' ||
        errorCode === 'provider_not_implemented'
      ) {
        message = 'The AI service is not configured right now. Please try again later.';
        retryable = false;
      } else if (errorCode === 'provider_auth_error' || status === 502) {
        message =
          'The AI provider rejected credentials on the server. Please try again later.';
        retryable = false;
      } else if (errorCode === 'tool_execution_failed' && safeDetail) {
        message = safeDetail;
        retryable = true;
      }

      return {
        category: 'provider_error',
        message,
        errorCode,
        status,
        retryable,
        isAborted: false,
      };
    }

    if (status >= 500 || errorCode === 'ai_internal_error') {
      return {
        category: 'server',
        message: 'LifeOS encountered an unexpected server error. Please try again.',
        errorCode,
        status,
        retryable: true,
        isAborted: false,
      };
    }

    const safeApiMessage = sanitizePublicAiErrorDetail(apiErr.message);
    return {
      category: 'unknown',
      message: safeDetail || safeApiMessage || 'Unable to complete your AI request.',
      errorCode,
      status,
      retryable: false,
      isAborted: false,
    };
  }

  const safeErrMessage =
    err instanceof Error && err.message
      ? sanitizePublicAiErrorDetail(err.message)
      : undefined;
  return {
    category: 'unknown',
    message: safeErrMessage || 'Unable to complete your AI request. Please try again.',
    retryable: true,
    isAborted: false,
  };
}

/**
 * Send a text-only Copilot message to the authenticated LifeOS backend AI endpoint
 * pinned to Groq (`openai/gpt-oss-20b`) with `general` context scope only.
 */
export async function sendAiChatMessage(
  rawMessage: string,
  options?: SendAiChatOptions
): Promise<AIChatResponsePayload> {
  const trimmed = rawMessage.trim();
  if (!trimmed) {
    throw new AiChatValidationError('Please enter a message before sending.');
  }
  if (trimmed.length > AI_MAX_MESSAGE_LENGTH) {
    throw new AiChatValidationError(
      `Message is too long (${trimmed.length}/${AI_MAX_MESSAGE_LENGTH} characters). Please shorten it and try again.`
    );
  }
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const payload: AIChatRequestPayload = {
    message: trimmed,
    provider: PINNED_AI_PROVIDER,
    model: PINNED_AI_MODEL,
    context_scopes: [...PINNED_AI_CONTEXT_SCOPES],
    ...(options?.activeTaskDraft ? { active_task_draft: options.activeTaskDraft } : {}),
    ...(options?.conversationId ? { conversation_id: options.conversationId } : {}),
    ...(options?.voiceMode ? { voice_mode: true } : {}),
  };

  const transport = options?.transport ?? apiClient;
  const response = await transport.post<AIChatResponsePayload>(
    API_ENDPOINTS.AI_CHAT,
    payload,
    {
      timeoutMs: options?.timeoutMs ?? AI_CHAT_REQUEST_TIMEOUT_MS,
      signal: options?.signal,
    }
  );

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const parsedComposerPrecheck =
    response &&
    response.task_composer !== undefined &&
    response.task_composer !== null
      ? parseBackendTaskComposer(response.task_composer, response.request_id)
      : undefined;

  if (
    !response ||
    typeof response.reply !== 'string' ||
    (!response.reply.trim() && !parsedComposerPrecheck)
  ) {
    throw new Error('Received an empty response from the AI service.');
  }

  let normalizedPending = response.pending_action;
  let needsClone = false;

  if (response.pending_action !== undefined && response.pending_action !== null) {
    const parsedPending = parseBackendPendingAction(response.pending_action);
    if (!parsedPending) {
      normalizedPending = null;
      needsClone = true;
    }
  }

  let normalizedComposer = response.task_composer;
  if (response.task_composer !== undefined && response.task_composer !== null) {
    const parsedComposer = parseBackendTaskComposer(response.task_composer, response.request_id);
    if (!parsedComposer) {
      normalizedComposer = null;
      needsClone = true;
    }
  }

  let normalizedRecommendation = response.recommendation;
  if (response.recommendation !== undefined && response.recommendation !== null) {
    normalizedRecommendation = parseBackendRecommendation(
      response.recommendation,
      response.request_id
    );
    needsClone = true;
  }

  let normalizedApprovalPrompt = response.approval_prompt;
  if (response.approval_prompt !== undefined && response.approval_prompt !== null) {
    normalizedApprovalPrompt = parseBackendApprovalPrompt(
      response.approval_prompt,
      response.request_id
    );
    needsClone = true;
  }

  if (needsClone) {
    return {
      ...response,
      pending_action: normalizedPending,
      ...(response.task_composer !== undefined ? { task_composer: normalizedComposer } : {}),
      ...(response.recommendation !== undefined
        ? { recommendation: normalizedRecommendation }
        : {}),
      ...(response.approval_prompt !== undefined
        ? { approval_prompt: normalizedApprovalPrompt }
        : {}),
    };
  }

  return response;
}

const VALID_PROPOSED_PRIORITIES: ReadonlySet<AIProposedTaskPriority> = new Set([
  'low',
  'medium',
  'high',
  'urgent',
]);

const VALID_PROPOSED_RITUALS: ReadonlySet<AIProposedRitualTime> = new Set([
  'morning',
  'afternoon',
  'evening',
  'anytime',
]);

const VALID_PROPOSED_BUCKETS: ReadonlySet<AIProposedScheduleBucket> = new Set([
  'today',
  'upcoming',
  'someday',
]);

const VALID_CALENDAR_CATEGORIES: ReadonlySet<CalendarEventCategory> = new Set([
  'work',
  'product',
  'finance',
  'health',
  'deep-work',
  'ritual',
  'personal',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const VALID_EDITABLE_CALENDAR_UPDATE_FIELDS: ReadonlySet<string> = new Set([
  'title',
  'date',
  'start_time',
  'end_time',
  'category',
  'description',
  'location',
  'has_video_call',
  'is_deep_work',
  'focus_mode_on',
]);

function parseCalendarConflictsList(rawConflicts: unknown): AIPendingCalendarConflictItem[] {
  if (!Array.isArray(rawConflicts)) {
    return [];
  }
  return rawConflicts.reduce<AIPendingCalendarConflictItem[]>((acc, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return acc;
    }
    const cItem = item as Record<string, unknown>;
    const cTitle = normalizeOptionalString(cItem.title);
    const cStart = normalizeOptionalString(cItem.start_time);
    const cEnd = normalizeOptionalString(cItem.end_time);
    if (!cTitle || !cStart || !cEnd) {
      return acc;
    }
    acc.push({
      title: cTitle,
      start_time: cStart,
      end_time: cEnd,
    });
    return acc;
  }, []);
}

function parseCalendarEventSnapshotState(
  rawSnapshot: unknown
): AICalendarEventSnapshotState | null {
  if (!rawSnapshot || typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot)) {
    return null;
  }
  const s = rawSnapshot as Record<string, unknown>;
  const title = normalizeOptionalString(s.title);
  const date = normalizeOptionalString(s.date);
  const start_time = normalizeOptionalString(s.start_time);
  const end_time = normalizeOptionalString(s.end_time);
  const duration_minutes = s.duration_minutes;
  if (
    !title ||
    !date ||
    !ISO_DATE_RE.test(date) ||
    !start_time ||
    !end_time ||
    typeof duration_minutes !== 'number' ||
    !Number.isInteger(duration_minutes) ||
    duration_minutes <= 0
  ) {
    return null;
  }
  if (
    typeof s.has_video_call !== 'boolean' ||
    typeof s.is_deep_work !== 'boolean' ||
    typeof s.focus_mode_on !== 'boolean'
  ) {
    return null;
  }
  const rawCategory = normalizeOptionalString(s.category)?.toLowerCase();
  if (!rawCategory || !VALID_CALENDAR_CATEGORIES.has(rawCategory as CalendarEventCategory)) {
    return null;
  }
  return {
    title,
    date,
    start_time,
    end_time,
    duration_minutes,
    category: rawCategory as CalendarEventCategory,
    description: normalizeOptionalString(s.description) ?? null,
    location: normalizeOptionalString(s.location) ?? null,
    has_video_call: s.has_video_call,
    is_deep_work: s.is_deep_work,
    focus_mode_on: s.focus_mode_on,
  };
}

/**
 * Validates and normalizes an explicit backend `pending_action` into Copilot UI state.
 * Returns `undefined` for absent, unsupported, or structurally invalid payloads so
 * pending task previews are never inferred or rendered from unsafe data.
 */
export function parseBackendPendingAction(
  rawAction: unknown,
  nowMs: number = Date.now()
): CopilotPendingActionState | undefined {
  if (!rawAction || typeof rawAction !== 'object' || Array.isArray(rawAction)) {
    return undefined;
  }

  const candidate = rawAction as Record<string, unknown>;
  const actionId = normalizeOptionalString(candidate.action_id);
  if (!actionId) {
    return undefined;
  }
  const expiresAt = normalizeOptionalString(candidate.expires_at);
  if (!expiresAt || Number.isNaN(Date.parse(expiresAt))) {
    return undefined;
  }

  if (candidate.status !== 'pending') {
    return undefined;
  }

  if (candidate.action_type === 'update_task') {
    const rawUpdate = candidate.proposed_task_update;
    if (!rawUpdate || typeof rawUpdate !== 'object' || Array.isArray(rawUpdate)) {
      return undefined;
    }
    const u = rawUpdate as Record<string, unknown>;
    const taskId = u.task_id;
    const clientId = normalizeOptionalString(u.client_id);
    const title = normalizeOptionalString(u.title);
    if (
      typeof taskId !== 'number' ||
      !Number.isInteger(taskId) ||
      taskId <= 0 ||
      !clientId ||
      !title
    ) {
      return undefined;
    }
    const expired = isPendingActionExpired(expiresAt, nowMs);
    return {
      actionId,
      actionType: 'update_task',
      status: expired ? 'expired' : 'pending',
      expiresAt,
      proposedTaskUpdate: {
        task_id: taskId,
        client_id: clientId,
        title,
        before: (u.before && typeof u.before === 'object' ? u.before : {}) as Record<string, unknown>,
        after: (u.after && typeof u.after === 'object' ? u.after : {}) as Record<string, unknown>,
        changed_fields: Array.isArray(u.changed_fields)
          ? u.changed_fields.filter((f): f is string => typeof f === 'string')
          : [],
      },
      statusMessage: expired
        ? 'This task update proposal expired before confirmation.'
        : undefined,
    };
  }

  if (candidate.action_type === 'draft_message') {
    const rawDraft = candidate.proposed_draft_message;
    if (!rawDraft || typeof rawDraft !== 'object' || Array.isArray(rawDraft)) {
      return undefined;
    }
    const d = rawDraft as Record<string, unknown>;
    const recipient = normalizeOptionalString(d.recipient);
    const body = typeof d.body === 'string' ? d.body.trim() : '';
    if (!recipient || !body) {
      return undefined;
    }
    const rawChannel = normalizeOptionalString(d.channel)?.toLowerCase();
    const channel: 'message' | 'email' | 'slack' | 'sms' =
      rawChannel === 'email' || rawChannel === 'slack' || rawChannel === 'sms'
        ? rawChannel
        : 'message';
    const expired = isPendingActionExpired(expiresAt, nowMs);
    return {
      actionId,
      actionType: 'draft_message',
      status: expired ? 'expired' : 'pending',
      expiresAt,
      proposedDraftMessage: {
        recipient,
        channel,
        subject: normalizeOptionalString(d.subject),
        body,
        delivery_note: normalizeOptionalString(d.delivery_note),
      },
      statusMessage: expired
        ? 'This message draft expired before approval.'
        : undefined,
    };
  }

  if (
    candidate.action_type === 'create_finance_transaction' ||
    candidate.action_type === 'create_finance_bill' ||
    candidate.action_type === 'create_finance_subscription'
  ) {
    const expired = isPendingActionExpired(expiresAt, nowMs);
    const keyMap = {
      create_finance_transaction: 'proposed_finance_transaction',
      create_finance_bill: 'proposed_finance_bill',
      create_finance_subscription: 'proposed_finance_subscription',
    } as const;
    const rawPayload = candidate[keyMap[candidate.action_type]];
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return undefined;
    }
    const record = rawPayload as Record<string, unknown>;
    return {
      actionId,
      actionType: candidate.action_type,
      status: expired ? 'expired' : 'pending',
      expiresAt,
      ...(candidate.action_type === 'create_finance_transaction'
        ? { proposedFinanceTransaction: record }
        : candidate.action_type === 'create_finance_bill'
        ? { proposedFinanceBill: record }
        : { proposedFinanceSubscription: record }),
      statusMessage: expired ? 'This financial proposal expired before confirmation.' : undefined,
    };
  }

  if (candidate.action_type === 'complete_task') {
    const rawCompletion = candidate.proposed_completion;
    if (
      !rawCompletion ||
      typeof rawCompletion !== 'object' ||
      Array.isArray(rawCompletion)
    ) {
      return undefined;
    }
    const c = rawCompletion as Record<string, unknown>;
    const taskId = c.task_id;
    const clientId = normalizeOptionalString(c.client_id);
    const title = normalizeOptionalString(c.title);
    if (
      typeof taskId !== 'number' ||
      !Number.isInteger(taskId) ||
      taskId <= 0 ||
      !clientId ||
      !title ||
      c.is_completed !== false
    ) {
      return undefined;
    }

    const rawPriority = normalizeOptionalString(c.priority)?.toLowerCase();
    const priority =
      rawPriority &&
      VALID_PROPOSED_PRIORITIES.has(rawPriority as AIProposedTaskPriority)
        ? (rawPriority as AIProposedTaskPriority)
        : undefined;

    const rawBucket = normalizeOptionalString(c.schedule_bucket)?.toLowerCase();
    const schedule_bucket =
      rawBucket &&
      VALID_PROPOSED_BUCKETS.has(rawBucket as AIProposedScheduleBucket)
        ? (rawBucket as AIProposedScheduleBucket)
        : undefined;

    const expired = isPendingActionExpired(expiresAt, nowMs);
    return {
      actionId,
      actionType: 'complete_task',
      status: expired ? 'expired' : 'pending',
      expiresAt,
      proposedCompletion: {
        task_id: taskId,
        client_id: clientId,
        title,
        due_date: normalizeOptionalString(c.due_date),
        priority,
        schedule_bucket,
        is_completed: false,
      },
      statusMessage: expired
        ? 'This Task completion proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
        : undefined,
    };
  }

  if (candidate.action_type === 'create_calendar_event') {
    const rawEvent = candidate.proposed_calendar_event;
    if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) {
      return undefined;
    }
    const ev = rawEvent as Record<string, unknown>;
    const title = normalizeOptionalString(ev.title);
    const date = normalizeOptionalString(ev.date);
    const start_time = normalizeOptionalString(ev.start_time);
    const end_time = normalizeOptionalString(ev.end_time);
    const duration_minutes = ev.duration_minutes;
    if (
      !title ||
      !date ||
      !ISO_DATE_RE.test(date) ||
      !start_time ||
      !end_time ||
      typeof duration_minutes !== 'number' ||
      !Number.isInteger(duration_minutes) ||
      duration_minutes <= 0
    ) {
      return undefined;
    }

    const rawCategory = normalizeOptionalString(ev.category)?.toLowerCase();
    const category: CalendarEventCategory =
      rawCategory && VALID_CALENDAR_CATEGORIES.has(rawCategory as CalendarEventCategory)
        ? (rawCategory as CalendarEventCategory)
        : 'work';

    const conflicting_events = parseCalendarConflictsList(ev.conflicting_events);

    const proposedCalendarEvent: AIPendingCalendarEventProposal = {
      title,
      date,
      start_time,
      end_time,
      duration_minutes,
      category,
      description: normalizeOptionalString(ev.description) ?? null,
      location: normalizeOptionalString(ev.location) ?? null,
      has_video_call: Boolean(ev.has_video_call),
      is_deep_work: Boolean(ev.is_deep_work),
      focus_mode_on: Boolean(ev.focus_mode_on),
      conflicting_events,
    };

    const expired = isPendingActionExpired(expiresAt, nowMs);
    return {
      actionId,
      actionType: 'create_calendar_event',
      status: expired ? 'expired' : 'pending',
      expiresAt,
      proposedCalendarEvent,
      statusMessage: expired
        ? 'This Calendar event proposal expired before confirmation. Ask Copilot to prepare a new event if needed.'
        : undefined,
    };
  }

  if (candidate.action_type === 'delete_calendar_event') {
    if (
      candidate.proposed_task != null ||
      candidate.proposed_completion != null ||
      candidate.proposed_calendar_event != null ||
      candidate.proposed_calendar_event_update != null
    ) {
      return undefined;
    }
    const rawDelete = candidate.proposed_calendar_event_delete;
    if (!rawDelete || typeof rawDelete !== 'object' || Array.isArray(rawDelete)) {
      return undefined;
    }
    const d = rawDelete as Record<string, unknown>;
    const eventId = d.event_id;
    const clientId = normalizeOptionalString(d.client_id);
    if (
      typeof eventId !== 'number' ||
      !Number.isInteger(eventId) ||
      eventId <= 0 ||
      !clientId
    ) {
      return undefined;
    }
    const eventSnapshot = parseCalendarEventSnapshotState(d.event);
    if (!eventSnapshot) {
      return undefined;
    }
    const proposedCalendarEventDelete: AIPendingCalendarEventDeleteProposal = {
      event_id: eventId,
      client_id: clientId,
      event: eventSnapshot,
    };

    const expired = isPendingActionExpired(expiresAt, nowMs);
    return {
      actionId,
      actionType: 'delete_calendar_event',
      status: expired ? 'expired' : 'pending',
      expiresAt,
      proposedCalendarEventDelete,
      statusMessage: expired
        ? 'This Calendar deletion proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
        : undefined,
    };
  }

  if (candidate.action_type === 'update_calendar_event') {
    if (
      candidate.proposed_task != null ||
      candidate.proposed_completion != null ||
      candidate.proposed_calendar_event != null ||
      candidate.proposed_calendar_event_delete != null
    ) {
      return undefined;
    }
    const rawUpdate = candidate.proposed_calendar_event_update;
    if (!rawUpdate || typeof rawUpdate !== 'object' || Array.isArray(rawUpdate)) {
      return undefined;
    }
    const u = rawUpdate as Record<string, unknown>;
    const eventId = u.event_id;
    const clientId = normalizeOptionalString(u.client_id);
    if (
      typeof eventId !== 'number' ||
      !Number.isInteger(eventId) ||
      eventId <= 0 ||
      !clientId
    ) {
      return undefined;
    }
    const before = parseCalendarEventSnapshotState(u.before);
    const after = parseCalendarEventSnapshotState(u.after);
    if (!before || !after) {
      return undefined;
    }
    if (!Array.isArray(u.changed_fields) || u.changed_fields.length === 0) {
      return undefined;
    }
    const changedFields: string[] = [];
    const seenFields = new Set<string>();
    for (const item of u.changed_fields) {
      if (typeof item !== 'string') {
        return undefined;
      }
      const trimmedField = item.trim();
      if (
        !trimmedField ||
        !VALID_EDITABLE_CALENDAR_UPDATE_FIELDS.has(trimmedField) ||
        seenFields.has(trimmedField)
      ) {
        return undefined;
      }
      seenFields.add(trimmedField);
      changedFields.push(trimmedField);
    }

    const conflicting_events = parseCalendarConflictsList(u.conflicting_events);
    const proposedCalendarEventUpdate: AIPendingCalendarEventUpdateProposal = {
      event_id: eventId,
      client_id: clientId,
      before,
      after,
      changed_fields: changedFields,
      conflicting_events,
    };

    const expired = isPendingActionExpired(expiresAt, nowMs);
    return {
      actionId,
      actionType: 'update_calendar_event',
      status: expired ? 'expired' : 'pending',
      expiresAt,
      proposedCalendarEventUpdate,
      statusMessage: expired
        ? 'This Calendar update proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
        : undefined,
    };
  }

  if (candidate.action_type !== 'create_task') {
    return undefined;
  }

  const rawProposal = candidate.proposed_task;
  if (!rawProposal || typeof rawProposal !== 'object' || Array.isArray(rawProposal)) {
    return undefined;
  }
  const p = rawProposal as Record<string, unknown>;
  const title = normalizeOptionalString(p.title);
  if (!title) {
    return undefined;
  }

  const rawPriority = normalizeOptionalString(p.priority)?.toLowerCase();
  const priority =
    rawPriority && VALID_PROPOSED_PRIORITIES.has(rawPriority as AIProposedTaskPriority)
      ? (rawPriority as AIProposedTaskPriority)
      : undefined;

  const rawRitual = normalizeOptionalString(p.ritual_time)?.toLowerCase();
  const ritual_time =
    rawRitual && VALID_PROPOSED_RITUALS.has(rawRitual as AIProposedRitualTime)
      ? (rawRitual as AIProposedRitualTime)
      : undefined;

  const rawBucket = normalizeOptionalString(p.schedule_bucket)?.toLowerCase();
  const schedule_bucket =
    rawBucket && VALID_PROPOSED_BUCKETS.has(rawBucket as AIProposedScheduleBucket)
      ? (rawBucket as AIProposedScheduleBucket)
      : undefined;

  const checklist: AIPendingChecklistItem[] | undefined = Array.isArray(p.checklist)
    ? p.checklist.reduce<AIPendingChecklistItem[]>((acc, item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          return acc;
        }
        const entry = item as Record<string, unknown>;
        const itemTitle = normalizeOptionalString(entry.title);
        if (!itemTitle) {
          return acc;
        }
        const itemId = normalizeOptionalString(entry.id) || `item-${index + 1}`;
        acc.push({
          id: itemId,
          title: itemTitle,
          completed: Boolean(entry.completed),
        });
        return acc;
      }, [])
    : undefined;

  const proposedTask: AIPendingTaskProposal = {
    title,
    description: normalizeOptionalString(p.description),
    priority,
    category: normalizeOptionalString(p.category),
    domain: normalizeOptionalString(p.domain)?.toLowerCase(),
    project_tag: normalizeOptionalString(p.project_tag),
    ritual_time,
    schedule_bucket,
    show_on_today_view:
      typeof p.show_on_today_view === 'boolean' ? p.show_on_today_view : undefined,
    is_daily_goal:
      typeof p.is_daily_goal === 'boolean' ? p.is_daily_goal : undefined,
    is_routine: typeof p.is_routine === 'boolean' ? p.is_routine : undefined,
    is_priority: typeof p.is_priority === 'boolean' ? p.is_priority : undefined,
    due_date: normalizeOptionalString(p.due_date),
    time_slot: normalizeOptionalString(p.time_slot),
    checklist: checklist && checklist.length > 0 ? checklist : undefined,
  };

  const expired = isPendingActionExpired(expiresAt, nowMs);

  return {
    actionId,
    actionType: 'create_task',
    status: expired ? 'expired' : 'pending',
    expiresAt,
    proposedTask,
    statusMessage: expired
      ? 'This Task proposal expired before confirmation. Ask Copilot to prepare a new Task if needed.'
      : undefined,
  };
}

/**
 * Submits a reviewed Task Composer draft to the authenticated backend proposal endpoint.
 * Creates ONLY a server-owned pending AI action (`status='pending'`) awaiting confirmation.
 */
export async function proposeTaskFromComposer(
  draftPayload: AITaskComposerProposeRequestPayload,
  options?: SendAiChatOptions
): Promise<CopilotPendingActionState> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const transport = options?.transport ?? apiClient;
  const response = await transport.post<AIPendingAction>(
    API_ENDPOINTS.AI_ACTION_PROPOSE_TASK,
    draftPayload,
    {
      timeoutMs: options?.timeoutMs ?? AI_CHAT_REQUEST_TIMEOUT_MS,
      signal: options?.signal,
    }
  );

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const parsedPending = parseBackendPendingAction(response);
  if (!parsedPending || parsedPending.actionType !== 'create_task') {
    throw new Error('Received an invalid pending task proposal from the server.');
  }

  return parsedPending;
}

/**
 * Executes an explicit user confirmation against the backend AI action endpoint.
 * Never transmits modified Task fields; execution uses the server-stored proposal hash.
 */
export async function confirmAiAction(
  actionId: string,
  options?: SendAiChatOptions
): Promise<AIActionConfirmResponsePayload> {
  const trimmedId = typeof actionId === 'string' ? actionId.trim() : '';
  if (!trimmedId) {
    throw new AiChatValidationError('Missing action identifier for confirmation.');
  }
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const transport = options?.transport ?? apiClient;
  const response = await transport.post<AIActionConfirmResponsePayload>(
    API_ENDPOINTS.AI_ACTION_CONFIRM(trimmedId),
    {},
    {
      timeoutMs: options?.timeoutMs ?? AI_CHAT_REQUEST_TIMEOUT_MS,
      signal: options?.signal,
    }
  );

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const isSupportedActionType =
    response?.action_type === 'create_task' ||
    response?.action_type === 'update_task' ||
    response?.action_type === 'complete_task' ||
    response?.action_type === 'create_calendar_event' ||
    response?.action_type === 'update_calendar_event' ||
    response?.action_type === 'delete_calendar_event' ||
    response?.action_type === 'draft_message' ||
    response?.action_type === 'create_finance_transaction' ||
    response?.action_type === 'create_finance_bill' ||
    response?.action_type === 'create_finance_subscription';
  if (
    !response ||
    typeof response !== 'object' ||
    typeof response.action_id !== 'string' ||
    response.action_id.trim() !== trimmedId ||
    !isSupportedActionType ||
    response.status !== 'executed'
  ) {
    throw new Error('Received an invalid confirmation response from the server.');
  }

  if (
    response.action_type === 'draft_message' ||
    response.action_type === 'create_finance_transaction' ||
    response.action_type === 'create_finance_bill' ||
    response.action_type === 'create_finance_subscription'
  ) {
    return response;
  }

  if (response.action_type === 'delete_calendar_event') {
    if (
      typeof response.confirmed_at !== 'string' ||
      !response.confirmed_at.trim() ||
      typeof response.executed_entity_client_id !== 'string' ||
      !response.executed_entity_client_id.trim() ||
      response.calendar_event != null ||
      response.task != null
    ) {
      throw new Error('Received an invalid confirmation response from the server.');
    }
    return response;
  }

  if (
    response.action_type === 'create_calendar_event' ||
    response.action_type === 'update_calendar_event'
  ) {
    const calendarEvent = response.calendar_event;
    if (
      !calendarEvent ||
      typeof calendarEvent !== 'object' ||
      typeof calendarEvent.id !== 'number' ||
      typeof calendarEvent.client_id !== 'string' ||
      !calendarEvent.client_id.trim() ||
      typeof calendarEvent.title !== 'string' ||
      !calendarEvent.title.trim() ||
      typeof calendarEvent.date !== 'string' ||
      !calendarEvent.date.trim() ||
      typeof calendarEvent.start_time !== 'string' ||
      !calendarEvent.start_time.trim() ||
      typeof calendarEvent.end_time !== 'string' ||
      !calendarEvent.end_time.trim()
    ) {
      throw new Error('Received an invalid confirmation response from the server.');
    }
    return response;
  }

  const task = response.task;
  if (
    !task ||
    typeof task !== 'object' ||
    typeof task.id !== 'number' ||
    typeof task.client_id !== 'string' ||
    !task.client_id.trim() ||
    typeof task.title !== 'string' ||
    !task.title.trim() ||
    (response.action_type === 'complete_task' && task.is_completed !== true)
  ) {
    throw new Error('Received an invalid confirmation response from the server.');
  }

  return response;
}

/**
 * Updates editable fields of a still-pending AI proposal in place via PATCH.
 */
export async function updatePendingAiAction(
  actionId: string,
  updates: Record<string, unknown>,
  options?: SendAiChatOptions
): Promise<CopilotPendingActionState> {
  const trimmedId = typeof actionId === 'string' ? actionId.trim() : '';
  if (!trimmedId) {
    throw new AiChatValidationError('Missing action identifier for update.');
  }
  const response = await apiClient.patch<AIPendingAction>(
    API_ENDPOINTS.AI_ACTION_UPDATE(trimmedId),
    { updates },
    {
      timeoutMs: options?.timeoutMs ?? AI_CHAT_REQUEST_TIMEOUT_MS,
      signal: options?.signal,
    }
  );
  const parsed = parseBackendPendingAction(response);
  if (!parsed) {
    throw new Error('Received an invalid updated action response from the server.');
  }
  return parsed;
}

/**
 * Fetches evidence-based proactive intelligence insights for the authenticated user.
 */
export async function getProactiveInsights(): Promise<{
  generated_at: string;
  timezone: string;
  insights: Array<{
    id: string;
    kind: 'observation' | 'recommendation' | 'action_suggestion';
    category: 'tasks' | 'calendar' | 'routines' | 'finance';
    title: string;
    summary: string;
    suggested_prompt: string;
    evidence_count: number;
    severity: 'info' | 'attention' | 'urgent';
  }>;
}> {
  return apiClient.get(API_ENDPOINTS.AI_PROACTIVE, { timeoutMs: 12000 });
}

/**
 * Cancels an unexecuted pending AI proposal on the backend.
 */
export async function cancelAiAction(
  actionId: string,
  options?: SendAiChatOptions
): Promise<AIActionCancelResponsePayload> {
  const trimmedId = typeof actionId === 'string' ? actionId.trim() : '';
  if (!trimmedId) {
    throw new AiChatValidationError('Missing action identifier for cancellation.');
  }
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const transport = options?.transport ?? apiClient;
  const response = await transport.post<AIActionCancelResponsePayload>(
    API_ENDPOINTS.AI_ACTION_CANCEL(trimmedId),
    {},
    {
      timeoutMs: options?.timeoutMs ?? AI_CHAT_REQUEST_TIMEOUT_MS,
      signal: options?.signal,
    }
  );

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const isSupportedActionType =
    response?.action_type === 'create_task' ||
    response?.action_type === 'update_task' ||
    response?.action_type === 'complete_task' ||
    response?.action_type === 'create_calendar_event' ||
    response?.action_type === 'update_calendar_event' ||
    response?.action_type === 'delete_calendar_event' ||
    response?.action_type === 'draft_message' ||
    response?.action_type === 'create_finance_transaction' ||
    response?.action_type === 'create_finance_bill' ||
    response?.action_type === 'create_finance_subscription';
  if (
    !response ||
    typeof response !== 'object' ||
    typeof response.action_id !== 'string' ||
    response.action_id.trim() !== trimmedId ||
    !isSupportedActionType ||
    response.status !== 'cancelled'
  ) {
    throw new Error('Received an invalid cancellation response from the server.');
  }

  return response;
}

/**
 * Classifies backend HTTP / transport failures for AI action confirm & cancel calls
 * into user-safe messages and explicit UI state outcomes.
 */
export function classifyAiActionError(
  err: unknown,
  options?: {
    signal?: AbortSignal;
    operation?: 'confirm' | 'cancel';
    actionType?: AIActionType;
  }
): ClassifiedAiActionError {
  const base = classifyAiChatError(err, options);
  if (base.isAborted) {
    return {
      ...base,
      actionOutcome: 'aborted',
    };
  }

  const normalizedCode = (base.errorCode || '').trim().toLowerCase();
  const status = base.status;
  const data =
    typeof err === 'object' && err !== null && 'data' in err
      ? (err as ApiError).data
      : undefined;
  const safeDetail = sanitizePublicAiErrorDetail(extractValidationDetail(data));

  if (status === 410 || normalizedCode === 'action_expired') {
    const expiredMessage =
      options?.actionType === 'complete_task'
        ? 'This Task completion proposal has expired and can no longer be confirmed. Ask Copilot to prepare a new proposal.'
        : options?.actionType === 'delete_calendar_event'
          ? 'This Calendar deletion proposal has expired and can no longer be confirmed. Ask Copilot to prepare a new proposal.'
          : options?.actionType === 'create_calendar_event'
            ? 'This Calendar event proposal has expired and can no longer be confirmed. Ask Copilot to prepare a new event.'
            : options?.actionType === 'update_calendar_event'
              ? 'This Calendar update proposal has expired and can no longer be confirmed. Ask Copilot to prepare a new proposal.'
              : options?.actionType === 'create_task'
                ? 'This Task proposal has expired and can no longer be confirmed. Ask Copilot to prepare a new Task.'
                : 'This pending action has expired and can no longer be confirmed. Ask Copilot to prepare a new proposal.';
    return {
      category: 'validation',
      actionOutcome: 'expired',
      errorCode: base.errorCode || 'action_expired',
      status: status ?? 410,
      retryable: false,
      isAborted: false,
      message: expiredMessage,
    };
  }

  if (status === 404 || normalizedCode === 'action_not_found') {
    const unavailableMessage =
      options?.actionType === 'delete_calendar_event'
        ? 'This Calendar deletion proposal is no longer available. It may have expired or belong to another session.'
        : options?.actionType === 'update_calendar_event'
          ? 'This Calendar update proposal is no longer available. It may have expired or belong to another session.'
          : options?.actionType === 'create_calendar_event'
            ? 'This Calendar event proposal is no longer available. It may have expired or belong to another session.'
            : 'This Task proposal is no longer available. It may have expired or belong to another session.';
    return {
      category: 'validation',
      actionOutcome: 'unavailable',
      errorCode: base.errorCode || 'action_not_found',
      status: status ?? 404,
      retryable: false,
      isAborted: false,
      message: unavailableMessage,
    };
  }

  if (status === 409 || normalizedCode === 'action_conflict') {
    const conflictFallback =
      options?.actionType === 'delete_calendar_event'
        ? 'This Calendar deletion proposal can no longer be applied because the event was modified, deleted, or already processed.'
        : options?.actionType === 'update_calendar_event'
          ? 'This Calendar update proposal can no longer be applied because the event was modified or the proposal was already processed.'
          : options?.actionType === 'create_calendar_event'
            ? 'This Calendar event proposal has already been processed and cannot be applied again.'
            : 'This Task action has already been processed and cannot be applied again.';
    return {
      category: 'validation',
      actionOutcome: 'unavailable',
      errorCode: base.errorCode || 'action_conflict',
      status: status ?? 409,
      retryable: false,
      isAborted: false,
      message: safeDetail || conflictFallback,
    };
  }

  if (base.category === 'auth' || status === 401) {
    const authMessage =
      options?.operation === 'cancel'
        ? 'Your session expired. Please sign in again to continue.'
        : options?.actionType === 'complete_task'
          ? 'Your session expired before this Task could be marked completed. Please sign in again to continue.'
          : options?.actionType === 'create_calendar_event'
            ? 'Your session expired before this Calendar event could be created. Please sign in again to continue.'
            : options?.actionType === 'update_calendar_event'
              ? 'Your session expired before this Calendar event could be updated. Please sign in again to continue.'
              : options?.actionType === 'delete_calendar_event'
                ? 'Your session expired before this Calendar event could be deleted. Please sign in again to continue.'
                : options?.actionType === 'create_task'
                  ? 'Your session expired before this Task could be created. Please sign in again to continue.'
                  : 'Your session expired before this action could be applied. Please sign in again to continue.';
    return {
      ...base,
      actionOutcome: 'auth_required',
      retryable: false,
      canOpenPrivacySettings: false,
      message: authMessage,
    };
  }

  if (base.category === 'privacy_blocked' || (status === 403 && normalizedCode === 'privacy_policy_blocked')) {
    const permissionFallback =
      options?.actionType === 'update_calendar_event' || options?.actionType === 'delete_calendar_event'
        ? 'Required AI Calendar permissions (Calendar-Context Access and AI Calendar Proposals) are disabled in Privacy Settings.'
        : options?.actionType === 'create_calendar_event'
          ? 'Required AI Calendar permission is disabled in Privacy Settings.'
          : 'Required AI Task permission is disabled in Privacy Settings.';
    return {
      ...base,
      category: 'privacy_blocked',
      actionOutcome: 'permission_denied',
      retryable: false,
      requiredPermission: base.requiredPermission,
      requiredPermissionLabel: base.requiredPermissionLabel,
      canOpenPrivacySettings: Boolean(base.requiredPermission),
      message: safeDetail || permissionFallback,
    };
  }

  return {
    ...base,
    actionOutcome: 'pending_retryable',
  };
}

/**
 * Classifies proposal submission errors from `POST /api/v1/ai/actions/propose-task`
 * into safe, draft-preserving messages while reusing `classifyAiChatError`.
 */
export function classifyTaskComposerError(
  err: unknown,
  options?: { signal?: AbortSignal }
): ClassifiedAiError {
  const base = classifyAiChatError(err, options);
  if (!base.isAborted && base.status === 410) {
    return {
      ...base,
      retryable: false,
      message:
        base.message && base.message !== 'Unable to complete your AI request.'
          ? base.message
          : 'This task draft session has expired. Review your edits above and try submitting again.',
    };
  }
  if (
    !base.isAborted &&
    base.category === 'validation' &&
    base.message.includes('Please enter a valid message under')
  ) {
    return {
      ...base,
      message: 'Please review the task composer fields and try again.',
    };
  }
  return base;
}

// ============================================================================
// AI Permissions & User Timezone Preferences (Stage 4.3)
// ============================================================================

export const AI_PERMISSION_FIELDS: readonly AIPermissionField[] = Object.freeze([
  'allow_tasks_context',
  'allow_tasks_write',
  'allow_calendar_context',
  'allow_calendar_write',
  'allow_finance_context',
  'allow_private_notes',
  'allow_personal_context',
]);

const AI_PERMISSION_FIELD_SET = new Set<string>(AI_PERMISSION_FIELDS);

export const DEFAULT_AI_PERMISSIONS: AIPermissions = Object.freeze({
  allow_tasks_context: true,
  allow_tasks_write: true,
  allow_calendar_context: true,
  allow_calendar_write: true,
  allow_finance_context: false,
  allow_private_notes: true,
  allow_personal_context: true,
  updated_at: null,
});

export const DEFAULT_AI_PREFERENCES: UserAIPreferences = Object.freeze({
  timezone: 'UTC',
  updated_at: null,
});

export interface AiSettingsApiTransport {
  get<T = any>(endpoint: string, options?: RequestOptions): Promise<T>;
  put<T = any>(endpoint: string, body?: any, options?: RequestOptions): Promise<T>;
}

export interface AiSettingsRequestOptions {
  signal?: AbortSignal;
  transport?: AiSettingsApiTransport;
}

function normalizeAiPermissionsResponse(raw: any): AIPermissions {
  return {
    allow_tasks_context: Boolean(raw?.allow_tasks_context),
    allow_tasks_write: Boolean(raw?.allow_tasks_write),
    allow_calendar_context: Boolean(raw?.allow_calendar_context),
    allow_calendar_write: Boolean(raw?.allow_calendar_write),
    allow_finance_context: Boolean(raw?.allow_finance_context),
    allow_private_notes: Boolean(raw?.allow_private_notes),
    allow_personal_context: Boolean(raw?.allow_personal_context),
    updated_at:
      typeof raw?.updated_at === 'string' && raw.updated_at.trim()
        ? raw.updated_at.trim()
        : null,
  };
}

function normalizeAiPreferencesResponse(raw: any): UserAIPreferences {
  const tz =
    typeof raw?.timezone === 'string' && raw.timezone.trim()
      ? raw.timezone.trim()
      : 'UTC';
  return {
    timezone: tz,
    updated_at:
      typeof raw?.updated_at === 'string' && raw.updated_at.trim()
        ? raw.updated_at.trim()
        : null,
  };
}

/**
 * Validate whether `tz` is a well-formed IANA timezone name accepted by `Intl.DateTimeFormat`.
 */
export function isValidIanaTimezone(tz: string): boolean {
  if (typeof tz !== 'string') return false;
  const cleaned = tz.trim();
  if (!cleaned || cleaned.length > 64 || /\s/.test(cleaned)) {
    return false;
  }
  // Reject numeric-only or POSIX-style offset shorthands that Intl might not treat cleanly
  if (/^[+-]?\d+$/.test(cleaned)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: cleaned });
    return true;
  } catch {
    return false;
  }
}

/**
 * Read the current device's IANA timezone safely via `Intl.DateTimeFormat().resolvedOptions().timeZone`.
 */
export function getDeviceIanaTimezone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === 'string' && isValidIanaTimezone(tz)) {
      return tz.trim();
    }
  } catch {
    // Ignore runtime environments without Intl timezone support
  }
  return null;
}

export const COPILOT_HERO_SUBTITLE =
  'Ask me to help prioritize your tasks, review your schedule, or plan focused work blocks for today.';

export interface CopilotLocalTimeParts {
  timezone: string;
  hour: number;
  minute: number;
  dateLabel: string;
  dateKey: string;
}

export interface CopilotHeroPresentation {
  timezone: string;
  hour: number;
  dateKey: string;
  dateLabel: string;
  contextPillText: string;
  greetingPrefix: 'Good morning' | 'Good afternoon' | 'Good evening';
  greetingText: string;
  subtitleText: string;
}

/**
 * Resolves a valid IANA timezone for Copilot presentation without mutating
 * or overwriting persisted user preferences.
 */
export function resolveCopilotTimezone(preferredTimezone?: string | null): string {
  if (typeof preferredTimezone === 'string' && isValidIanaTimezone(preferredTimezone)) {
    return preferredTimezone.trim();
  }
  const deviceTimezone = getDeviceIanaTimezone();
  if (deviceTimezone) {
    return deviceTimezone;
  }
  return 'UTC';
}

/**
 * Maps a local 24-hour clock value (`0..23`) to the corresponding greeting prefix.
 */
export function getCopilotGreetingForHour(
  hour: number
): 'Good morning' | 'Good afternoon' | 'Good evening' {
  const safeHour = Number.isFinite(hour) ? ((Math.floor(hour) % 24) + 24) % 24 : 9;
  if (safeHour < 12) {
    return 'Good morning';
  }
  if (safeHour < 17) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

/**
 * Extracts local calendar date and clock parts for `date` inside `preferredTimezone`
 * using `Intl.DateTimeFormat`. Falls back cleanly when `preferredTimezone` is missing or invalid.
 */
export function getCopilotLocalTimeParts(
  date: Date = new Date(),
  preferredTimezone?: string | null
): CopilotLocalTimeParts {
  const timezone = resolveCopilotTimezone(preferredTimezone);
  const safeDate =
    date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();

  const partsFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  const parts = partsFormatter.formatToParts(safeDate);
  const getPart = (type: Intl.DateTimeFormatPartTypes): string | undefined =>
    parts.find((p) => p.type === type)?.value;

  const year = getPart('year') ?? '1970';
  const month = getPart('month') ?? '01';
  const day = getPart('day') ?? '01';
  const parsedHour = Number.parseInt(getPart('hour') ?? '0', 10);
  const parsedMinute = Number.parseInt(getPart('minute') ?? '0', 10);

  const hour = Number.isNaN(parsedHour) ? 0 : ((parsedHour % 24) + 24) % 24;
  const minute = Number.isNaN(parsedMinute) ? 0 : Math.max(0, Math.min(59, parsedMinute));

  const dateLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    month: 'long',
    day: 'numeric',
  }).format(safeDate);

  return {
    timezone,
    hour,
    minute,
    dateLabel,
    dateKey: `${year}-${month}-${day}`,
  };
}

/**
 * Computes timezone-accurate greeting, context pill date, and honest subtitle copy
 * for the Copilot hero card without fabricating schedule activity.
 */
export function buildCopilotHeroPresentation(options?: {
  firstName?: string;
  timezone?: string | null;
  now?: Date;
}): CopilotHeroPresentation {
  const parts = getCopilotLocalTimeParts(options?.now ?? new Date(), options?.timezone);
  const greetingPrefix = getCopilotGreetingForHour(parts.hour);
  const cleanFirstName =
    typeof options?.firstName === 'string' && options.firstName.trim()
      ? options.firstName.trim()
      : 'Alex';

  return {
    timezone: parts.timezone,
    hour: parts.hour,
    dateKey: parts.dateKey,
    dateLabel: parts.dateLabel,
    contextPillText: `${parts.dateLabel} Context Active`,
    greetingPrefix,
    greetingText: `${greetingPrefix}, ${cleanFirstName}.`,
    subtitleText: COPILOT_HERO_SUBTITLE,
  };
}

/**
 * Fetch the authenticated user's persisted AI context permissions (`GET /api/v1/ai/permissions`).
 */
export async function getAiPermissions(
  options?: AiSettingsRequestOptions
): Promise<AIPermissions> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }
  const transport = options?.transport ?? apiClient;
  const response = await transport.get<AIPermissions>(
    API_ENDPOINTS.AI_PERMISSIONS,
    { signal: options?.signal }
  );
  if (options?.signal?.aborted) {
    throw createAbortError();
  }
  return normalizeAiPermissionsResponse(response);
}

/**
 * Update one or more persisted AI context permissions (`PUT /api/v1/ai/permissions`).
 * Validates fields strictly against `AIPermissionsUpdateRequest` (`extra="forbid"`).
 */
export async function updateAiPermissions(
  updates: AIPermissionsUpdate,
  options?: AiSettingsRequestOptions
): Promise<AIPermissions> {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    throw new AiChatValidationError('AI permission updates must be a valid object.');
  }

  const keys = Object.keys(updates);
  if (keys.length === 0) {
    throw new AiChatValidationError('At least one AI permission field must be provided.');
  }

  const payload: AIPermissionsUpdate = {};
  for (const key of keys) {
    if (!AI_PERMISSION_FIELD_SET.has(key)) {
      throw new AiChatValidationError(`Unsupported AI permission field '${key}'.`);
    }
    const val = (updates as Record<string, unknown>)[key];
    if (typeof val !== 'boolean') {
      throw new AiChatValidationError(
        `AI permission '${key}' must be a boolean (true or false).`
      );
    }
    payload[key as AIPermissionField] = val;
  }

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const transport = options?.transport ?? apiClient;
  const response = await transport.put<AIPermissions>(
    API_ENDPOINTS.AI_PERMISSIONS,
    payload,
    { signal: options?.signal }
  );

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  return normalizeAiPermissionsResponse(response);
}

/**
 * Fetch the authenticated user's persisted timezone preference (`GET /api/v1/ai/preferences`).
 */
export async function getAiPreferences(
  options?: AiSettingsRequestOptions
): Promise<UserAIPreferences> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }
  const transport = options?.transport ?? apiClient;
  const response = await transport.get<UserAIPreferences>(
    API_ENDPOINTS.AI_PREFERENCES,
    { signal: options?.signal }
  );
  if (options?.signal?.aborted) {
    throw createAbortError();
  }
  return normalizeAiPreferencesResponse(response);
}

/**
 * Update the authenticated user's persisted IANA timezone (`PUT /api/v1/ai/preferences`).
 */
export async function updateAiPreferences(
  timezone: string,
  options?: AiSettingsRequestOptions
): Promise<UserAIPreferences> {
  if (!isValidIanaTimezone(timezone)) {
    throw new AiChatValidationError(
      'Please enter a valid IANA timezone (for example, UTC, America/New_York, or Europe/London).'
    );
  }

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const payload: UserTimezoneUpdate = { timezone: timezone.trim() };
  const transport = options?.transport ?? apiClient;
  const response = await transport.put<UserAIPreferences>(
    API_ENDPOINTS.AI_PREFERENCES,
    payload,
    { signal: options?.signal }
  );

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  return normalizeAiPreferencesResponse(response);
}

/**
 * Convert an error from the AI permission or preference endpoints into a clear user message.
 */
export function formatAiSettingsError(
  err: unknown,
  fallbackMessage: string = 'Unable to update AI settings right now. Please try again.'
): string {
  if (err instanceof AiChatValidationError) {
    return err.message;
  }

  const isApiErrLike =
    err instanceof ApiError ||
    (typeof err === 'object' &&
      err !== null &&
      ('status' in err || 'isNetworkError' in err || 'isTimeout' in err));

  if (isApiErrLike) {
    const apiErr = err as ApiError;
    if (apiErr.isTimeout || apiErr.status === 504) {
      return 'The request timed out while saving your AI settings. Please try again.';
    }
    if (apiErr.isNetworkError || apiErr.status === 0) {
      return 'Could not reach LifeOS servers. Check your connection and try again.';
    }
    if (apiErr.status === 401) {
      return 'Your session has expired. Please sign in again to manage AI settings.';
    }
    if (apiErr.status === 403) {
      return 'You do not have permission to modify these AI settings.';
    }
    const detail = extractValidationDetail(apiErr.data);
    if (detail) {
      return detail;
    }
    if (apiErr.message && apiErr.message.trim()) {
      return apiErr.message.trim();
    }
  }

  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }

  return fallbackMessage;
}

// ============================================================================
// Task & Calendar Synchronization Feedback (Stage 4.4C-B)
// ============================================================================

const VALID_ENGINE_SYNC_STATES = new Set<TaskSyncState>([
  'idle',
  'syncing',
  'synced',
  'offline',
  'error',
]);

function normalizeEngineSyncState(value?: TaskSyncState): TaskSyncState {
  return value && VALID_ENGINE_SYNC_STATES.has(value) ? value : 'idle';
}

export interface SyncableItemSummary {
  id?: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  syncError?: string;
}

export interface DeriveDomainSyncInput {
  domain: CopilotSyncDomain;
  items: ReadonlyArray<SyncableItemSummary>;
  tombstones?: ReadonlyArray<{ clientId?: string; deletedAt?: string }>;
  engineStatus?: TaskSyncState;
  isSyncing?: boolean;
  isAuthenticated?: boolean;
  isHydrated?: boolean;
  isAiContextPermitted?: boolean;
}

export interface DeriveCopilotSyncInput {
  tasks: ReadonlyArray<SyncableItemSummary>;
  taskTombstones?: ReadonlyArray<TaskTombstone>;
  taskSyncStatus?: TaskSyncState;
  isTaskSyncing?: boolean;
  events: ReadonlyArray<SyncableItemSummary>;
  eventTombstones?: ReadonlyArray<EventTombstone>;
  eventSyncStatus?: TaskSyncState;
  isEventSyncing?: boolean;
  isAuthenticated?: boolean;
  isHydrated?: boolean;
  aiPermissions?: Partial<AIPermissions>;
}

function formatPendingSummaryMessage(
  domain: CopilotSyncDomain,
  label: 'Tasks' | 'Calendar',
  pendingItemCount: number,
  pendingDeleteCount: number,
  engineStatus: TaskSyncState,
  isSyncing: boolean
): string {
  const itemNoun = domain === 'tasks' ? 'task' : 'calendar';
  const deletedNoun = domain === 'tasks' ? 'task' : 'calendar event';

  if (pendingItemCount > 0 && pendingDeleteCount > 0) {
    return `${pendingItemCount} ${itemNoun} change${pendingItemCount === 1 ? '' : 's'} and ${pendingDeleteCount} deletion${pendingDeleteCount === 1 ? '' : 's'} are awaiting synchronization, so server-side AI context may be outdated.`;
  }
  if (pendingDeleteCount > 0) {
    return `${pendingDeleteCount} deleted ${deletedNoun}${pendingDeleteCount === 1 ? ' has' : 's have'} not yet synced to the server, so server-side AI context may still include stale items.`;
  }
  if (pendingItemCount > 0) {
    return `${pendingItemCount} local ${itemNoun} change${pendingItemCount === 1 ? ' is' : 's are'} awaiting synchronization and may not appear in server-side AI responses yet.`;
  }
  if (engineStatus === 'offline') {
    return `${label} synchronization is currently offline, so server-side AI context may be outdated.`;
  }
  if (isSyncing) {
    return `${label} synchronization is currently in progress; server-side AI context may still be updating.`;
  }
  return `Local ${itemNoun} data is awaiting synchronization, so server-side AI context may be outdated.`;
}

function formatFailedSummaryMessage(
  domain: CopilotSyncDomain,
  label: 'Tasks' | 'Calendar',
  failedItemCount: number,
  pendingTotalCount: number
): string {
  const domainLower = domain === 'tasks' ? 'task' : 'calendar';
  if (failedItemCount > 0 && pendingTotalCount > 0) {
    return `${label} synchronization failed for ${failedItemCount} item${failedItemCount === 1 ? '' : 's'} and ${pendingTotalCount} local change${pendingTotalCount === 1 ? ' awaits' : 's await'} upload. Server-side Copilot answers about your ${domainLower} data may be outdated.`;
  }
  if (failedItemCount > 0) {
    return `${label} synchronization failed for ${failedItemCount} local ${domainLower} item${failedItemCount === 1 ? '' : 's'}. Server-side Copilot answers about your ${domainLower} data may be outdated or incomplete.`;
  }
  return `${label} synchronization failed. Server-side Copilot answers about your ${domainLower} data may be outdated until synchronization succeeds.`;
}

/**
 * Derives synchronization status for a single domain (tasks or calendar) directly
 * from authoritative local items, deletion tombstones, and engine state.
 */
export function deriveDomainSyncFeedback(
  input: DeriveDomainSyncInput
): DomainSyncFeedback {
  const domain = input.domain;
  const label: 'Tasks' | 'Calendar' = domain === 'tasks' ? 'Tasks' : 'Calendar';
  const engineStatus = normalizeEngineSyncState(input.engineStatus);
  const isSyncing = Boolean(input.isSyncing) || engineStatus === 'syncing';
  const isAiContextPermitted =
    input.isAiContextPermitted !== undefined ? Boolean(input.isAiContextPermitted) : true;

  if (
    input.isHydrated === false ||
    input.isAuthenticated === false ||
    !Array.isArray(input.items)
  ) {
    return {
      domain,
      label,
      status: 'unknown',
      engineStatus,
      isSyncing: false,
      pendingItemCount: 0,
      pendingDeleteCount: 0,
      pendingTotalCount: 0,
      failedItemCount: 0,
      syncedItemCount: 0,
      totalItemCount: 0,
      hasUnsyncedChanges: false,
      hasSyncFailure: false,
      isServerDataStale: false,
      isAiContextPermitted,
      statusLabel: `${label} sync unknown`,
      summaryMessage: `${label} synchronization status is currently unknown until your signed-in workspace is loaded.`,
    };
  }

  let failedItemCount = 0;
  let explicitPendingCount = 0;
  let unverifiedLocalCount = 0;
  let syncedItemCount = 0;

  for (const item of input.items) {
    if (!item || typeof item !== 'object') continue;
    if (item.syncStatus === 'error') {
      failedItemCount += 1;
    } else if (item.syncStatus === 'pending') {
      explicitPendingCount += 1;
    } else if (item.syncStatus === 'synced' || typeof item.backendId === 'number') {
      syncedItemCount += 1;
    } else {
      unverifiedLocalCount += 1;
    }
  }

  const pendingDeleteCount = Array.isArray(input.tombstones)
    ? input.tombstones.filter(
        (t) => Boolean(t && typeof t.clientId === 'string' && t.clientId.trim().length > 0)
      ).length
    : 0;

  const totalItemCount = input.items.length;
  const hasVerifiedSyncBaseline =
    syncedItemCount > 0 ||
    isSyncing ||
    engineStatus === 'synced' ||
    engineStatus === 'offline' ||
    engineStatus === 'error';

  const pendingItemCount =
    explicitPendingCount + (hasVerifiedSyncBaseline ? unverifiedLocalCount : 0);
  const pendingTotalCount = pendingItemCount + pendingDeleteCount;

  if (failedItemCount > 0 || engineStatus === 'error') {
    return {
      domain,
      label,
      status: 'failed',
      engineStatus,
      isSyncing,
      pendingItemCount,
      pendingDeleteCount,
      pendingTotalCount,
      failedItemCount,
      syncedItemCount,
      totalItemCount,
      hasUnsyncedChanges: failedItemCount > 0 || pendingTotalCount > 0,
      hasSyncFailure: true,
      isServerDataStale: true,
      isAiContextPermitted,
      statusLabel: `${label} sync failed`,
      summaryMessage: formatFailedSummaryMessage(
        domain,
        label,
        failedItemCount,
        pendingTotalCount
      ),
    };
  }

  if (isSyncing || pendingTotalCount > 0 || engineStatus === 'offline') {
    return {
      domain,
      label,
      status: 'pending',
      engineStatus,
      isSyncing,
      pendingItemCount,
      pendingDeleteCount,
      pendingTotalCount,
      failedItemCount: 0,
      syncedItemCount,
      totalItemCount,
      hasUnsyncedChanges: pendingTotalCount > 0,
      hasSyncFailure: false,
      isServerDataStale: true,
      isAiContextPermitted,
      statusLabel: `${label} pending sync`,
      summaryMessage: formatPendingSummaryMessage(
        domain,
        label,
        pendingItemCount,
        pendingDeleteCount,
        engineStatus,
        isSyncing
      ),
    };
  }

  if (engineStatus === 'idle' && (syncedItemCount === 0 || unverifiedLocalCount > 0)) {
    return {
      domain,
      label,
      status: 'unknown',
      engineStatus,
      isSyncing: false,
      pendingItemCount: 0,
      pendingDeleteCount: 0,
      pendingTotalCount: 0,
      failedItemCount: 0,
      syncedItemCount,
      totalItemCount,
      hasUnsyncedChanges: false,
      hasSyncFailure: false,
      isServerDataStale: false,
      isAiContextPermitted,
      statusLabel: `${label} sync unknown`,
      summaryMessage: `${label} synchronization status has not been confirmed with the server yet.`,
    };
  }

  return {
    domain,
    label,
    status: 'synced',
    engineStatus,
    isSyncing: false,
    pendingItemCount: 0,
    pendingDeleteCount: 0,
    pendingTotalCount: 0,
    failedItemCount: 0,
    syncedItemCount,
    totalItemCount,
    hasUnsyncedChanges: false,
    hasSyncFailure: false,
    isServerDataStale: false,
    isAiContextPermitted,
    statusLabel: `${label} synchronized`,
    summaryMessage: `${label} data is synchronized with the server.`,
  };
}

/**
 * Derives independent Task & Calendar Copilot synchronization feedback from
 * existing context state without duplicating persistence or triggering sync.
 */
export function deriveCopilotSyncFeedback(
  input: DeriveCopilotSyncInput
): CopilotSyncFeedback {
  const tasks = deriveDomainSyncFeedback({
    domain: 'tasks',
    items: input.tasks,
    tombstones: input.taskTombstones,
    engineStatus: input.taskSyncStatus,
    isSyncing: input.isTaskSyncing,
    isAuthenticated: input.isAuthenticated,
    isHydrated: input.isHydrated,
    isAiContextPermitted: input.aiPermissions
      ? Boolean(input.aiPermissions.allow_tasks_context)
      : true,
  });

  const calendar = deriveDomainSyncFeedback({
    domain: 'calendar',
    items: input.events,
    tombstones: input.eventTombstones,
    engineStatus: input.eventSyncStatus,
    isSyncing: input.isEventSyncing,
    isAuthenticated: input.isAuthenticated,
    isHydrated: input.isHydrated,
    isAiContextPermitted: input.aiPermissions
      ? Boolean(input.aiPermissions.allow_calendar_context)
      : true,
  });

  const domains: readonly DomainSyncFeedback[] = [tasks, calendar];
  const failedDomains = domains
    .filter((d) => d.status === 'failed')
    .map((d) => d.domain);
  const pendingDomains = domains
    .filter((d) => d.status === 'pending')
    .map((d) => d.domain);
  const affectedDomains = domains
    .filter((d) => d.status === 'failed' || d.status === 'pending')
    .map((d) => d.domain);

  const hasSyncFailure = failedDomains.length > 0;
  const hasUnsyncedChanges = tasks.hasUnsyncedChanges || calendar.hasUnsyncedChanges;
  const isServerContextStale = tasks.isServerDataStale || calendar.isServerDataStale;

  let status: DomainSyncState;
  if (hasSyncFailure) {
    status = 'failed';
  } else if (pendingDomains.length > 0) {
    status = 'pending';
  } else if (tasks.status === 'unknown' || calendar.status === 'unknown') {
    status = 'unknown';
  } else {
    status = 'synced';
  }

  let bannerTone: CopilotSyncFeedback['bannerTone'] = 'info';
  let bannerTitle: string | null = null;
  let bannerMessage: string | null = null;
  let badgeLabel = 'Tasks & Calendar synchronized';

  if (tasks.status === 'failed' && calendar.status === 'failed') {
    bannerTone = 'error';
    bannerTitle = 'Tasks & Calendar sync failed';
    bannerMessage =
      'Tasks and Calendar synchronization failed. Server-side Copilot answers may be outdated or missing recent local changes.';
    badgeLabel = 'Tasks & Calendar sync failed';
  } else if (tasks.status === 'failed' && calendar.status === 'pending') {
    bannerTone = 'error';
    bannerTitle = 'Tasks sync failed · Calendar pending';
    bannerMessage =
      'Task synchronization failed and Calendar has local changes awaiting sync. Server-side Copilot answers may be outdated.';
    badgeLabel = 'Tasks failed · Calendar pending';
  } else if (calendar.status === 'failed' && tasks.status === 'pending') {
    bannerTone = 'error';
    bannerTitle = 'Calendar sync failed · Tasks pending';
    bannerMessage =
      'Calendar synchronization failed and Tasks have local changes awaiting sync. Server-side Copilot answers may be outdated.';
    badgeLabel = 'Calendar failed · Tasks pending';
  } else if (tasks.status === 'failed') {
    bannerTone = 'error';
    bannerTitle = 'Task sync failed';
    bannerMessage = tasks.summaryMessage;
    badgeLabel = 'Task sync failed';
  } else if (calendar.status === 'failed') {
    bannerTone = 'error';
    bannerTitle = 'Calendar sync failed';
    bannerMessage = calendar.summaryMessage;
    badgeLabel = 'Calendar sync failed';
  } else if (tasks.status === 'pending' && calendar.status === 'pending') {
    bannerTone = 'warning';
    bannerTitle = 'Tasks & Calendar sync pending';
    bannerMessage =
      'Local task and calendar changes are awaiting synchronization, so server-side Copilot context may be outdated.';
    badgeLabel = 'Tasks & Calendar pending sync';
  } else if (tasks.status === 'pending') {
    bannerTone = 'warning';
    bannerTitle = 'Task sync pending';
    bannerMessage = tasks.summaryMessage;
    badgeLabel = 'Task sync pending';
  } else if (calendar.status === 'pending') {
    bannerTone = 'warning';
    bannerTitle = 'Calendar sync pending';
    bannerMessage = calendar.summaryMessage;
    badgeLabel = 'Calendar sync pending';
  } else if (status === 'unknown') {
    bannerTone = 'neutral';
    badgeLabel = 'Sync status unconfirmed';
  }

  return {
    status,
    tasks,
    calendar,
    affectedDomains,
    pendingDomains,
    failedDomains,
    hasUnsyncedChanges,
    hasSyncFailure,
    isServerContextStale,
    shouldShowBanner: status === 'failed' || status === 'pending',
    bannerTone,
    bannerTitle,
    bannerMessage,
    badgeLabel,
  };
}

/**
 * Returns beginner-friendly, feature-accurate help guidance grounded strictly
 * in real LifeOS functionality. Never invents unsupported features or bypasses
 * permissions or confirmation requirements.
 */
export function getCopilotLearningAnswer(rawQuery: string): string | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;

  if (
    (q.includes('create') || q.includes('add') || q.includes('make') || q.includes('new')) &&
    (q.includes('task') || q.includes('todo') || q.includes('routine') || q.includes('alarm'))
  ) {
    return [
      'How to create a task in LifeOS:',
      '1. Open the Tasks tab (or tap **+ New Task** in Quick Actions on Home).',
      '2. Tap **+** (bottom-left on mobile) or **New task** (top bar on desktop).',
      '3. Enter a **Title**, pick **Priority** (Low, Medium, High, or Urgent), and choose a **Ritual** (Morning, Afternoon, or Evening).',
      '4. Set a **Time** and optionally toggle **Remind me (Alarm)** for an in-app chime while LifeOS is open.',
      '5. Tap **Create task** to save. Tap its circle anytime to complete it (with an Undo toast).',
    ].join('\n');
  }

  if (
    (q.includes('schedule') || q.includes('create') || q.includes('add') || q.includes('book')) &&
    (q.includes('event') || q.includes('meeting') || q.includes('calendar'))
  ) {
    return [
      'How to schedule an event in LifeOS:',
      '1. Open the **Calendar** tab (or tap **+ New Event** on Home).',
      '2. Switch between **Day**, **Week**, and **Month** views at the top.',
      '3. Tap **+** in the Calendar header bar to open the New Event sheet.',
      '4. Enter a **Title**, pick a **Category**, and choose a **Time slot** (LifeOS warns you if it overlaps an existing event).',
      '5. Tap **Save** — it appears immediately in your Day Schedule.',
    ].join('\n');
  }

  if (
    q.includes('track expense') ||
    q.includes('log expense') ||
    q.includes('record expense') ||
    (q.includes('expense') && (q.includes('how') || q.includes('where'))) ||
    (q.includes('budget') && q.includes('how do i')) ||
    (q.includes('bill') && q.includes('how do i'))
  ) {
    return [
      'How to track expenses, budgets, and bills in LifeOS:',
      '1. Open the **Finance** tab (or tap **+ Log Expense** on Home).',
      '2. Tap **+** in the Finance top bar and choose **Expense** (debit) or **Income** (credit).',
      '3. Enter the merchant/title, amount, and category, then tap **Add transaction**.',
      '4. Tap **Edit budget** on the Overview card to adjust your monthly spending cap, and inspect **Weekly Pace** bars to track spending by week.',
      '5. Open **Bills** to mark upcoming bills paid (with Undo), or **Subscriptions** to track recurring totals. You can change your currency in **Profile**.',
    ].join('\n');
  }

  if (
    q.includes('organise my day') ||
    q.includes('organize my day') ||
    q.includes('plan my day') && q.includes('how')
  ) {
    return [
      'How to organise your day in LifeOS:',
      '1. Start on **Home**: check **Today’s Focus** (remaining tasks), **Morning Briefing**, and your **Priority Tasks**.',
      '2. Pick your top 2–3 tasks in **Tasks** and set them to **High** or **Urgent** priority with optional alarm times.',
      '3. Block dedicated focus time in **Calendar** so meetings do not crowd out deep work.',
      '4. Check **Finance → Bills** quickly for anything due today, then return to Home to work through Priority Tasks.',
      'Tip: You can also ask Copilot to draft tasks or events — every write action still requires your explicit confirmation.',
    ].join('\n');
  }

  if (
    q.includes('dashboard') &&
    (q.includes('mean') || q.includes('explain') || q.includes('what does') || q.includes('how'))
  ) {
    return [
      'What your Home Dashboard shows:',
      '- **Header bar**: greeting, live completion count, **Search**, and the **Notifications** bell.',
      '- **Quick Actions**: 1-tap shortcuts to **New Task**, **New Event**, and **Log Expense**.',
      '- **Today’s Focus card**: remaining task count, milestone progress bar, today’s meeting count, and spent amount.',
      '- **Morning Briefing**: quick summary of open tasks and events with a shortcut to ask Copilot.',
      '- **Priority Tasks**: high-focus items you can complete directly from Home (with Undo).',
      '- **Up Next / Spending switcher**: toggle between your next calendar event and a budget/bill snapshot.',
    ].join('\n');
  }

  if (
    (q.includes('permission') || q.includes('privacy') || q.includes('confirm')) &&
    (q.includes('copilot') || q.includes('ai') || q.includes('how'))
  ) {
    return [
      'How Copilot permissions and confirmations work:',
      '1. Open **Profile → AI Data & Privacy** to control which domains Copilot may read or draft (**Finance context is OFF by default**).',
      '2. Copilot never silently changes your records: task and calendar writes always pause at **Pending Approval** until you explicitly tap **Confirm**.',
      '3. Copilot cannot execute payments or bypass validation and permission settings.',
    ].join('\n');
  }

  return null;
}

/**
 * Classifies natural-language user queries into deterministic LifeOS assistant intents.
 * Distinguishes read-only informational intents from state-mutating action proposals.
 */
export function recognizeAssistantIntent(rawQuery: string): AssistantIntent {
  const q = rawQuery.trim().toLowerCase();

  // Beginner product-help / how-to questions (grounded in real LifeOS features)
  if (
    (q.includes('how do i') ||
      q.includes('how to ') ||
      q.includes('where do i') ||
      q.includes('what does this dashboard') ||
      (q.includes('dashboard') && q.includes('mean'))) &&
    getCopilotLearningAnswer(rawQuery) !== null
  ) {
    return 'lifeos_help';
  }

  // State-mutating action proposal intents (require explicit user confirmation)
  if (
    (q.includes('pay') || q.includes('settle') || q.includes('pre-authorize') || q.includes('mark')) &&
    (q.includes('bill') || q.includes('nordic') || q.includes('energy') || q.includes('figma') || q.includes('equinox'))
  ) {
    return 'propose_pay_bill';
  }

  if (
    (q.includes('complete') || q.includes('finish') || q.includes('check off') || q.includes('mark')) &&
    (q.includes('task') || q.includes('roadmap') || q.includes('dental') || q.includes('accountant'))
  ) {
    return 'propose_complete_task';
  }

  if (
    q.includes('reschedule') ||
    q.includes('move meeting') ||
    q.includes('move my') ||
    q.includes('shift schedule') ||
    q.includes('conflict')
  ) {
    return 'propose_reschedule_event';
  }

  if (
    q.startsWith('remind me') ||
    q.startsWith('add task') ||
    q.startsWith('create task') ||
    q.includes('remind me to')
  ) {
    return 'propose_create_reminder';
  }

  // Informational / analytical intents
  if (q.includes('lunch') || q.includes('break')) {
    return 'plan_lunch_break';
  }

  if (q.includes('subscription') || q.includes('spotify') || q.includes('netflix')) {
    return 'review_subscriptions';
  }

  if (q.includes('deep work') || q.includes('focus hour') || q.includes('optimize')) {
    return 'optimize_deep_work';
  }

  if (q.includes('organise my week') || q.includes('organize my week') || q.includes('plan my week')) {
    return 'organize_week';
  }

  if (q.includes('progress') || q.includes('momentum') || q.includes('how am i doing')) {
    return 'explain_progress';
  }

  if (q.includes('task') || q.includes('priorit') || q.includes('todo') || q.includes('pending')) {
    return 'summarize_priorities';
  }

  if (
    q.includes('calendar') ||
    q.includes('schedule') ||
    q.includes('meeting') ||
    q.includes('appointment') ||
    q.includes('commitments')
  ) {
    return 'upcoming_commitments';
  }

  if (q.includes('bill') || q.includes('due')) {
    return 'upcoming_bills';
  }

  if (
    q.includes('spend') ||
    q.includes('budget') ||
    q.includes('finance') ||
    q.includes('money') ||
    q.includes('saving')
  ) {
    return 'spending_and_budget';
  }

  return 'general_assistance';
}

const INTENT_SYNC_SCOPE: Readonly<
  Partial<Record<AssistantIntent, 'tasks' | 'calendar' | 'both'>>
> = Object.freeze({
  organize_week: 'both',
  summarize_priorities: 'tasks',
  explain_progress: 'tasks',
  upcoming_commitments: 'calendar',
  plan_lunch_break: 'calendar',
  optimize_deep_work: 'calendar',
  propose_complete_task: 'tasks',
  propose_reschedule_event: 'calendar',
  propose_create_reminder: 'tasks',
  general_assistance: 'both',
});

function applySyncAwarenessToAssistantMessage(
  message: ChatMessage,
  intent: AssistantIntent,
  snapshot: AssistantContextSnapshot
): ChatMessage {
  const scope = INTENT_SYNC_SCOPE[intent];
  if (!scope) {
    return message;
  }

  const syncFeedback = deriveCopilotSyncFeedback({
    tasks: snapshot.tasks,
    taskTombstones: snapshot.taskTombstones,
    taskSyncStatus: snapshot.taskSyncStatus,
    isTaskSyncing: snapshot.isTaskSyncing,
    events: snapshot.events,
    eventTombstones: snapshot.eventTombstones,
    eventSyncStatus: snapshot.eventSyncStatus,
    isEventSyncing: snapshot.isEventSyncing,
    isAuthenticated: snapshot.isAuthenticated,
    isHydrated: snapshot.isHydrated,
    aiPermissions: snapshot.aiPermissions,
  });

  const hasExplicitTasksSignal =
    snapshot.taskSyncStatus !== undefined ||
    snapshot.isTaskSyncing !== undefined ||
    snapshot.taskTombstones !== undefined ||
    snapshot.isAuthenticated !== undefined ||
    snapshot.isHydrated !== undefined;
  const hasExplicitCalendarSignal =
    snapshot.eventSyncStatus !== undefined ||
    snapshot.isEventSyncing !== undefined ||
    snapshot.eventTombstones !== undefined ||
    snapshot.isAuthenticated !== undefined ||
    snapshot.isHydrated !== undefined;

  if (scope === 'tasks' || scope === 'calendar') {
    const domainFeedback = scope === 'tasks' ? syncFeedback.tasks : syncFeedback.calendar;
    const hasExplicitSignal =
      scope === 'tasks' ? hasExplicitTasksSignal : hasExplicitCalendarSignal;

    if (domainFeedback.status === 'pending' || domainFeedback.status === 'failed') {
      return {
        ...message,
        text: `${message.text}\n\nSync notice: ${domainFeedback.summaryMessage}`,
        syncedBadgeText: domainFeedback.statusLabel,
      };
    }

    if (hasExplicitSignal && domainFeedback.status === 'unknown') {
      return {
        ...message,
        text: `${message.text}\n\nSync notice: ${domainFeedback.summaryMessage}`,
        syncedBadgeText: domainFeedback.statusLabel,
      };
    }

    return message;
  }

  if (syncFeedback.isServerContextStale && syncFeedback.bannerMessage) {
    return {
      ...message,
      text: `${message.text}\n\nSync notice: ${syncFeedback.bannerMessage}`,
      syncedBadgeText: syncFeedback.badgeLabel,
    };
  }

  if (
    (hasExplicitTasksSignal || hasExplicitCalendarSignal) &&
    syncFeedback.status === 'unknown'
  ) {
    return {
      ...message,
      text: `${message.text}\n\nSync notice: Task and calendar synchronization status could not be confirmed with the server.`,
      syncedBadgeText: syncFeedback.badgeLabel,
    };
  }

  return message;
}

/**
 * Generates a structured assistant response message using live LifeOSContext data.
 * Never mutates application state directly; any requested state modification is attached
 * as a confirmation-gated BentoAction proposal.
 */
export function generateAssistantResponse(
  rawQuery: string,
  snapshot: AssistantContextSnapshot,
  timestamp: string
): ChatMessage {
  const intent = recognizeAssistantIntent(rawQuery);
  const baseMessage = buildBaseAssistantResponse(intent, rawQuery, snapshot, timestamp);
  return applySyncAwarenessToAssistantMessage(baseMessage, intent, snapshot);
}

function buildBaseAssistantResponse(
  intent: AssistantIntent,
  rawQuery: string,
  snapshot: AssistantContextSnapshot,
  timestamp: string
): ChatMessage {
  const unpaidBills = snapshot.bills.filter((b) => !b.isPaid);
  const primaryUnpaidBill =
    unpaidBills.find((b) => b.isDueTomorrow) || unpaidBills[0];
  const pendingPriorityTasks = snapshot.priorityTasks.filter((t) => !t.completed);
  const nextPendingTask =
    pendingPriorityTasks[0] || snapshot.tasks.find((t) => !t.completed);
  const todayEvents = snapshot.events.filter((e) => e.date === '2024-10-24');
  const remainingBudget = Math.max(0, snapshot.budgetLimit - snapshot.currentSpending);
  const budgetPct =
    snapshot.budgetLimit > 0
      ? Math.round((snapshot.currentSpending / snapshot.budgetLimit) * 100)
      : 0;

  switch (intent) {
    case 'organize_week': {
      const proposal: BentoAction = {
        id: `ba-${Date.now()}`,
        type: 'schedule_adjust',
        headerOverline: 'SMART ALIGNMENT',
        headerRightLabel: 'Thu, Oct 24',
        title: 'Optimal Deep Focus',
        description: '3.5h window between Design Sprint and Tennis',
        bullets: [
          {
            title: 'Optimal Deep Focus',
            subtitle: '3.5h window between Design Sprint and Tennis',
            dotTone: 'primary',
          },
          {
            title: 'Reallocated Routine',
            subtitle: primaryUnpaidBill
              ? `Shift ${primaryUnpaidBill.merchant} bill review to 2:15 PM`
              : 'Keep 2:15 PM open for mindful recovery',
            dotTone: 'secondary',
          },
        ],
        primaryActionLabel: 'Apply schedule adjustments',
        secondaryActionLabel: 'Customize',
        appliedLabel: 'Applied to Calendar',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${snapshot.activeTasksCount} tasks, ${snapshot.meetingsCount} appointments, and ${unpaidBills.length === 1 ? 'one upcoming utility payment' : `${unpaidBills.length} upcoming bills`}. Let's gently organize them around your open focus slots.`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'summarize_priorities': {
      const topTitles = pendingPriorityTasks
        .slice(0, 3)
        .map((t) => `• ${t.title} (${t.timeSlot || t.dueLabel || 'Today'})`)
        .join('\n');

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text:
          pendingPriorityTasks.length > 0
            ? `You have ${pendingPriorityTasks.length} priority ${pendingPriorityTasks.length === 1 ? 'task' : 'tasks'} remaining today (${snapshot.activeTasksCount} active across all buckets):\n${topTitles}`
            : `All high-priority tasks for today are complete! You have ${snapshot.activeTasksCount} upcoming routine or secondary tasks remaining.`,
        syncedBadgeText: `${snapshot.completedTasksCount} of ${snapshot.totalTasksCount} Daily Goals Completed`,
        timestamp,
      };
    }

    case 'explain_progress': {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Your daily momentum is at ${snapshot.momentumPercentage}% (${snapshot.completedTasksCount} of ${snapshot.totalTasksCount} daily milestones finished). ${nextPendingTask ? `Your next focus milestone is "${nextPendingTask.title}" scheduled for ${nextPendingTask.timeSlot || 'this afternoon'}.` : 'Every milestone for today is complete.'}`,
        syncedBadgeText: `Momentum: ${snapshot.momentumPercentage}% Complete`,
        timestamp,
      };
    }

    case 'upcoming_commitments': {
      const eventSummary = todayEvents
        .map(
          (e) =>
            `• ${e.startTime} – ${e.endTime}: ${e.calendarTitle || e.title}`
        )
        .join('\n');

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${todayEvents.length} scheduled blocks on Thursday, Oct 24 (${snapshot.meetingsCount} team meetings and 3.5 hrs of free space):\n${eventSummary}`,
        syncedBadgeText: 'Oct 24 Schedule Verified',
        timestamp,
      };
    }

    case 'plan_lunch_break': {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Your Design Sprint Review wraps up at 12:30 PM and your Deep Focus block begins at 3:00 PM. I've protected 01:15 PM – 02:00 PM for your Free Time & Lunch Block, including a 20-minute outdoor walk.`,
        syncedBadgeText: '01:15 PM Decompression Window Protected',
        timestamp,
      };
    }

    case 'optimize_deep_work': {
      const proposal: BentoAction = {
        id: `ba-dw-${Date.now()}`,
        type: 'schedule_adjust',
        headerOverline: 'FOCUS PROTECTION',
        headerRightLabel: '03:00 PM – 04:30 PM',
        title: 'Safeguard Q4 Financial Deep Work',
        description:
          'Keep Do Not Disturb active from 3:00 PM to 4:30 PM and align evening cardio to 7:45 PM (post-tennis).',
        bullets: [
          {
            title: '90-Min Uninterrupted Block',
            subtitle: 'Deep Focus: Financial Planning & Budget Q4',
            dotTone: 'primary',
          },
          {
            title: 'Evening Buffer',
            subtitle: 'Schedule Zone 2 cardio at 7:45 PM (after Tennis)',
            dotTone: 'secondary',
          },
        ],
        primaryActionLabel: 'Apply focus protection',
        secondaryActionLabel: 'Dismiss',
        appliedLabel: 'Focus Schedule Applied',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Your peak cognitive window today is between 2:30 PM and 5:00 PM. Would you like me to lock in your 90-minute Deep Focus block and shift evening routines to 7:45 PM?`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'spending_and_budget': {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `In October 2024, your spending is ${formatCurrency(snapshot.currentSpending)} of your ${formatCurrency(snapshot.budgetLimit)} monthly target (${budgetPct}% used), leaving ${formatCurrency(remainingBudget)} remaining. With ${formatCurrency(snapshot.monthlyIncome)} in income, your net savings stand at +${formatCurrency(snapshot.netSavings)}.`,
        syncedBadgeText: `${formatCurrency(remainingBudget)} Remaining in October Budget`,
        timestamp,
      };
    }

    case 'review_subscriptions': {
      const subSummary = calculateSubscriptionsSummary(snapshot.subscriptions);
      const subList = snapshot.subscriptions
        .filter((s) => s.isActive !== false)
        .map((s) => `${s.name} (${s.priceLabel})`)
        .join(', ');
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${subSummary.activeCount} active subscriptions totaling ${subSummary.formattedMonthlyCost}/mo.${subList ? ` Key recurring services include ${subList}.` : ''}`,
        syncedBadgeText: 'Active Subscriptions Audited',
        timestamp,
      };
    }

    case 'upcoming_bills': {
      if (unpaidBills.length === 0) {
        return {
          id: `msg-${Date.now()}`,
          sender: 'assistant',
          text: `All scheduled bills for the next 7 days have been settled! You have zero unpaid utility or subscription commitments remaining.`,
          syncedBadgeText: 'All Upcoming Bills Settled',
          timestamp,
        };
      }
      const billLines = unpaidBills
        .map((b) => `• ${b.merchant}: ${formatCurrency(b.amount)} (${b.dueDate})`)
        .join('\n');
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${unpaidBills.length} upcoming ${unpaidBills.length === 1 ? 'bill' : 'bills'} in the next 7 days:\n${billLines}`,
        timestamp,
      };
    }

    case 'propose_pay_bill': {
      if (!primaryUnpaidBill) {
        return {
          id: `msg-${Date.now()}`,
          sender: 'assistant',
          text: `All of your upcoming bills are already marked as paid in your October ledger.`,
          timestamp,
        };
      }
      const proposal: BentoAction = {
        id: `ba-bill-${Date.now()}`,
        type: 'bill_preauthorize',
        headerOverline: 'PAYMENT CONFIRMATION REQUIRED',
        headerRightLabel: formatCurrency(primaryUnpaidBill.amount),
        title: `Settle ${primaryUnpaidBill.merchant}`,
        description: `${primaryUnpaidBill.dueDate} • Records a single ${formatCurrency(primaryUnpaidBill.amount)} debit in October spending.`,
        bullets: [
          {
            title: primaryUnpaidBill.merchant,
            subtitle: `${formatCurrency(primaryUnpaidBill.amount)} • ${primaryUnpaidBill.dueDate}`,
            dotTone: 'primary',
          },
          {
            title: 'Budget Impact',
            subtitle: `Remaining budget becomes ${formatCurrency(Math.max(0, remainingBudget - primaryUnpaidBill.amount))}`,
            dotTone: 'secondary',
          },
        ],
        targetEntityId: primaryUnpaidBill.id,
        primaryActionLabel: `Confirm Payment (${formatCurrency(primaryUnpaidBill.amount)})`,
        secondaryActionLabel: 'Cancel',
        appliedLabel: `Paid ${formatCurrency(primaryUnpaidBill.amount)}`,
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Please confirm before I mark ${primaryUnpaidBill.merchant} (${formatCurrency(primaryUnpaidBill.amount)}) as paid and record the transaction in your October ledger:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'propose_complete_task': {
      if (!nextPendingTask) {
        return {
          id: `msg-${Date.now()}`,
          sender: 'assistant',
          text: `All of your tasks are already completed!`,
          timestamp,
        };
      }
      const proposal: BentoAction = {
        id: `ba-task-${Date.now()}`,
        type: 'complete_task',
        headerOverline: 'TASK COMPLETION CONFIRMATION',
        headerRightLabel: nextPendingTask.timeSlot || 'Today',
        title: nextPendingTask.title,
        description: `Marking this task complete will increase your daily momentum from ${snapshot.momentumPercentage}% to ${Math.min(100, Math.round(((snapshot.completedTasksCount + 1) / snapshot.totalTasksCount) * 100))}%.`,
        bullets: [
          {
            title: nextPendingTask.title,
            subtitle: `${nextPendingTask.projectTag || nextPendingTask.domain} • ${nextPendingTask.priority.toUpperCase()} priority`,
            dotTone: 'primary',
          },
        ],
        targetEntityId: nextPendingTask.id,
        primaryActionLabel: 'Confirm & Complete Task',
        secondaryActionLabel: 'Cancel',
        appliedLabel: 'Task Completed',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Would you like me to mark "${nextPendingTask.title}" as completed? Please confirm below:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'propose_reschedule_event': {
      const proposal: BentoAction = {
        id: `ba-resched-${Date.now()}`,
        type: 'schedule_adjust',
        headerOverline: 'SCHEDULE ADJUSTMENT PROPOSAL',
        headerRightLabel: 'Thu, Oct 24',
        title: 'Resolve Evening Overlap',
        description: 'Align 45-min Zone 2 cardio run for 7:45 PM after Tennis with Marcus.',
        bullets: [
          {
            title: '45-min Zone 2 cardio run',
            subtitle: 'Shift from 5:30 PM to 7:45 PM post-tennis slot',
            dotTone: 'primary',
          },
          {
            title: 'Deep Focus Protected',
            subtitle: '03:00 PM – 04:30 PM remains uninterrupted',
            dotTone: 'secondary',
          },
        ],
        primaryActionLabel: 'Confirm Reschedule',
        secondaryActionLabel: 'Cancel',
        appliedLabel: 'Schedule Updated',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `I found a timing overlap around your evening routine. Please confirm if you would like to apply this schedule adjustment:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'propose_create_reminder': {
      const cleanedTitle = rawQuery
        .replace(/^(remind me to|remind me|add task|create task)\s*/i, '')
        .trim();
      const reminderTitle =
        cleanedTitle.length > 2
          ? cleanedTitle.charAt(0).toUpperCase() + cleanedTitle.slice(1)
          : 'Call Marcus re: Court booking';

      const proposal: BentoAction = {
        id: `ba-create-${Date.now()}`,
        type: 'create_task',
        headerOverline: 'NEW REMINDER CONFIRMATION',
        headerRightLabel: '6:00 PM Routine',
        title: reminderTitle,
        description: 'Will be added to your Today Evening routine and synced with Tasks.',
        bullets: [
          {
            title: reminderTitle,
            subtitle: 'Personal • Evening Routine (6:00 PM)',
            dotTone: 'primary',
          },
        ],
        payloadTitle: reminderTitle,
        primaryActionLabel: 'Confirm & Add Reminder',
        secondaryActionLabel: 'Cancel',
        appliedLabel: 'Added to Tasks & Routine',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `I've prepared a new reminder for your 6:00 PM routine: "${reminderTitle}". Confirm below to add it to your task list:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'lifeos_help': {
      const helpText =
        getCopilotLearningAnswer(rawQuery) ||
        'Tap the ? Help button on any main screen (or Profile → Learning Centre & Guides) for interactive walkthroughs, practice sandboxes, and FAQs.';
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: helpText,
        syncedBadgeText: 'LifeOS Help Guide',
        timestamp,
      };
    }

    case 'general_assistance':
    default: {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Here is your live LifeOS snapshot for Thursday, Oct 24: ${snapshot.completedTasksCount}/${snapshot.totalTasksCount} daily goals finished (${snapshot.momentumPercentage}% momentum), ${snapshot.meetingsCount} meetings on your calendar, and ${formatCurrency(remainingBudget)} remaining in your October budget. Ask me to summarize priorities, check bills, or propose a schedule adjustment anytime.`,
        syncedBadgeText: 'Live Context Synchronized',
        timestamp,
      };
    }
  }
}

export interface AIConversationSummary {
  id: string;
  title: string;
  message_count: number;
  last_message_preview?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AIMessageRecord {
  id: string;
  conversation_id: string;
  sender: 'user' | 'assistant';
  content: string;
  payload?: {
    pending_action?: AIPendingAction | null;
    task_composer?: AITaskComposerDraftPayload | null;
    recommendation?: AIRecommendationState | null;
    approval_prompt?: AIApprovalPromptState | null;
  } | null;
  created_at: string;
}

export interface AIConversationDetail {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: AIMessageRecord[];
}

export async function listAiConversations(): Promise<AIConversationSummary[]> {
  const rows = await apiClient.get<AIConversationSummary[]>(API_ENDPOINTS.AI_CONVERSATIONS);
  return Array.isArray(rows) ? rows : [];
}

export async function getAiConversation(conversationId: string): Promise<AIConversationDetail> {
  return apiClient.get<AIConversationDetail>(
    `${API_ENDPOINTS.AI_CONVERSATIONS}/${encodeURIComponent(conversationId)}`
  );
}

export async function renameAiConversation(
  conversationId: string,
  title: string
): Promise<AIConversationSummary> {
  return apiClient.patch<AIConversationSummary>(
    `${API_ENDPOINTS.AI_CONVERSATIONS}/${encodeURIComponent(conversationId)}`,
    { title }
  );
}

export async function deleteAiConversation(conversationId: string): Promise<void> {
  await apiClient.delete(
    `${API_ENDPOINTS.AI_CONVERSATIONS}/${encodeURIComponent(conversationId)}`
  );
}

export async function clearAllAiConversations(): Promise<void> {
  await apiClient.delete(API_ENDPOINTS.AI_CONVERSATIONS);
}

export function mapBackendMessageToChatMessage(record: AIMessageRecord): ChatMessage {
  const created = new Date(record.created_at);
  const timestamp = Number.isNaN(created.getTime())
    ? ''
    : created.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const payload = record.payload ?? undefined;
  const parsedPendingAction = payload?.pending_action
    ? parseBackendPendingAction(payload.pending_action)
    : undefined;
  const parsedRecommendation = payload?.recommendation
    ? parseBackendRecommendation(payload.recommendation, record.id)
    : undefined;
  const parsedApproval = payload?.approval_prompt
    ? parseBackendApprovalPrompt(payload.approval_prompt, record.id)
    : undefined;
  const parsedComposer = payload?.task_composer
    ? parseBackendTaskComposer(payload.task_composer, record.id)
    : undefined;

  return {
    id: record.id,
    sender: record.sender === 'user' ? 'user' : 'assistant',
    text: record.content,
    timestamp,
    ...(parsedPendingAction ? { pendingAction: parsedPendingAction } : {}),
    ...(parsedRecommendation ? { recommendation: parsedRecommendation } : {}),
    ...(parsedApproval ? { approvalPrompt: parsedApproval } : {}),
    ...(parsedComposer ? { taskComposer: parsedComposer } : {}),
    isEphemeral: false,
  };
}

