import React, { createContext, useContext, useState, useMemo, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Task,
  CalendarEvent,
  CalendarEventCategory,
  Bill,
  Transaction,
  SubscriptionService,
  UserProfile,
  ChatMessage,
} from '../types';
import { calculateMonthlyFinancials } from '../utils/financeUtils';
import { generateAssistantResponse } from '../services/assistantService';

const PROFILE_STORAGE_KEY = '@lifeos/user_profile_v1';

export interface NewTaskInput {
  title: string;
  description?: string;
  domain: Task['domain'];
  projectTag?: string;
  priority: Task['priority'];
  ritualTime: Task['ritualTime'];
  scheduleBucket?: Task['scheduleBucket'];
  dueLabel?: string;
  timeSlot?: string;
  isPriority?: boolean;
  isRoutine?: boolean;
}

export interface NewCalendarEventInput {
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // e.g., '09:00 AM' or '14:00'
  endTime: string;   // e.g., '10:00 AM'
  displayStartTime?: string;
  displayEndTime?: string;
  durationMinutes?: number;
  category: CalendarEventCategory;
  tagLabel?: string;
  location?: string;
  roomLabel?: string;
  headerRightLabel?: string;
  footerLeftLabel?: string;
  footerRightLabel?: string;
  hasVideoCall?: boolean;
  videoProvider?: string;
  isDeepWork?: boolean;
  focusModeOn?: boolean;
}

export interface NewTransactionInput {
  title: string;
  merchant?: string;
  amount: number;
  category: string;
  transactionType: 'debit' | 'credit';
  date?: string;
  monthKey?: string;
  weekBucket?: 1 | 2 | 3 | 4;
  badgeLabel?: string;
  iconName?: Transaction['iconName'];
  isToday?: boolean;
}

export interface NewBillInput {
  merchant: string;
  amount: number;
  dueDate: string;
  dueBadgeLabel?: string;
  isDueTomorrow?: boolean;
  isAutoPay?: boolean;
  paymentMethodLabel?: string;
  category: Bill['category'];
  iconName?: string;
}

interface LifeOSContextType {
  user: UserProfile;
  tasks: Task[];
  priorityTasks: Task[];
  events: CalendarEvent[];
  bills: Bill[];
  transactions: Transaction[];
  subscriptions: SubscriptionService[];
  chatMessages: ChatMessage[];
  isAssistantThinking: boolean;
  hasInsightDismissed: boolean;
  isInsightRescheduled: boolean;
  unreadNotificationsCount: number;
  budgetLimit: number;
  currentSpending: number;
  monthlyIncome: number;
  netSavings: number;
  todaySpent: number;
  meetingsCount: number;
  dueTomorrowCount: number;
  activeTasksCount: number;
  completedTasksCount: number;
  totalTasksCount: number;
  remainingTodayCount: number;
  upcomingTasksCount: number;
  completedHistoryCount: number;
  momentumPercentage: number;
  toggleTask: (id: string) => void;
  addTask: (input: NewTaskInput) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  addEvent: (input: NewCalendarEventInput) => void;
  updateEvent: (id: string, updates: Partial<CalendarEvent>) => void;
  deleteEvent: (id: string) => void;
  addTransaction: (input: NewTransactionInput) => void;
  updateTransaction: (id: string, updates: Partial<Transaction>) => void;
  deleteTransaction: (id: string) => void;
  addBill: (input: NewBillInput) => void;
  updateBill: (id: string, updates: Partial<Bill>) => void;
  deleteBill: (id: string) => void;
  payBill: (id: string) => void;
  setBudgetLimit: (newLimit: number) => void;
  dismissInsight: () => void;
  rescheduleConflictingMeeting: () => void;
  markNotificationsRead: () => void;
  applyBentoAction: (actionId: string) => void;
  cancelBentoAction: (actionId: string) => void;
  sendChatMessage: (text: string) => void;
  updateUserProfile: (updates: Partial<UserProfile>) => void;
  toggleConnectedAccount: (integrationId: string) => void;
  clearCompanionHistory: () => void;
  resetProfileAndPreferences: () => void;
  exportLifeDataJson: () => string;
}

