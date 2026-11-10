import React, { createContext, useContext, useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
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
import { Colors } from '../constants/theme';
import {
  calculateMonthlyFinancials,
  executePayBill,
  executeUpdateBill,
  executeDeleteBill,
  executeDeleteTransaction,
  executeUpdateTransaction,
} from '../utils/financeUtils';
import { generateAssistantResponse } from '../services/assistantService';
import {
  initialUser,
  initialTasks,
  initialEvents,
  initialBills,
  initialSubscriptions,
  initialTransactions,
  initialChatMessages,
  INITIAL_BUDGET_LIMIT,
  INITIAL_HAS_INSIGHT_DISMISSED,
  INITIAL_IS_INSIGHT_RESCHEDULED,
  INITIAL_UNREAD_NOTIFICATIONS_COUNT,
  getInitialAppState,
  LifeOSPersistedState,
} from '../data/seedData';
import {
  loadPersistedState,
  savePersistedState,
  clearAllPersistedState,
  CURRENT_SCHEMA_VERSION,
} from '../services/persistenceService';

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

export interface NewSubscriptionInput {
  name: string;
  monthlyCost: number;
  priceLabel?: string;
  iconType?: SubscriptionService['iconType'];
  tone?: SubscriptionService['tone'];
  isActive?: boolean;
  cycleInterval?: 'monthly' | 'yearly';
  billingPeriodCost?: number;
}

interface LifeOSContextType {
  isHydrated: boolean;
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
  addSubscription: (input: NewSubscriptionInput) => void;
  updateSubscription: (id: string, updates: Partial<SubscriptionService>) => void;
  deleteSubscription: (id: string) => void;
  toggleSubscriptionStatus: (id: string) => void;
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

const LifeOSContext = createContext<LifeOSContextType | undefined>(undefined);

export const LifeOSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [user, setUser] = useState<UserProfile>(initialUser);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [events, setEvents] = useState<CalendarEvent[]>(initialEvents);
  const [bills, setBills] = useState<Bill[]>(initialBills);
  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [subscriptions, setSubscriptions] = useState<SubscriptionService[]>(initialSubscriptions);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(initialChatMessages);
  const [isAssistantThinking, setIsAssistantThinking] = useState<boolean>(false);
  const [hasInsightDismissed, setHasInsightDismissed] = useState<boolean>(INITIAL_HAS_INSIGHT_DISMISSED);
  const [isInsightRescheduled, setIsInsightRescheduled] = useState<boolean>(INITIAL_IS_INSIGHT_RESCHEDULED);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(
    INITIAL_UNREAD_NOTIFICATIONS_COUNT
  );
  const [budgetLimit, setBudgetLimitState] = useState<number>(INITIAL_BUDGET_LIMIT);

  const saveGenerationRef = useRef(0);
  const isResettingRef = useRef(false);

  // Synchronous refs for stable callbacks to read latest state without churning callback identities
  const billsRef = useRef(bills);
  billsRef.current = bills;
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const subscriptionsRef = useRef(subscriptions);
  subscriptionsRef.current = subscriptions;
  const userRef = useRef(user);
  userRef.current = user;

  const latestAssistantSnapshotRef = useRef({
    userName: initialUser.name,
    tasks: initialTasks,
    priorityTasks: initialTasks.filter((t) => t.isPriority),
    activeTasksCount: initialTasks.filter((t) => !t.completed).length,
    completedTasksCount: 0,
    totalTasksCount: initialTasks.length,
    momentumPercentage: 0,
    events: initialEvents,
    meetingsCount: 0,
    bills: initialBills,
    subscriptions: initialSubscriptions,
    budgetLimit: INITIAL_BUDGET_LIMIT,
    currentSpending: 0,
    monthlyIncome: 0,
    netSavings: 0,
  });

  // Hydrate application state from persistence on mount
  useEffect(() => {
    let isMounted = true;
    const hydrate = async () => {
      try {
        const result = await loadPersistedState();
        if (isMounted) {
          setUser(result.state.user);
          setTasks(result.state.tasks);
          setEvents(result.state.events);
          setBills(result.state.bills);
          setTransactions(result.state.transactions);
          setSubscriptions(result.state.subscriptions);
          setChatMessages(result.state.chatMessages);
          setBudgetLimitState(result.state.budgetLimit);
          setHasInsightDismissed(result.state.hasInsightDismissed);
          setIsInsightRescheduled(result.state.isInsightRescheduled);
          setUnreadNotificationsCount(result.state.unreadNotificationsCount);
          setIsHydrated(true);
        }
      } catch (err) {
        console.warn('[LifeOSContext] Error during hydration, fallback to seed state.', err);
        if (isMounted) {
          setIsHydrated(true);
        }
      }
    };

    hydrate();
    return () => {
      isMounted = false;
    };
  }, []);

  // Safe debounced persistence: only saves when hydrated and not resetting
  useEffect(() => {
    if (!isHydrated || isResettingRef.current) return;

    const currentGen = ++saveGenerationRef.current;
    const timer = setTimeout(async () => {
      if (currentGen !== saveGenerationRef.current || isResettingRef.current) {
        return;
      }
      const snapshot: LifeOSPersistedState = {
        version: CURRENT_SCHEMA_VERSION,
        lastSavedAt: new Date().toISOString(),
        user,
        tasks,
        events,
        bills,
        transactions,
        subscriptions,
        chatMessages,
        budgetLimit,
        hasInsightDismissed,
        isInsightRescheduled,
        unreadNotificationsCount,
      };
      await savePersistedState(snapshot);
    }, 300);

    return () => clearTimeout(timer);
  }, [
    isHydrated,
    user,
    tasks,
    events,
    bills,
    transactions,
    subscriptions,
    chatMessages,
    budgetLimit,
    hasInsightDismissed,
    isInsightRescheduled,
    unreadNotificationsCount,
  ]);

  const priorityTasks = useMemo(
    () => tasks.filter((t) => t.isPriority),
    [tasks]
  );

  // Active uncompleted tasks across all buckets (Today + Upcoming)
  const activeTasksCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  // Today scope: tasks scheduled for today or daily goals
  const todayTasks = useMemo(
    () => tasks.filter((t) => t.scheduleBucket === 'today' || t.isDailyGoal),
    [tasks]
  );

  const totalTasksCount = useMemo(
    () => todayTasks.length,
    [todayTasks]
  );

  const completedTasksCount = useMemo(
    () => todayTasks.filter((t) => t.completed).length,
    [todayTasks]
  );

  const remainingTodayCount = useMemo(
    () => Math.max(0, totalTasksCount - completedTasksCount),
    [totalTasksCount, completedTasksCount]
  );

  // Upcoming scope: scheduled future tasks without artificial offsets
  const upcomingTasksCount = useMemo(
    () => tasks.filter((t) => t.scheduleBucket === 'upcoming' && !t.completed).length,
    [tasks]
  );

  // Completed history scope: all completed tasks across the app without artificial offsets
  const completedHistoryCount = useMemo(
    () => tasks.filter((t) => t.completed).length,
    [tasks]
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

  const meetingsCount = useMemo(
    () => events.filter((e) => e.date === '2024-10-24').length,
    [events]
  );

  const dueTomorrowCount = useMemo(
    () => bills.filter((b) => b.isDueTomorrow && !b.isPaid).length,
    [bills]
  );

  latestAssistantSnapshotRef.current = {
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

  const toggleTask = useCallback((id: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === id) {
          const nextCompleted = !t.completed;
          return {
            ...t,
            completed: nextCompleted,
            completedAt: nextCompleted
              ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : undefined,
          };
        }
        return t;
      })
    );
  }, []);

  const addTask = useCallback((input: NewTaskInput) => {
    const newTask: Task = {
      id: `task-${Date.now()}`,
      title: input.title,
      description: input.description,
      domain: input.domain,
      projectTag: input.projectTag || 'General',
      priority: input.priority,
      ritualTime: input.ritualTime,
      scheduleBucket: input.scheduleBucket || 'today',
      showOnTodayView: input.scheduleBucket === 'today' || !input.scheduleBucket,
      isDailyGoal: input.scheduleBucket === 'today' || !input.scheduleBucket,
      completed: false,
      isPriority: input.isPriority || input.priority === 'high',
      isRoutine: input.isRoutine || false,
      timeSlot: input.timeSlot,
      dueLabel: input.dueLabel || 'Today',
      createdAt: new Date().toISOString(),
    };
    setTasks((prev) => [newTask, ...prev]);
  }, []);

  const updateTask = useCallback((id: string, updates: Partial<Task>) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...updates, updatedAt: new Date().toISOString() } : t))
    );
  }, []);

  const deleteTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toggleSubtask = useCallback((taskId: string, subtaskId: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === taskId && t.checklist) {
          const updatedChecklist = t.checklist.map((st) =>
            st.id === subtaskId ? { ...st, completed: !st.completed } : st
          );
          const completedCount = updatedChecklist.filter((st) => st.completed).length;
          return {
            ...t,
            checklist: updatedChecklist,
            checklistCompleted: completedCount,
          };
        }
        return t;
      })
    );
  }, []);

  const addEvent = useCallback((input: NewCalendarEventInput) => {
    const newEvent: CalendarEvent = {
      id: `event-${Date.now()}`,
      title: input.title,
      calendarTitle: input.title,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      displayStartTime: input.displayStartTime || input.startTime.replace(/\s*[AP]M$/i, ''),
      displayEndTime: input.displayEndTime || input.endTime,
      durationMinutes: input.durationMinutes || 60,
      category: input.category,
      tagLabel: input.tagLabel || (input.category.charAt(0).toUpperCase() + input.category.slice(1)),
      location: input.location,
      roomLabel: input.roomLabel,
      headerRightLabel: input.headerRightLabel,
      footerLeftLabel: input.footerLeftLabel,
      footerRightLabel: input.footerRightLabel,
      hasVideoCall: input.hasVideoCall,
      videoProvider: input.videoProvider,
      isDeepWork: input.isDeepWork,
      focusModeOn: input.focusModeOn,
      createdAt: new Date().toISOString(),
    };
    setEvents((prev) => [...prev, newEvent]);
  }, []);

  const updateEvent = useCallback((id: string, updates: Partial<CalendarEvent>) => {
    setEvents((prev) =>
      prev.map((e) => (e.id === id ? { ...e, ...updates, updatedAt: new Date().toISOString() } : e))
    );
  }, []);

  const deleteEvent = useCallback((id: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const addTransaction = useCallback((input: NewTransactionInput) => {
    const newTx: Transaction = {
      id: `tx-${Date.now()}`,
      title: input.title,
      merchant: input.merchant || input.title,
      subtitle: `${input.category} · ${input.date || 'Today, just now'}`,
      badgeLabel: input.badgeLabel,
      amount: input.amount,
      currency: 'USD',
      category: input.category,
      transactionType: input.transactionType,
      date: input.date || 'Today, just now',
      monthKey: input.monthKey || '2024-10',
      weekBucket: input.weekBucket || 4,
      iconName: input.iconName || 'cart',
      isToday: input.isToday !== undefined ? input.isToday : true,
    };
    setTransactions((prev) => [newTx, ...prev]);
  }, []);

  const updateTransaction = useCallback((id: string, updates: Partial<Transaction>) => {
    const result = executeUpdateTransaction(billsRef.current, transactionsRef.current, id, updates);
    setBills(result.bills);
    setTransactions(result.transactions);
  }, []);

  const deleteTransaction = useCallback((id: string) => {
    const result = executeDeleteTransaction(billsRef.current, transactionsRef.current, id);
    setBills(result.bills);
    setTransactions(result.transactions);
  }, []);

  const addBill = useCallback((input: NewBillInput) => {
    const newBill: Bill = {
      id: `bill-${Date.now()}`,
      merchant: input.merchant,
      amount: input.amount,
      currency: 'USD',
      dueDate: input.dueDate,
      dueBadgeLabel: input.dueBadgeLabel,
      isDueTomorrow: input.isDueTomorrow || false,
      isAutoPay: input.isAutoPay || false,
      paymentMethodLabel: input.paymentMethodLabel || 'Review',
      category: input.category,
      isPaid: false,
      iconName: input.iconName || 'bolt',
      createdAt: new Date().toISOString(),
    };
    setBills((prev) => [newBill, ...prev]);
  }, []);

  const updateBill = useCallback((id: string, updates: Partial<Bill>) => {
    const result = executeUpdateBill(billsRef.current, transactionsRef.current, id, updates);
    setBills(result.bills);
    setTransactions(result.transactions);
  }, []);

  const deleteBill = useCallback((id: string) => {
    const result = executeDeleteBill(billsRef.current, transactionsRef.current, id);
    setBills(result.bills);
    setTransactions(result.transactions);
  }, []);

  const payBill = useCallback((id: string) => {
    const result = executePayBill(billsRef.current, transactionsRef.current, id);
    setBills(result.bills);
    setTransactions(result.transactions);
  }, []);

  const addSubscription = useCallback((input: NewSubscriptionInput) => {
    const cost = Math.max(0, Number(input.monthlyCost) || 0);
    const newSub: SubscriptionService = {
      id: `sub-${Date.now()}`,
      name: input.name.trim(),
      monthlyCost: cost,
      priceLabel: input.priceLabel || `$${cost.toFixed(2)}/mo`,
      iconType: input.iconType || 'cloud',
      tone: input.tone || 'neutral',
      isActive: input.isActive !== undefined ? input.isActive : true,
      cycleInterval: input.cycleInterval || 'monthly',
      billingPeriodCost: input.billingPeriodCost,
      createdAt: new Date().toISOString(),
    };
    setSubscriptions((prev) => [...prev, newSub]);
  }, []);

  const updateSubscription = useCallback((id: string, updates: Partial<SubscriptionService>) => {
    setSubscriptions((prev) =>
      prev.map((s) => {
        if (s.id === id) {
          const updated = { ...s, ...updates, updatedAt: new Date().toISOString() };
          if (updates.monthlyCost !== undefined && !updates.priceLabel) {
            updated.priceLabel = `$${updates.monthlyCost.toFixed(2)}/mo`;
          }
          return updated;
        }
        return s;
      })
    );
  }, []);

  const deleteSubscription = useCallback((id: string) => {
    setSubscriptions((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const toggleSubscriptionStatus = useCallback((id: string) => {
    setSubscriptions((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              isActive: s.isActive === false,
              updatedAt: new Date().toISOString(),
            }
          : s
      )
    );
  }, []);

  const setBudgetLimit = useCallback((newLimit: number) => {
    setBudgetLimitState(newLimit);
  }, []);

  const dismissInsight = useCallback(() => {
    setHasInsightDismissed(true);
  }, []);

  const rescheduleConflictingMeeting = useCallback(() => {
    setIsInsightRescheduled(true);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === 't-8'
          ? {
              ...t,
              timeSlot: '7:45 PM',
              dueLabel: 'Due 7:45 PM (Rescheduled)',
            }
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
              headerRightLabel: 'Court 3 · Confirmed',
            }
          : e
      )
    );
  }, []);

  const markNotificationsRead = useCallback(() => {
    setUnreadNotificationsCount(0);
  }, []);

  const applyBentoAction = useCallback(
    (actionId: string) => {
      setChatMessages((prev) =>
        prev.map((msg) => {
          if (msg.bentoAction && msg.bentoAction.id === actionId) {
            const action = msg.bentoAction;

            if (action.type === 'schedule_adjust') {
              rescheduleConflictingMeeting();
            } else if (action.type === 'bill_preauthorize' && action.targetEntityId) {
              payBill(action.targetEntityId);
            } else if (action.type === 'complete_task' && action.targetEntityId) {
              const targetId = action.targetEntityId;
              setTasks((prevTasks) =>
                prevTasks.map((t) => {
                  if (t.id === targetId) {
                    if (t.completed) return t; // Idempotent: already completed
                    return {
                      ...t,
                      completed: true,
                      completedAt:
                        t.completedAt ||
                        new Date().toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      updatedAt: new Date().toISOString(),
                    };
                  }
                  return t;
                })
              );
            } else if (action.type === 'create_task') {
              addTask({
                title: action.payloadTitle || 'Follow-up Task',
                domain: 'personal',
                priority: 'medium',
                ritualTime: 'evening',
                scheduleBucket: 'today',
              });
            }

            return {
              ...msg,
              bentoAction: {
                ...action,
                applied: true,
                cancelled: false,
              },
            };
          }
          return msg;
        })
      );
    },
    [rescheduleConflictingMeeting, payBill, addTask]
  );

  const cancelBentoAction = useCallback((actionId: string) => {
    setChatMessages((prev) =>
      prev.map((msg) => {
        if (msg.bentoAction && msg.bentoAction.id === actionId) {
          return {
            ...msg,
            bentoAction: {
              ...msg.bentoAction,
              cancelled: true,
              applied: false,
            },
          };
        }
        return msg;
      })
    );
  }, []);

  const sendChatMessage = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const userMessageId = `msg-user-${Date.now()}`;
    const userMessage: ChatMessage = {
      id: userMessageId,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setChatMessages((prev) => [...prev, userMessage]);
    setIsAssistantThinking(true);

    const snapshot = latestAssistantSnapshotRef.current;

    setTimeout(() => {
      const replyTime = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      const response = generateAssistantResponse(trimmed, snapshot, replyTime);
      setChatMessages((prev) => [...prev, response]);
      setIsAssistantThinking(false);
    }, 380);
  }, []);

  const updateUserProfile = useCallback((updates: Partial<UserProfile>) => {
    setUser((prev) => ({
      ...prev,
      ...updates,
      activeDomains:
        Array.isArray(updates.activeDomains) && updates.activeDomains.length > 0
          ? updates.activeDomains
          : prev.activeDomains,
      connectedAccounts:
        Array.isArray(updates.connectedAccounts) && updates.connectedAccounts.length > 0
          ? updates.connectedAccounts
          : prev.connectedAccounts,
    }));

    if (updates.focusModeTriggers !== undefined) {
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
  }, []);

  const toggleConnectedAccount = useCallback((integrationId: string) => {
    setUser((prev) => {
      const nextAccounts = prev.connectedAccounts.map((acc) =>
        acc.id === integrationId ? { ...acc, connected: !acc.connected } : acc
      );
      return {
        ...prev,
        connectedAccounts: nextAccounts,
      };
    });
  }, []);

  const clearCompanionHistory = useCallback(() => {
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
  }, []);

  const resetProfileAndPreferences = useCallback(async () => {
    isResettingRef.current = true;
    saveGenerationRef.current++; // invalidates any pending debounced writes

    await clearAllPersistedState();

    const fresh = getInitialAppState();
    setUser(fresh.user);
    setTasks(fresh.tasks);
    setEvents(fresh.events);
    setBills(fresh.bills);
    setTransactions(fresh.transactions);
    setSubscriptions(fresh.subscriptions);
    setChatMessages(fresh.chatMessages);
    setHasInsightDismissed(fresh.hasInsightDismissed);
    setIsInsightRescheduled(fresh.isInsightRescheduled);
    setUnreadNotificationsCount(fresh.unreadNotificationsCount);
    setBudgetLimitState(fresh.budgetLimit);

    setTimeout(() => {
      isResettingRef.current = false;
    }, 100);
  }, []);

  const exportLifeDataJson = useCallback(() => {
    const currentTasks = tasksRef.current;
    const currentEvents = eventsRef.current;
    const currentBills = billsRef.current;
    const currentTransactions = transactionsRef.current;
    const currentSubs = subscriptionsRef.current;
    const currentUser = userRef.current;

    const payload = {
      exportedAt: new Date().toISOString(),
      appVersion: 'LifeOS v2.4.0 (Build 412)',
      storageMode: 'local-first-on-device',
      profile: currentUser,
      summary: {
        tasksCount: currentTasks.length,
        eventsCount: currentEvents.length,
        billsCount: currentBills.length,
        transactionsCount: currentTransactions.length,
        subscriptionsCount: currentSubs.length,
        budgetLimit,
      },
      tasks: currentTasks,
      events: currentEvents,
      bills: currentBills,
      transactions: currentTransactions,
      subscriptions: currentSubs,
    };
    return JSON.stringify(payload, null, 2);
  }, [budgetLimit]);

  // Memoize the full context value to prevent unnecessary consumer re-renders
  const contextValue = useMemo<LifeOSContextType>(
    () => ({
      isHydrated,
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
      addSubscription,
      updateSubscription,
      deleteSubscription,
      toggleSubscriptionStatus,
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
    }),
    [
      isHydrated,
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
      addSubscription,
      updateSubscription,
      deleteSubscription,
      toggleSubscriptionStatus,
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
    ]
  );

  return (
    <LifeOSContext.Provider value={contextValue}>
      {!isHydrated ? (
        <View style={styles.hydrationLoadingContainer}>
          <ActivityIndicator size="small" color={Colors.primary} />
        </View>
      ) : (
        children
      )}
    </LifeOSContext.Provider>
  );
};

const styles = StyleSheet.create({
  hydrationLoadingContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export const useLifeOS = () => {
  const context = useContext(LifeOSContext);
  if (!context) {
    throw new Error('useLifeOS must be used within a LifeOSProvider');
  }
  return context;
};
