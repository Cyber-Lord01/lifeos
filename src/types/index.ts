/**
 * LifeOS Core Domain Types
 */

export type LifeDomain = 'work' | 'health' | 'finance' | 'personal';

export type TaskPriority = 'high' | 'medium' | 'low';

export type RitualTime = 'morning' | 'afternoon' | 'evening';

export type TaskScheduleBucket = 'today' | 'upcoming';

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

export interface Task {
  id: string;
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
  title: string;
  calendarTitle?: string;
  description?: string;
  startTime: string; // e.g., '11:30 AM'
  endTime: string;   // e.g., '12:30 PM'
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
}

export interface SubscriptionService {
  id: string;
  name: string;
  priceLabel: string; // e.g., '$11.99/mo'
  monthlyCost: number;
  iconType: 'audio' | 'movie' | 'bot' | 'cloud';
  tone: 'neutral' | 'coral' | 'lavender';
  isActive?: boolean;
  cycleInterval?: 'monthly' | 'yearly';
  billingPeriodCost?: number;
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

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  highlightedSpan?: string; // e.g., '“Call Marcus re: Court booking”'
  trailingText?: string;    // e.g., ". You're completely set!"
  syncedBadgeText?: string; // e.g., 'Synced with Calendar & Reminders'
  timestamp: string;
  bentoAction?: BentoAction;
}