const initialTasks: Task[] = [
  // Morning Completed Rituals (5 completed today)
  {
    id: 't-m1',
    title: 'Morning mindfulness & journal',
    domain: 'health',
    projectTag: 'Health',
    priority: 'medium',
    ritualTime: 'morning',
    scheduleBucket: 'today',
    showOnTodayView: true,
    isDailyGoal: true,
    completed: true,
    completedAt: '8:00 AM',
    timeSlot: '8:00 AM',
    dueLabel: '8:00 AM',
  },
  {
    id: 't-3',
    title: 'Buy anniversary dinner reservations',
    domain: 'personal',
    projectTag: 'Personal',
    priority: 'medium',
    ritualTime: 'morning',
    scheduleBucket: 'today',
    showOnTodayView: false,
    isDailyGoal: true,
    completed: true,
    completedAt: '9:00 AM',
    isPriority: true,
    timeSlot: '9:00 AM',
    dueLabel: 'Today, 9:00 AM',
  },
  {
    id: 't-m2',
    title: 'Hydration & mobility stretch',
    domain: 'health',
    projectTag: 'Health',
    priority: 'low',
    ritualTime: 'morning',
    scheduleBucket: 'today',
    showOnTodayView: false,
    isDailyGoal: true,
    completed: true,
    completedAt: '7:45 AM',
    timeSlot: '7:30 AM',
    dueLabel: '7:30 AM',
  },
  {
    id: 't-m3',
    title: 'Review daily priorities & calendar sync',
    domain: 'work',
    projectTag: 'Work',
    priority: 'medium',
    ritualTime: 'morning',
    scheduleBucket: 'today',
    showOnTodayView: false,
    isDailyGoal: true,
    completed: true,
    completedAt: '8:25 AM',
    timeSlot: '8:15 AM',
    dueLabel: '8:15 AM',
  },
  {
    id: 't-m4',
    title: 'Morning espresso & gratitude reflection',
    domain: 'personal',
    projectTag: 'Ritual',
    priority: 'low',
    ritualTime: 'morning',
    scheduleBucket: 'today',
    showOnTodayView: false,
    isDailyGoal: true,
    completed: true,
    completedAt: '8:45 AM',
    timeSlot: '8:35 AM',
    dueLabel: '8:35 AM',
  },

  // Afternoon Priority Tasks (3 pending today)
  {
    id: 't-1',
    title: 'Finalise Q4 Product Roadmap presentation',
    description: 'Align key milestones with Studio Team before the 11:30 AM sync.',
    domain: 'work',
    projectTag: 'Design Strategy',
    priority: 'high',
    ritualTime: 'afternoon',
    scheduleBucket: 'today',
    showOnTodayView: true,
    isDailyGoal: true,
    completed: false,
    isPriority: true,
    timeSlot: '11:30 AM',
    dueLabel: 'Today, 11:30 AM',
    checklistTotal: 4,
    checklistCompleted: 3,
    checklist: [
      { id: 'st-1', title: 'Audit Q3 velocity & delivery metrics', completed: true },
      { id: 'st-2', title: 'Draft Q4 mobile architecture timeline', completed: true },
      { id: 'st-3', title: 'Finalize Design System token slides', completed: true },
      { id: 'st-4', title: 'Export executive summary deck', completed: false },
    ],
  },
  {
    id: 't-2',
    title: 'Review quarterly dental insurance renewal',
    description: 'Verify updated family coverage tier and annual deductible.',
    domain: 'personal',
    projectTag: 'Life Admin',
    priority: 'medium',
    ritualTime: 'afternoon',
    scheduleBucket: 'today',
    showOnTodayView: true,
    isDailyGoal: true,
    completed: false,
    isPriority: true,
    timeSlot: '2:00 PM',
    dueLabel: 'Today, 2:00 PM',
  },
  {
    id: 't-4',
    title: 'Send weekly financial summary to accountant',
    description: 'Attach October expense ledger and clean energy invoice.',
    domain: 'finance',
    projectTag: 'Finance',
    priority: 'low',
    ritualTime: 'afternoon',
    scheduleBucket: 'today',
    showOnTodayView: true,
    isDailyGoal: true,
    completed: false,
    isPriority: false,
    timeSlot: '5:30 PM',
    dueLabel: 'Today, 5:30 PM',
  },

  // Evening Routine (1 routine today)
  {
    id: 't-8',
    title: '45-min Zone 2 cardio run',
    description: 'Steady aerobic pace along the riverside trail.',
    domain: 'health',
    projectTag: 'Fitness',
    priority: 'low',
    ritualTime: 'evening',
    scheduleBucket: 'today',
    showOnTodayView: true,
    isDailyGoal: false,
    isRoutine: true,
    completed: false,
    timeSlot: '6:45 PM',
    dueLabel: 'Due 6:45 PM',
  },

  // Upcoming Scheduled Tasks (4 additional active tasks -> 8 active total)
  {
    id: 't-u1',
    title: 'Prepare Q4 Board Deck executive summary',
    domain: 'work',
    projectTag: 'Strategy',
    priority: 'high',
    ritualTime: 'morning',
    scheduleBucket: 'upcoming',
    showOnTodayView: false,
    isDailyGoal: false,
    completed: false,
    timeSlot: '10:00 AM',
    dueLabel: 'Tomorrow, 10:00 AM',
  },
  {
    id: 't-u2',
    title: 'Schedule annual ophthalmology checkup',
    domain: 'health',
    projectTag: 'Health',
    priority: 'medium',
    ritualTime: 'afternoon',
    scheduleBucket: 'upcoming',
    showOnTodayView: false,
    isDailyGoal: false,
    completed: false,
    timeSlot: '2:30 PM',
    dueLabel: 'Fri, Oct 25',
  },
  {
    id: 't-u3',
    title: 'Rebalance index portfolio allocation',
    domain: 'finance',
    projectTag: 'Investments',
    priority: 'medium',
    ritualTime: 'afternoon',
    scheduleBucket: 'upcoming',
    showOnTodayView: false,
    isDailyGoal: false,
    completed: false,
    timeSlot: '4:00 PM',
    dueLabel: 'Sat, Oct 26',
  },
  {
    id: 't-u4',
    title: 'Weekly meal prep & organic grocery order',
    domain: 'health',
    projectTag: 'Nutrition',
    priority: 'low',
    ritualTime: 'morning',
    scheduleBucket: 'upcoming',
    showOnTodayView: false,
    isDailyGoal: false,
    completed: false,
    timeSlot: '11:00 AM',
    dueLabel: 'Sun, Oct 27',
  },
];

