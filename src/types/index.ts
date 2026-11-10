/**
 * LifeOS Core Domain Types
 */

export type LifeDomain = 'work' | 'health' | 'finance' | 'personal';

export type RitualTime = 'morning' | 'afternoon' | 'evening';

export interface Task {
  id: string;
  title: string;
  domain: LifeDomain;
  ritualTime: RitualTime;
  completed: boolean;
  dueDate?: string;
  timeSlot?: string;
  checklistTotal?: number;
  checklistCompleted?: number;
  isPriority?: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  startTime: string; // e.g., '10:30 AM'
  endTime: string;   // e.g., '11:30 AM'
  date: string;      // YYYY-MM-DD
  category: LifeDomain | 'deep-work' | 'ritual';
  location?: string;
  attendees?: string[]; // avatar or name
  isDeepWork?: boolean;
}

export interface Bill {
  id: string;
  merchant: string;
  amount: number;
  dueDate: string;
  category: 'utilities' | 'software' | 'fitness' | 'lifestyle';
  isPaid: boolean;
  isSubscription?: boolean;
  cycleInterval?: 'monthly' | 'yearly';
  iconName?: string;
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
