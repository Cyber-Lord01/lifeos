/**
 * LifeOS Core Domain Types
 */

import type { AIApprovalPromptState, AIRecommendationState } from '../utils/aiCards';
import type { AITaskComposerState } from '../utils/aiTaskComposer';

export type LifeDomain = 'work' | 'health' | 'finance' | 'personal' | 'growth';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type RitualTime = 'morning' | 'afternoon' | 'evening' | 'anytime';

export type TaskScheduleBucket = 'today' | 'upcoming' | 'someday';

export type CalendarEventCategory =
  | 'work'
  | 'product'
  | 'finance'
  | 'health'
  | 'deep-work'
  | 'ritual'
  | 'personal';

export interface ChecklistItem {
  id: string;
  title: string;
  completed: boolean;
}

export type TaskSyncStatus = 'synced' | 'pending' | 'error';

export interface TaskTombstone {
  clientId: string;
  deletedAt: string;
}

export type EventTombstone = TaskTombstone;
export type FinanceTombstone = TaskTombstone;

export interface Task {
  id: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  lastSyncedAt?: string;
  syncError?: string;
  title: string;
  description?: string;
  domain: LifeDomain;
  projectTag?: string;
  priority: TaskPriority;
  ritualTime: RitualTime;
  scheduleBucket?: TaskScheduleBucket;
  showOnTodayView?: boolean;
  isDailyGoal?: boolean;
  isRoutine?: boolean;
  completed: boolean;
  completedAt?: string;
  dueDate?: string;
  recurrence?: 'none' | 'daily' | 'weekly' | 'monthly';
  reminderEnabled?: boolean;
  streakCount?: number;
  dueLabel?: string;
  timeSlot?: string;
  checklistTotal?: number;
  checklistCompleted?: number;
  checklist?: ChecklistItem[];
  isPriority?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CalendarEvent {
  id: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  lastSyncedAt?: string;
  syncError?: string;
  title: string;
  calendarTitle?: string;
  description?: string;
  startTime: string; // e.g., '11:30 AM'
  endTime: string;   // e.g., '12:30 PM'
  allDay?: boolean;
  recurrence?: 'none' | 'daily' | 'weekly' | 'monthly';
  displayStartTime?: string; // e.g., '09:00'
  displayEndTime?: string;   // e.g., '10:00 AM'
  durationMinutes?: number;  // e.g., 60, 90
  date: string;      // YYYY-MM-DD
  monthShort?: string; // e.g., 'OCT'
  dayNumber?: string;  // e.g., '24'
  category: CalendarEventCategory;
  tagLabel?: string; // e.g., 'Work', 'Product', 'Finance', 'Health & Motion'
  location?: string;
  roomLabel?: string;
  headerRightLabel?: string;
  footerLeftLabel?: string;
  footerRightLabel?: string;
  hasVideoCall?: boolean;
  videoProvider?: string; // e.g., 'Zoom'
  attendees?: string[];
  attendeeAvatars?: string[];
  extraAttendeesCount?: number;
  isDeepWork?: boolean;
  focusModeOn?: boolean;
  isTennisHabit?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Bill {
  id: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  merchant: string;
  amount: number;
  currency?: string;
  dueDate: string;
  dueBadgeLabel?: string; // e.g., 'Due in 1 day'
  isDueTomorrow?: boolean;
  isAutoPay?: boolean;
  paymentMethodLabel?: string; // e.g., 'Review', 'Direct Debit', 'Visa · 8492'
  category: 'utilities' | 'software' | 'fitness' | 'lifestyle';
  isPaid: boolean;
  paidAt?: string;
  isSubscription?: boolean;
  cycleInterval?: 'monthly' | 'yearly';
  iconName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Transaction {
  id: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  title: string;
  merchant?: string;
  subtitle?: string; // e.g., 'Groceries · Today, 10:15 AM'
  badgeLabel?: string; // e.g., 'Salary'
  amount: number;
  currency: string;
  category: string;
  transactionType: 'debit' | 'credit';
  date: string;
  monthKey?: string; // e.g., '2024-10', '2024-09', '2024-08'
  weekBucket?: 1 | 2 | 3 | 4;
  iconName?: 'cart' | 'salary' | 'coffee' | 'car' | 'bolt' | 'home' | 'sparkles';
  isToday?: boolean;
  isCycleAggregate?: boolean;
  linkedBillId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SubscriptionService {
  id: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  name: string;
  priceLabel: string; // e.g., '$11.99/mo'
  monthlyCost: number;
  currency?: string;
  iconType: 'audio' | 'movie' | 'bot' | 'cloud';
  tone: 'neutral' | 'coral' | 'lavender';
  isActive?: boolean;
  cycleInterval?: 'monthly' | 'yearly';
  billingPeriodCost?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface FinanceBudget {
  id: string;
  backendId?: number;
  syncStatus?: TaskSyncStatus;
  name: string;
  limitAmount: number;
  currency: string;
  period: 'monthly' | 'weekly' | 'yearly';
  monthKey?: string;
  category?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type CompanionInsightFrequency =
  | 'Calm & Balanced'
  | 'Essential Only'
  | 'Proactive & Detailed'
  | 'Paused';

export type LocalAiPrivacyMode =
  | 'On-device processing prioritised'
  | 'Strict ephemeral context';

export interface ConnectedIntegration {
  id: string;
  name: string;
  category: string;
  connected: boolean;
  statusNote: string;
}

export interface UserProfile {
  name: string;
  email: string;
  avatarUrl?: string;
  tier: string;
  isVerified?: boolean;
  rhythmStreakDays: number;
  onTimeIntentPct: number;
  mindScoreLabel: string;
  wakeTime: string;
  windDownTime: string;
  dailyRitualGoal: number;
  focusModeTriggers: boolean;
  activeDomains: LifeDomain[];
  morningBriefingEnabled: boolean;
  morningBriefingTime: string;
  smartBillWarnings: boolean;
  companionInsightFrequency: CompanionInsightFrequency;
  themePreference: 'system' | 'light' | 'dark';
  hapticsEnabled: boolean;
  connectedAccounts: ConnectedIntegration[];
  localAiPrivacyMode: LocalAiPrivacyMode;
  biometricLockEnabled: boolean;
}

export interface BentoBulletItem {
  title: string;
  subtitle: string;
  dotTone: 'primary' | 'secondary';
}

export type BentoActionType =
  | 'schedule_adjust'
  | 'bill_preauthorize'
  | 'complete_task'
  | 'create_task';

export interface BentoAction {
  id: string;
  type: BentoActionType;
  headerOverline?: string; // e.g., 'SMART ALIGNMENT'
  headerRightLabel?: string; // e.g., 'Thu, Oct 26'
  title: string;
  description: string;
  bullets?: BentoBulletItem[];
  primaryActionLabel: string;
  secondaryActionLabel: string;
  appliedLabel?: string;
  targetEntityId?: string;
  payloadTitle?: string;
  applied?: boolean;
  cancelled?: boolean;
}

export type AIActionType =
  | 'create_task'
  | 'update_task'
  | 'complete_task'
  | 'create_calendar_event'
  | 'update_calendar_event'
  | 'delete_calendar_event'
  | 'draft_message'
  | 'create_finance_transaction'
  | 'create_finance_bill'
  | 'create_finance_subscription';

export type AIProposedTaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type AIProposedRitualTime = 'morning' | 'afternoon' | 'evening' | 'anytime';
export type AIProposedScheduleBucket = 'today' | 'upcoming' | 'someday';

export interface AIPendingChecklistItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface AIPendingTaskProposal {
  title: string;
  description?: string | null;
  priority?: AIProposedTaskPriority;
  category?: string | null;
  domain?: LifeDomain | string;
  project_tag?: string | null;
  ritual_time?: AIProposedRitualTime;
  schedule_bucket?: AIProposedScheduleBucket;
  show_on_today_view?: boolean;
  is_daily_goal?: boolean;
  is_routine?: boolean;
  is_priority?: boolean;
  due_date?: string | null;
  time_slot?: string | null;
  checklist?: AIPendingChecklistItem[];
}

export interface AIPendingTaskUpdateProposal {
  task_id: number;
  client_id: string;
  title: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  changed_fields: string[];
}

export interface AIPendingDraftMessageProposal {
  recipient: string;
  channel: 'message' | 'email' | 'slack' | 'sms';
  subject?: string | null;
  body: string;
  delivery_note?: string;
}

export interface ProactiveInsightItem {
  id: string;
  kind: 'observation' | 'recommendation' | 'action_suggestion';
  category: 'tasks' | 'calendar' | 'routines' | 'finance';
  title: string;
  summary: string;
  suggested_prompt: string;
  evidence_count: number;
  severity: 'info' | 'attention' | 'urgent';
}

export interface ProactiveInsightsPayload {
  generated_at: string;
  timezone: string;
  insights: ProactiveInsightItem[];
}

export interface AIPendingCompleteTaskPreview {
  task_id: number;
  client_id: string;
  title: string;
  due_date?: string | null;
  priority?: AIProposedTaskPriority;
  schedule_bucket?: AIProposedScheduleBucket;
  is_completed: false;
}

export interface AIPendingCalendarConflictItem {
  title: string;
  start_time: string;
  end_time: string;
}

export interface AIPendingCalendarEventProposal {
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  category?: CalendarEventCategory;
  description?: string | null;
  location?: string | null;
  has_video_call?: boolean;
  is_deep_work?: boolean;
  focus_mode_on?: boolean;
  conflicting_events?: AIPendingCalendarConflictItem[];
}

export interface AICalendarEventSnapshotState {
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  category: CalendarEventCategory;
  description?: string | null;
  location?: string | null;
  has_video_call: boolean;
  is_deep_work: boolean;
  focus_mode_on: boolean;
}

export interface AIPendingCalendarEventUpdateProposal {
  event_id: number;
  client_id: string;
  before: AICalendarEventSnapshotState;
  after: AICalendarEventSnapshotState;
  changed_fields: string[];
  conflicting_events?: AIPendingCalendarConflictItem[];
}

export interface AIPendingCalendarEventDeleteProposal {
  event_id: number;
  client_id: string;
  event: AICalendarEventSnapshotState;
}

export interface AIPendingAction {
  action_id: string;
  action_type: AIActionType;
  status: 'pending';
  expires_at: string;
  proposed_task?: AIPendingTaskProposal;
  proposed_task_update?: AIPendingTaskUpdateProposal;
  proposed_completion?: AIPendingCompleteTaskPreview;
  proposed_calendar_event?: AIPendingCalendarEventProposal;
  proposed_calendar_event_update?: AIPendingCalendarEventUpdateProposal;
  proposed_calendar_event_delete?: AIPendingCalendarEventDeleteProposal;
  proposed_draft_message?: AIPendingDraftMessageProposal;
  proposed_finance_transaction?: Record<string, unknown>;
  proposed_finance_bill?: Record<string, unknown>;
  proposed_finance_subscription?: Record<string, unknown>;
}

export type CopilotPendingActionStatus =
  | 'pending'
  | 'confirming'
  | 'cancelling'
  | 'executed'
  | 'cancelled'
  | 'expired'
  | 'unavailable'
  | 'error';

export interface CopilotPendingActionState {
  actionId: string;
  actionType: AIActionType;
  status: CopilotPendingActionStatus;
  expiresAt: string;
  proposedTask?: AIPendingTaskProposal;
  proposedTaskUpdate?: AIPendingTaskUpdateProposal;
  proposedCompletion?: AIPendingCompleteTaskPreview;
  proposedCalendarEvent?: AIPendingCalendarEventProposal;
  proposedCalendarEventUpdate?: AIPendingCalendarEventUpdateProposal;
  proposedCalendarEventDelete?: AIPendingCalendarEventDeleteProposal;
  proposedDraftMessage?: AIPendingDraftMessageProposal;
  proposedFinanceTransaction?: Record<string, unknown>;
  proposedFinanceBill?: Record<string, unknown>;
  proposedFinanceSubscription?: Record<string, unknown>;
  confirmedAt?: string;
  executedEntityClientId?: string;
  createdTaskTitle?: string;
  updatedTaskTitle?: string;
  completedTaskTitle?: string;
  createdEventTitle?: string;
  updatedEventTitle?: string;
  deletedEventTitle?: string;
  approvedDraft?: Record<string, unknown> | null;
  errorMessage?: string;
  errorCode?: string;
  retryable?: boolean;
  requiredPermission?: AIPermissionField;
  canOpenPrivacySettings?: boolean;
  statusMessage?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  highlightedSpan?: string; // e.g., '“Call Marcus re: Court booking”'
  trailingText?: string;    // e.g., ". You're completely set!"
  syncedBadgeText?: string; // e.g., 'Synced with Calendar & Reminders'
  timestamp: string;
  bentoAction?: BentoAction;
  /** Session-only structured AI write confirmation proposal (Stage 5.0-M3). */
  pendingAction?: CopilotPendingActionState;
  /** Structured AI recommendation card payload (Stage 5.2D). */
  recommendation?: AIRecommendationState;
  /** Structured AI multi-step approval/input prompt payload (Stage 5.2D). */
  approvalPrompt?: AIApprovalPromptState;
  /** Session-only editable AI Task Composer draft payload (Stage 5.2E). */
  taskComposer?: AITaskComposerState;
  /** Correlated session-only operation trace ID (Stage 5.2C). */
  operationId?: string;
  /** Session-only live AI messages must never be written to or restored from storage. */
  isEphemeral?: boolean;
}

export type AIPermissionField =
  | 'allow_tasks_context'
  | 'allow_tasks_write'
  | 'allow_calendar_context'
  | 'allow_calendar_write'
  | 'allow_finance_context'
  | 'allow_private_notes'
  | 'allow_personal_context';

export interface AIPermissions {
  allow_tasks_context: boolean;
  allow_tasks_write: boolean;
  allow_calendar_context: boolean;
  allow_calendar_write: boolean;
  allow_finance_context: boolean;
  allow_private_notes: boolean;
  allow_personal_context: boolean;
  updated_at: string | null;
}

export type AIPermissionsUpdate = Partial<Record<AIPermissionField, boolean>>;

export interface UserAIPreferences {
  timezone: string;
  updated_at: string | null;
}

export interface UserTimezoneUpdate {
  timezone: string;
}

export type ProfileModalType =
  | 'edit_profile'
  | 'routine_rhythm'
  | 'life_domains'
  | 'morning_briefing'
  | 'companion_insights'
  | 'connected_accounts'
  | 'local_ai_privacy'
  | 'export_backup'
  | 'help_support'
  | 'sign_out';

export const PROFILE_MODAL_TYPES: readonly ProfileModalType[] = Object.freeze([
  'edit_profile',
  'routine_rhythm',
  'life_domains',
  'morning_briefing',
  'companion_insights',
  'connected_accounts',
  'local_ai_privacy',
  'export_backup',
  'help_support',
  'sign_out',
]);

export function isValidProfileModalType(value: unknown): value is ProfileModalType {
  return (
    typeof value === 'string' &&
    (PROFILE_MODAL_TYPES as readonly string[]).includes(value)
  );
}

export type TaskSyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export type CopilotSyncDomain = 'tasks' | 'calendar';

export type DomainSyncState = 'synced' | 'pending' | 'failed' | 'unknown';

export interface DomainSyncFeedback {
  domain: CopilotSyncDomain;
  label: 'Tasks' | 'Calendar';
  status: DomainSyncState;
  engineStatus: TaskSyncState;
  isSyncing: boolean;
  pendingItemCount: number;
  pendingDeleteCount: number;
  pendingTotalCount: number;
  failedItemCount: number;
  syncedItemCount: number;
  totalItemCount: number;
  hasUnsyncedChanges: boolean;
  hasSyncFailure: boolean;
  isServerDataStale: boolean;
  isAiContextPermitted: boolean;
  statusLabel: string;
  summaryMessage: string;
}

export interface CopilotSyncFeedback {
  status: DomainSyncState;
  tasks: DomainSyncFeedback;
  calendar: DomainSyncFeedback;
  affectedDomains: CopilotSyncDomain[];
  pendingDomains: CopilotSyncDomain[];
  failedDomains: CopilotSyncDomain[];
  hasUnsyncedChanges: boolean;
  hasSyncFailure: boolean;
  isServerContextStale: boolean;
  shouldShowBanner: boolean;
  bannerTone: 'info' | 'warning' | 'error' | 'neutral';
  bannerTitle: string | null;
  bannerMessage: string | null;
  badgeLabel: string;
}
