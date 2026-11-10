/**
 * LifeOS Core Domain Types
 */

export type LifeDomain = 'work' | 'health' | 'finance' | 'personal';

export type TaskPriority = 'high' | 'medium' | 'low';

export type RitualTime = 'morning' | 'afternoon' | 'evening';

export type TaskScheduleBucket = 'today' | 'upcoming';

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
  description?: string;
  startTime: string; // e.g., '11:30 AM'
  endTime: string;   // e.g., '12:30 PM'
  date: string;      // YYYY-MM-DD
  monthShort?: string; // e.g., 'OCT'
  dayNumber?: string;  // e.g., '24'
  category: LifeDomain | 'deep-work' | 'ritual';
  location?: string;
  hasVideoCall?: boolean;
  attendees?: string[];
  isDeepWork?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Bill {
  id: string;
  merchant: string;
  amount: number;
  currency?: string;
  dueDate: string;
  isDueTomorrow?: boolean;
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
  amount: number;
  currency: string;
  category: string;
  transactionType: 'debit' | 'credit';
  date: string;
  isToday?: boolean;
}

export interface UserProfile {
  name: string;
  email: string;
  avatarUrl?: string;
  tier: string;
  wakeTime: string;
  windDownTime: string;
  dailyRitualGoal: number;
  themePreference: 'system' | 'light' | 'dark';
  hapticsEnabled: boolean;
}

export interface BentoAction {
  id: string;
  type: 'schedule_adjust' | 'bill_preauthorize';
  title: string;
  description: string;
  primaryActionLabel: string;
  secondaryActionLabel: string;
  applied?: boolean;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  bentoAction?: BentoAction;
}