const initialEvents: CalendarEvent[] = [
  // Thursday, Oct 24 (Today — 4 Stitch Events = 5.5h Booked, 3.5 hrs free)
  {
    id: 'e-1',
    title: 'Weekly Leadership Alignment',
    calendarTitle: 'Weekly Leadership Alignment',
    startTime: '9:00 AM',
    endTime: '10:00 AM',
    displayStartTime: '09:00',
    displayEndTime: '10:00 AM',
    durationMinutes: 60,
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'work',
    tagLabel: 'Work',
    location: 'Virtual Studio Room A',
    hasVideoCall: true,
    videoProvider: 'Zoom',
    attendees: ['Sarah K.', 'Liam D.', 'Marcus L.', 'Elena V.', 'David R.'],
    attendeeAvatars: [
      'https://lh3.googleusercontent.com/aida-public/AB6AXuA95-vhiSvOC496M3e2Or6RVeaVfAw7cqrBdtHIDDPA55tlVa28TH12lLpQ9WjcXitAoLFy_UjSgefQhIAyF8s0tQq-D-y14q9aoXfgKGlZ4MsHf0nLsI2ixsv0PJgB4T4-VKo1BLCe2K5O6ChKAJYB9hUpsU8sM2lbd7uwzvCWuMYggx8-eJ35tCFSDR-mWGO2xiTX09OoZqoYWTGpRt4LOAIi5NsOYky9F4ZiXdaO',
      'https://lh3.googleusercontent.com/aida-public/AB6AXuAp-XnD4-Mc8TAPmOHEsqYcUcWepg40VmMFGs2F98nbn5Lafnerhn1wFLetzW7RnHEIEWUd3l0_zi-NpRFxEc1pOkyBNHQfcwOt1_wA5qCIxPEaVybVsXQlDtDMRnen6UCYRpLKLXjOJY5IFYCav5D-MafFq1BUE7MfIVKuL5oeNAEVuLPb4VOiRDe4Wy_G5SYJwltYiPGVEDtA9mhUVDTQU6GlZL6oGwKtwtMkSCnF',
      'https://lh3.googleusercontent.com/aida-public/AB6AXuCs9xN3hxicSLX1J-U8HG-ggY00VlRsSlAFWyEIaYtGKR-lDOVNrPOi0rLZhWDHUiEOVVl_WFMi-iHuqB6f_ViDEj7zu_JPOIP4ADpCe7Y3_XClj9p9R5j_jz4k2EeWUaPd0THmfucI61t9M-14Dsg4JppbuSm4SumKVx_HqIGacjNaOznfjLC4WfZ5LBbqSq-ueyCjhGG4k8miFITpFEwFinIIRtPTcwOtUk4Oovr-',
    ],
    extraAttendeesCount: 2,
    footerRightLabel: 'Q4 Roadmaps',
  },
  {
    id: 'e-2',
    title: 'Design Sprint Sync with Studio Team',
    calendarTitle: 'Design Sprint Review: Mobile App',
    startTime: '11:30 AM',
    endTime: '12:30 PM',
    displayStartTime: '11:30',
    displayEndTime: '12:30 PM',
    durationMinutes: 60,
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'product',
    tagLabel: 'Product',
    headerRightLabel: 'Design Lab',
    location: 'Meet / Studio A',
    roomLabel: 'Room 402 · Hybrid Meet',
    hasVideoCall: true,
    attendees: ['Marcus L.', 'Elena V.', 'You'],
  },
  {
    id: 'e-3',
    title: 'Deep Work Block (Focus Mode)',
    calendarTitle: 'Deep Focus: Financial Planning & Budget Q4',
    description: 'Do Not Disturb activated automatically',
    startTime: '3:00 PM',
    endTime: '4:30 PM',
    displayStartTime: '03:00',
    displayEndTime: '04:30 PM',
    durationMinutes: 90,
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'finance',
    tagLabel: 'Finance',
    headerRightLabel: '90 mins',
    footerLeftLabel: 'Solo Work Session',
    footerRightLabel: 'Focus Mode On',
    isDeepWork: true,
    focusModeOn: true,
    location: 'Do Not Disturb activated automatically',
  },
  {
    id: 'e-4',
    title: 'Tennis with Marcus',
    calendarTitle: 'Tennis with Marcus',
    startTime: '6:30 PM',
    endTime: '7:30 PM',
    displayStartTime: '06:30',
    displayEndTime: '07:30 PM',
    durationMinutes: 120, // Total daily booked = 60 + 60 + 90 + 120 = 330 mins = 5.5h Booked
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'health',
    tagLabel: 'Health & Motion',
    headerRightLabel: 'Court 3',
    location: 'Westside Athletic Club',
    footerLeftLabel: 'Westside Athletic Club',
    footerRightLabel: 'Weekly Habit',
    isTennisHabit: true,
  },

  // Adjacent days for interactive date selection
  {
    id: 'e-oct23-1',
    title: 'Architecture Systems Review',
    calendarTitle: 'Architecture Systems Review',
    startTime: '10:00 AM',
    endTime: '11:30 AM',
    displayStartTime: '10:00',
    displayEndTime: '11:30 AM',
    durationMinutes: 90,
    date: '2024-10-23',
    monthShort: 'OCT',
    dayNumber: '23',
    category: 'product',
    tagLabel: 'Product',
    headerRightLabel: 'Core Platform',
    roomLabel: 'Studio B · Hybrid Meet',
  },
  {
    id: 'e-oct23-2',
    title: 'Quarterly Tax & Portfolio Check-in',
    calendarTitle: 'Quarterly Tax & Portfolio Check-in',
    startTime: '2:00 PM',
    endTime: '3:00 PM',
    displayStartTime: '02:00',
    displayEndTime: '03:00 PM',
    durationMinutes: 60,
    date: '2024-10-23',
    monthShort: 'OCT',
    dayNumber: '23',
    category: 'finance',
    tagLabel: 'Finance',
    headerRightLabel: '60 mins',
    footerLeftLabel: 'Advisor Call',
    footerRightLabel: 'Focus Mode On',
    focusModeOn: true,
  },
  {
    id: 'e-oct25-1',
    title: 'Q4 Board Deck Final Dry-Run',
    calendarTitle: 'Q4 Board Deck Final Dry-Run',
    startTime: '10:00 AM',
    endTime: '11:30 AM',
    displayStartTime: '10:00',
    displayEndTime: '11:30 AM',
    durationMinutes: 90,
    date: '2024-10-25',
    monthShort: 'OCT',
    dayNumber: '25',
    category: 'work',
    tagLabel: 'Work',
    hasVideoCall: true,
    videoProvider: 'Zoom',
    footerRightLabel: 'Executive Sync',
  },
  {
    id: 'e-oct26-1',
    title: 'Morning Trail Run & Mobility',
    calendarTitle: 'Morning Trail Run & Mobility',
    startTime: '8:30 AM',
    endTime: '10:00 AM',
    displayStartTime: '08:30',
    displayEndTime: '10:00 AM',
    durationMinutes: 90,
    date: '2024-10-26',
    monthShort: 'OCT',
    dayNumber: '26',
    category: 'health',
    tagLabel: 'Health & Motion',
    headerRightLabel: 'Outdoor',
    footerLeftLabel: 'Riverside Park',
    footerRightLabel: 'Weekend Ritual',
    isTennisHabit: true,
  },
  // September 2024 & November 2024 events for month navigation
  {
    id: 'e-sep24-1',
    title: 'Q3 Retrospective & Design Audit',
    calendarTitle: 'Q3 Retrospective & Design Audit',
    startTime: '11:00 AM',
    endTime: '12:30 PM',
    displayStartTime: '11:00',
    displayEndTime: '12:30 PM',
    durationMinutes: 90,
    date: '2024-09-24',
    monthShort: 'SEP',
    dayNumber: '24',
    category: 'work',
    tagLabel: 'Work',
    hasVideoCall: true,
    videoProvider: 'Zoom',
    footerRightLabel: 'Q3 Wrap-up',
  },
  {
    id: 'e-nov24-1',
    title: 'Annual Strategic Planning Retreat',
    calendarTitle: 'Annual Strategic Planning Retreat',
    startTime: '9:30 AM',
    endTime: '11:30 AM',
    displayStartTime: '09:30',
    displayEndTime: '11:30 AM',
    durationMinutes: 120,
    date: '2024-11-24',
    monthShort: 'NOV',
    dayNumber: '24',
    category: 'product',
    tagLabel: 'Product',
    headerRightLabel: 'Strategy Lab',
    roomLabel: 'Main Boardroom · Hybrid',
  },
];

