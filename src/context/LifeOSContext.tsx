import React, { createContext, useContext, useState, useMemo } from 'react';
import {
  Task,
  CalendarEvent,
  Bill,
  Transaction,
  UserProfile,
  ChatMessage,
} from '../types';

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

interface LifeOSContextType {
  user: UserProfile;
  tasks: Task[];
  priorityTasks: Task[];
  events: CalendarEvent[];
  bills: Bill[];
  transactions: Transaction[];
  chatMessages: ChatMessage[];
  hasInsightDismissed: boolean;
  isInsightRescheduled: boolean;
  unreadNotificationsCount: number;
  budgetLimit: number;
  currentSpending: number;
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
  payBill: (id: string) => void;
  dismissInsight: () => void;
  rescheduleConflictingMeeting: () => void;
  markNotificationsRead: () => void;
  applyBentoAction: (actionId: string) => void;
  sendChatMessage: (text: string) => void;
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
  {
    id: 'e-1',
    title: 'Weekly Leadership Alignment',
    startTime: '9:00 AM',
    endTime: '9:45 AM',
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'work',
    location: 'Virtual Studio Room A',
    hasVideoCall: true,
    attendees: ['Sarah K.', 'Liam D.'],
  },
  {
    id: 'e-2',
    title: 'Design Sprint Sync with Studio Team',
    startTime: '11:30 AM',
    endTime: '12:30 PM',
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'work',
    location: 'Meet / Studio A',
    hasVideoCall: true,
    attendees: ['Marcus L.', 'Elena V.', 'You'],
  },
  {
    id: 'e-3',
    title: 'Deep Work Block (Focus Mode)',
    description: 'Do Not Disturb activated automatically',
    startTime: '3:00 PM',
    endTime: '5:00 PM',
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'deep-work',
    isDeepWork: true,
    location: 'Do Not Disturb activated automatically',
  },
  {
    id: 'e-4',
    title: 'Tennis with Marcus',
    startTime: '5:30 PM',
    endTime: '6:30 PM',
    date: '2024-10-24',
    monthShort: 'OCT',
    dayNumber: '24',
    category: 'health',
    location: 'Riverside Club Court 2',
  },
];

const initialBills: Bill[] = [
  {
    id: 'b-1',
    merchant: 'Nordic Clean Energy',
    amount: 128.4,
    currency: 'USD',
    dueDate: 'Due tomorrow, Oct 25',
    isDueTomorrow: true,
    category: 'utilities',
    isPaid: false,
    iconName: 'bolt',
  },
  {
    id: 'b-2',
    merchant: 'Google One & Cloud Suite',
    amount: 19.99,
    currency: 'USD',
    dueDate: 'Due in 3 days, Oct 27',
    isDueTomorrow: false,
    category: 'software',
    isPaid: false,
    isSubscription: true,
    cycleInterval: 'monthly',
    iconName: 'cloud',
  },
  {
    id: 'b-3',
    merchant: 'Equinox Health & Fitness',
    amount: 195.0,
    currency: 'USD',
    dueDate: 'Due in 6 days, Oct 30',
    isDueTomorrow: false,
    category: 'fitness',
    isPaid: false,
    isSubscription: true,
    cycleInterval: 'monthly',
    iconName: 'activity',
  },
];

const initialTransactions: Transaction[] = [
  {
    id: 'tx-1',
    title: 'Artisan Roast Coffee & Pastry',
    merchant: 'Blue Bottle Coffee',
    amount: 14.5,
    currency: 'USD',
    category: 'Dining',
    transactionType: 'debit',
    date: 'Today, 8:15 AM',
    isToday: true,
  },
  {
    id: 'tx-2',
    title: 'Organic Farmers Market',
    merchant: 'Green Valley Market',
    amount: 28.0,
    currency: 'USD',
    category: 'Groceries',
    transactionType: 'debit',
    date: 'Today, 9:20 AM',
    isToday: true,
  },
];

const initialChatMessages: ChatMessage[] = [
  {
    id: 'msg-1',
    sender: 'user',
    text: 'Help me organise my week.',
    timestamp: '09:12 AM',
  },
  {
    id: 'msg-2',
    sender: 'assistant',
    text: 'I reviewed your commitments for Thursday, Oct 24. You have a busy afternoon with back-to-back reviews.',
    timestamp: '09:12 AM',
    bentoAction: {
      id: 'ba-1',
      type: 'schedule_adjust',
      title: 'Optimal Deep Focus Reallocation',
      description: 'Move grocery delivery and workout to 6:30 PM to safeguard your 3:00 PM Deep Work block.',
      primaryActionLabel: 'Apply schedule adjustments',
      secondaryActionLabel: 'Customize',
      applied: false,
    },
  },
];