const initialBills: Bill[] = [
  {
    id: 'b-1',
    merchant: 'Nordic Clean Energy',
    amount: 128.4,
    currency: 'USD',
    dueDate: 'Due Tomorrow, Oct 25',
    dueBadgeLabel: 'Due in 1 day',
    isDueTomorrow: true,
    isAutoPay: false,
    paymentMethodLabel: 'Review',
    category: 'utilities',
    isPaid: false,
    iconName: 'bolt',
  },
  {
    id: 'b-2',
    merchant: 'Figma Professional',
    amount: 45.0,
    currency: 'USD',
    dueDate: 'Due Oct 28',
    isDueTomorrow: false,
    isAutoPay: true,
    paymentMethodLabel: 'Direct Debit',
    category: 'software',
    isPaid: false,
    isSubscription: true,
    cycleInterval: 'monthly',
    iconName: 'brush',
  },
  {
    id: 'b-3',
    merchant: 'Equinox Membership',
    amount: 195.0,
    currency: 'USD',
    dueDate: 'Due Oct 30 · Monthly',
    isDueTomorrow: false,
    isAutoPay: false,
    paymentMethodLabel: 'Visa · 8492',
    category: 'fitness',
    isPaid: false,
    isSubscription: true,
    cycleInterval: 'monthly',
    iconName: 'fitness',
  },
];

const initialSubscriptions: SubscriptionService[] = [
  {
    id: 'sub-1',
    name: 'Spotify',
    priceLabel: '$11.99/mo',
    monthlyCost: 11.99,
    iconType: 'audio',
    tone: 'neutral',
  },
  {
    id: 'sub-2',
    name: 'Netflix',
    priceLabel: '$15.49/mo',
    monthlyCost: 15.49,
    iconType: 'movie',
    tone: 'coral',
  },
  {
    id: 'sub-3',
    name: 'Claude Pro',
    priceLabel: '$20.00/mo',
    monthlyCost: 20.0,
    iconType: 'bot',
    tone: 'lavender',
  },
  {
    id: 'sub-4',
    name: 'iCloud 2TB',
    priceLabel: '$9.99/mo',
    monthlyCost: 9.99,
    iconType: 'cloud',
    tone: 'neutral',
  },
];

const initialTransactions: Transaction[] = [
  // Top 4 visible Recent Transactions for October 2024 matching Stitch
  {
    id: 'tx-1',
    title: 'Whole Foods Market',
    merchant: 'Whole Foods Market',
    subtitle: 'Groceries · Today, 10:15 AM',
    amount: 64.2,
    currency: 'USD',
    category: 'Groceries',
    transactionType: 'debit',
    date: 'Today, 10:15 AM',
    monthKey: '2024-10',
    weekBucket: 4,
    iconName: 'cart',
    isToday: true,
  },
  {
    id: 'tx-2',
    title: 'Acme Corp Payroll',
    merchant: 'Acme Corp Payroll',
    subtitle: 'Direct Deposit · Yesterday',
    badgeLabel: 'Salary',
    amount: 2925.0,
    currency: 'USD',
    category: 'Direct Deposit',
    transactionType: 'credit',
    date: 'Yesterday',
    monthKey: '2024-10',
    weekBucket: 4,
    iconName: 'salary',
    isToday: false,
  },
  {
    id: 'tx-3',
    title: 'Blue Bottle Coffee',
    merchant: 'Blue Bottle Coffee',
    subtitle: 'Dining · Yesterday, 3:40 PM',
    amount: 6.5,
    currency: 'USD',
    category: 'Dining',
    transactionType: 'debit',
    date: 'Yesterday, 3:40 PM',
    monthKey: '2024-10',
    weekBucket: 4,
    iconName: 'coffee',
    isToday: false,
  },
  {
    id: 'tx-4',
    title: 'Uber Technologies',
    merchant: 'Uber Technologies',
    subtitle: 'Transport · Oct 22, 9:15 PM',
    amount: 24.8,
    currency: 'USD',
    category: 'Transport',
    transactionType: 'debit',
    date: 'Oct 22, 9:15 PM',
    monthKey: '2024-10',
    weekBucket: 4,
    iconName: 'car',
    isToday: false,
  },

  // Earlier October 2024 ledger records (visible when "View all" is expanded)
  // Week 4 earlier debit ($464.50 + $64.20 + $6.50 + $24.80 = $560.00 W4 total)
  {
    id: 'tx-oct-w4',
    title: 'Nordic Home & Studio Reserve',
    merchant: 'Nordic Home & Studio Reserve',
    subtitle: 'Housing · Oct 21, 11:00 AM',
    amount: 464.5,
    currency: 'USD',
    category: 'Housing',
    transactionType: 'debit',
    date: 'Oct 21, 11:00 AM',
    monthKey: '2024-10',
    weekBucket: 4,
    iconName: 'home',
    isToday: false,
    isCycleAggregate: true,
  },
  // Week 3 debit ($590.00 W3 total)
  {
    id: 'tx-oct-w3',
    title: 'Autumn Wellness & Essentials',
    merchant: 'Autumn Wellness & Essentials',
    subtitle: 'Lifestyle · Oct 18, 2:15 PM',
    amount: 590.0,
    currency: 'USD',
    category: 'Lifestyle',
    transactionType: 'debit',
    date: 'Oct 18, 2:15 PM',
    monthKey: '2024-10',
    weekBucket: 3,
    iconName: 'sparkles',
    isToday: false,
    isCycleAggregate: true,
  },
  // Week 2 debit ($710.00 W2 total) & Mid-Month Payroll Credit (+$2,925.00 -> +$5,850.00 monthly income)
  {
    id: 'tx-oct-w2',
    title: 'Scandinavian Transit & Dining',
    merchant: 'Scandinavian Transit & Dining',
    subtitle: 'Travel · Oct 11, 6:40 PM',
    amount: 710.0,
    currency: 'USD',
    category: 'Travel',
    transactionType: 'debit',
    date: 'Oct 11, 6:40 PM',
    monthKey: '2024-10',
    weekBucket: 2,
    iconName: 'car',
    isToday: false,
    isCycleAggregate: true,
  },
  {
    id: 'tx-oct-pay1',
    title: 'Acme Corp Payroll',
    merchant: 'Acme Corp Payroll',
    subtitle: 'Direct Deposit · Oct 10',
    badgeLabel: 'Salary',
    amount: 2925.0,
    currency: 'USD',
    category: 'Direct Deposit',
    transactionType: 'credit',
    date: 'Oct 10',
    monthKey: '2024-10',
    weekBucket: 2,
    iconName: 'salary',
    isToday: false,
    isCycleAggregate: true,
  },
  // Week 1 debit ($620.00 W1 total -> W1 $620 + W2 $710 + W3 $590 + W4 $560 = $2,480.00)
  {
    id: 'tx-oct-w1',
    title: 'October Residence & Utilities Split',
    merchant: 'October Residence & Utilities Split',
    subtitle: 'Utilities · Oct 4, 9:00 AM',
    amount: 620.0,
    currency: 'USD',
    category: 'Utilities',
    transactionType: 'debit',
    date: 'Oct 4, 9:00 AM',
    monthKey: '2024-10',
    weekBucket: 1,
    iconName: 'home',
    isToday: false,
    isCycleAggregate: true,
  },

  // September 2024 records for Month Selector switching
  {
    id: 'tx-sep-1',
    title: 'Whole Foods Market',
    merchant: 'Whole Foods Market',
    subtitle: 'Groceries · Sep 28, 11:20 AM',
    amount: 540.0,
    currency: 'USD',
    category: 'Groceries',
    transactionType: 'debit',
    date: 'Sep 28, 11:20 AM',
    monthKey: '2024-09',
    weekBucket: 4,
    iconName: 'cart',
    isToday: false,
  },
  {
    id: 'tx-sep-2',
    title: 'Acme Corp Payroll',
    merchant: 'Acme Corp Payroll',
    subtitle: 'Direct Deposit · Sep 25',
    badgeLabel: 'Salary',
    amount: 5850.0,
    currency: 'USD',
    category: 'Direct Deposit',
    transactionType: 'credit',
    date: 'Sep 25',
    monthKey: '2024-09',
    weekBucket: 4,
    iconName: 'salary',
    isToday: false,
  },
  {
    id: 'tx-sep-3',
    title: 'Copenhagen Design Retreat',
    merchant: 'Copenhagen Design Retreat',
    subtitle: 'Travel · Sep 14, 4:00 PM',
    amount: 1680.0,
    currency: 'USD',
    category: 'Travel',
    transactionType: 'debit',
    date: 'Sep 14, 4:00 PM',
    monthKey: '2024-09',
    weekBucket: 2,
    iconName: 'car',
    isToday: false,
  },
];