const initialUser: UserProfile = {
  name: 'Alex Mercer',
  email: 'alex.mercer@serene.life',
  avatarUrl:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuD9ysvzorDML4ySi_4zCS2xxNcWQlpKPilo2MIG8D19-q_4O5LpM8kaDApFE-1XBeQQ3it7UPkqIZTrbOOiJ22VyfrrtQH978BQN7JCss-XyqbXohHH97KFBe3XZhO7B9fgt0MTBzKXFpRMboQA-uhU65CCrgpqECoBx6NJagBnB6GrbKRm4v9JdIYkuJNF9T13zqysehebJd9gWrTYA8yZhqdKfAUP5V3_YqpTfVaW',
  tier: 'LifeOS Member',
  wakeTime: '7:30 AM',
  windDownTime: '10:00 PM',
  dailyRitualGoal: 8,
  themePreference: 'light',
  hapticsEnabled: true,
};

const LifeOSContext = createContext<LifeOSContextType | undefined>(undefined);

export const LifeOSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user] = useState<UserProfile>(initialUser);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [events, setEvents] = useState<CalendarEvent[]>(initialEvents);
  const [bills, setBills] = useState<Bill[]>(initialBills);
  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(initialChatMessages);
  const [hasInsightDismissed, setHasInsightDismissed] = useState<boolean>(false);
  const [isInsightRescheduled, setIsInsightRescheduled] = useState<boolean>(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(2);
  const [budgetLimit] = useState<number>(3800);
  const [baseMonthlySpend] = useState<number>(2437.5); // $2,437.50 + $42.50 today = $2,480.00

  const priorityTasks = useMemo(
    () => tasks.filter((t) => t.isPriority),
    [tasks]
  );

  // Active (uncompleted) tasks across all tasks: initially 8
  const activeTasksCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  // Completed tasks: initially 5
  const completedTasksCount = useMemo(
    () => tasks.filter((t) => t.completed).length,
    [tasks]
  );

  // Daily goal tasks count: initially 8 (5 completed morning + 3 afternoon priority),
  // dynamically adjusting when today tasks are added or deleted
  const totalTasksCount = useMemo(() => {
    const dailyGoalCount = tasks.filter(
      (t) => t.isDailyGoal || (t.scheduleBucket === 'today' && t.completed)
    ).length;
    return Math.max(dailyGoalCount, completedTasksCount);
  }, [tasks, completedTasksCount]);

  // Remaining tasks for today: initially 3 (8 - 5)
  const remainingTodayCount = useMemo(
    () => Math.max(0, totalTasksCount - completedTasksCount),
    [totalTasksCount, completedTasksCount]
  );

  // Upcoming badge count: initially 9 (8 active + 1 scheduled recurring commitment)
  const upcomingTasksCount = useMemo(
    () => activeTasksCount + 1,
    [activeTasksCount]
  );

  // Completed history badge count: initially 14 (9 earlier this week + 5 completed today)
  const completedHistoryCount = useMemo(
    () => 9 + completedTasksCount,
    [completedTasksCount]
  );

  const momentumPercentage = useMemo(
    () => (totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0),
    [completedTasksCount, totalTasksCount]
  );

  const todaySpent = useMemo(
    () =>
      transactions
        .filter((tx) => tx.isToday && tx.transactionType === 'debit')
        .reduce((sum, tx) => sum + tx.amount, 0),
    [transactions]
  );

  const currentSpending = useMemo(
    () => baseMonthlySpend + todaySpent,
    [baseMonthlySpend, todaySpent]
  );

  const meetingsCount = useMemo(
    () => events.filter((e) => e.category === 'work').length,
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
            }
          : b
      )
    );

    setTransactions((prev) => [
      {
        id: `tx-bill-${Date.now()}`,
        title: targetBill.merchant,
        merchant: targetBill.merchant,
        amount: targetBill.amount,
        currency: 'USD',
        category: 'Utilities',
        transactionType: 'debit',
        date: 'Just now',
        isToday: true,
      },
      ...prev,
    ]);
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
          ? { ...e, startTime: '6:30 PM', endTime: '7:30 PM' }
          : e
      )
    );
    setIsInsightRescheduled(true);
  };

  const markNotificationsRead = () => {
    setUnreadNotificationsCount(0);
  };

  const applyBentoAction = (actionId: string) => {
    setChatMessages((prev) =>
      prev.map((m) =>
        m.bentoAction && m.bentoAction.id === actionId
          ? { ...m, bentoAction: { ...m.bentoAction, applied: true } }
          : m
      )
    );
    rescheduleConflictingMeeting();
  };

  const sendChatMessage = (text: string) => {
    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setChatMessages((prev) => [...prev, userMsg]);

    setTimeout(() => {
      const replyMsg: ChatMessage = {
        id: `msg-reply-${Date.now()}`,
        sender: 'assistant',
        text: `Understood, Alex. I've noted that for your day. Everything is aligned with your peaceful cadence.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setChatMessages((prev) => [...prev, replyMsg]);
    }, 600);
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
        chatMessages,
        hasInsightDismissed,
        isInsightRescheduled,
        unreadNotificationsCount,
        budgetLimit,
        currentSpending,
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
        payBill,
        dismissInsight,
        rescheduleConflictingMeeting,
        markNotificationsRead,
        applyBentoAction,
        sendChatMessage,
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