const initialChatMessages: ChatMessage[] = [
  {
    id: 'msg-1',
    sender: 'user',
    text: 'Help me organise my week.',
    timestamp: '10:14 AM',
  },
  {
    id: 'msg-2',
    sender: 'assistant',
    text: "You have 8 tasks, 2 appointments, and one upcoming utility payment. Let's gently organize them around your open focus slots.",
    timestamp: '10:14 AM',
    bentoAction: {
      id: 'ba-1',
      type: 'schedule_adjust',
      headerOverline: 'SMART ALIGNMENT',
      headerRightLabel: 'Thu, Oct 26',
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
          subtitle: 'Shift Nordic Clean Energy bill review to 2:15 PM',
          dotTone: 'secondary',
        },
      ],
      primaryActionLabel: 'Apply schedule adjustments',
      secondaryActionLabel: 'Customize',
      appliedLabel: 'Applied to Calendar',
      applied: false,
    },
  },
  {
    id: 'msg-3',
    sender: 'user',
    text: 'Looks great. Remind me to call Marcus before tennis.',
    timestamp: '10:16 AM',
  },
  {
    id: 'msg-4',
    sender: 'assistant',
    text: 'Added to your 6:00 PM routine: ',
    highlightedSpan: '“Call Marcus re: Court booking”',
    trailingText: ". You're completely set!",
    syncedBadgeText: 'Synced with Calendar & Reminders',
    timestamp: '10:16 AM',
  },
];

const initialUser: UserProfile = {
  name: 'Alex Mercer',
  email: 'alex.mercer@mindfuldesign.co',
  avatarUrl:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuD9ysvzorDML4ySi_4zCS2xxNcWQlpKPilo2MIG8D19-q_4O5LpM8kaDApFE-1XBeQQ3it7UPkqIZTrbOOiJ22VyfrrtQH978BQN7JCss-XyqbXohHH97KFBe3XZhO7B9fgt0MTBzKXFpRMboQA-uhU65CCrgpqECoBx6NJagBnB6GrbKRm4v9JdIYkuJNF9T13zqysehebJd9gWrTYA8yZhqdKfAUP5V3_YqpTfVaW',
  tier: 'LifeOS Pro Member',
  isVerified: true,
  rhythmStreakDays: 34,
  onTimeIntentPct: 94,
  mindScoreLabel: 'Calm',
  wakeTime: '7:30 AM',
  windDownTime: '10:00 PM',
  dailyRitualGoal: 8,
  focusModeTriggers: true,
  activeDomains: ['work', 'health', 'finance', 'personal'],
  morningBriefingEnabled: true,
  morningBriefingTime: '8:00 AM',
  smartBillWarnings: true,
  companionInsightFrequency: 'Calm & Balanced',
  themePreference: 'light',
  hapticsEnabled: true,
  connectedAccounts: [
    {
      id: 'gcal',
      name: 'Google Calendar',
      category: 'Calendar & Events',
      connected: true,
      statusNote: 'Local sandbox schedule feed active (OAuth cloud sync requires backend)',
    },
    {
      id: 'plaid',
      name: 'Plaid',
      category: 'Financial Ledger',
      connected: true,
      statusNote: 'Local ledger & Monzo feed simulated (Live bank link requires backend)',
    },
    {
      id: 'notion',
      name: 'Notion',
      category: 'Workspace & Notes',
      connected: true,
      statusNote: 'Local project tags linked (Remote workspace API requires backend)',
    },
  ],
  localAiPrivacyMode: 'On-device processing prioritised',
  biometricLockEnabled: true,
};

const LifeOSContext = createContext<LifeOSContextType | undefined>(undefined);

export const LifeOSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile>(initialUser);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [events, setEvents] = useState<CalendarEvent[]>(initialEvents);
  const [bills, setBills] = useState<Bill[]>(initialBills);
  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [subscriptions] = useState<SubscriptionService[]>(initialSubscriptions);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(initialChatMessages);
  const [isAssistantThinking, setIsAssistantThinking] = useState<boolean>(false);
  const [hasInsightDismissed, setHasInsightDismissed] = useState<boolean>(false);
  const [isInsightRescheduled, setIsInsightRescheduled] = useState<boolean>(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(2);
  const [budgetLimit, setBudgetLimitState] = useState<number>(3800);

  // Hydrate persisted profile preferences on mount
  useEffect(() => {
    let isMounted = true;
    const hydrateProfile = async () => {
      try {
        const storedJson = await AsyncStorage.getItem(PROFILE_STORAGE_KEY);
        if (storedJson && isMounted) {
          const parsed = JSON.parse(storedJson) as Partial<UserProfile>;
          setUser((prev) => ({
            ...prev,
            ...parsed,
            activeDomains:
              Array.isArray(parsed.activeDomains) && parsed.activeDomains.length > 0
                ? parsed.activeDomains
                : prev.activeDomains,
            connectedAccounts:
              Array.isArray(parsed.connectedAccounts) && parsed.connectedAccounts.length > 0
                ? parsed.connectedAccounts
                : prev.connectedAccounts,
          }));
        }
      } catch {
        // Fallback to initialUser if AsyncStorage is unavailable
      }
    };
    hydrateProfile();
    return () => {
      isMounted = false;
    };
  }, []);

  const persistProfile = async (nextProfile: UserProfile) => {
    try {
      await AsyncStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
    } catch {
      // Ignore storage write errors in restricted environments
    }
  };

  const priorityTasks = useMemo(
    () => tasks.filter((t) => t.isPriority),
    [tasks]
  );

  const activeTasksCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const completedTasksCount = useMemo(
    () => tasks.filter((t) => t.completed).length,
    [tasks]
  );

  const totalTasksCount = useMemo(() => {
    const dailyGoalCount = tasks.filter(
      (t) => t.isDailyGoal || (t.scheduleBucket === 'today' && t.completed)
    ).length;
    return Math.max(dailyGoalCount, completedTasksCount);
  }, [tasks, completedTasksCount]);

  const remainingTodayCount = useMemo(
    () => Math.max(0, totalTasksCount - completedTasksCount),
    [totalTasksCount, completedTasksCount]
  );

  const upcomingTasksCount = useMemo(
    () => activeTasksCount + 1,
    [activeTasksCount]
  );

  const completedHistoryCount = useMemo(
    () => 9 + completedTasksCount,
    [completedTasksCount]
  );

  const momentumPercentage = useMemo(
    () => (totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0),
    [completedTasksCount, totalTasksCount]
  );

  const octoberFinancials = useMemo(
    () => calculateMonthlyFinancials(transactions, '2024-10', budgetLimit),
    [transactions, budgetLimit]
  );

  const todaySpent = useMemo(
    () =>
      Number(
        transactions
          .filter((tx) => tx.isToday && tx.transactionType === 'debit')
          .reduce((sum, tx) => sum + tx.amount, 0)
          .toFixed(2)
      ),
    [transactions]
  );

  const currentSpending = octoberFinancials.monthlySpending;
  const monthlyIncome = octoberFinancials.monthlyIncome;
  const netSavings = octoberFinancials.netSavings;

  // Today's meetings count (Oct 24 work & product meetings = 2 initially)
  const meetingsCount = useMemo(
    () =>
      events.filter(
        (e) =>
          e.date === '2024-10-24' &&
          (e.category === 'work' || e.category === 'product')
      ).length,
    [events]
  );

  const dueTomorrowCount = useMemo(
    () => bills.filter((b) => b.isDueTomorrow && !b.isPaid).length,
    [bills]
  );

  const toggleTask = (id: string) => {
    const nowTime = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              completed: !t.completed,
              completedAt: !t.completed ? nowTime : undefined,
              updatedAt: nowTime,
            }
          : t
      )
    );
  };

  const addTask = (input: NewTaskInput) => {
    const nowIso = new Date().toISOString();
    const isTodayBucket = (input.scheduleBucket || 'today') === 'today';
    const newTask: Task = {
      id: `t-${Date.now()}`,
      title: input.title.trim(),
      description: input.description?.trim(),
      domain: input.domain,
      projectTag:
        input.projectTag?.trim() ||
        input.domain.charAt(0).toUpperCase() + input.domain.slice(1),
      priority: input.priority,
      ritualTime: input.ritualTime,
      scheduleBucket: input.scheduleBucket || 'today',
      showOnTodayView: isTodayBucket,
      isDailyGoal: isTodayBucket && !input.isRoutine,
      isRoutine: input.isRoutine ?? input.ritualTime === 'evening',
      isPriority: input.isPriority ?? input.priority === 'high',
      completed: false,
      timeSlot: input.timeSlot || '4:00 PM',
      dueLabel:
        input.dueLabel ||
        (isTodayBucket ? `Today, ${input.timeSlot || '4:00 PM'}` : `Tomorrow, ${input.timeSlot || '10:00 AM'}`),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setTasks((prev) => [newTask, ...prev]);
  };

  const updateTask = (id: string, updates: Partial<Task>) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              ...updates,
              updatedAt: new Date().toISOString(),
            }
          : t
      )
    );
  };

  const deleteTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const toggleSubtask = (taskId: string, subtaskId: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId || !t.checklist) return t;
        const updatedChecklist = t.checklist.map((item) =>
          item.id === subtaskId ? { ...item, completed: !item.completed } : item
        );
        const completedCount = updatedChecklist.filter((i) => i.completed).length;
        return {
          ...t,
          checklist: updatedChecklist,
          checklistCompleted: completedCount,
          checklistTotal: updatedChecklist.length,
        };
      })
    );
  };

  const addEvent = (input: NewCalendarEventInput) => {
    const nowIso = new Date().toISOString();
    const parts = input.date.split('-');
    const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const monthIdx = Math.max(0, Math.min(11, parseInt(parts[1] || '10', 10) - 1));
    const dayStr = parts[2] || '24';

    const newEvent: CalendarEvent = {
      id: `e-${Date.now()}`,
      title: input.title.trim(),
      calendarTitle: input.title.trim(),
      date: input.date,
      monthShort: monthNames[monthIdx],
      dayNumber: dayStr,
      startTime: input.startTime,
      endTime: input.endTime,
      displayStartTime: input.displayStartTime || input.startTime.replace(/\s*(AM|PM)/i, ''),
      displayEndTime: input.displayEndTime || input.endTime,
      durationMinutes: input.durationMinutes || 60,
      category: input.category,
      tagLabel: input.tagLabel || 'Work',
      location: input.location,
      roomLabel: input.roomLabel || input.location,
      headerRightLabel: input.headerRightLabel,
      footerLeftLabel: input.footerLeftLabel || input.location,
      footerRightLabel: input.footerRightLabel,
      hasVideoCall: input.hasVideoCall,
      videoProvider: input.videoProvider,
      isDeepWork: input.isDeepWork,
      focusModeOn: input.focusModeOn,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setEvents((prev) => [...prev, newEvent]);
  };

  const updateEvent = (id: string, updates: Partial<CalendarEvent>) => {
    setEvents((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        const nextTitle = updates.title ?? e.title;
        return {
          ...e,
          ...updates,
          title: nextTitle,
          calendarTitle: updates.calendarTitle ?? updates.title ?? e.calendarTitle,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  const deleteEvent = (id: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== id));
  };

  const addTransaction = (input: NewTransactionInput) => {
    const cleanAmount = Math.abs(Number(input.amount) || 0);
    if (cleanAmount <= 0 || !input.title.trim()) return;

    const dateStr = input.date?.trim() || 'Today, Just now';
    const categoryStr = input.category?.trim() || 'General';
    const newTx: Transaction = {
      id: `tx-${Date.now()}`,
      title: input.title.trim(),
      merchant: input.merchant?.trim() || input.title.trim(),
      subtitle: `${categoryStr} · ${dateStr}`,
      badgeLabel:
        input.badgeLabel ||
        (input.transactionType === 'credit' ? 'Income' : undefined),
      amount: Number(cleanAmount.toFixed(2)),
      currency: 'USD',
      category: categoryStr,
      transactionType: input.transactionType,
      date: dateStr,
      monthKey: input.monthKey || '2024-10',
      weekBucket: input.weekBucket || 4,
      iconName:
        input.iconName ||
        (input.transactionType === 'credit' ? 'salary' : 'cart'),
      isToday: input.isToday ?? dateStr.toLowerCase().includes('today'),
      isCycleAggregate: false,
    };

    setTransactions((prev) => [newTx, ...prev]);
  };

  const updateTransaction = (id: string, updates: Partial<Transaction>) => {
    setTransactions((prev) =>
      prev.map((tx) => {
        if (tx.id !== id) return tx;
        const nextCat = updates.category ?? tx.category;
        const nextDate = updates.date ?? tx.date;
        return {
          ...tx,
          ...updates,
          subtitle:
            updates.subtitle ?? `${nextCat} · ${nextDate}`,
        };
      })
    );
  };

  const deleteTransaction = (id: string) => {
    setTransactions((prev) => prev.filter((tx) => tx.id !== id));
  };

  const addBill = (input: NewBillInput) => {
    const cleanAmount = Math.abs(Number(input.amount) || 0);
    if (cleanAmount <= 0 || !input.merchant.trim()) return;

    const nowIso = new Date().toISOString();
    const newBill: Bill = {
      id: `b-${Date.now()}`,
      merchant: input.merchant.trim(),
      amount: Number(cleanAmount.toFixed(2)),
      currency: 'USD',
      dueDate: input.dueDate.trim() || 'Due Oct 31',
      dueBadgeLabel: input.dueBadgeLabel,
      isDueTomorrow: Boolean(input.isDueTomorrow),
      isAutoPay: Boolean(input.isAutoPay),
      paymentMethodLabel:
        input.paymentMethodLabel || (input.isAutoPay ? 'Direct Debit' : 'Review'),
      category: input.category || 'utilities',
      isPaid: false,
      iconName: input.iconName || 'bolt',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setBills((prev) => [...prev, newBill]);
  };

  const updateBill = (id: string, updates: Partial<Bill>) => {
    setBills((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
              ...b,
              ...updates,
              updatedAt: new Date().toISOString(),
            }
          : b
      )
    );
  };

  const deleteBill = (id: string) => {
    setBills((prev) => prev.filter((b) => b.id !== id));
  };

  const payBill = (id: string) => {
    const targetBill = bills.find((b) => b.id === id);
    if (!targetBill || targetBill.isPaid) return;

    setBills((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
              ...b,
              isPaid: true,
              paidAt: 'Today',
              isDueTomorrow: false,
            }
          : b
      )
    );

    // Prevent accidental double-counting if a transaction linked to this bill already exists
    setTransactions((prev) => {
      if (prev.some((tx) => tx.linkedBillId === id)) {
        return prev;
      }
      const billTx: Transaction = {
        id: `tx-bill-${id}`,
        linkedBillId: id,
        title: targetBill.merchant,
        merchant: targetBill.merchant,
        subtitle: `Bill Payment · Today, Just now`,
        amount: targetBill.amount,
        currency: targetBill.currency || 'USD',
        category: 'Utilities',
        transactionType: 'debit',
        date: 'Today, Just now',
        monthKey: '2024-10',
        weekBucket: 4,
        iconName: 'bolt',
        isToday: true,
      };
      return [billTx, ...prev];
    });
  };

  const setBudgetLimit = (newLimit: number) => {
    setBudgetLimitState(Math.max(0, Number.isFinite(newLimit) ? newLimit : 0));
  };

  const dismissInsight = () => {
    setHasInsightDismissed(true);
  };

  const rescheduleConflictingMeeting = () => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === 't-8'
          ? { ...t, timeSlot: '6:30 PM', dueLabel: 'Due 6:30 PM' }
          : t
      )
    );
    setEvents((prev) =>
      prev.map((e) =>
        e.id === 'e-4'
          ? {
              ...e,
              startTime: '6:30 PM',
              endTime: '7:30 PM',
              displayStartTime: '06:30',
              displayEndTime: '07:30 PM',
            }
          : e
      )
    );
    setIsInsightRescheduled(true);
  };

  const markNotificationsRead = () => {
    setUnreadNotificationsCount(0);
  };

  const applyBentoAction = (actionId: string) => {
    const targetMsg = chatMessages.find(
      (m) => m.bentoAction && m.bentoAction.id === actionId
    );
    const action = targetMsg?.bentoAction;
    if (!action || action.applied) return;

    setChatMessages((prev) =>
      prev.map((m) =>
        m.bentoAction && m.bentoAction.id === actionId
          ? {
              ...m,
              bentoAction: {
                ...m.bentoAction,
                applied: true,
                cancelled: false,
              },
            }
          : m
      )
    );

    if (action.type === 'schedule_adjust') {
      rescheduleConflictingMeeting();
    } else if (action.type === 'bill_preauthorize') {
      payBill(action.targetEntityId || 'b-1');
    } else if (action.type === 'complete_task' && action.targetEntityId) {
      toggleTask(action.targetEntityId);
    } else if (action.type === 'create_task' && action.payloadTitle) {
      addTask({
        title: action.payloadTitle,
        domain: 'personal',
        projectTag: 'Routine',
        priority: 'medium',
        ritualTime: 'evening',
        scheduleBucket: 'today',
        timeSlot: '6:00 PM',
        dueLabel: 'Due 6:00 PM',
        isRoutine: true,
      });
    }
  };

  const cancelBentoAction = (actionId: string) => {
    setChatMessages((prev) =>
      prev.map((m) =>
        m.bentoAction && m.bentoAction.id === actionId
          ? {
              ...m,
              bentoAction: {
                ...m.bentoAction,
                cancelled: true,
              },
            }
          : m
      )
    );
  };

  const sendChatMessage = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const nowTime = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: nowTime,
    };

    setChatMessages((prev) => [...prev, userMsg]);
    setIsAssistantThinking(true);

    const snapshot = {
      userName: user.name,
      tasks,
      priorityTasks,
      activeTasksCount,
      completedTasksCount,
      totalTasksCount,
      momentumPercentage,
      events,
      meetingsCount,
      bills,
      subscriptions,
      budgetLimit,
      currentSpending,
      monthlyIncome,
      netSavings,
    };

      setTimeout(() => {
      const replyTime = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      const replyMsg = generateAssistantResponse(trimmed, snapshot, replyTime);
      setChatMessages((prev) => [...prev, replyMsg]);
      setIsAssistantThinking(false);
    }, 380);
  };

  const updateUserProfile = (updates: Partial<UserProfile>) => {
    setUser((prev) => {
      const nextProfile: UserProfile = {
        ...prev,
        ...updates,
      };
      persistProfile(nextProfile);
      return nextProfile;
    });

    // If focusModeTriggers is toggled, reflect on today's deep-work block
    if (typeof updates.focusModeTriggers === 'boolean') {
      const focusEnabled = updates.focusModeTriggers;
      setEvents((prev) =>
        prev.map((e) =>
          e.isDeepWork
            ? {
                ...e,
                focusModeOn: focusEnabled,
                footerRightLabel: focusEnabled ? 'Focus Mode On' : 'Focus Mode Off',
                location: focusEnabled
                  ? 'Do Not Disturb activated automatically'
                  : 'Manual focus mode',
              }
            : e
        )
      );
    }
  };

  const toggleConnectedAccount = (integrationId: string) => {
    setUser((prev) => {
      const nextAccounts = prev.connectedAccounts.map((acc) =>
        acc.id === integrationId ? { ...acc, connected: !acc.connected } : acc
      );
      const nextProfile: UserProfile = {
        ...prev,
        connectedAccounts: nextAccounts,
      };
      persistProfile(nextProfile);
      return nextProfile;
    });
  };

  const clearCompanionHistory = () => {
    setChatMessages([
      {
        id: `msg-reset-${Date.now()}`,
        sender: 'assistant',
        text: 'Local conversation history has been cleared on this device. How can I help you organize your day?',
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ]);
  };

  const resetProfileAndPreferences = () => {
    setUser(initialUser);
    persistProfile(initialUser);
    setTasks(initialTasks);
    setEvents(initialEvents);
    setBills(initialBills);
    setTransactions(initialTransactions);
    setChatMessages(initialChatMessages);
    setHasInsightDismissed(false);
    setIsInsightRescheduled(false);
    setUnreadNotificationsCount(2);
    setBudgetLimitState(3800);
  };

  const exportLifeDataJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      appVersion: 'LifeOS v2.4.0 (Build 412)',
      storageMode: 'local-first-on-device',
      profile: user,
      summary: {
        tasksCount: tasks.length,
        eventsCount: events.length,
        billsCount: bills.length,
        transactionsCount: transactions.length,
        budgetLimit,
      },
      tasks,
      events,
      bills,
      transactions,
    };
    return JSON.stringify(payload, null, 2);
  };

  return (
    <LifeOSContext.Provider
      value={{
        user,
        tasks,
        priorityTasks,
        events,
        bills,
        transactions,
        subscriptions,
        chatMessages,
        isAssistantThinking,
        hasInsightDismissed,
        isInsightRescheduled,
        unreadNotificationsCount,
        budgetLimit,
        currentSpending,
        monthlyIncome,
        netSavings,
        todaySpent,
        meetingsCount,
        dueTomorrowCount,
        activeTasksCount,
        completedTasksCount,
        totalTasksCount,
        remainingTodayCount,
        upcomingTasksCount,
        completedHistoryCount,
        momentumPercentage,
        toggleTask,
        addTask,
        updateTask,
        deleteTask,
        toggleSubtask,
        addEvent,
        updateEvent,
        deleteEvent,
        addTransaction,
        updateTransaction,
        deleteTransaction,
        addBill,
        updateBill,
        deleteBill,
        payBill,
        setBudgetLimit,
        dismissInsight,
        rescheduleConflictingMeeting,
        markNotificationsRead,
        applyBentoAction,
        cancelBentoAction,
        sendChatMessage,
        updateUserProfile,
        toggleConnectedAccount,
        clearCompanionHistory,
        resetProfileAndPreferences,
        exportLifeDataJson,
      }}
    >
      {children}
    </LifeOSContext.Provider>
  );
};

export const useLifeOS = () => {
  const context = useContext(LifeOSContext);
  if (!context) {
    throw new Error('useLifeOS must be used within a LifeOSProvider');
  }
  return context;
};
