import React, { createContext, useContext, useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import {
  Task,
  TaskSyncStatus,
  TaskSyncState,
  TaskTombstone,
  CalendarEvent,
  EventTombstone,
  CalendarEventCategory,
  Bill,
  Transaction,
  SubscriptionService,
  FinanceBudget,
  FinanceTombstone,
  UserProfile,
  ChatMessage,
  AIActionType,
  CopilotPendingActionState,
  AIPermissions,
  AIPermissionsUpdate,
  UserAIPreferences,
  ProfileModalType,
  isValidProfileModalType,
  CopilotSyncFeedback,
} from '../types';
import {
  AIApprovalAnswersMap,
  buildApprovalAnswersPrompt,
  buildRecommendationAcceptPrompt,
  parseBackendApprovalPrompt,
  parseBackendRecommendation,
  validateAllApprovalAnswers,
} from '../utils/aiCards';
import {
  AITaskComposerEditableFields,
  AITaskComposerState,
  buildActiveTaskDraftPayload,
  buildTaskComposerProposePayload,
  parseBackendTaskComposer,
  validateTaskComposerDraft,
} from '../utils/aiTaskComposer';
import { Colors } from '../constants/theme';
import {
  AIOperationTrace,
  applyCorrelatedTraceUpdate,
  cancelChatOperationTrace,
  completeChatOperationTrace,
  completeTaskComposerSubmitTrace,
  describePendingActionTarget,
  failChatOperationTrace,
  failTaskComposerSubmitTrace,
  finishPendingActionDecisionTrace,
  pruneOperationTraces,
  startChatOperationTrace,
  startPendingActionDecisionTrace,
  startTaskComposerSubmitTrace,
} from '../utils/aiActivityTrace';
import {
  calculateMonthlyFinancials,
  executePayBill,
  executeUpdateBill,
  executeDeleteBill,
  executeDeleteTransaction,
  executeUpdateTransaction,
} from '../utils/financeUtils';
import {
  AI_MAX_MESSAGE_LENGTH,
  AIConversationSummary,
  AIActionConfirmResponsePayload,
  ClassifiedAiError,
  DEFAULT_AI_PERMISSIONS,
  DEFAULT_AI_PREFERENCES,
  cancelAiAction,
  classifyAiActionError,
  classifyAiChatError,
  classifyTaskComposerError,
  clearAllAiConversations,
  confirmAiAction,
  deleteAiConversation,
  deriveCopilotSyncFeedback,
  formatAiSettingsError,
  getAiConversation,
  getAiPermissions,
  getAiPreferences,
  isPendingActionExpired,
  listAiConversations,
  mapBackendMessageToChatMessage,
  parseBackendPendingAction,
  proposeTaskFromComposer,
  sendAiChatMessage,
  updateAiPermissions as updateAiPermissionsApi,
  updateAiPreferences as updateAiPreferencesApi,
} from '../services/assistantService';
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
  stripEphemeralChatMessages,
  CURRENT_SCHEMA_VERSION,
} from '../services/persistenceService';
import type {
  UserResponse,
  LoginRequest,
  RegisterRequest,
} from '../services/authService';
import { apiClient } from '../services/apiClient';
import {
  restoreSession,
  loginAndLoadUser,
  registerAndLogin,
  logoutSession,
} from '../services/sessionService';
import { clearTokens } from '../services/tokenStorage';
import {
  getHasCompletedOnboarding,
  markOnboardingCompleted,
  preserveGuestOnboardingForUser,
  resetOnboardingStatus,
} from '../services/onboardingService';
import {
  generateStableTaskId,
  addTaskTombstone,
  pruneConfirmedTombstones,
  reconcileTasksWithServer,
  performFullSync,
  syncSingleTaskMutation,
  syncSingleTaskDeletion,
  reconcileConfirmedRemoteTask,
  FullSyncResult,
} from '../services/taskSyncEngine';
import {
  generateStableEventId,
  addEventTombstone,
  pruneConfirmedEventTombstones,
  reconcileEventsWithServer,
  performFullEventSync,
  syncSingleEventMutation,
  syncSingleEventDeletion,
  reconcileConfirmedRemoteEvent,
  reconcileConfirmedCalendarDeletion,
  FullEventSyncResult,
} from '../services/calendarSyncEngine';
import {
  DEFAULT_MONTHLY_BUDGET_CLIENT_ID,
  generateStableTransactionId,
  generateStableBillId,
  generateStableSubscriptionId,
  addFinanceTombstone,
  buildDefaultBudgetRecord,
  performFullFinanceSync,
  FullFinanceSyncResult,
} from '../services/financeSyncEngine';
import {
  pruneConfirmedSyncTombstones,
  reconcileSyncEntities,
} from '../services/syncUtils';
import { getDayNumber, getMonthShort } from '../utils/dateUtils';

export type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'unauthenticated';
export type { TaskSyncState };

function getNextEntityTimestamp(previousUpdatedAt?: string): string {
  const nowMs = Date.now();
  const prevMs = previousUpdatedAt ? Date.parse(previousUpdatedAt) : NaN;
  const nextMs = Number.isFinite(prevMs) && prevMs >= nowMs ? prevMs + 1 : nowMs;
  return new Date(nextMs).toISOString();
}

function applySingleEntitySyncUpdate<
  T extends { id: string; backendId?: number; updatedAt?: string; syncStatus?: TaskSyncStatus },
>(
  currentItems: T[],
  sentItem: T,
  status: 'synced' | 'pending' | 'validation_error' | 'auth_error',
  syncedItem: T
): { nextItems: T[]; nextEngineStatus: TaskSyncState } {
  if (status === 'synced') {
    const nextItems = currentItems.map((item) => {
      if (item.id !== sentItem.id) return item;
      // Never clobber a newer local edit that occurred while this request was in flight
      if (item.updatedAt !== sentItem.updatedAt) {
        return {
          ...item,
          backendId: syncedItem.backendId ?? item.backendId,
        };
      }
      return syncedItem;
    });
    const hasRemainingError = nextItems.some((item) => item.syncStatus === 'error');
    const hasRemainingPending = nextItems.some(
      (item) =>
        item.syncStatus === 'pending' ||
        (item.syncStatus === undefined && item.backendId === undefined)
    );
    return {
      nextItems,
      nextEngineStatus: hasRemainingError
        ? 'error'
        : hasRemainingPending
          ? 'offline'
          : 'synced',
    };
  }

  if (status === 'pending' || status === 'validation_error') {
    const nextItems = currentItems.map((item) =>
      item.id === sentItem.id && item.updatedAt === sentItem.updatedAt ? syncedItem : item
    );
    const hasRemainingError =
      status === 'validation_error' || nextItems.some((item) => item.syncStatus === 'error');
    return {
      nextItems,
      nextEngineStatus: hasRemainingError ? 'error' : 'offline',
    };
  }

  return {
    nextItems: currentItems,
    nextEngineStatus: 'error',
  };
}

function computeEngineStatusAfterDelete(
  remainingItems: ReadonlyArray<{ backendId?: number; syncStatus?: TaskSyncStatus }>,
  remainingTombstones: ReadonlyArray<unknown>,
  result: { status: 'deleted' | 'pending' | 'auth_error'; removeTombstone: boolean }
): TaskSyncState | null {
  if (result.removeTombstone) {
    if (result.status === 'deleted') {
      const hasRemainingError = remainingItems.some((item) => item.syncStatus === 'error');
      if (hasRemainingError) return 'error';
      const hasRemainingPending = remainingItems.some(
        (item) =>
          item.syncStatus === 'pending' ||
          (item.syncStatus === undefined && item.backendId === undefined)
      );
      if (!hasRemainingPending && remainingTombstones.length === 0) {
        return 'synced';
      }
    }
    return null;
  }
  if (result.status === 'auth_error') return 'error';
  if (result.status === 'pending') return 'offline';
  return null;
}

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
  reminderEnabled?: boolean;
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
  // Authentication State
  isAuthenticated: boolean;
  isLoading: boolean;
  currentUser: UserResponse | null;
  authStatus: AuthStatus;

  // Authentication Actions
  logout: (options?: { allSessions?: boolean }) => Promise<void>;
  signOut: (options?: { allSessions?: boolean }) => Promise<void>;
  bootstrapAuth: () => Promise<void>;
  login: (payload: LoginRequest) => Promise<UserResponse>;
  register: (payload: RegisterRequest) => Promise<UserResponse>;

  // Onboarding State & Actions
  isOnboardingCompleted: boolean;
  completeOnboarding: () => Promise<void>;
  replayOnboarding: () => Promise<void>;
  isGuestAuthAllowed: boolean;
  allowGuestAuth: (allowed?: boolean) => void;

  isHydrated: boolean;
  isTaskSyncing: boolean;
  taskSyncStatus: TaskSyncState;
  taskTombstones: TaskTombstone[];
  syncTasksNow: () => Promise<FullSyncResult | null>;
  isEventSyncing: boolean;
  eventSyncStatus: TaskSyncState;
  eventTombstones: EventTombstone[];
  syncEventsNow: () => Promise<FullEventSyncResult | null>;
  isFinanceSyncing: boolean;
  financeSyncStatus: TaskSyncState;
  syncFinanceNow: () => Promise<FullFinanceSyncResult | null>;
  copilotSyncFeedback: CopilotSyncFeedback;
  user: UserProfile;
  tasks: Task[];
  priorityTasks: Task[];
  events: CalendarEvent[];
  bills: Bill[];
  transactions: Transaction[];
  subscriptions: SubscriptionService[];
  chatMessages: ChatMessage[];
  chatOperationTraces: AIOperationTrace[];
  isAssistantThinking: boolean;
  assistantError: string | null;
  assistantErrorDetail: ClassifiedAiError | null;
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
  confirmPendingAction: (messageId: string, actionId: string) => Promise<void>;
  cancelPendingAction: (messageId: string, actionId: string) => Promise<void>;
  reconcileAiActionResult: (result: AIActionConfirmResponsePayload) => void;
  acceptRecommendation: (
    messageId: string,
    recommendationId: string,
    alternativeId?: string
  ) => Promise<void>;
  selectRecommendationAlternative: (
    messageId: string,
    recommendationId: string,
    alternativeId: string
  ) => void;
  dismissRecommendation: (messageId: string, recommendationId: string) => void;
  submitApprovalAnswers: (
    messageId: string,
    approvalId: string,
    answers: AIApprovalAnswersMap
  ) => Promise<void>;
  dismissApprovalPrompt: (messageId: string, approvalId: string) => void;
  updateTaskComposerDraft: (
    messageId: string,
    draftId: string,
    updates: Partial<AITaskComposerEditableFields>
  ) => void;
  submitTaskComposerDraft: (messageId: string, draftId: string) => Promise<void>;
  cancelTaskComposerDraft: (messageId: string, draftId: string) => void;
  sendChatMessage: (text: string) => Promise<void>;
  cancelActiveChatRequest: () => void;
  clearAssistantError: () => void;
  conversations: AIConversationSummary[];
  activeConversationId: string | null;
  isLoadingConversations: boolean;
  refreshConversations: () => Promise<void>;
  startNewConversation: () => void;
  selectConversation: (conversationId: string) => Promise<void>;
  deleteConversation: (conversationId: string) => Promise<void>;
  pendingProfileModal: ProfileModalType | null;
  requestOpenProfileModal: (modal: ProfileModalType) => void;
  consumePendingProfileModal: () => ProfileModalType | null;
  aiPermissions: AIPermissions;
  aiPreferences: UserAIPreferences;
  isAiSettingsLoading: boolean;
  isAiPermissionsSaving: boolean;
  isAiPreferencesSaving: boolean;
  aiSettingsError: string | null;
  loadAiPermissions: () => Promise<AIPermissions | null>;
  updateAiPermissions: (updates: AIPermissionsUpdate) => Promise<AIPermissions>;
  loadAiPreferences: () => Promise<UserAIPreferences | null>;
  updateAiPreferences: (timezone: string) => Promise<UserAIPreferences>;
  clearAiSettingsError: () => void;
  updateUserProfile: (updates: Partial<UserProfile>) => void;
  toggleConnectedAccount: (integrationId: string) => void;
  clearCompanionHistory: () => void;
  resetProfileAndPreferences: () => void;
  exportLifeDataJson: () => string;
}

const LifeOSContext = createContext<LifeOSContextType | undefined>(undefined);

export const LifeOSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Authentication State
  const [authStatus, setAuthStatus] = useState<AuthStatus>('idle');
  const [currentUser, setCurrentUser] = useState<UserResponse | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Onboarding State
  const [isOnboardingCompleted, setIsOnboardingCompleted] = useState<boolean>(false);
  const [isGuestAuthAllowed, setIsGuestAuthAllowed] = useState<boolean>(false);

  const allowGuestAuth = useCallback((allowed: boolean = true) => {
    setIsGuestAuthAllowed(allowed);
  }, []);

  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [user, setUser] = useState<UserProfile>(initialUser);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [taskTombstones, setTaskTombstones] = useState<TaskTombstone[]>([]);
  const [isTaskSyncing, setIsTaskSyncing] = useState<boolean>(false);
  const [taskSyncStatus, setTaskSyncStatus] = useState<TaskSyncState>('idle');
  const [events, setEvents] = useState<CalendarEvent[]>(initialEvents);
  const [eventTombstones, setEventTombstones] = useState<EventTombstone[]>([]);
  const [isEventSyncing, setIsEventSyncing] = useState<boolean>(false);
  const [eventSyncStatus, setEventSyncStatus] = useState<TaskSyncState>('idle');
  const [bills, setBills] = useState<Bill[]>(initialBills);
  const [billTombstones, setBillTombstones] = useState<FinanceTombstone[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [transactionTombstones, setTransactionTombstones] = useState<FinanceTombstone[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionService[]>(initialSubscriptions);
  const [subscriptionTombstones, setSubscriptionTombstones] = useState<FinanceTombstone[]>([]);
  const [budgets, setBudgets] = useState<FinanceBudget[]>(() => [
    buildDefaultBudgetRecord(INITIAL_BUDGET_LIMIT, { syncStatus: undefined }),
  ]);
  const [budgetTombstones, setBudgetTombstones] = useState<FinanceTombstone[]>([]);
  const [isFinanceSyncing, setIsFinanceSyncing] = useState<boolean>(false);
  const [financeSyncStatus, setFinanceSyncStatus] = useState<TaskSyncState>('idle');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(initialChatMessages);
  const [conversations, setConversations] = useState<AIConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const activeConversationIdRef = useRef<string | null>(null);
  activeConversationIdRef.current = activeConversationId;
  const [isLoadingConversations, setIsLoadingConversations] = useState<boolean>(false);
  const [chatOperationTraces, setChatOperationTraces] = useState<AIOperationTrace[]>([]);
  const [isAssistantThinking, setIsAssistantThinking] = useState<boolean>(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [assistantErrorDetail, setAssistantErrorDetail] = useState<ClassifiedAiError | null>(null);
  const [pendingProfileModal, setPendingProfileModal] = useState<ProfileModalType | null>(null);
  const pendingProfileModalRef = useRef<ProfileModalType | null>(null);
  const [aiPermissions, setAiPermissions] = useState<AIPermissions>(() => ({
    ...DEFAULT_AI_PERMISSIONS,
  }));
  const [aiPreferences, setAiPreferences] = useState<UserAIPreferences>(() => ({
    ...DEFAULT_AI_PREFERENCES,
  }));
  const [isAiSettingsLoading, setIsAiSettingsLoading] = useState<boolean>(false);
  const [isAiPermissionsSaving, setIsAiPermissionsSaving] = useState<boolean>(false);
  const [isAiPreferencesSaving, setIsAiPreferencesSaving] = useState<boolean>(false);
  const [aiSettingsError, setAiSettingsError] = useState<string | null>(null);
  const [hasInsightDismissed, setHasInsightDismissed] = useState<boolean>(INITIAL_HAS_INSIGHT_DISMISSED);
  const [isInsightRescheduled, setIsInsightRescheduled] = useState<boolean>(INITIAL_IS_INSIGHT_RESCHEDULED);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(
    INITIAL_UNREAD_NOTIFICATIONS_COUNT
  );
  const [budgetLimit, setBudgetLimitState] = useState<number>(INITIAL_BUDGET_LIMIT);

  const saveGenerationRef = useRef(0);
  const isResettingRef = useRef(false);
  const bootstrapPromiseRef = useRef<Promise<void> | null>(null);
  const currentUserIdRef = useRef<number | null>(null);
  currentUserIdRef.current = currentUser?.id ?? null;

  const taskSyncGenerationRef = useRef(0);
  const taskMutationVersionRef = useRef(0);
  const taskSyncInFlightRef = useRef<Promise<FullSyncResult | null> | null>(null);
  const midSyncConfirmedClientIdsRef = useRef<Set<string>>(new Set());

  const eventSyncGenerationRef = useRef(0);
  const eventMutationVersionRef = useRef(0);
  const eventSyncInFlightRef = useRef<Promise<FullEventSyncResult | null> | null>(null);
  const midSyncConfirmedEventClientIdsRef = useRef<Set<string>>(new Set());
  const midSyncConfirmedDeletedEventClientIdsRef = useRef<Set<string>>(new Set());
  const midSyncConfirmedDeletedEventBackendIdsRef = useRef<Set<number>>(new Set());
  const inFlightAiDeleteEventClientIdsRef = useRef<Set<string>>(new Set());
  const inFlightAiDeleteEventBackendIdsRef = useRef<Set<number>>(new Set());
  const inFlightAiDeleteConfirmPromisesRef = useRef<Set<Promise<void>>>(new Set());

  const isEventLockedByInFlightAiDelete = useCallback(
    (clientId: string, backendId?: number): boolean =>
      inFlightAiDeleteEventClientIdsRef.current.has(clientId) ||
      (typeof backendId === 'number' &&
        inFlightAiDeleteEventBackendIdsRef.current.has(backendId)),
    []
  );

  const financeSyncGenerationRef = useRef(0);
  const financeMutationVersionRef = useRef(0);
  const financeSyncInFlightRef = useRef<Promise<FullFinanceSyncResult | null> | null>(null);
  const financeTrailingSyncRequestedRef = useRef(false);

  const chatSessionGenerationRef = useRef(0);
  const chatRequestAbortRef = useRef<AbortController | null>(null);
  const isAssistantThinkingRef = useRef(false);
  const chatRequestSeqRef = useRef(0);
  const activeChatOperationIdRef = useRef<string | null>(null);
  const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);
  chatMessagesRef.current = chatMessages;
  const actionRequestsInFlightRef = useRef<Set<string>>(new Set());
  const cardRequestsInFlightRef = useRef<Set<string>>(new Set());
  const composerRequestsInFlightRef = useRef<Set<string>>(new Set());
  const composerMutationVersionRef = useRef(0);
  const actionAbortControllersRef = useRef<Map<string, AbortController>>(new Map());

  const aiSettingsGenerationRef = useRef(0);
  const aiPermissionsMutationVersionRef = useRef(0);
  const aiPreferencesMutationVersionRef = useRef(0);
  const aiSettingsActiveLoadCountRef = useRef(0);
  const aiPermissionsAbortRef = useRef<AbortController | null>(null);
  const aiPreferencesAbortRef = useRef<AbortController | null>(null);
  const aiSettingsInitInFlightRef = useRef<{
    userId: number;
    promise: Promise<void>;
  } | null>(null);
  const aiPermissionsLoadInFlightRef = useRef<{
    userId: number;
    sessionGen: number;
    mutationVer: number;
    promise: Promise<AIPermissions | null>;
  } | null>(null);
  const aiPreferencesLoadInFlightRef = useRef<{
    userId: number;
    sessionGen: number;
    mutationVer: number;
    promise: Promise<UserAIPreferences | null>;
  } | null>(null);

  const clearAiSettingsError = useCallback(() => {
    setAiSettingsError(null);
  }, []);

  const resetAiSettingsState = useCallback(() => {
    aiSettingsGenerationRef.current++;
    aiPermissionsMutationVersionRef.current++;
    aiPreferencesMutationVersionRef.current++;
    aiSettingsActiveLoadCountRef.current = 0;
    if (aiPermissionsAbortRef.current) {
      aiPermissionsAbortRef.current.abort();
      aiPermissionsAbortRef.current = null;
    }
    if (aiPreferencesAbortRef.current) {
      aiPreferencesAbortRef.current.abort();
      aiPreferencesAbortRef.current = null;
    }
    aiSettingsInitInFlightRef.current = null;
    aiPermissionsLoadInFlightRef.current = null;
    aiPreferencesLoadInFlightRef.current = null;
    setAiPermissions({ ...DEFAULT_AI_PERMISSIONS });
    setAiPreferences({ ...DEFAULT_AI_PREFERENCES });
    setIsAiSettingsLoading(false);
    setIsAiPermissionsSaving(false);
    setIsAiPreferencesSaving(false);
    setAiSettingsError(null);
  }, []);

  const loadAiPermissions = useCallback(async (): Promise<AIPermissions | null> => {
    const opUserId = currentUserIdRef.current;
    if (opUserId === null) {
      return null;
    }

    const sessionGen = aiSettingsGenerationRef.current;
    const mutationVer = aiPermissionsMutationVersionRef.current;
    const existing = aiPermissionsLoadInFlightRef.current;
    if (
      existing &&
      existing.userId === opUserId &&
      existing.sessionGen === sessionGen &&
      existing.mutationVer === mutationVer
    ) {
      return existing.promise;
    }

    if (aiPermissionsAbortRef.current) {
      aiPermissionsAbortRef.current.abort();
    }
    const controller = new AbortController();
    aiPermissionsAbortRef.current = controller;
    aiSettingsActiveLoadCountRef.current += 1;
    setIsAiSettingsLoading(true);
    setAiSettingsError(null);

    let run: Promise<AIPermissions | null> | null = null;
    run = (async () => {
      try {
        const perms = await getAiPermissions({ signal: controller.signal });
        if (
          controller.signal.aborted ||
          sessionGen !== aiSettingsGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          mutationVer !== aiPermissionsMutationVersionRef.current
        ) {
          return null;
        }
        setAiPermissions(perms);
        return perms;
      } catch (err) {
        if (
          !controller.signal.aborted &&
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId &&
          mutationVer === aiPermissionsMutationVersionRef.current
        ) {
          setAiSettingsError(
            formatAiSettingsError(err, 'Unable to load AI permissions right now.')
          );
        }
        return null;
      } finally {
        if (aiPermissionsAbortRef.current === controller) {
          aiPermissionsAbortRef.current = null;
        }
        if (run && aiPermissionsLoadInFlightRef.current?.promise === run) {
          aiPermissionsLoadInFlightRef.current = null;
        }
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          aiSettingsActiveLoadCountRef.current = Math.max(
            0,
            aiSettingsActiveLoadCountRef.current - 1
          );
          if (aiSettingsActiveLoadCountRef.current === 0) {
            setIsAiSettingsLoading(false);
          }
        }
      }
    })();

    aiPermissionsLoadInFlightRef.current = {
      userId: opUserId,
      sessionGen,
      mutationVer,
      promise: run,
    };
    return run;
  }, []);

  const loadAiPreferences = useCallback(async (): Promise<UserAIPreferences | null> => {
    const opUserId = currentUserIdRef.current;
    if (opUserId === null) {
      return null;
    }

    const sessionGen = aiSettingsGenerationRef.current;
    const mutationVer = aiPreferencesMutationVersionRef.current;
    const existing = aiPreferencesLoadInFlightRef.current;
    if (
      existing &&
      existing.userId === opUserId &&
      existing.sessionGen === sessionGen &&
      existing.mutationVer === mutationVer
    ) {
      return existing.promise;
    }

    if (aiPreferencesAbortRef.current) {
      aiPreferencesAbortRef.current.abort();
    }
    const controller = new AbortController();
    aiPreferencesAbortRef.current = controller;
    aiSettingsActiveLoadCountRef.current += 1;
    setIsAiSettingsLoading(true);
    setAiSettingsError(null);

    let run: Promise<UserAIPreferences | null> | null = null;
    run = (async () => {
      try {
        const prefs = await getAiPreferences({ signal: controller.signal });
        if (
          controller.signal.aborted ||
          sessionGen !== aiSettingsGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          mutationVer !== aiPreferencesMutationVersionRef.current
        ) {
          return null;
        }
        setAiPreferences(prefs);
        return prefs;
      } catch (err) {
        if (
          !controller.signal.aborted &&
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId &&
          mutationVer === aiPreferencesMutationVersionRef.current
        ) {
          setAiSettingsError(
            formatAiSettingsError(err, 'Unable to load AI timezone preference right now.')
          );
        }
        return null;
      } finally {
        if (aiPreferencesAbortRef.current === controller) {
          aiPreferencesAbortRef.current = null;
        }
        if (run && aiPreferencesLoadInFlightRef.current?.promise === run) {
          aiPreferencesLoadInFlightRef.current = null;
        }
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          aiSettingsActiveLoadCountRef.current = Math.max(
            0,
            aiSettingsActiveLoadCountRef.current - 1
          );
          if (aiSettingsActiveLoadCountRef.current === 0) {
            setIsAiSettingsLoading(false);
          }
        }
      }
    })();

    aiPreferencesLoadInFlightRef.current = {
      userId: opUserId,
      sessionGen,
      mutationVer,
      promise: run,
    };
    return run;
  }, []);

  const initializeAiSettingsForUser = useCallback(
    async (userId: number): Promise<void> => {
      if (currentUserIdRef.current !== userId) {
        return;
      }
      if (aiSettingsInitInFlightRef.current?.userId === userId) {
        return aiSettingsInitInFlightRef.current.promise;
      }

      let run: Promise<void> | null = null;
      run = (async () => {
        try {
          await Promise.all([loadAiPermissions(), loadAiPreferences()]);
        } finally {
          if (run && aiSettingsInitInFlightRef.current?.promise === run) {
            aiSettingsInitInFlightRef.current = null;
          }
        }
      })();

      aiSettingsInitInFlightRef.current = { userId, promise: run };
      return run;
    },
    [loadAiPermissions, loadAiPreferences]
  );

  const updateAiPermissions = useCallback(
    async (updates: AIPermissionsUpdate): Promise<AIPermissions> => {
      const opUserId = currentUserIdRef.current;
      if (opUserId === null) {
        const err = new Error('Please sign in to manage AI permissions.');
        setAiSettingsError(err.message);
        throw err;
      }

      const sessionGen = aiSettingsGenerationRef.current;
      setIsAiPermissionsSaving(true);
      setAiSettingsError(null);

      try {
        const updated = await updateAiPermissionsApi(updates);
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          aiPermissionsMutationVersionRef.current++;
          aiPermissionsLoadInFlightRef.current = null;
          setAiPermissions(updated);
        }
        return updated;
      } catch (err) {
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          setAiSettingsError(
            formatAiSettingsError(err, 'Unable to update AI permissions right now.')
          );
        }
        throw err;
      } finally {
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          setIsAiPermissionsSaving(false);
        }
      }
    },
    []
  );

  const updateAiPreferences = useCallback(
    async (timezone: string): Promise<UserAIPreferences> => {
      const opUserId = currentUserIdRef.current;
      if (opUserId === null) {
        const err = new Error('Please sign in to update AI timezone preferences.');
        setAiSettingsError(err.message);
        throw err;
      }

      const sessionGen = aiSettingsGenerationRef.current;
      setIsAiPreferencesSaving(true);
      setAiSettingsError(null);

      try {
        const updated = await updateAiPreferencesApi(timezone);
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          aiPreferencesMutationVersionRef.current++;
          aiPreferencesLoadInFlightRef.current = null;
          setAiPreferences(updated);
        }
        return updated;
      } catch (err) {
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          setAiSettingsError(
            formatAiSettingsError(err, 'Unable to update AI timezone preference right now.')
          );
        }
        throw err;
      } finally {
        if (
          sessionGen === aiSettingsGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          setIsAiPreferencesSaving(false);
        }
      }
    },
    []
  );

  const setPendingProfileModalSync = useCallback((modal: ProfileModalType | null) => {
    pendingProfileModalRef.current = modal;
    setPendingProfileModal(modal);
  }, []);

  const requestOpenProfileModal = useCallback(
    (modal: ProfileModalType) => {
      if (!isValidProfileModalType(modal)) {
        return;
      }
      setPendingProfileModalSync(modal);
    },
    [setPendingProfileModalSync]
  );

  const consumePendingProfileModal = useCallback((): ProfileModalType | null => {
    const current = pendingProfileModalRef.current;
    if (current !== null) {
      setPendingProfileModalSync(null);
    }
    return current;
  }, [setPendingProfileModalSync]);

  const getProtectedTraceOperationIds = useCallback((): Set<string> => {
    const protectedIds = new Set<string>();
    for (const msg of chatMessagesRef.current) {
      const pendingStatus = msg.pendingAction?.status;
      const composerStatus = msg.taskComposer?.status;
      if (
        msg.operationId &&
        (pendingStatus === 'pending' ||
          pendingStatus === 'confirming' ||
          pendingStatus === 'cancelling' ||
          pendingStatus === 'error' ||
          composerStatus === 'editing' ||
          composerStatus === 'submitting' ||
          composerStatus === 'error')
      ) {
        protectedIds.add(msg.operationId);
      }
    }
    return protectedIds;
  }, []);

  const updateOperationTrace = useCallback(
    (
      operationId: string,
      updater: (trace: AIOperationTrace) => AIOperationTrace
    ) => {
      const protectedIds = getProtectedTraceOperationIds();
      setChatOperationTraces((prev) =>
        pruneOperationTraces(
          applyCorrelatedTraceUpdate(prev, operationId, updater),
          { protectedOperationIds: protectedIds }
        )
      );
    },
    [getProtectedTraceOperationIds]
  );

  const abortAndResetChatSession = useCallback(() => {
    chatSessionGenerationRef.current++;
    if (chatRequestAbortRef.current) {
      chatRequestAbortRef.current.abort();
      chatRequestAbortRef.current = null;
    }
    actionAbortControllersRef.current.forEach((controller) => {
      controller.abort();
    });
    actionAbortControllersRef.current.clear();
    actionRequestsInFlightRef.current.clear();
    cardRequestsInFlightRef.current.clear();
    composerRequestsInFlightRef.current.clear();
    composerMutationVersionRef.current++;
    activeChatOperationIdRef.current = null;
    isAssistantThinkingRef.current = false;
    setIsAssistantThinking(false);
    setChatOperationTraces([]);
    setAssistantError(null);
    setAssistantErrorDetail(null);
  }, []);

  const cancelActiveChatRequest = useCallback(() => {
    const opId = activeChatOperationIdRef.current;
    if (chatRequestAbortRef.current) {
      chatRequestAbortRef.current.abort();
      chatRequestAbortRef.current = null;
    }
    activeChatOperationIdRef.current = null;
    isAssistantThinkingRef.current = false;
    setIsAssistantThinking(false);
    if (opId) {
      updateOperationTrace(opId, (trace) =>
        cancelChatOperationTrace(trace, 'Cancelled by user.')
      );
    }
  }, [updateOperationTrace]);

  const clearAssistantError = useCallback(() => {
    setAssistantError(null);
    setAssistantErrorDetail(null);
  }, []);

  useEffect(() => {
    return () => {
      abortAndResetChatSession();
      resetAiSettingsState();
      pendingProfileModalRef.current = null;
    };
  }, [abortAndResetChatSession, resetAiSettingsState]);

  // Synchronous refs for stable callbacks to read latest state without churning callback identities
  const billsRef = useRef(bills);
  billsRef.current = bills;
  const billTombstonesRef = useRef(billTombstones);
  billTombstonesRef.current = billTombstones;
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const transactionTombstonesRef = useRef(transactionTombstones);
  transactionTombstonesRef.current = transactionTombstones;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const taskTombstonesRef = useRef(taskTombstones);
  taskTombstonesRef.current = taskTombstones;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const eventTombstonesRef = useRef(eventTombstones);
  eventTombstonesRef.current = eventTombstones;
  const subscriptionsRef = useRef(subscriptions);
  subscriptionsRef.current = subscriptions;
  const subscriptionTombstonesRef = useRef(subscriptionTombstones);
  subscriptionTombstonesRef.current = subscriptionTombstones;
  const budgetsRef = useRef(budgets);
  budgetsRef.current = budgets;
  const budgetTombstonesRef = useRef(budgetTombstones);
  budgetTombstonesRef.current = budgetTombstones;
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

  const syncTasksForUser = useCallback(
    async (
      userId: number,
      localTasks: Task[],
      tombstones: TaskTombstone[],
      isFreshWorkspace: boolean
    ): Promise<FullSyncResult | null> => {
      if (taskSyncInFlightRef.current) {
        return taskSyncInFlightRef.current;
      }

      const syncGen = taskSyncGenerationRef.current;
      const mutationVersionAtStart = taskMutationVersionRef.current;
      midSyncConfirmedClientIdsRef.current.clear();

      const promiseHolder: { current: Promise<FullSyncResult | null> | null } = { current: null };
      const run = (async (): Promise<FullSyncResult | null> => {
        setIsTaskSyncing(true);
        setTaskSyncStatus('syncing');

        try {
          const result = await performFullSync({
            localTasks,
            tombstones,
            isFreshWorkspace,
          });

          if (
            syncGen !== taskSyncGenerationRef.current ||
            currentUserIdRef.current !== userId ||
            isResettingRef.current
          ) {
            return null;
          }

          if (result.status === 'synced') {
            if (taskMutationVersionRef.current === mutationVersionAtStart) {
              tasksRef.current = result.tasks;
              taskTombstonesRef.current = result.tombstones;
              setTasks(result.tasks);
              setTaskTombstones(result.tombstones);
            } else {
              // Concurrent local mutations happened mid-sync: reconcile against live state
              // without overwriting newer local pending changes or losing tombstones.
              const confirmedIds = tombstones
                .filter((t) => !result.tombstones.some((r) => r.clientId === t.clientId))
                .map((t) => t.clientId);
              const nextTombstones =
                confirmedIds.length > 0
                  ? pruneConfirmedTombstones(taskTombstonesRef.current, confirmedIds)
                  : taskTombstonesRef.current;
              const reconciledTasks = reconcileTasksWithServer(
                tasksRef.current,
                result.tasks,
                nextTombstones
              );
              const protectedIds = midSyncConfirmedClientIdsRef.current;
              const finalTasks =
                protectedIds.size > 0
                  ? [
                      ...tasksRef.current.filter(
                        (t) =>
                          protectedIds.has(t.id) &&
                          !reconciledTasks.some((r) => r.id === t.id)
                      ),
                      ...reconciledTasks,
                    ]
                  : reconciledTasks;
              tasksRef.current = finalTasks;
              taskTombstonesRef.current = nextTombstones;
              setTasks(finalTasks);
              if (confirmedIds.length > 0) {
                setTaskTombstones(nextTombstones);
              }
            }
            midSyncConfirmedClientIdsRef.current.clear();
            const hasRemainingError = tasksRef.current.some((t) => t.syncStatus === 'error');
            setTaskSyncStatus(hasRemainingError ? 'error' : 'synced');
          } else if (result.status === 'validation_error') {
            if (taskMutationVersionRef.current === mutationVersionAtStart) {
              tasksRef.current = result.tasks;
              setTasks(result.tasks);
            }
            setTaskSyncStatus('error');
          } else if (result.status === 'offline') {
            setTaskSyncStatus('offline');
          } else {
            setTaskSyncStatus('error');
          }

          return result;
        } finally {
          if (syncGen === taskSyncGenerationRef.current) {
            setIsTaskSyncing(false);
          }
          if (taskSyncInFlightRef.current === promiseHolder.current) {
            taskSyncInFlightRef.current = null;
          }
        }
      })();

      promiseHolder.current = run;
      taskSyncInFlightRef.current = run;
      return run;
    },
    []
  );

  const syncTasksNow = useCallback(async (): Promise<FullSyncResult | null> => {
    const activeUserId = currentUserIdRef.current;
    if (activeUserId === null) {
      return null;
    }
    return syncTasksForUser(
      activeUserId,
      tasksRef.current,
      taskTombstonesRef.current,
      false
    );
  }, [syncTasksForUser]);

  const dispatchSingleTaskSync = useCallback(
    (userId: number, sentTask: Task, mode: 'create' | 'update') => {
      const syncGen = taskSyncGenerationRef.current;
      const otherFailed = tasksRef.current.some(
        (t) => t.id !== sentTask.id && t.syncStatus === 'error'
      );
      if (!otherFailed) {
        setTaskSyncStatus((prev) => (prev === 'error' ? 'syncing' : prev));
      }
      void syncSingleTaskMutation(sentTask, mode).then((result) => {
        if (
          syncGen !== taskSyncGenerationRef.current ||
          currentUserIdRef.current !== userId ||
          isResettingRef.current
        ) {
          return;
        }

        const { nextItems, nextEngineStatus } = applySingleEntitySyncUpdate(
          tasksRef.current,
          sentTask,
          result.status,
          result.task
        );
        if (nextItems !== tasksRef.current) {
          tasksRef.current = nextItems;
          setTasks(nextItems);
        }
        setTaskSyncStatus(nextEngineStatus);
      });
    },
    []
  );

  const dispatchSingleTaskDelete = useCallback((userId: number, clientId: string) => {
    const syncGen = taskSyncGenerationRef.current;
    void syncSingleTaskDeletion(clientId).then((result) => {
      if (
        syncGen !== taskSyncGenerationRef.current ||
        currentUserIdRef.current !== userId ||
        isResettingRef.current
      ) {
        return;
      }
      let nextTombstones = taskTombstonesRef.current;
      if (result.removeTombstone) {
        nextTombstones = pruneConfirmedTombstones(taskTombstonesRef.current, [clientId]);
        taskTombstonesRef.current = nextTombstones;
        setTaskTombstones(nextTombstones);
      }
      const nextStatus = computeEngineStatusAfterDelete(
        tasksRef.current,
        nextTombstones,
        result
      );
      if (nextStatus !== null) {
        setTaskSyncStatus(nextStatus);
      }
    });
  }, []);

  const dispatchSingleEventSync = useCallback(
    (userId: number, sentEvent: CalendarEvent, mode: 'create' | 'update') => {
      if (isEventLockedByInFlightAiDelete(sentEvent.id, sentEvent.backendId)) {
        return;
      }
      const syncGen = eventSyncGenerationRef.current;
      const otherFailed = eventsRef.current.some(
        (ev) => ev.id !== sentEvent.id && ev.syncStatus === 'error'
      );
      if (!otherFailed) {
        setEventSyncStatus((prev) => (prev === 'error' ? 'syncing' : prev));
      }
      void syncSingleEventMutation(sentEvent, mode).then((result) => {
        if (
          syncGen !== eventSyncGenerationRef.current ||
          currentUserIdRef.current !== userId ||
          isResettingRef.current ||
          isEventLockedByInFlightAiDelete(sentEvent.id, sentEvent.backendId) ||
          midSyncConfirmedDeletedEventClientIdsRef.current.has(sentEvent.id) ||
          (typeof sentEvent.backendId === 'number' &&
            midSyncConfirmedDeletedEventBackendIdsRef.current.has(sentEvent.backendId)) ||
          !eventsRef.current.some((ev) => ev.id === sentEvent.id)
        ) {
          return;
        }

        const { nextItems, nextEngineStatus } = applySingleEntitySyncUpdate(
          eventsRef.current,
          sentEvent,
          result.status,
          result.event
        );
        if (nextItems !== eventsRef.current) {
          eventsRef.current = nextItems;
          setEvents(nextItems);
        }
        setEventSyncStatus(nextEngineStatus);
      });
    },
    [isEventLockedByInFlightAiDelete]
  );

  const dispatchSingleEventDelete = useCallback(
    (userId: number, clientId: string, backendId?: number) => {
      if (isEventLockedByInFlightAiDelete(clientId, backendId)) {
        return;
      }
      const syncGen = eventSyncGenerationRef.current;
      void syncSingleEventDeletion(clientId).then((result) => {
        if (
          syncGen !== eventSyncGenerationRef.current ||
          currentUserIdRef.current !== userId ||
          isResettingRef.current
        ) {
          return;
        }
        let nextTombstones = eventTombstonesRef.current;
        if (result.removeTombstone) {
          nextTombstones = pruneConfirmedEventTombstones(eventTombstonesRef.current, [clientId]);
          eventTombstonesRef.current = nextTombstones;
          setEventTombstones(nextTombstones);
        }
        const nextStatus = computeEngineStatusAfterDelete(
          eventsRef.current,
          nextTombstones,
          result
        );
        if (nextStatus !== null) {
          setEventSyncStatus(nextStatus);
        }
      });
    },
    [isEventLockedByInFlightAiDelete]
  );

  const syncEventsForUser = useCallback(
    async (
      userId: number,
      localEvents: CalendarEvent[],
      tombstones: EventTombstone[],
      isFreshWorkspace: boolean
    ): Promise<FullEventSyncResult | null> => {
      if (eventSyncInFlightRef.current) {
        return eventSyncInFlightRef.current;
      }

      const syncGen = eventSyncGenerationRef.current;

      const promiseHolder: { current: Promise<FullEventSyncResult | null> | null } = {
        current: null,
      };
      const run = (async (): Promise<FullEventSyncResult | null> => {
        setIsEventSyncing(true);
        setEventSyncStatus('syncing');

        try {
          let waitedForDeleteBarrier = false;
          while (inFlightAiDeleteConfirmPromisesRef.current.size > 0) {
            waitedForDeleteBarrier = true;
            await Promise.allSettled(
              Array.from(inFlightAiDeleteConfirmPromisesRef.current)
            );
            if (
              syncGen !== eventSyncGenerationRef.current ||
              currentUserIdRef.current !== userId ||
              isResettingRef.current
            ) {
              return null;
            }
          }

          const effectiveLocalEvents = waitedForDeleteBarrier
            ? eventsRef.current
            : localEvents;
          const effectiveTombstones = waitedForDeleteBarrier
            ? eventTombstonesRef.current
            : tombstones;
          const mutationVersionAtStart = eventMutationVersionRef.current;
          midSyncConfirmedEventClientIdsRef.current.clear();
          midSyncConfirmedDeletedEventClientIdsRef.current.clear();
          midSyncConfirmedDeletedEventBackendIdsRef.current.clear();

          const result = await performFullEventSync({
            localEvents: effectiveLocalEvents,
            tombstones: effectiveTombstones,
            isFreshWorkspace,
            excludedClientIds: inFlightAiDeleteEventClientIdsRef.current,
          });

          if (
            syncGen !== eventSyncGenerationRef.current ||
            currentUserIdRef.current !== userId ||
            isResettingRef.current
          ) {
            return null;
          }

          if (result.status === 'synced') {
            const deletedIds = midSyncConfirmedDeletedEventClientIdsRef.current;
            const deletedBackendIds = midSyncConfirmedDeletedEventBackendIdsRef.current;
            const isConfirmedDeletedEvent = (ev: CalendarEvent): boolean =>
              deletedIds.has(ev.id) ||
              (typeof ev.backendId === 'number' && deletedBackendIds.has(ev.backendId));

            if (eventMutationVersionRef.current === mutationVersionAtStart) {
              const filteredEvents =
                deletedIds.size > 0 || deletedBackendIds.size > 0
                  ? result.events.filter((ev) => !isConfirmedDeletedEvent(ev))
                  : result.events;
              const filteredTombstones =
                deletedIds.size > 0
                  ? result.tombstones.filter((t) => !deletedIds.has(t.clientId))
                  : result.tombstones;
              eventsRef.current = filteredEvents;
              eventTombstonesRef.current = filteredTombstones;
              setEvents(filteredEvents);
              setEventTombstones(filteredTombstones);
            } else {
              const confirmedIds = effectiveTombstones
                .filter((t) => !result.tombstones.some((r) => r.clientId === t.clientId))
                .map((t) => t.clientId);
              const nextTombstones =
                confirmedIds.length > 0
                  ? pruneConfirmedEventTombstones(eventTombstonesRef.current, confirmedIds)
                  : eventTombstonesRef.current;
              const filteredTombstones =
                deletedIds.size > 0
                  ? nextTombstones.filter((t) => !deletedIds.has(t.clientId))
                  : nextTombstones;
              const reconciledEvents = reconcileEventsWithServer(
                eventsRef.current,
                result.events,
                filteredTombstones
              );
              const protectedIds = midSyncConfirmedEventClientIdsRef.current;
              const latestConfirmedById = new Map(
                eventsRef.current
                  .filter((ev) => protectedIds.has(ev.id) && !isConfirmedDeletedEvent(ev))
                  .map((ev) => [ev.id, ev] as const)
              );
              const updatedReconciled =
                latestConfirmedById.size > 0
                  ? reconciledEvents.map((ev) => latestConfirmedById.get(ev.id) ?? ev)
                  : reconciledEvents;
              const mergedEvents =
                latestConfirmedById.size > 0
                  ? [
                      ...eventsRef.current.filter(
                        (ev) =>
                          protectedIds.has(ev.id) &&
                          !isConfirmedDeletedEvent(ev) &&
                          !updatedReconciled.some((r) => r.id === ev.id)
                      ),
                      ...updatedReconciled,
                    ]
                  : updatedReconciled;
              const finalEvents =
                deletedIds.size > 0 || deletedBackendIds.size > 0
                  ? mergedEvents.filter((ev) => !isConfirmedDeletedEvent(ev))
                  : mergedEvents;
              eventsRef.current = finalEvents;
              eventTombstonesRef.current = filteredTombstones;
              setEvents(finalEvents);
              if (filteredTombstones !== eventTombstonesRef.current || confirmedIds.length > 0 || deletedIds.size > 0) {
                setEventTombstones(filteredTombstones);
              }
            }
            midSyncConfirmedEventClientIdsRef.current.clear();
            midSyncConfirmedDeletedEventClientIdsRef.current.clear();
            midSyncConfirmedDeletedEventBackendIdsRef.current.clear();
            const hasRemainingError = eventsRef.current.some((ev) => ev.syncStatus === 'error');
            setEventSyncStatus(hasRemainingError ? 'error' : 'synced');
          } else if (result.status === 'validation_error') {
            if (eventMutationVersionRef.current === mutationVersionAtStart) {
              eventsRef.current = result.events;
              setEvents(result.events);
            }
            setEventSyncStatus('error');
          } else if (result.status === 'offline') {
            setEventSyncStatus('offline');
          } else {
            setEventSyncStatus('error');
          }

          return result;
        } finally {
          if (syncGen === eventSyncGenerationRef.current) {
            setIsEventSyncing(false);
          }
          if (eventSyncInFlightRef.current === promiseHolder.current) {
            midSyncConfirmedEventClientIdsRef.current.clear();
            midSyncConfirmedDeletedEventClientIdsRef.current.clear();
            midSyncConfirmedDeletedEventBackendIdsRef.current.clear();
            eventSyncInFlightRef.current = null;
          }
        }
      })();

      promiseHolder.current = run;
      eventSyncInFlightRef.current = run;
      return run;
    },
    []
  );

  const syncEventsNow = useCallback(async (): Promise<FullEventSyncResult | null> => {
    const activeUserId = currentUserIdRef.current;
    if (activeUserId === null) {
      return null;
    }
    return syncEventsForUser(
      activeUserId,
      eventsRef.current,
      eventTombstonesRef.current,
      false
    );
  }, [syncEventsForUser]);

  const syncFinanceForUser = useCallback(
    async (
      userId: number,
      snapshot: {
        transactions: Transaction[];
        transactionTombstones: FinanceTombstone[];
        bills: Bill[];
        billTombstones: FinanceTombstone[];
        subscriptions: SubscriptionService[];
        subscriptionTombstones: FinanceTombstone[];
        budgets: FinanceBudget[];
        budgetTombstones: FinanceTombstone[];
      },
      isFreshWorkspace: boolean
    ): Promise<FullFinanceSyncResult | null> => {
      if (financeSyncInFlightRef.current) {
        financeTrailingSyncRequestedRef.current = true;
        return financeSyncInFlightRef.current;
      }

      const syncGen = financeSyncGenerationRef.current;
      const mutationVersionAtStart = financeMutationVersionRef.current;
      financeTrailingSyncRequestedRef.current = false;

      const promiseHolder: { current: Promise<FullFinanceSyncResult | null> | null } = {
        current: null,
      };
      const run = (async (): Promise<FullFinanceSyncResult | null> => {
        setIsFinanceSyncing(true);
        setFinanceSyncStatus('syncing');

        try {
          const result = await performFullFinanceSync({
            localTransactions: snapshot.transactions,
            transactionTombstones: snapshot.transactionTombstones,
            localBills: snapshot.bills,
            billTombstones: snapshot.billTombstones,
            localSubscriptions: snapshot.subscriptions,
            subscriptionTombstones: snapshot.subscriptionTombstones,
            localBudgets: snapshot.budgets,
            budgetTombstones: snapshot.budgetTombstones,
            isFreshWorkspace,
          });

          if (
            syncGen !== financeSyncGenerationRef.current ||
            currentUserIdRef.current !== userId ||
            isResettingRef.current
          ) {
            return null;
          }

          if (result.status === 'synced') {
            if (financeMutationVersionRef.current === mutationVersionAtStart) {
              setTransactions(result.transactions);
              transactionsRef.current = result.transactions;
              setTransactionTombstones(result.transactionTombstones);
              transactionTombstonesRef.current = result.transactionTombstones;

              setBills(result.bills);
              billsRef.current = result.bills;
              setBillTombstones(result.billTombstones);
              billTombstonesRef.current = result.billTombstones;

              setSubscriptions(result.subscriptions);
              subscriptionsRef.current = result.subscriptions;
              setSubscriptionTombstones(result.subscriptionTombstones);
              subscriptionTombstonesRef.current = result.subscriptionTombstones;

              setBudgets(result.budgets);
              budgetsRef.current = result.budgets;
              setBudgetTombstones(result.budgetTombstones);
              budgetTombstonesRef.current = result.budgetTombstones;

              const defaultBudget = result.budgets.find(
                (b) => b.id === DEFAULT_MONTHLY_BUDGET_CLIENT_ID || (!b.monthKey && !b.category)
              );
              if (defaultBudget) {
                setBudgetLimitState(defaultBudget.limitAmount);
              }
            } else {
              const confirmedTxIds = snapshot.transactionTombstones
                .filter((t) => !result.transactionTombstones.some((r) => r.clientId === t.clientId))
                .map((t) => t.clientId);
              const nextTxTombstones = pruneConfirmedSyncTombstones(
                transactionTombstonesRef.current,
                confirmedTxIds
              );
              const mergedTxs = reconcileSyncEntities(
                transactionsRef.current,
                result.transactions,
                nextTxTombstones
              );
              setTransactions(mergedTxs);
              transactionsRef.current = mergedTxs;
              setTransactionTombstones(nextTxTombstones);
              transactionTombstonesRef.current = nextTxTombstones;

              const confirmedBillIds = snapshot.billTombstones
                .filter((t) => !result.billTombstones.some((r) => r.clientId === t.clientId))
                .map((t) => t.clientId);
              const nextBillTombstones = pruneConfirmedSyncTombstones(
                billTombstonesRef.current,
                confirmedBillIds
              );
              const mergedBills = reconcileSyncEntities(
                billsRef.current,
                result.bills,
                nextBillTombstones
              );
              setBills(mergedBills);
              billsRef.current = mergedBills;
              setBillTombstones(nextBillTombstones);
              billTombstonesRef.current = nextBillTombstones;

              const confirmedSubIds = snapshot.subscriptionTombstones
                .filter((t) => !result.subscriptionTombstones.some((r) => r.clientId === t.clientId))
                .map((t) => t.clientId);
              const nextSubTombstones = pruneConfirmedSyncTombstones(
                subscriptionTombstonesRef.current,
                confirmedSubIds
              );
              const mergedSubs = reconcileSyncEntities(
                subscriptionsRef.current,
                result.subscriptions,
                nextSubTombstones
              );
              setSubscriptions(mergedSubs);
              subscriptionsRef.current = mergedSubs;
              setSubscriptionTombstones(nextSubTombstones);
              subscriptionTombstonesRef.current = nextSubTombstones;

              const confirmedBudgetIds = snapshot.budgetTombstones
                .filter((t) => !result.budgetTombstones.some((r) => r.clientId === t.clientId))
                .map((t) => t.clientId);
              const nextBudgetTombstones = pruneConfirmedSyncTombstones(
                budgetTombstonesRef.current,
                confirmedBudgetIds
              );
              const mergedBudgets = reconcileSyncEntities(
                budgetsRef.current,
                result.budgets,
                nextBudgetTombstones
              );
              setBudgets(mergedBudgets);
              budgetsRef.current = mergedBudgets;
              setBudgetTombstones(nextBudgetTombstones);
              budgetTombstonesRef.current = nextBudgetTombstones;
            }
            setFinanceSyncStatus('synced');
          } else if (result.status === 'offline') {
            setFinanceSyncStatus('offline');
          } else {
            setFinanceSyncStatus('error');
          }

          return result;
        } finally {
          if (syncGen === financeSyncGenerationRef.current) {
            setIsFinanceSyncing(false);
          }
          if (financeSyncInFlightRef.current === promiseHolder.current) {
            financeSyncInFlightRef.current = null;
          }
          if (
            financeTrailingSyncRequestedRef.current &&
            syncGen === financeSyncGenerationRef.current &&
            currentUserIdRef.current === userId &&
            !isResettingRef.current
          ) {
            financeTrailingSyncRequestedRef.current = false;
            void syncFinanceForUser(
              userId,
              {
                transactions: transactionsRef.current,
                transactionTombstones: transactionTombstonesRef.current,
                bills: billsRef.current,
                billTombstones: billTombstonesRef.current,
                subscriptions: subscriptionsRef.current,
                subscriptionTombstones: subscriptionTombstonesRef.current,
                budgets: budgetsRef.current,
                budgetTombstones: budgetTombstonesRef.current,
              },
              false
            );
          }
        }
      })();

      promiseHolder.current = run;
      financeSyncInFlightRef.current = run;
      return run;
    },
    []
  );

  const syncFinanceNow = useCallback(async (): Promise<FullFinanceSyncResult | null> => {
    const activeUserId = currentUserIdRef.current;
    if (activeUserId === null) {
      return null;
    }
    return syncFinanceForUser(
      activeUserId,
      {
        transactions: transactionsRef.current,
        transactionTombstones: transactionTombstonesRef.current,
        bills: billsRef.current,
        billTombstones: billTombstonesRef.current,
        subscriptions: subscriptionsRef.current,
        subscriptionTombstones: subscriptionTombstonesRef.current,
        budgets: budgetsRef.current,
        budgetTombstones: budgetTombstonesRef.current,
      },
      false
    );
  }, [syncFinanceForUser]);

  /**
   * Hydrates state for a specific user ID (or guest when userId is null).
   */
  const hydrateForUser = useCallback(async (userId: number | null) => {
    abortAndResetChatSession();
    setChatMessages([]);
    resetAiSettingsState();
    setPendingProfileModalSync(null);
    currentUserIdRef.current = userId;
    taskSyncGenerationRef.current++;
    taskSyncInFlightRef.current = null;
    setIsTaskSyncing(false);
    setTaskSyncStatus('idle');
    eventSyncGenerationRef.current++;
    eventSyncInFlightRef.current = null;
    midSyncConfirmedEventClientIdsRef.current.clear();
    midSyncConfirmedDeletedEventClientIdsRef.current.clear();
    midSyncConfirmedDeletedEventBackendIdsRef.current.clear();
    inFlightAiDeleteEventClientIdsRef.current.clear();
    inFlightAiDeleteEventBackendIdsRef.current.clear();
    inFlightAiDeleteConfirmPromisesRef.current.clear();
    setIsEventSyncing(false);
    setEventSyncStatus('idle');
    financeSyncGenerationRef.current++;
    financeSyncInFlightRef.current = null;
    financeTrailingSyncRequestedRef.current = false;
    setIsFinanceSyncing(false);
    setFinanceSyncStatus('idle');
    try {
      const result = await loadPersistedState(userId);
      const nextTaskTombstones = result.state.taskTombstones ?? [];
      const nextEventTombstones = result.state.eventTombstones ?? [];
      tasksRef.current = result.state.tasks;
      taskTombstonesRef.current = nextTaskTombstones;
      eventsRef.current = result.state.events;
      eventTombstonesRef.current = nextEventTombstones;
      setUser(result.state.user);
      setTasks(result.state.tasks);
      setTaskTombstones(nextTaskTombstones);
      setEvents(result.state.events);
      setEventTombstones(nextEventTombstones);
      setBills(result.state.bills);
      setBillTombstones(result.state.billTombstones ?? []);
      setTransactions(result.state.transactions);
      setTransactionTombstones(result.state.transactionTombstones ?? []);
      setSubscriptions(result.state.subscriptions);
      setSubscriptionTombstones(result.state.subscriptionTombstones ?? []);
      const hydratedBudgets =
        result.state.budgets && result.state.budgets.length > 0
          ? result.state.budgets
          : [
              buildDefaultBudgetRecord(result.state.budgetLimit, {
                syncStatus: undefined,
              }),
            ];
      setBudgets(hydratedBudgets);
      setBudgetTombstones(result.state.budgetTombstones ?? []);
      setChatMessages(result.state.chatMessages);
      setBudgetLimitState(result.state.budgetLimit);
      setHasInsightDismissed(result.state.hasInsightDismissed);
      setIsInsightRescheduled(result.state.isInsightRescheduled);
      setUnreadNotificationsCount(result.state.unreadNotificationsCount);
      return {
        state: {
          ...result.state,
          budgets: hydratedBudgets,
        },
        isFreshLaunch: result.isFreshLaunch,
      };
    } catch (err) {
      console.warn('[LifeOSContext] Error hydrating state for user:', userId, err);
      const fresh = getInitialAppState();
      const nextTaskTombstones = fresh.taskTombstones ?? [];
      const nextEventTombstones = fresh.eventTombstones ?? [];
      tasksRef.current = fresh.tasks;
      taskTombstonesRef.current = nextTaskTombstones;
      eventsRef.current = fresh.events;
      eventTombstonesRef.current = nextEventTombstones;
      setUser(fresh.user);
      setTasks(fresh.tasks);
      setTaskTombstones(nextTaskTombstones);
      setEvents(fresh.events);
      setEventTombstones(nextEventTombstones);
      setBills(fresh.bills);
      setBillTombstones(fresh.billTombstones ?? []);
      setTransactions(fresh.transactions);
      setTransactionTombstones(fresh.transactionTombstones ?? []);
      setSubscriptions(fresh.subscriptions);
      setSubscriptionTombstones(fresh.subscriptionTombstones ?? []);
      setBudgets(
        fresh.budgets ?? [buildDefaultBudgetRecord(fresh.budgetLimit, { syncStatus: undefined })]
      );
      setBudgetTombstones(fresh.budgetTombstones ?? []);
      setChatMessages(fresh.chatMessages);
      setBudgetLimitState(fresh.budgetLimit);
      setHasInsightDismissed(fresh.hasInsightDismissed);
      setIsInsightRescheduled(fresh.isInsightRescheduled);
      setUnreadNotificationsCount(fresh.unreadNotificationsCount);
      return {
        state: fresh,
        isFreshLaunch: false,
      };
    }
  }, [abortAndResetChatSession, resetAiSettingsState, setPendingProfileModalSync]);

  /**
   * Session Restoration / Bootstrap:
   * Checks for stored credentials, validates session with GET /auth/me,
   * restores authenticated state, or clears stale tokens and resets to unauthenticated.
   * Single-flight deduplication guarantees multiple simultaneous calls share one promise.
   */
  const bootstrapAuth = useCallback(async (): Promise<void> => {
    if (bootstrapPromiseRef.current) {
      return bootstrapPromiseRef.current;
    }

    const runBootstrap = async () => {
      setAuthStatus('loading');
      setIsLoading(true);

      try {
        // Shared, directly tested session restoration logic (no token -> no request;
        // invalid session -> credentials cleared).
        const result = await restoreSession();

        if (result.status === 'authenticated') {
          setCurrentUser(result.user);
          setIsAuthenticated(true);
          setAuthStatus('authenticated');
          const hydrated = await hydrateForUser(result.user.id);
          const onboardingDone = await getHasCompletedOnboarding(result.user.id);
          setIsOnboardingCompleted(onboardingDone);
          void initializeAiSettingsForUser(result.user.id);
          void syncTasksForUser(
            result.user.id,
            hydrated.state.tasks,
            hydrated.state.taskTombstones ?? [],
            hydrated.isFreshLaunch
          );
          void syncEventsForUser(
            result.user.id,
            hydrated.state.events,
            hydrated.state.eventTombstones ?? [],
            hydrated.isFreshLaunch
          );
          void syncFinanceForUser(
            result.user.id,
            {
              transactions: hydrated.state.transactions,
              transactionTombstones: hydrated.state.transactionTombstones ?? [],
              bills: hydrated.state.bills,
              billTombstones: hydrated.state.billTombstones ?? [],
              subscriptions: hydrated.state.subscriptions,
              subscriptionTombstones: hydrated.state.subscriptionTombstones ?? [],
              budgets:
                hydrated.state.budgets && hydrated.state.budgets.length > 0
                  ? hydrated.state.budgets
                  : [buildDefaultBudgetRecord(hydrated.state.budgetLimit)],
              budgetTombstones: hydrated.state.budgetTombstones ?? [],
            },
            hydrated.isFreshLaunch
          );
        } else {
          setCurrentUser(null);
          setIsAuthenticated(false);
          setAuthStatus('unauthenticated');
          await hydrateForUser(null);
          const onboardingDone = await getHasCompletedOnboarding(null);
          setIsOnboardingCompleted(onboardingDone);
        }
      } catch (err) {
        console.warn('[LifeOSContext] Unexpected error during session restoration.');
        await clearTokens();
        setCurrentUser(null);
        setIsAuthenticated(false);
        setAuthStatus('unauthenticated');
        await hydrateForUser(null);
        const onboardingDone = await getHasCompletedOnboarding(null);
        setIsOnboardingCompleted(onboardingDone);
      } finally {
        setIsLoading(false);
        setIsHydrated(true);
        bootstrapPromiseRef.current = null;
      }
    };

    bootstrapPromiseRef.current = runBootstrap();
    return bootstrapPromiseRef.current;
  }, [hydrateForUser, initializeAiSettingsForUser, syncTasksForUser, syncEventsForUser, syncFinanceForUser]);

  // Initial mount: trigger session restoration and initial hydration
  useEffect(() => {
    let isMounted = true;
    bootstrapAuth();
    return () => {
      isMounted = false;
    };
  }, [bootstrapAuth]);

  // Connect API client lifecycle hooks (onAuthExpired & onTokenRefreshed)
  useEffect(() => {
    const handleAuthExpired = async () => {
      console.warn('[LifeOSContext] Authentication expired event received from API client.');
      abortAndResetChatSession();
      setChatMessages([]);
      resetAiSettingsState();
      setPendingProfileModalSync(null);
      setCurrentUser(null);
      setIsAuthenticated(false);
      setAuthStatus('unauthenticated');
      await hydrateForUser(null);
    };

    const handleTokenRefreshed = (_newToken: string) => {
      setIsAuthenticated(true);
      setAuthStatus('authenticated');
    };

    const unsubscribeAuthExpired = apiClient.onAuthExpired(handleAuthExpired);
    const unsubscribeTokenRefreshed = apiClient.onTokenRefreshed(handleTokenRefreshed);

    return () => {
      unsubscribeAuthExpired();
      unsubscribeTokenRefreshed();
    };
  }, [hydrateForUser, abortAndResetChatSession, resetAiSettingsState, setPendingProfileModalSync]);

  const persistedChatJson = useMemo(
    () => JSON.stringify(stripEphemeralChatMessages(chatMessages)),
    [chatMessages]
  );

  const latestPersistedMetaRef = useRef({
    isHydrated,
    persistedChatJson,
    budgetLimit,
    hasInsightDismissed,
    isInsightRescheduled,
    unreadNotificationsCount,
  });
  latestPersistedMetaRef.current = {
    isHydrated,
    persistedChatJson,
    budgetLimit,
    hasInsightDismissed,
    isInsightRescheduled,
    unreadNotificationsCount,
  };

  // Safe debounced persistence: only saves when hydrated and not resetting, namespaced by user
  useEffect(() => {
    if (!isHydrated || isResettingRef.current) return;

    const currentGen = ++saveGenerationRef.current;
    const targetUserId = currentUserIdRef.current;

    const timer = setTimeout(async () => {
      if (currentGen !== saveGenerationRef.current || isResettingRef.current) {
        return;
      }
      const sanitizedEvents = events.map((ev) =>
        isEventLockedByInFlightAiDelete(ev.id, ev.backendId) &&
        ev.syncStatus === 'pending'
          ? { ...ev, syncStatus: 'synced' as const }
          : ev
      );
      const snapshot: LifeOSPersistedState = {
        version: CURRENT_SCHEMA_VERSION,
        lastSavedAt: new Date().toISOString(),
        user,
        tasks,
        taskTombstones,
        events: sanitizedEvents,
        eventTombstones,
        bills,
        billTombstones,
        transactions,
        transactionTombstones,
        subscriptions,
        subscriptionTombstones,
        budgets,
        budgetTombstones,
        chatMessages: JSON.parse(persistedChatJson) as ChatMessage[],
        budgetLimit,
        hasInsightDismissed,
        isInsightRescheduled,
        unreadNotificationsCount,
      };
      await savePersistedState(snapshot, targetUserId);
    }, 300);

    return () => clearTimeout(timer);
  }, [
    isHydrated,
    user,
    tasks,
    taskTombstones,
    events,
    eventTombstones,
    bills,
    billTombstones,
    transactions,
    transactionTombstones,
    subscriptions,
    subscriptionTombstones,
    budgets,
    budgetTombstones,
    persistedChatJson,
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

  const copilotSyncFeedback = useMemo(
    () =>
      deriveCopilotSyncFeedback({
        tasks,
        taskTombstones,
        taskSyncStatus,
        isTaskSyncing,
        events,
        eventTombstones,
        eventSyncStatus,
        isEventSyncing,
        isAuthenticated,
        isHydrated,
        aiPermissions,
      }),
    [
      tasks,
      taskTombstones,
      taskSyncStatus,
      isTaskSyncing,
      events,
      eventTombstones,
      eventSyncStatus,
      isEventSyncing,
      isAuthenticated,
      isHydrated,
      aiPermissions,
    ]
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

  const toggleTask = useCallback(
    (id: string) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const target = tasksRef.current.find((t) => t.id === id);
      if (!target) return;

      const nextCompleted = !target.completed;
      const nextCompletedAt = nextCompleted
        ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : undefined;
      const updatedTask: Task = {
        ...target,
        completed: nextCompleted,
        completedAt: nextCompletedAt,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : target.syncStatus,
      };

      taskMutationVersionRef.current++;
      const nextTasks = tasksRef.current.map((t) => (t.id === id ? updatedTask : t));
      tasksRef.current = nextTasks;
      setTasks(nextTasks);

      if (opUserId !== null) {
        dispatchSingleTaskSync(opUserId, updatedTask, 'update');
      }
    },
    [dispatchSingleTaskSync]
  );

  const addTask = useCallback(
    (input: NewTaskInput) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const newTask: Task = {
        id: generateStableTaskId(),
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
        reminderEnabled: input.reminderEnabled ?? false,
        timeSlot: input.timeSlot,
        dueLabel: input.dueLabel || 'Today',
        createdAt: nowIso,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : undefined,
      };

      taskMutationVersionRef.current++;
      const nextTasks = [newTask, ...tasksRef.current];
      tasksRef.current = nextTasks;
      setTasks(nextTasks);

      if (opUserId !== null) {
        dispatchSingleTaskSync(opUserId, newTask, 'create');
      }
    },
    [dispatchSingleTaskSync]
  );

  const updateTask = useCallback(
    (id: string, updates: Partial<Task>) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const target = tasksRef.current.find((t) => t.id === id);

      taskMutationVersionRef.current++;
      if (!target) {
        const nextTasks = tasksRef.current.map((t) =>
          t.id === id
            ? {
                ...t,
                ...updates,
                updatedAt: nowIso,
                syncStatus: opUserId !== null ? 'pending' : t.syncStatus,
              }
            : t
        );
        tasksRef.current = nextTasks;
        setTasks(nextTasks);
        return;
      }

      const updatedTask: Task = {
        ...target,
        ...updates,
        id: target.id, // Preserve stable client identity permanently
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : target.syncStatus,
      };
      const nextTasks = tasksRef.current.map((t) => (t.id === id ? updatedTask : t));
      tasksRef.current = nextTasks;
      setTasks(nextTasks);

      if (opUserId !== null) {
        dispatchSingleTaskSync(opUserId, updatedTask, 'update');
      }
    },
    [dispatchSingleTaskSync]
  );

  const deleteTask = useCallback(
    (id: string) => {
      const opUserId = currentUserIdRef.current;
      taskMutationVersionRef.current++;
      const nextTasks = tasksRef.current.filter((t) => t.id !== id);
      tasksRef.current = nextTasks;
      setTasks(nextTasks);

      if (opUserId !== null) {
        const deletedAt = new Date().toISOString();
        const nextTombstones = addTaskTombstone(taskTombstonesRef.current, id, deletedAt);
        taskTombstonesRef.current = nextTombstones;
        setTaskTombstones(nextTombstones);
        dispatchSingleTaskDelete(opUserId, id);
      }
    },
    [dispatchSingleTaskDelete]
  );

  const toggleSubtask = useCallback(
    (taskId: string, subtaskId: string) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target || !target.checklist) return;

      const updatedChecklist = target.checklist.map((st) =>
        st.id === subtaskId ? { ...st, completed: !st.completed } : st
      );
      const completedCount = updatedChecklist.filter((st) => st.completed).length;
      const updatedTask: Task = {
        ...target,
        checklist: updatedChecklist,
        checklistCompleted: completedCount,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : target.syncStatus,
      };

      taskMutationVersionRef.current++;
      const nextTasks = tasksRef.current.map((t) => (t.id === taskId ? updatedTask : t));
      tasksRef.current = nextTasks;
      setTasks(nextTasks);

      if (opUserId !== null) {
        dispatchSingleTaskSync(opUserId, updatedTask, 'update');
      }
    },
    [dispatchSingleTaskSync]
  );

  const addEvent = useCallback(
    (input: NewCalendarEventInput) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const newEvent: CalendarEvent = {
        id: generateStableEventId(),
        title: input.title,
        calendarTitle: input.title,
        date: input.date,
        monthShort: getMonthShort(input.date),
        dayNumber: getDayNumber(input.date),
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
        createdAt: nowIso,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : undefined,
      };

      eventMutationVersionRef.current++;
      const nextEvents = [...eventsRef.current, newEvent];
      eventsRef.current = nextEvents;
      setEvents(nextEvents);

      if (opUserId !== null) {
        dispatchSingleEventSync(opUserId, newEvent, 'create');
      }
    },
    [dispatchSingleEventSync]
  );

  const updateEvent = useCallback(
    (id: string, updates: Partial<CalendarEvent>) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const target = eventsRef.current.find((e) => e.id === id);

      if (isEventLockedByInFlightAiDelete(id, target?.backendId)) {
        return;
      }

      eventMutationVersionRef.current++;
      if (!target) {
        const nextEvents = eventsRef.current.map((e) =>
          e.id === id
            ? {
                ...e,
                ...updates,
                updatedAt: nowIso,
                syncStatus: opUserId !== null ? 'pending' : e.syncStatus,
              }
            : e
        );
        eventsRef.current = nextEvents;
        setEvents(nextEvents);
        return;
      }

      const nextDate = updates.date ?? target.date;
      const updatedEvent: CalendarEvent = {
        ...target,
        ...updates,
        id: target.id, // Preserve stable client identity permanently
        monthShort: updates.date ? getMonthShort(nextDate) : updates.monthShort ?? target.monthShort,
        dayNumber: updates.date ? getDayNumber(nextDate) : updates.dayNumber ?? target.dayNumber,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : target.syncStatus,
      };
      const nextEvents = eventsRef.current.map((e) => (e.id === id ? updatedEvent : e));
      eventsRef.current = nextEvents;
      setEvents(nextEvents);

      if (opUserId !== null) {
        dispatchSingleEventSync(opUserId, updatedEvent, 'update');
      }
    },
    [dispatchSingleEventSync, isEventLockedByInFlightAiDelete]
  );

  const deleteEvent = useCallback(
    (id: string) => {
      const target = eventsRef.current.find((e) => e.id === id);
      if (isEventLockedByInFlightAiDelete(id, target?.backendId)) {
        return;
      }
      const opUserId = currentUserIdRef.current;
      eventMutationVersionRef.current++;
      const nextEvents = eventsRef.current.filter((e) => e.id !== id);
      eventsRef.current = nextEvents;
      setEvents(nextEvents);

      if (opUserId !== null) {
        const deletedAt = new Date().toISOString();
        const nextTombstones = addEventTombstone(eventTombstonesRef.current, id, deletedAt);
        eventTombstonesRef.current = nextTombstones;
        setEventTombstones(nextTombstones);
        dispatchSingleEventDelete(opUserId, id, target?.backendId);
      }
    },
    [dispatchSingleEventDelete, isEventLockedByInFlightAiDelete]
  );

  const triggerAuthenticatedFinanceSync = useCallback(
    (opUserId: number | null) => {
      if (opUserId === null) return;
      void syncFinanceForUser(
        opUserId,
        {
          transactions: transactionsRef.current,
          transactionTombstones: transactionTombstonesRef.current,
          bills: billsRef.current,
          billTombstones: billTombstonesRef.current,
          subscriptions: subscriptionsRef.current,
          subscriptionTombstones: subscriptionTombstonesRef.current,
          budgets: budgetsRef.current,
          budgetTombstones: budgetTombstonesRef.current,
        },
        false
      );
    },
    [syncFinanceForUser]
  );

  const addTransaction = useCallback(
    (input: NewTransactionInput) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const newTx: Transaction = {
        id: generateStableTransactionId(),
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
        createdAt: nowIso,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : undefined,
      };
      financeMutationVersionRef.current++;
      const nextTxs = [newTx, ...transactionsRef.current];
      transactionsRef.current = nextTxs;
      setTransactions(nextTxs);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const updateTransaction = useCallback(
    (id: string, updates: Partial<Transaction>) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const prevBills = billsRef.current;
      const result = executeUpdateTransaction(prevBills, transactionsRef.current, id, updates);

      const nextBills =
        opUserId !== null
          ? result.bills.map((b, idx) =>
              b !== prevBills[idx] ? { ...b, syncStatus: 'pending' as const, updatedAt: nowIso } : b
            )
          : result.bills;
      const nextTxs =
        opUserId !== null
          ? result.transactions.map((tx) =>
              tx.id === id ? { ...tx, syncStatus: 'pending' as const, updatedAt: nowIso } : tx
            )
          : result.transactions;

      financeMutationVersionRef.current++;
      billsRef.current = nextBills;
      transactionsRef.current = nextTxs;
      setBills(nextBills);
      setTransactions(nextTxs);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const prevBills = billsRef.current;
      const result = executeDeleteTransaction(prevBills, transactionsRef.current, id);

      const prevBillMap = new Map(prevBills.map((b) => [b.id, b]));
      const nextBills =
        opUserId !== null
          ? result.bills.map((b) =>
              b !== prevBillMap.get(b.id)
                ? { ...b, syncStatus: 'pending' as const, updatedAt: nowIso }
                : b
            )
          : result.bills;

      financeMutationVersionRef.current++;
      billsRef.current = nextBills;
      transactionsRef.current = result.transactions;
      setBills(nextBills);
      setTransactions(result.transactions);

      if (opUserId !== null) {
        const nextTombstones = addFinanceTombstone(transactionTombstonesRef.current, id, nowIso);
        transactionTombstonesRef.current = nextTombstones;
        setTransactionTombstones(nextTombstones);
        triggerAuthenticatedFinanceSync(opUserId);
      }
    },
    [triggerAuthenticatedFinanceSync]
  );

  const addBill = useCallback(
    (input: NewBillInput) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const newBill: Bill = {
        id: generateStableBillId(),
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
        createdAt: nowIso,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : undefined,
      };
      financeMutationVersionRef.current++;
      const nextBills = [newBill, ...billsRef.current];
      billsRef.current = nextBills;
      setBills(nextBills);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const updateBill = useCallback(
    (id: string, updates: Partial<Bill>) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const prevTxs = transactionsRef.current;
      const result = executeUpdateBill(billsRef.current, prevTxs, id, updates);

      const nextBills =
        opUserId !== null
          ? result.bills.map((b) =>
              b.id === id ? { ...b, syncStatus: 'pending' as const, updatedAt: nowIso } : b
            )
          : result.bills;

      const prevTxMap = new Map(prevTxs.map((tx) => [tx.id, tx]));
      const nextTxIdSet = new Set(result.transactions.map((tx) => tx.id));
      const nextTxs =
        opUserId !== null
          ? result.transactions.map((tx) =>
              tx !== prevTxMap.get(tx.id)
                ? { ...tx, syncStatus: 'pending' as const, updatedAt: nowIso }
                : tx
            )
          : result.transactions;

      financeMutationVersionRef.current++;
      billsRef.current = nextBills;
      transactionsRef.current = nextTxs;
      setBills(nextBills);
      setTransactions(nextTxs);

      if (opUserId !== null) {
        let nextTxTombstones = transactionTombstonesRef.current;
        for (const prevTx of prevTxs) {
          if (!nextTxIdSet.has(prevTx.id)) {
            nextTxTombstones = addFinanceTombstone(nextTxTombstones, prevTx.id, nowIso);
          }
        }
        transactionTombstonesRef.current = nextTxTombstones;
        setTransactionTombstones(nextTxTombstones);
        triggerAuthenticatedFinanceSync(opUserId);
      }
    },
    [triggerAuthenticatedFinanceSync]
  );

  const deleteBill = useCallback(
    (id: string) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const prevTxs = transactionsRef.current;
      const result = executeDeleteBill(billsRef.current, prevTxs, id);
      const nextTxIdSet = new Set(result.transactions.map((tx) => tx.id));

      financeMutationVersionRef.current++;
      billsRef.current = result.bills;
      transactionsRef.current = result.transactions;
      setBills(result.bills);
      setTransactions(result.transactions);

      if (opUserId !== null) {
        const nextBillTombstones = addFinanceTombstone(billTombstonesRef.current, id, nowIso);
        billTombstonesRef.current = nextBillTombstones;
        setBillTombstones(nextBillTombstones);

        let nextTxTombstones = transactionTombstonesRef.current;
        for (const prevTx of prevTxs) {
          if (!nextTxIdSet.has(prevTx.id)) {
            nextTxTombstones = addFinanceTombstone(nextTxTombstones, prevTx.id, nowIso);
          }
        }
        transactionTombstonesRef.current = nextTxTombstones;
        setTransactionTombstones(nextTxTombstones);
        triggerAuthenticatedFinanceSync(opUserId);
      }
    },
    [triggerAuthenticatedFinanceSync]
  );

  const payBill = useCallback(
    (id: string) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const result = executePayBill(billsRef.current, transactionsRef.current, id);

      const nextBills =
        opUserId !== null
          ? result.bills.map((b) =>
              b.id === id ? { ...b, syncStatus: 'pending' as const, updatedAt: nowIso } : b
            )
          : result.bills;
      const nextTxs =
        opUserId !== null && result.createdTransaction
          ? result.transactions.map((tx) =>
              tx.id === result.createdTransaction!.id
                ? { ...tx, syncStatus: 'pending' as const, updatedAt: nowIso }
                : tx
            )
          : result.transactions;

      financeMutationVersionRef.current++;
      billsRef.current = nextBills;
      transactionsRef.current = nextTxs;
      setBills(nextBills);
      setTransactions(nextTxs);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const addSubscription = useCallback(
    (input: NewSubscriptionInput) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const cost = Math.max(0, Number(input.monthlyCost) || 0);
      const newSub: SubscriptionService = {
        id: generateStableSubscriptionId(),
        name: input.name.trim(),
        monthlyCost: cost,
        priceLabel: input.priceLabel || `$${cost.toFixed(2)}/mo`,
        iconType: input.iconType || 'cloud',
        tone: input.tone || 'neutral',
        isActive: input.isActive !== undefined ? input.isActive : true,
        cycleInterval: input.cycleInterval || 'monthly',
        billingPeriodCost: input.billingPeriodCost,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : undefined,
      };
      financeMutationVersionRef.current++;
      const nextSubs = [...subscriptionsRef.current, newSub];
      subscriptionsRef.current = nextSubs;
      setSubscriptions(nextSubs);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const updateSubscription = useCallback(
    (id: string, updates: Partial<SubscriptionService>) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const nextSubs = subscriptionsRef.current.map((s) => {
        if (s.id === id) {
          const updated: SubscriptionService = {
            ...s,
            ...updates,
            updatedAt: nowIso,
            syncStatus: opUserId !== null ? 'pending' : s.syncStatus,
          };
          if (updates.monthlyCost !== undefined && !updates.priceLabel) {
            updated.priceLabel = `$${updates.monthlyCost.toFixed(2)}/mo`;
          }
          return updated;
        }
        return s;
      });
      financeMutationVersionRef.current++;
      subscriptionsRef.current = nextSubs;
      setSubscriptions(nextSubs);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const deleteSubscription = useCallback(
    (id: string) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const nextSubs = subscriptionsRef.current.filter((s) => s.id !== id);
      financeMutationVersionRef.current++;
      subscriptionsRef.current = nextSubs;
      setSubscriptions(nextSubs);

      if (opUserId !== null) {
        const nextTombstones = addFinanceTombstone(
          subscriptionTombstonesRef.current,
          id,
          nowIso
        );
        subscriptionTombstonesRef.current = nextTombstones;
        setSubscriptionTombstones(nextTombstones);
        triggerAuthenticatedFinanceSync(opUserId);
      }
    },
    [triggerAuthenticatedFinanceSync]
  );

  const toggleSubscriptionStatus = useCallback(
    (id: string) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const nextSubs = subscriptionsRef.current.map((s) =>
        s.id === id
          ? {
              ...s,
              isActive: s.isActive === false,
              updatedAt: nowIso,
              syncStatus: opUserId !== null ? ('pending' as const) : s.syncStatus,
            }
          : s
      );
      financeMutationVersionRef.current++;
      subscriptionsRef.current = nextSubs;
      setSubscriptions(nextSubs);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const setBudgetLimit = useCallback(
    (newLimit: number) => {
      const opUserId = currentUserIdRef.current;
      const nowIso = new Date().toISOString();
      const normalized =
        Number.isFinite(newLimit) && newLimit >= 0 ? Number(newLimit.toFixed(2)) : 0;
      setBudgetLimitState(normalized);

      const existingDefault = budgetsRef.current.find(
        (b) => b.id === DEFAULT_MONTHLY_BUDGET_CLIENT_ID
      );
      const updatedDefault = buildDefaultBudgetRecord(normalized, {
        backendId: existingDefault?.backendId,
        createdAt: existingDefault?.createdAt ?? nowIso,
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : existingDefault?.syncStatus,
      });

      const nextBudgets = existingDefault
        ? budgetsRef.current.map((b) =>
            b.id === DEFAULT_MONTHLY_BUDGET_CLIENT_ID ? updatedDefault : b
          )
        : [updatedDefault, ...budgetsRef.current];

      financeMutationVersionRef.current++;
      budgetsRef.current = nextBudgets;
      setBudgets(nextBudgets);
      triggerAuthenticatedFinanceSync(opUserId);
    },
    [triggerAuthenticatedFinanceSync]
  );

  const dismissInsight = useCallback(() => {
    setHasInsightDismissed(true);
  }, []);

  const rescheduleConflictingMeeting = useCallback(() => {
    setIsInsightRescheduled(true);
    const opUserId = currentUserIdRef.current;
    const nowIso = new Date().toISOString();

    const targetTask = tasksRef.current.find((t) => t.id === 't-8');
    if (targetTask) {
      const updatedTask: Task = {
        ...targetTask,
        timeSlot: '7:45 PM',
        dueLabel: 'Due 7:45 PM (Rescheduled)',
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : targetTask.syncStatus,
      };
      taskMutationVersionRef.current++;
      const nextTasks = tasksRef.current.map((t) => (t.id === 't-8' ? updatedTask : t));
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
      if (opUserId !== null) {
        dispatchSingleTaskSync(opUserId, updatedTask, 'update');
      }
    }

    const targetEvent = eventsRef.current.find((e) => e.id === 'e-4');
    if (targetEvent) {
      const updatedEvent: CalendarEvent = {
        ...targetEvent,
        startTime: '6:30 PM',
        endTime: '7:30 PM',
        displayStartTime: '06:30',
        displayEndTime: '07:30 PM',
        headerRightLabel: 'Court 3 · Confirmed',
        updatedAt: nowIso,
        syncStatus: opUserId !== null ? 'pending' : targetEvent.syncStatus,
      };
      eventMutationVersionRef.current++;
      const nextEvents = eventsRef.current.map((e) => (e.id === 'e-4' ? updatedEvent : e));
      eventsRef.current = nextEvents;
      setEvents(nextEvents);
      if (opUserId !== null) {
        dispatchSingleEventSync(opUserId, updatedEvent, 'update');
      }
    }
  }, [dispatchSingleTaskSync, dispatchSingleEventSync]);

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
              const opUserId = currentUserIdRef.current;
              const targetTask = tasksRef.current.find((t) => t.id === targetId);
              if (targetTask && !targetTask.completed) {
                const nowIso = new Date().toISOString();
                const completedTask: Task = {
                  ...targetTask,
                  completed: true,
                  completedAt:
                    targetTask.completedAt ||
                    new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  updatedAt: nowIso,
                  syncStatus: opUserId !== null ? 'pending' : targetTask.syncStatus,
                };
                taskMutationVersionRef.current++;
                const nextTasks = tasksRef.current.map((t) =>
                  t.id === targetId ? completedTask : t
                );
                tasksRef.current = nextTasks;
                setTasks(nextTasks);
                if (opUserId !== null) {
                  dispatchSingleTaskSync(opUserId, completedTask, 'update');
                }
              }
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
    [rescheduleConflictingMeeting, payBill, addTask, dispatchSingleTaskSync]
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

  const updatePendingActionOnMessage = useCallback(
    (
      messageId: string,
      actionId: string,
      updater: (current: CopilotPendingActionState) => CopilotPendingActionState
    ) => {
      setChatMessages((prev) =>
        prev.map((msg) => {
          if (msg.id !== messageId || !msg.pendingAction || msg.pendingAction.actionId !== actionId) {
            return msg;
          }
          return {
            ...msg,
            pendingAction: updater(msg.pendingAction),
          };
        })
      );
    },
    []
  );

  const applyPendingActionError = useCallback(
    (
      messageId: string,
      actionId: string,
      err: unknown,
      signal: AbortSignal,
      operation: 'confirm' | 'cancel',
      actionType?: AIActionType
    ) => {
      const classified = classifyAiActionError(err, { signal, operation, actionType });
      if (classified.actionOutcome === 'aborted') {
        return;
      }

      const targetMsg = chatMessagesRef.current.find((m) => m.id === messageId);
      const targetTraceOpId = targetMsg?.operationId;

      if (classified.actionOutcome === 'expired') {
        updatePendingActionOnMessage(messageId, actionId, (current) => ({
          ...current,
          status: 'expired',
          errorMessage: undefined,
          errorCode: classified.errorCode,
          retryable: false,
          canOpenPrivacySettings: false,
          statusMessage: classified.message,
        }));
        if (targetTraceOpId && actionType) {
          updateOperationTrace(targetTraceOpId, (trace) =>
            finishPendingActionDecisionTrace(
              trace,
              actionType,
              actionId,
              'expired',
              classified.message
            )
          );
        }
        return;
      }

      if (classified.actionOutcome === 'unavailable') {
        updatePendingActionOnMessage(messageId, actionId, (current) => ({
          ...current,
          status: 'unavailable',
          errorMessage: undefined,
          errorCode: classified.errorCode,
          retryable: false,
          canOpenPrivacySettings: false,
          statusMessage: classified.message,
        }));
        if (targetTraceOpId && actionType) {
          updateOperationTrace(targetTraceOpId, (trace) =>
            finishPendingActionDecisionTrace(
              trace,
              actionType,
              actionId,
              'unavailable',
              classified.message
            )
          );
        }
        return;
      }

      updatePendingActionOnMessage(messageId, actionId, (current) => ({
        ...current,
        status: 'error',
        errorMessage: classified.message,
        errorCode: classified.errorCode,
        retryable: classified.retryable,
        requiredPermission: classified.requiredPermission,
        canOpenPrivacySettings: classified.canOpenPrivacySettings,
      }));
      if (targetTraceOpId && actionType) {
        updateOperationTrace(targetTraceOpId, (trace) =>
          finishPendingActionDecisionTrace(
            trace,
            actionType,
            actionId,
            'failed',
            classified.message
          )
        );
      }
    },
    [updateOperationTrace, updatePendingActionOnMessage]
  );

  const confirmPendingAction = useCallback(
    async (messageId: string, actionId: string): Promise<void> => {
      const trimmedActionId = typeof actionId === 'string' ? actionId.trim() : '';
      if (!trimmedActionId || actionRequestsInFlightRef.current.has(trimmedActionId)) {
        return;
      }

      const targetMsg = chatMessagesRef.current.find(
        (m) => m.id === messageId && m.pendingAction?.actionId === trimmedActionId
      );
      const currentAction = targetMsg?.pendingAction;
      if (!currentAction) {
        return;
      }
      const targetTraceOpId = targetMsg.operationId ?? null;

      const canConfirm =
        currentAction.status === 'pending' ||
        (currentAction.status === 'error' && currentAction.retryable !== false);
      if (!canConfirm) {
        return;
      }

      if (isPendingActionExpired(currentAction.expiresAt)) {
        updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
          ...current,
          status: 'expired',
          errorMessage: undefined,
          retryable: false,
          canOpenPrivacySettings: false,
          statusMessage:
            current.actionType === 'complete_task'
              ? 'This Task completion proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
              : current.actionType === 'delete_calendar_event'
                ? 'This Calendar deletion proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
                : current.actionType === 'update_calendar_event'
                  ? 'This Calendar update proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
                  : current.actionType === 'create_calendar_event'
                    ? 'This Calendar event proposal expired before confirmation. Ask Copilot to prepare a new event if needed.'
                    : 'This Task proposal expired before confirmation. Ask Copilot to prepare a new Task if needed.',
        }));
        return;
      }

      let precheckDeleteTargetSnapshot: CalendarEvent | undefined;
      let precheckDeleteClientIds: string[] = [];
      if (
        currentAction.actionType === 'delete_calendar_event' &&
        currentAction.proposedCalendarEventDelete
      ) {
        const targetDelete = currentAction.proposedCalendarEventDelete;
        const matchingLocalEvent = eventsRef.current.find(
          (item) =>
            item.id === targetDelete.client_id ||
            item.backendId === targetDelete.event_id
        );
        precheckDeleteTargetSnapshot = matchingLocalEvent;
        const candidateClientIds = Array.from(
          new Set([
            targetDelete.client_id,
            ...(matchingLocalEvent ? [matchingLocalEvent.id] : []),
          ])
        );
        precheckDeleteClientIds = candidateClientIds;
        const hasPendingDeletion =
          eventTombstonesRef.current.some((tomb) =>
            candidateClientIds.includes(tomb.clientId)
          ) ||
          candidateClientIds.some((cid) =>
            midSyncConfirmedDeletedEventClientIdsRef.current.has(cid)
          );
        const hasUnsyncedLocalChanges = Boolean(
          matchingLocalEvent &&
            (matchingLocalEvent.syncStatus === 'pending' ||
              matchingLocalEvent.syncStatus === 'error')
        );
        const isMissingFromLocalState = !matchingLocalEvent;
        if (hasPendingDeletion || hasUnsyncedLocalChanges || isMissingFromLocalState) {
          const errorMessage = hasPendingDeletion
            ? 'This Calendar event already has a pending or completed local deletion. Sync your Calendar first before confirming AI deletion.'
            : hasUnsyncedLocalChanges
              ? 'This Calendar event has unsynced local edits. Sync your Calendar first before confirming AI deletion.'
              : 'This Calendar event is not present in your local Calendar or has already been deleted. Sync your Calendar first before confirming AI deletion.';
          updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
            ...current,
            status: 'error',
            errorCode: 'sync_conflict',
            retryable: true,
            canOpenPrivacySettings: false,
            errorMessage,
          }));
          return;
        }
      }

      if (
        currentAction.actionType === 'update_calendar_event' &&
        currentAction.proposedCalendarEventUpdate
      ) {
        const targetUpdate = currentAction.proposedCalendarEventUpdate;
        const matchingLocalEvent = eventsRef.current.find(
          (item) =>
            item.id === targetUpdate.client_id ||
            item.backendId === targetUpdate.event_id
        );
        const hasPendingDeletion = eventTombstonesRef.current.some(
          (tomb) => tomb.clientId === targetUpdate.client_id
        );
        const hasUnsyncedLocalChanges =
          matchingLocalEvent &&
          (matchingLocalEvent.syncStatus === 'pending' ||
            matchingLocalEvent.syncStatus === 'error');
        if (hasPendingDeletion || hasUnsyncedLocalChanges) {
          updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
            ...current,
            status: 'error',
            errorCode: 'sync_conflict',
            retryable: true,
            canOpenPrivacySettings: false,
            errorMessage:
              'This Calendar event has unsynced local edits or a pending deletion. Sync your Calendar first before confirming AI updates.',
          }));
          return;
        }
      }

      if (
        currentAction.actionType === 'complete_task' &&
        currentAction.proposedCompletion
      ) {
        const targetPreview = currentAction.proposedCompletion;
        const matchingLocalTask = tasksRef.current.find(
          (item) =>
            item.id === targetPreview.client_id ||
            item.backendId === targetPreview.task_id
        );
        const hasPendingDeletion = taskTombstonesRef.current.some(
          (tomb) => tomb.clientId === targetPreview.client_id
        );
        const hasUnsyncedLocalChanges =
          matchingLocalTask &&
          (matchingLocalTask.syncStatus === 'pending' ||
            matchingLocalTask.syncStatus === 'error');
        if (hasPendingDeletion || hasUnsyncedLocalChanges) {
          updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
            ...current,
            status: 'error',
            errorCode: 'sync_conflict',
            retryable: true,
            canOpenPrivacySettings: false,
            errorMessage:
              'This Task has unsynced local changes or a pending deletion. Sync your Tasks first before confirming AI completion.',
          }));
          return;
        }
      }

      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;
      if (opUserId === null) {
        updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
          ...current,
          status: 'error',
          errorMessage:
            current.actionType === 'create_calendar_event' ||
            current.actionType === 'update_calendar_event' ||
            current.actionType === 'delete_calendar_event'
              ? 'Please sign in before confirming this Calendar action.'
              : 'Please sign in before confirming this Task.',
          retryable: false,
          canOpenPrivacySettings: false,
        }));
        return;
      }

      const deleteTargetClientId =
        currentAction.actionType === 'delete_calendar_event'
          ? currentAction.proposedCalendarEventDelete?.client_id ?? null
          : null;
      const deleteTargetBackendId =
        currentAction.actionType === 'delete_calendar_event'
          ? currentAction.proposedCalendarEventDelete?.event_id
          : undefined;
      const deleteTargetTitle =
        currentAction.actionType === 'delete_calendar_event'
          ? currentAction.proposedCalendarEventDelete?.event.title
          : undefined;
      const deleteTargetSnapshotAtDispatch =
        precheckDeleteTargetSnapshot ??
        (deleteTargetClientId
          ? eventsRef.current.find(
              (item) =>
                item.id === deleteTargetClientId ||
                (typeof deleteTargetBackendId === 'number' &&
                  item.backendId === deleteTargetBackendId)
            )
          : undefined);
      const lockedDeleteClientIds = Array.from(
        new Set([
          ...precheckDeleteClientIds,
          ...(deleteTargetClientId ? [deleteTargetClientId] : []),
          ...(deleteTargetSnapshotAtDispatch ? [deleteTargetSnapshotAtDispatch.id] : []),
        ])
      );
      const deleteBarrierHolder: { resolve: (() => void) | null } = {
        resolve: null,
      };
      let deleteBarrierPromise: Promise<void> | null = null;
      if (currentAction.actionType === 'delete_calendar_event') {
        lockedDeleteClientIds.forEach((cid) =>
          inFlightAiDeleteEventClientIdsRef.current.add(cid)
        );
        if (typeof deleteTargetBackendId === 'number') {
          inFlightAiDeleteEventBackendIdsRef.current.add(deleteTargetBackendId);
        }
        deleteBarrierPromise = new Promise<void>((resolve) => {
          deleteBarrierHolder.resolve = resolve;
        });
        inFlightAiDeleteConfirmPromisesRef.current.add(deleteBarrierPromise);
      }

      const controller = new AbortController();
      actionRequestsInFlightRef.current.add(trimmedActionId);
      actionAbortControllersRef.current.set(trimmedActionId, controller);

      updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
        ...current,
        status: 'confirming',
        errorMessage: undefined,
        errorCode: undefined,
        retryable: false,
      }));
      if (targetTraceOpId) {
        updateOperationTrace(targetTraceOpId, (trace) =>
          startPendingActionDecisionTrace(
            trace,
            currentAction.actionType,
            trimmedActionId,
            'confirm',
            describePendingActionTarget(currentAction)
          )
        );
      }

      try {
        const result = await confirmAiAction(trimmedActionId, {
          signal: controller.signal,
        });

        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          isResettingRef.current
        ) {
          return;
        }

        if (result.action_type === 'delete_calendar_event') {
          const targetClientId =
            result.executed_entity_client_id || deleteTargetClientId || '';
          const allTargetClientIds = Array.from(
            new Set([
              ...lockedDeleteClientIds,
              ...(targetClientId ? [targetClientId] : []),
            ])
          );
          const reconciled = reconcileConfirmedCalendarDeletion({
            targetClientId,
            targetBackendId: deleteTargetBackendId,
            currentEvents: eventsRef.current,
            tombstones: eventTombstonesRef.current,
            snapshotAtDispatch: deleteTargetSnapshotAtDispatch,
          });
          eventMutationVersionRef.current++;
          if (eventSyncInFlightRef.current !== null) {
            allTargetClientIds.forEach((cid) =>
              midSyncConfirmedDeletedEventClientIdsRef.current.add(cid)
            );
            if (typeof deleteTargetBackendId === 'number') {
              midSyncConfirmedDeletedEventBackendIdsRef.current.add(
                deleteTargetBackendId
              );
            }
          }
          lockedDeleteClientIds.forEach((cid) =>
            inFlightAiDeleteEventClientIdsRef.current.delete(cid)
          );
          if (typeof deleteTargetBackendId === 'number') {
            inFlightAiDeleteEventBackendIdsRef.current.delete(deleteTargetBackendId);
          }
          eventsRef.current = reconciled.events;
          setEvents(reconciled.events);
          if (reconciled.tombstones !== eventTombstonesRef.current) {
            eventTombstonesRef.current = reconciled.tombstones;
            setEventTombstones(reconciled.tombstones);
          }
          setEventSyncStatus(reconciled.eventSyncStatus);

          if (latestPersistedMetaRef.current.isHydrated && !isResettingRef.current) {
            saveGenerationRef.current++;
            const meta = latestPersistedMetaRef.current;
            const immediateSnapshot: LifeOSPersistedState = {
              version: CURRENT_SCHEMA_VERSION,
              lastSavedAt: new Date().toISOString(),
              user: userRef.current,
              tasks: tasksRef.current,
              taskTombstones: taskTombstonesRef.current,
              events: reconciled.events,
              eventTombstones: reconciled.tombstones,
              bills: billsRef.current,
              billTombstones: billTombstonesRef.current,
              transactions: transactionsRef.current,
              transactionTombstones: transactionTombstonesRef.current,
              subscriptions: subscriptionsRef.current,
              subscriptionTombstones: subscriptionTombstonesRef.current,
              budgets: budgetsRef.current,
              budgetTombstones: budgetTombstonesRef.current,
              chatMessages: JSON.parse(meta.persistedChatJson) as ChatMessage[],
              budgetLimit: meta.budgetLimit,
              hasInsightDismissed: meta.hasInsightDismissed,
              isInsightRescheduled: meta.isInsightRescheduled,
              unreadNotificationsCount: meta.unreadNotificationsCount,
            };
            void savePersistedState(immediateSnapshot, opUserId);
          }

          const deletedTitle =
            deleteTargetSnapshotAtDispatch?.title ||
            deleteTargetTitle ||
            'Calendar event';
          const statusMessage = reconciled.discardedConcurrentLocalEdit
            ? `Deleted "${deletedTitle}" from your Calendar. Unsynced concurrent local changes were discarded because the confirmed server deletion succeeded.`
            : `Deleted "${deletedTitle}" and removed it from your Calendar.`;

          updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
            ...current,
            status: 'executed',
            confirmedAt: result.confirmed_at,
            executedEntityClientId: targetClientId,
            deletedEventTitle: deletedTitle,
            errorMessage: undefined,
            errorCode: undefined,
            retryable: false,
            canOpenPrivacySettings: false,
            statusMessage,
          }));
          if (targetTraceOpId) {
            updateOperationTrace(targetTraceOpId, (trace) =>
              finishPendingActionDecisionTrace(
                trace,
                result.action_type,
                trimmedActionId,
                'executed',
                statusMessage
              )
            );
          }
          return;
        }

        if (
          (result.action_type === 'create_calendar_event' ||
            result.action_type === 'update_calendar_event') &&
          result.calendar_event
        ) {
          const hasPendingTombstone =
            result.action_type === 'update_calendar_event' &&
            eventTombstonesRef.current.some(
              (tomb) => tomb.clientId === result.calendar_event!.client_id
            );
          if (hasPendingTombstone) {
            eventMutationVersionRef.current++;
            const conflictMsg =
              'Updated on server, but a local Calendar deletion was preserved. Sync your Calendar before retrying.';
            updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
              ...current,
              status: 'error',
              errorCode: 'sync_conflict',
              retryable: false,
              canOpenPrivacySettings: false,
              errorMessage: conflictMsg,
            }));
            if (targetTraceOpId) {
              updateOperationTrace(targetTraceOpId, (trace) =>
                finishPendingActionDecisionTrace(
                  trace,
                  result.action_type,
                  trimmedActionId,
                  'failed',
                  conflictMsg
                )
              );
            }
            return;
          }
          const reconciled = reconcileConfirmedRemoteEvent(
            eventsRef.current,
            eventTombstonesRef.current,
            result.calendar_event
          );
          eventMutationVersionRef.current++;
          if (
            !reconciled.preservedPendingLocalChanges &&
            eventSyncInFlightRef.current !== null
          ) {
            midSyncConfirmedEventClientIdsRef.current.add(reconciled.event.id);
          }
          eventsRef.current = reconciled.events;
          setEvents(reconciled.events);
          if (reconciled.tombstones !== eventTombstonesRef.current) {
            eventTombstonesRef.current = reconciled.tombstones;
            setEventTombstones(reconciled.tombstones);
          }
          setEventSyncStatus(reconciled.eventSyncStatus);

          if (
            result.action_type === 'update_calendar_event' &&
            reconciled.preservedPendingLocalChanges
          ) {
            const conflictMsg =
              'Updated on server, but local unsynced Calendar edits were preserved. Sync or refresh your Calendar before retrying.';
            updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
              ...current,
              status: 'error',
              errorCode: 'sync_conflict',
              retryable: false,
              canOpenPrivacySettings: false,
              errorMessage: conflictMsg,
            }));
            if (targetTraceOpId) {
              updateOperationTrace(targetTraceOpId, (trace) =>
                finishPendingActionDecisionTrace(
                  trace,
                  result.action_type,
                  trimmedActionId,
                  'failed',
                  conflictMsg
                )
              );
            }
            return;
          }

          const calStatusMessage =
            result.action_type === 'update_calendar_event'
              ? `Updated "${reconciled.event.title}" and synced it with your Calendar.`
              : `Created "${reconciled.event.title}" and synced it with your Calendar.`;
          updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
            ...current,
            status: 'executed',
            confirmedAt: result.confirmed_at,
            executedEntityClientId: result.executed_entity_client_id || reconciled.event.id,
            createdEventTitle:
              result.action_type === 'create_calendar_event'
                ? reconciled.event.title
                : undefined,
            updatedEventTitle:
              result.action_type === 'update_calendar_event'
                ? reconciled.event.title
                : undefined,
            errorMessage: undefined,
            errorCode: undefined,
            retryable: false,
            canOpenPrivacySettings: false,
            statusMessage: calStatusMessage,
          }));
          if (targetTraceOpId) {
            updateOperationTrace(targetTraceOpId, (trace) =>
              finishPendingActionDecisionTrace(
                trace,
                result.action_type,
                trimmedActionId,
                'executed',
                calStatusMessage
              )
            );
          }
          return;
        }

        if (!result.task) {
          throw new Error('Received an invalid confirmation response from the server.');
        }

        const reconciled = reconcileConfirmedRemoteTask(
          tasksRef.current,
          taskTombstonesRef.current,
          result.task
        );
        taskMutationVersionRef.current++;
        if (taskSyncInFlightRef.current !== null) {
          midSyncConfirmedClientIdsRef.current.add(reconciled.task.id);
        }
        tasksRef.current = reconciled.tasks;
        setTasks(reconciled.tasks);
        if (reconciled.tombstones !== taskTombstonesRef.current) {
          taskTombstonesRef.current = reconciled.tombstones;
          setTaskTombstones(reconciled.tombstones);
        }
        setTaskSyncStatus(reconciled.taskSyncStatus);

        if (
          result.action_type === 'complete_task' &&
          reconciled.preservedPendingLocalChanges
        ) {
          const conflictMsg =
            'Completed on server, but local unsynced Task edits were preserved. Sync or refresh your Tasks before retrying.';
          updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
            ...current,
            status: 'error',
            errorCode: 'sync_conflict',
            retryable: false,
            canOpenPrivacySettings: false,
            errorMessage: conflictMsg,
          }));
          if (targetTraceOpId) {
            updateOperationTrace(targetTraceOpId, (trace) =>
              finishPendingActionDecisionTrace(
                trace,
                result.action_type,
                trimmedActionId,
                'failed',
                conflictMsg
              )
            );
          }
          return;
        }

        const taskStatusMessage =
          result.action_type === 'complete_task'
            ? `Completed "${reconciled.task.title}" and synced it with your Tasks.`
            : `Created "${reconciled.task.title}" and synced it with your Tasks.`;
        updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
          ...current,
          status: 'executed',
          confirmedAt: result.confirmed_at,
          executedEntityClientId: result.executed_entity_client_id || reconciled.task.id,
          createdTaskTitle:
            result.action_type === 'create_task' ? reconciled.task.title : undefined,
          completedTaskTitle:
            result.action_type === 'complete_task' ? reconciled.task.title : undefined,
          errorMessage: undefined,
          errorCode: undefined,
          retryable: false,
          canOpenPrivacySettings: false,
          statusMessage: taskStatusMessage,
        }));
        if (targetTraceOpId) {
          updateOperationTrace(targetTraceOpId, (trace) =>
            finishPendingActionDecisionTrace(
              trace,
              result.action_type,
              trimmedActionId,
              'executed',
              taskStatusMessage
            )
          );
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          isResettingRef.current
        ) {
          return;
        }
        applyPendingActionError(
          messageId,
          trimmedActionId,
          err,
          controller.signal,
          'confirm',
          currentAction.actionType
        );
      } finally {
        lockedDeleteClientIds.forEach((cid) =>
          inFlightAiDeleteEventClientIdsRef.current.delete(cid)
        );
        if (typeof deleteTargetBackendId === 'number') {
          inFlightAiDeleteEventBackendIdsRef.current.delete(deleteTargetBackendId);
        }
        if (deleteBarrierPromise) {
          inFlightAiDeleteConfirmPromisesRef.current.delete(deleteBarrierPromise);
        }
        if (deleteBarrierHolder.resolve) {
          deleteBarrierHolder.resolve();
        }
        actionRequestsInFlightRef.current.delete(trimmedActionId);
        if (actionAbortControllersRef.current.get(trimmedActionId) === controller) {
          actionAbortControllersRef.current.delete(trimmedActionId);
        }
      }
    },
    [applyPendingActionError, updateOperationTrace, updatePendingActionOnMessage]
  );

  const reconcileAiActionResult = useCallback(
    (result: AIActionConfirmResponsePayload): void => {
      if (!result || isResettingRef.current) return;
      if (
        (result.action_type === 'create_task' ||
          result.action_type === 'update_task' ||
          result.action_type === 'complete_task') &&
        result.task
      ) {
        const reconciled = reconcileConfirmedRemoteTask(
          tasksRef.current,
          taskTombstonesRef.current,
          result.task
        );
        taskMutationVersionRef.current++;
        if (taskSyncInFlightRef.current !== null) {
          midSyncConfirmedClientIdsRef.current.add(reconciled.task.id);
        }
        tasksRef.current = reconciled.tasks;
        setTasks(reconciled.tasks);
        if (reconciled.tombstones !== taskTombstonesRef.current) {
          taskTombstonesRef.current = reconciled.tombstones;
          setTaskTombstones(reconciled.tombstones);
        }
        setTaskSyncStatus(reconciled.taskSyncStatus);
        return;
      }

      if (
        (result.action_type === 'create_calendar_event' ||
          result.action_type === 'update_calendar_event') &&
        result.calendar_event
      ) {
        const reconciled = reconcileConfirmedRemoteEvent(
          eventsRef.current,
          eventTombstonesRef.current,
          result.calendar_event
        );
        eventMutationVersionRef.current++;
        if (
          !reconciled.preservedPendingLocalChanges &&
          eventSyncInFlightRef.current !== null
        ) {
          midSyncConfirmedEventClientIdsRef.current.add(reconciled.event.id);
        }
        eventsRef.current = reconciled.events;
        setEvents(reconciled.events);
        if (reconciled.tombstones !== eventTombstonesRef.current) {
          eventTombstonesRef.current = reconciled.tombstones;
          setEventTombstones(reconciled.tombstones);
        }
        setEventSyncStatus(reconciled.eventSyncStatus);
        return;
      }

      if (result.action_type === 'delete_calendar_event') {
        const targetClientId = result.executed_entity_client_id || '';
        if (targetClientId) {
          const reconciled = reconcileConfirmedCalendarDeletion({
            targetClientId,
            currentEvents: eventsRef.current,
            tombstones: eventTombstonesRef.current,
          });
          eventMutationVersionRef.current++;
          eventsRef.current = reconciled.events;
          setEvents(reconciled.events);
          if (reconciled.tombstones !== eventTombstonesRef.current) {
            eventTombstonesRef.current = reconciled.tombstones;
            setEventTombstones(reconciled.tombstones);
          }
          setEventSyncStatus(reconciled.eventSyncStatus);
        }
        return;
      }

      if (
        result.action_type === 'create_finance_transaction' ||
        result.action_type === 'create_finance_bill' ||
        result.action_type === 'create_finance_subscription'
      ) {
        void syncFinanceNow().catch(() => {});
      }
    },
    [syncFinanceNow]
  );

  const cancelPendingAction = useCallback(
    async (messageId: string, actionId: string): Promise<void> => {
      const trimmedActionId = typeof actionId === 'string' ? actionId.trim() : '';
      if (!trimmedActionId || actionRequestsInFlightRef.current.has(trimmedActionId)) {
        return;
      }

      const targetMsg = chatMessagesRef.current.find(
        (m) => m.id === messageId && m.pendingAction?.actionId === trimmedActionId
      );
      const currentAction = targetMsg?.pendingAction;
      if (!currentAction) {
        return;
      }
      const targetTraceOpId = targetMsg.operationId ?? null;

      const canCancel =
        currentAction.status === 'pending' || currentAction.status === 'error';
      if (!canCancel) {
        return;
      }

      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;
      if (opUserId === null) {
        updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
          ...current,
          status: 'error',
          errorMessage: 'Please sign in before cancelling this proposal.',
          retryable: false,
        }));
        return;
      }

      const controller = new AbortController();
      actionRequestsInFlightRef.current.add(trimmedActionId);
      actionAbortControllersRef.current.set(trimmedActionId, controller);

      updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
        ...current,
        status: 'cancelling',
        errorMessage: undefined,
        errorCode: undefined,
        retryable: false,
      }));
      if (targetTraceOpId) {
        updateOperationTrace(targetTraceOpId, (trace) =>
          startPendingActionDecisionTrace(
            trace,
            currentAction.actionType,
            trimmedActionId,
            'cancel',
            describePendingActionTarget(currentAction)
          )
        );
      }

      try {
        await cancelAiAction(trimmedActionId, {
          signal: controller.signal,
        });

        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          isResettingRef.current
        ) {
          return;
        }

        const cancelStatusMessage =
          currentAction.actionType === 'complete_task'
            ? 'Cancelled — task was not marked completed.'
            : currentAction.actionType === 'delete_calendar_event'
              ? 'Cancelled — Calendar event was not deleted.'
              : currentAction.actionType === 'update_calendar_event'
                ? 'Cancelled — Calendar event was not updated.'
                : currentAction.actionType === 'create_calendar_event'
                  ? 'Cancelled — no Calendar event was created.'
                  : 'Cancelled — no Task was created.';

        updatePendingActionOnMessage(messageId, trimmedActionId, (current) => ({
          ...current,
          status: 'cancelled',
          errorMessage: undefined,
          errorCode: undefined,
          retryable: false,
          canOpenPrivacySettings: false,
          statusMessage:
            current.actionType === 'complete_task'
              ? 'Cancelled — task was not marked completed.'
              : current.actionType === 'delete_calendar_event'
                ? 'Cancelled — Calendar event was not deleted.'
                : current.actionType === 'update_calendar_event'
                  ? 'Cancelled — Calendar event was not updated.'
                  : current.actionType === 'create_calendar_event'
                    ? 'Cancelled — no Calendar event was created.'
                    : 'Cancelled — no Task was created.',
        }));
        if (targetTraceOpId) {
          updateOperationTrace(targetTraceOpId, (trace) =>
            finishPendingActionDecisionTrace(
              trace,
              currentAction.actionType,
              trimmedActionId,
              'cancelled',
              cancelStatusMessage
            )
          );
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          isResettingRef.current
        ) {
          return;
        }
        applyPendingActionError(
          messageId,
          trimmedActionId,
          err,
          controller.signal,
          'cancel',
          currentAction.actionType
        );
      } finally {
        actionRequestsInFlightRef.current.delete(trimmedActionId);
        if (actionAbortControllersRef.current.get(trimmedActionId) === controller) {
          actionAbortControllersRef.current.delete(trimmedActionId);
        }
      }
    },
    [applyPendingActionError, updateOperationTrace, updatePendingActionOnMessage]
  );

  const executeChatSubmission = useCallback(
    async (
      text: string
    ): Promise<{ ok: boolean; cancelled?: boolean; errorMessage?: string }> => {
      if (isAssistantThinkingRef.current) {
        return {
          ok: false,
          errorMessage: 'Copilot is already processing a request. Please wait a moment and try again.',
        };
      }

      const trimmed = text.trim();
      if (!trimmed) {
        return {
          ok: false,
          errorMessage: 'Message cannot be empty.',
        };
      }

      if (trimmed.length > AI_MAX_MESSAGE_LENGTH) {
        const validationMessage = `Message is too long (${trimmed.length}/${AI_MAX_MESSAGE_LENGTH} characters). Please shorten it and try again.`;
        setAssistantError(validationMessage);
        setAssistantErrorDetail({
          category: 'validation',
          message: validationMessage,
          retryable: false,
          isAborted: false,
        });
        return {
          ok: false,
          errorMessage: validationMessage,
        };
      }

      chatRequestSeqRef.current += 1;
      const seq = chatRequestSeqRef.current;
      const startedAtMs = Date.now();
      const operationId = `ai-op-${startedAtMs}-${seq}`;
      const userMessage: ChatMessage = {
        id: `msg-user-${startedAtMs}-${seq}`,
        sender: 'user',
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        operationId,
        isEphemeral: true,
      };

      setAssistantError(null);
      setAssistantErrorDetail(null);
      setChatMessages((prev) => [...prev, userMessage]);
      const protectedTraceIds = getProtectedTraceOperationIds();
      setChatOperationTraces((prev) =>
        pruneOperationTraces(
          [...prev, startChatOperationTrace(operationId, userMessage.id, startedAtMs)],
          { protectedOperationIds: protectedTraceIds }
        )
      );
      activeChatOperationIdRef.current = operationId;
      isAssistantThinkingRef.current = true;
      setIsAssistantThinking(true);

      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;

      let activeEditableComposer: { messageId: string; draft: AITaskComposerState } | null = null;
      for (let i = chatMessagesRef.current.length - 1; i >= 0; i -= 1) {
        const msgCandidate = chatMessagesRef.current[i];
        if (msgCandidate.pendingAction) {
          break;
        }
        const candidateComposer = msgCandidate.taskComposer;
        if (!candidateComposer) {
          continue;
        }
        if (
          candidateComposer.status === 'submitted' ||
          candidateComposer.status === 'submitting'
        ) {
          break;
        }
        if (
          msgCandidate.isEphemeral === true &&
          (candidateComposer.status === 'editing' || candidateComposer.status === 'error') &&
          (candidateComposer.sessionGeneration === undefined ||
            candidateComposer.sessionGeneration === sessionGen) &&
          (candidateComposer.ownerUserId === undefined ||
            candidateComposer.ownerUserId === opUserId) &&
          !composerRequestsInFlightRef.current.has(candidateComposer.draftId)
        ) {
          activeEditableComposer = { messageId: msgCandidate.id, draft: candidateComposer };
        }
        break;
      }

      const activeTaskDraftPayload = activeEditableComposer
        ? buildActiveTaskDraftPayload(activeEditableComposer.draft)
        : undefined;
      const activeDraftMutationVerAtSend = composerMutationVersionRef.current;

      const controller = new AbortController();
      chatRequestAbortRef.current = controller;

      try {
        const response = await sendAiChatMessage(trimmed, {
          signal: controller.signal,
          ...(activeTaskDraftPayload ? { activeTaskDraft: activeTaskDraftPayload } : {}),
          ...(activeConversationIdRef.current
            ? { conversationId: activeConversationIdRef.current }
            : {}),
        });

        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId
        ) {
          return { ok: false, cancelled: true };
        }

        if (response.conversation_id) {
          activeConversationIdRef.current = response.conversation_id;
          setActiveConversationId(response.conversation_id);
          listAiConversations()
            .then((rows) => {
              if (currentUserIdRef.current === opUserId) {
                setConversations(rows);
              }
            })
            .catch(() => {});
        }

        const replyTime = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        const pendingAction = parseBackendPendingAction(response.pending_action);
        const parsedTaskComposer = parseBackendTaskComposer(
          response.task_composer,
          response.request_id
        );
        const draftMutatedDuringFlight =
          activeEditableComposer !== null &&
          composerMutationVersionRef.current !== activeDraftMutationVerAtSend;
        const taskComposer: AITaskComposerState | undefined =
          parsedTaskComposer && !draftMutatedDuringFlight
            ? {
                ...parsedTaskComposer,
                sessionGeneration: sessionGen,
                ownerUserId: opUserId,
              }
            : undefined;
        const recommendation = parseBackendRecommendation(
          response.recommendation,
          response.request_id
        );
        const approvalPrompt = parseBackendApprovalPrompt(
          response.approval_prompt,
          response.request_id
        );
        const aiMessage: ChatMessage = {
          id: `msg-ai-${Date.now()}-${seq}`,
          sender: 'assistant',
          text:
            response.reply.trim() ||
            (taskComposer
              ? 'I drafted a task below. Review or edit the details before submitting.'
              : response.reply),
          timestamp: replyTime,
          ...(pendingAction ? { pendingAction } : {}),
          ...(taskComposer ? { taskComposer } : {}),
          ...(recommendation ? { recommendation } : {}),
          ...(approvalPrompt ? { approvalPrompt } : {}),
          operationId,
          isEphemeral: true,
        };
        updateOperationTrace(operationId, (trace) =>
          completeChatOperationTrace(trace, {
            messageId: aiMessage.id,
            requestId: response.request_id,
            provider: response.provider,
            model: response.model,
            latencyMs: response.latency_ms,
            privacySanitized: response.privacy_sanitized,
            ephemeralMode: response.ephemeral_mode,
            pendingAction,
            taskComposer,
          })
        );
        if (activeChatOperationIdRef.current === operationId) {
          activeChatOperationIdRef.current = null;
        }
        setChatMessages((prev) => {
          const updatedPrev = taskComposer
            ? prev.map((msg) =>
                msg.taskComposer &&
                (msg.taskComposer.status === 'editing' || msg.taskComposer.status === 'error')
                  ? {
                      ...msg,
                      taskComposer: {
                        ...msg.taskComposer,
                        status: 'cancelled' as const,
                        dismissReason: 'superseded' as const,
                        errorMessage: undefined,
                      },
                    }
                  : msg
              )
            : prev;
          return [...updatedPrev, aiMessage];
        });
        return { ok: true };
      } catch (err) {
        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId
        ) {
          return { ok: false, cancelled: true };
        }
        const classified = classifyAiChatError(err, { signal: controller.signal });
        if (classified.isAborted) {
          updateOperationTrace(operationId, (trace) =>
            cancelChatOperationTrace(trace, 'Cancelled before completion.')
          );
          return { ok: false, cancelled: true };
        }
        updateOperationTrace(operationId, (trace) =>
          failChatOperationTrace(trace, classified.message)
        );
        setAssistantError(classified.message);
        setAssistantErrorDetail(classified);
        return { ok: false, errorMessage: classified.message };
      } finally {
        if (activeChatOperationIdRef.current === operationId) {
          activeChatOperationIdRef.current = null;
        }
        if (chatRequestAbortRef.current === controller) {
          chatRequestAbortRef.current = null;
        }
        if (
          sessionGen === chatSessionGenerationRef.current &&
          currentUserIdRef.current === opUserId
        ) {
          isAssistantThinkingRef.current = false;
          setIsAssistantThinking(false);
        }
      }
    },
    [updateOperationTrace]
  );

  const sendChatMessage = useCallback(
    async (text: string): Promise<void> => {
      await executeChatSubmission(text);
    },
    [executeChatSubmission]
  );

  const updateTaskComposerDraft = useCallback(
    (
      messageId: string,
      draftId: string,
      updates: Partial<AITaskComposerEditableFields>
    ): void => {
      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;
      const currentTarget = chatMessagesRef.current.find(
        (m) => m.id === messageId && m.taskComposer?.draftId === draftId
      );
      const currentDraft = currentTarget?.taskComposer;
      if (
        !currentDraft ||
        (currentDraft.status !== 'editing' && currentDraft.status !== 'error') ||
        (currentDraft.sessionGeneration !== undefined &&
          currentDraft.sessionGeneration !== sessionGen) ||
        (currentDraft.ownerUserId !== undefined && currentDraft.ownerUserId !== opUserId)
      ) {
        return;
      }

      composerMutationVersionRef.current += 1;
      setChatMessages((prev) =>
        prev.map((msg) => {
          const existing = msg.taskComposer;
          if (msg.id !== messageId || !existing || existing.draftId !== draftId) {
            return msg;
          }
          if (existing.status !== 'editing' && existing.status !== 'error') {
            return msg;
          }
          if (
            (existing.sessionGeneration !== undefined &&
              existing.sessionGeneration !== sessionGen) ||
            (existing.ownerUserId !== undefined && existing.ownerUserId !== opUserId)
          ) {
            return msg;
          }
          const nextTitle =
            updates.title !== undefined ? updates.title : existing.title;
          return {
            ...msg,
            taskComposer: {
              ...existing,
              ...updates,
              missingRequiredFields: nextTitle.trim() ? [] : ['title'],
              status: 'editing',
              errorMessage: undefined,
            },
          };
        })
      );
    },
    []
  );

  const cancelTaskComposerDraft = useCallback(
    (messageId: string, draftId: string): void => {
      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;
      const currentTarget = chatMessagesRef.current.find(
        (m) => m.id === messageId && m.taskComposer?.draftId === draftId
      );
      const currentDraft = currentTarget?.taskComposer;
      if (
        !currentDraft ||
        (currentDraft.status !== 'editing' && currentDraft.status !== 'error') ||
        (currentDraft.sessionGeneration !== undefined &&
          currentDraft.sessionGeneration !== sessionGen) ||
        (currentDraft.ownerUserId !== undefined && currentDraft.ownerUserId !== opUserId)
      ) {
        return;
      }

      composerMutationVersionRef.current += 1;
      const cancelledOpId = currentTarget?.operationId;
      setChatMessages((prev) =>
        prev.map((msg) => {
          const existing = msg.taskComposer;
          if (msg.id !== messageId || !existing || existing.draftId !== draftId) {
            return msg;
          }
          if (existing.status !== 'editing' && existing.status !== 'error') {
            return msg;
          }
          if (
            (existing.sessionGeneration !== undefined &&
              existing.sessionGeneration !== sessionGen) ||
            (existing.ownerUserId !== undefined && existing.ownerUserId !== opUserId)
          ) {
            return msg;
          }
          return {
            ...msg,
            taskComposer: {
              ...existing,
              status: 'cancelled',
              dismissReason: 'cancelled',
              errorMessage: undefined,
            },
          };
        })
      );
      if (cancelledOpId) {
        updateOperationTrace(cancelledOpId, (trace) =>
          cancelChatOperationTrace(trace, 'Task draft cancelled by user.')
        );
      }
    },
    [updateOperationTrace]
  );

  const submitTaskComposerDraft = useCallback(
    async (messageId: string, draftId: string): Promise<void> => {
      const trimmedDraftId = typeof draftId === 'string' ? draftId.trim() : '';
      const flightKey = `composer:${trimmedDraftId}`;
      if (
        !trimmedDraftId ||
        composerRequestsInFlightRef.current.has(trimmedDraftId) ||
        cardRequestsInFlightRef.current.has(flightKey)
      ) {
        return;
      }

      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;
      const targetMsg = chatMessagesRef.current.find(
        (m) => m.id === messageId && m.taskComposer?.draftId === trimmedDraftId
      );
      const currentComposer = targetMsg?.taskComposer;
      if (!targetMsg || !currentComposer) {
        return;
      }
      if (currentComposer.status !== 'editing' && currentComposer.status !== 'error') {
        return;
      }
      if (
        (currentComposer.sessionGeneration !== undefined &&
          currentComposer.sessionGeneration !== sessionGen) ||
        (currentComposer.ownerUserId !== undefined &&
          currentComposer.ownerUserId !== opUserId)
      ) {
        return;
      }

      if (opUserId === null) {
        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.taskComposer?.draftId === trimmedDraftId
              ? {
                  ...msg,
                  taskComposer: {
                    ...msg.taskComposer,
                    status: 'error',
                    errorMessage: 'Please sign in before submitting this task proposal.',
                  },
                }
              : msg
          )
        );
        return;
      }

      if (isAssistantThinkingRef.current) {
        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.taskComposer?.draftId === trimmedDraftId
              ? {
                  ...msg,
                  taskComposer: {
                    ...msg.taskComposer,
                    status: 'error',
                    errorMessage:
                      'Copilot is currently updating your conversation. Please try again in a moment.',
                  },
                }
              : msg
          )
        );
        return;
      }

      const validation = validateTaskComposerDraft(currentComposer);
      if (!validation.valid) {
        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.taskComposer?.draftId === trimmedDraftId
              ? {
                  ...msg,
                  taskComposer: {
                    ...msg.taskComposer,
                    status: 'error',
                    errorMessage:
                      validation.summaryError ?? 'Please complete all required task fields.',
                  },
                }
              : msg
          )
        );
        return;
      }

      const proposePayload = buildTaskComposerProposePayload(currentComposer);
      const targetTraceOpId = targetMsg.operationId ?? null;
      const targetLabel = `"${proposePayload.title}"`;
      const controller = new AbortController();

      composerRequestsInFlightRef.current.add(trimmedDraftId);
      cardRequestsInFlightRef.current.add(flightKey);
      actionAbortControllersRef.current.set(flightKey, controller);
      composerMutationVersionRef.current++;

      setChatMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId && msg.taskComposer?.draftId === trimmedDraftId
            ? {
                ...msg,
                taskComposer: {
                  ...msg.taskComposer,
                  status: 'submitting',
                  errorMessage: undefined,
                },
              }
            : msg
        )
      );
      if (targetTraceOpId) {
        updateOperationTrace(targetTraceOpId, (trace) =>
          startTaskComposerSubmitTrace(trace, trimmedDraftId, targetLabel)
        );
      }

      try {
        const pendingAction = await proposeTaskFromComposer(proposePayload, {
          signal: controller.signal,
        });

        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          isResettingRef.current
        ) {
          return;
        }

        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.taskComposer?.draftId === trimmedDraftId
              ? {
                  ...msg,
                  pendingAction,
                  taskComposer: {
                    ...msg.taskComposer,
                    title: proposePayload.title,
                    description: proposePayload.description ?? '',
                    dueDate: proposePayload.due_date ?? '',
                    timeSlot: proposePayload.time_slot ?? '',
                    priority: proposePayload.priority,
                    category: proposePayload.category,
                    domain: proposePayload.domain,
                    projectTag: proposePayload.project_tag,
                    ritualTime: proposePayload.ritual_time,
                    scheduleBucket: proposePayload.schedule_bucket,
                    missingRequiredFields: [],
                    status: 'submitted',
                    submittedActionId: pendingAction.actionId,
                    errorMessage: undefined,
                  },
                }
              : msg
          )
        );

        if (targetTraceOpId) {
          updateOperationTrace(targetTraceOpId, (trace) =>
            completeTaskComposerSubmitTrace(trace, trimmedDraftId, pendingAction)
          );
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId ||
          isResettingRef.current
        ) {
          return;
        }

        const classified = classifyTaskComposerError(err, { signal: controller.signal });
        if (classified.isAborted) {
          return;
        }

        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.taskComposer?.draftId === trimmedDraftId
              ? {
                  ...msg,
                  taskComposer: {
                    ...msg.taskComposer,
                    status: 'error',
                    errorMessage: classified.message,
                  },
                }
              : msg
          )
        );

        if (targetTraceOpId) {
          updateOperationTrace(targetTraceOpId, (trace) =>
            failTaskComposerSubmitTrace(trace, trimmedDraftId, classified.message)
          );
        }
      } finally {
        composerRequestsInFlightRef.current.delete(trimmedDraftId);
        cardRequestsInFlightRef.current.delete(flightKey);
        if (actionAbortControllersRef.current.get(flightKey) === controller) {
          actionAbortControllersRef.current.delete(flightKey);
        }
      }
    },
    [updateOperationTrace]
  );

  const selectRecommendationAlternative = useCallback(
    (messageId: string, recommendationId: string, alternativeId: string): void => {
      setChatMessages((prev) =>
        prev.map((msg) => {
          if (msg.id !== messageId || !msg.recommendation) {
            return msg;
          }
          if (msg.recommendation.id !== recommendationId) {
            return msg;
          }
          if (
            msg.recommendation.status === 'submitting' ||
            msg.recommendation.status === 'proposed' ||
            msg.recommendation.status === 'dismissed'
          ) {
            return msg;
          }
          const exists = msg.recommendation.alternatives.some((alt) => alt.id === alternativeId);
          if (!exists) {
            return msg;
          }
          return {
            ...msg,
            recommendation: {
              ...msg.recommendation,
              selectedAlternativeId: alternativeId,
            },
          };
        })
      );
    },
    []
  );

  const dismissRecommendation = useCallback(
    (messageId: string, recommendationId: string): void => {
      setChatMessages((prev) =>
        prev.map((msg) => {
          if (
            msg.id !== messageId ||
            !msg.recommendation ||
            msg.recommendation.id !== recommendationId ||
            msg.recommendation.status === 'submitting'
          ) {
            return msg;
          }
          return {
            ...msg,
            recommendation: {
              ...msg.recommendation,
              status: 'dismissed',
              errorMessage: undefined,
            },
          };
        })
      );
    },
    []
  );

  const acceptRecommendation = useCallback(
    async (
      messageId: string,
      recommendationId: string,
      alternativeId?: string
    ): Promise<void> => {
      const flightKey = `rec:${messageId}:${recommendationId}`;
      if (cardRequestsInFlightRef.current.has(flightKey)) {
        return;
      }

      const targetMsg = chatMessagesRef.current.find(
        (m) => m.id === messageId && m.recommendation?.id === recommendationId
      );
      if (!targetMsg?.recommendation) {
        return;
      }
      const targetRec = targetMsg.recommendation;
      if (targetRec.status === 'submitting' || targetRec.status === 'proposed') {
        return;
      }

      if (isAssistantThinkingRef.current) {
        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.recommendation?.id === recommendationId
              ? {
                  ...msg,
                  recommendation: {
                    ...msg.recommendation,
                    status: 'error',
                    errorMessage:
                      'Copilot is currently busy with another request. Please try again in a moment.',
                  },
                }
              : msg
          )
        );
        return;
      }

      cardRequestsInFlightRef.current.add(flightKey);
      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;

      setChatMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId && msg.recommendation?.id === recommendationId
            ? {
                ...msg,
                recommendation: {
                  ...msg.recommendation,
                  ...(alternativeId !== undefined ? { selectedAlternativeId: alternativeId } : {}),
                  status: 'submitting',
                  errorMessage: undefined,
                },
              }
            : msg
        )
      );

      try {
        const prompt = buildRecommendationAcceptPrompt(targetRec, alternativeId);
        const result = await executeChatSubmission(prompt);
        if (
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId
        ) {
          return;
        }
        setChatMessages((prev) =>
          prev.map((msg) => {
            if (msg.id !== messageId || msg.recommendation?.id !== recommendationId) {
              return msg;
            }
            if (result.ok) {
              return {
                ...msg,
                recommendation: {
                  ...msg.recommendation,
                  status: 'proposed',
                  errorMessage: undefined,
                },
              };
            }
            if (result.cancelled) {
              return {
                ...msg,
                recommendation: {
                  ...msg.recommendation,
                  status: 'idle',
                  errorMessage: undefined,
                },
              };
            }
            return {
              ...msg,
              recommendation: {
                ...msg.recommendation,
                status: 'error',
                errorMessage:
                  result.errorMessage ?? 'Could not send recommendation to Copilot.',
              },
            };
          })
        );
      } finally {
        cardRequestsInFlightRef.current.delete(flightKey);
      }
    },
    [executeChatSubmission]
  );

  const dismissApprovalPrompt = useCallback((messageId: string, approvalId: string): void => {
    setChatMessages((prev) =>
      prev.map((msg) => {
        if (
          msg.id !== messageId ||
          !msg.approvalPrompt ||
          msg.approvalPrompt.id !== approvalId ||
          msg.approvalPrompt.status === 'submitting'
        ) {
          return msg;
        }
        return {
          ...msg,
          approvalPrompt: {
            ...msg.approvalPrompt,
            status: 'dismissed',
            errorMessage: undefined,
          },
        };
      })
    );
  }, []);

  const submitApprovalAnswers = useCallback(
    async (
      messageId: string,
      approvalId: string,
      answers: AIApprovalAnswersMap
    ): Promise<void> => {
      const flightKey = `approval:${messageId}:${approvalId}`;
      if (cardRequestsInFlightRef.current.has(flightKey)) {
        return;
      }

      const targetMsg = chatMessagesRef.current.find(
        (m) => m.id === messageId && m.approvalPrompt?.id === approvalId
      );
      if (!targetMsg?.approvalPrompt) {
        return;
      }
      const approval = targetMsg.approvalPrompt;
      if (approval.status === 'submitting' || approval.status === 'submitted') {
        return;
      }

      const validation = validateAllApprovalAnswers(approval.questions, answers);
      if (!validation.valid) {
        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.approvalPrompt?.id === approvalId
              ? {
                  ...msg,
                  approvalPrompt: {
                    ...msg.approvalPrompt,
                    answers,
                    currentStepIndex: Math.max(0, validation.firstInvalidIndex),
                    status: 'error',
                    errorMessage: validation.error ?? 'Please answer all required questions.',
                  },
                }
              : msg
          )
        );
        return;
      }

      if (isAssistantThinkingRef.current) {
        setChatMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId && msg.approvalPrompt?.id === approvalId
              ? {
                  ...msg,
                  approvalPrompt: {
                    ...msg.approvalPrompt,
                    answers,
                    status: 'error',
                    errorMessage:
                      'Copilot is currently busy with another request. Please try again in a moment.',
                  },
                }
              : msg
          )
        );
        return;
      }

      cardRequestsInFlightRef.current.add(flightKey);
      const sessionGen = chatSessionGenerationRef.current;
      const opUserId = currentUserIdRef.current;

      setChatMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId && msg.approvalPrompt?.id === approvalId
            ? {
                ...msg,
                approvalPrompt: {
                  ...msg.approvalPrompt,
                  answers,
                  status: 'submitting',
                  errorMessage: undefined,
                },
              }
            : msg
        )
      );

      try {
        const prompt = buildApprovalAnswersPrompt(approval, answers);
        const result = await executeChatSubmission(prompt);
        if (
          sessionGen !== chatSessionGenerationRef.current ||
          currentUserIdRef.current !== opUserId
        ) {
          return;
        }
        setChatMessages((prev) =>
          prev.map((msg) => {
            if (msg.id !== messageId || msg.approvalPrompt?.id !== approvalId) {
              return msg;
            }
            if (result.ok) {
              return {
                ...msg,
                approvalPrompt: {
                  ...msg.approvalPrompt,
                  answers,
                  status: 'submitted',
                  errorMessage: undefined,
                },
              };
            }
            if (result.cancelled) {
              return {
                ...msg,
                approvalPrompt: {
                  ...msg.approvalPrompt,
                  answers,
                  status: 'collecting',
                  errorMessage: undefined,
                },
              };
            }
            return {
              ...msg,
              approvalPrompt: {
                ...msg.approvalPrompt,
                answers,
                status: 'error',
                errorMessage:
                  result.errorMessage ?? 'Could not submit your answers to Copilot.',
              },
            };
          })
        );
      } finally {
        cardRequestsInFlightRef.current.delete(flightKey);
      }
    },
    [executeChatSubmission]
  );

  const updateUserProfile = useCallback(
    (updates: Partial<UserProfile>) => {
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
        const nextFooterRightLabel = focusEnabled ? 'Focus Mode On' : 'Focus Mode Off';
        const nextLocation = focusEnabled
          ? 'Do Not Disturb activated automatically'
          : 'Manual focus mode';
        const opUserId = currentUserIdRef.current;
        const canSync = opUserId !== null && !isResettingRef.current;

        const modifiedEvents: Array<{ event: CalendarEvent; mode: 'create' | 'update' }> = [];
        let didModifyAnyEvent = false;

        const nextEvents = eventsRef.current.map((e) => {
          if (!e.isDeepWork) {
            return e;
          }

          const isUnchanged =
            e.focusModeOn === focusEnabled &&
            e.footerRightLabel === nextFooterRightLabel &&
            e.location === nextLocation;
          if (isUnchanged) {
            return e;
          }

          didModifyAnyEvent = true;
          const updatedEvent: CalendarEvent = {
            ...e,
            id: e.id,
            backendId: e.backendId,
            focusModeOn: focusEnabled,
            footerRightLabel: nextFooterRightLabel,
            location: nextLocation,
            updatedAt: getNextEntityTimestamp(e.updatedAt),
            syncStatus: canSync ? 'pending' : e.syncStatus,
            syncError: canSync ? undefined : e.syncError,
          };

          if (canSync) {
            const syncMode: 'create' | 'update' =
              e.backendId !== undefined || e.syncStatus === 'synced' ? 'update' : 'create';
            modifiedEvents.push({ event: updatedEvent, mode: syncMode });
          }

          return updatedEvent;
        });

        if (didModifyAnyEvent) {
          eventMutationVersionRef.current++;
          eventsRef.current = nextEvents;
          setEvents(nextEvents);

          if (canSync && modifiedEvents.length > 0) {
            for (const { event, mode } of modifiedEvents) {
              dispatchSingleEventSync(opUserId, event, mode);
            }
          }
        }
      }
    },
    [dispatchSingleEventSync]
  );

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

  const refreshConversations = useCallback(async () => {
    const opUserId = currentUserIdRef.current;
    if (!opUserId) return;
    setIsLoadingConversations(true);
    try {
      const rows = await listAiConversations();
      if (currentUserIdRef.current === opUserId) {
        setConversations(rows);
      }
    } catch {
      // Keep existing sidebar list on transient network failure
    } finally {
      if (currentUserIdRef.current === opUserId) {
        setIsLoadingConversations(false);
      }
    }
  }, []);

  const startNewConversation = useCallback(() => {
    abortAndResetChatSession();
    activeConversationIdRef.current = null;
    setActiveConversationId(null);
    setChatMessages([]);
  }, [abortAndResetChatSession]);

  const selectConversation = useCallback(
    async (conversationId: string) => {
      const opUserId = currentUserIdRef.current;
      if (!conversationId || !opUserId) return;
      abortAndResetChatSession();
      activeConversationIdRef.current = conversationId;
      setActiveConversationId(conversationId);
      setIsLoadingConversations(true);
      try {
        const detail = await getAiConversation(conversationId);
        if (
          currentUserIdRef.current !== opUserId ||
          activeConversationIdRef.current !== conversationId
        ) {
          return;
        }
        setChatMessages(detail.messages.map(mapBackendMessageToChatMessage));
      } catch {
        // Leave current state intact if fetch fails
      } finally {
        if (currentUserIdRef.current === opUserId) {
          setIsLoadingConversations(false);
        }
      }
    },
    [abortAndResetChatSession]
  );

  const deleteConversation = useCallback(
    async (conversationId: string) => {
      if (!conversationId) return;
      try {
        await deleteAiConversation(conversationId);
      } catch {
        // Continue removing optimistically if already deleted
      }
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (activeConversationIdRef.current === conversationId) {
        abortAndResetChatSession();
        activeConversationIdRef.current = null;
        setActiveConversationId(null);
        setChatMessages([]);
      }
    },
    [abortAndResetChatSession]
  );

  const clearCompanionHistory = useCallback(() => {
    abortAndResetChatSession();
    activeConversationIdRef.current = null;
    setActiveConversationId(null);
    setConversations([]);
    clearAllAiConversations().catch(() => {});
    setChatMessages([
      {
        id: `msg-reset-${Date.now()}`,
        sender: 'assistant',
        text: 'Local conversation history has been cleared on this device. How can I help you organize your day?',
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
        isEphemeral: true,
      },
    ]);
  }, [abortAndResetChatSession]);

  /**
   * Ordinary logout / sign out.
   * Flushes the active user's pending changes to their namespaced storage key,
   * revokes the session on the backend, and always clears local tokens.
   * It NEVER deletes any user's persisted data.
   */
  const logout = useCallback(async (options?: { allSessions?: boolean }) => {
    isResettingRef.current = true;
    saveGenerationRef.current++; // invalidates any pending debounced writes
    taskSyncGenerationRef.current++; // invalidates any in-flight sync callbacks for outgoing user
    taskSyncInFlightRef.current = null;
    eventSyncGenerationRef.current++;
    eventSyncInFlightRef.current = null;
    financeSyncGenerationRef.current++;
    financeSyncInFlightRef.current = null;
    financeTrailingSyncRequestedRef.current = false;
    abortAndResetChatSession();
    setChatMessages([]);
    resetAiSettingsState();
    setPendingProfileModalSync(null);

    const activeUserId = currentUserIdRef.current;

    try {
      await logoutSession({
        allSessions: options?.allSessions,
        flushPendingState: async () => {
          if (!isHydrated || !activeUserId) return;
          const snapshot: LifeOSPersistedState = {
            version: CURRENT_SCHEMA_VERSION,
            lastSavedAt: new Date().toISOString(),
            user: userRef.current,
            tasks: tasksRef.current,
            taskTombstones: taskTombstonesRef.current,
            events: eventsRef.current,
            eventTombstones: eventTombstonesRef.current,
            bills: billsRef.current,
            billTombstones: billTombstonesRef.current,
            transactions: transactionsRef.current,
            transactionTombstones: transactionTombstonesRef.current,
            subscriptions: subscriptionsRef.current,
            subscriptionTombstones: subscriptionTombstonesRef.current,
            budgets: budgetsRef.current,
            budgetTombstones: budgetTombstonesRef.current,
            chatMessages: stripEphemeralChatMessages(chatMessages),
            budgetLimit,
            hasInsightDismissed,
            isInsightRescheduled,
            unreadNotificationsCount,
          };
          await savePersistedState(snapshot, activeUserId);
        },
      });
    } finally {
      setCurrentUser(null);
      setIsAuthenticated(false);
      setAuthStatus('unauthenticated');

      // Restore the guest workspace (the user's own data stays in its namespaced key)
      await hydrateForUser(null);
      const guestOnboardingDone = await getHasCompletedOnboarding(null);
      setIsOnboardingCompleted(guestOnboardingDone);
      setIsGuestAuthAllowed(false);

      setTimeout(() => {
        isResettingRef.current = false;
      }, 100);
    }
  }, [
    isHydrated,
    chatMessages,
    budgetLimit,
    hasInsightDismissed,
    isInsightRescheduled,
    unreadNotificationsCount,
    hydrateForUser,
    abortAndResetChatSession,
    resetAiSettingsState,
    setPendingProfileModalSync,
  ]);

  const completeOnboarding = useCallback(async () => {
    const targetUserId = currentUserIdRef.current;
    await markOnboardingCompleted(targetUserId);
    setIsOnboardingCompleted(true);
  }, []);

  const replayOnboarding = useCallback(async () => {
    const targetUserId = currentUserIdRef.current;
    await resetOnboardingStatus(targetUserId);
    await resetOnboardingStatus(null);
    setIsOnboardingCompleted(false);
  }, []);

  const login = useCallback(
    async (payload: LoginRequest): Promise<UserResponse> => {
      setAuthStatus('loading');
      try {
        const userResp = await loginAndLoadUser(payload);
        await preserveGuestOnboardingForUser(userResp.id);
        const onboardingDone = await getHasCompletedOnboarding(userResp.id);
        setIsOnboardingCompleted(onboardingDone);
        setIsGuestAuthAllowed(false);
        setCurrentUser(userResp);
        setIsAuthenticated(true);
        setAuthStatus('authenticated');
        const hydrated = await hydrateForUser(userResp.id);
        void initializeAiSettingsForUser(userResp.id);
        void syncTasksForUser(
          userResp.id,
          hydrated.state.tasks,
          hydrated.state.taskTombstones ?? [],
          hydrated.isFreshLaunch
        );
        void syncEventsForUser(
          userResp.id,
          hydrated.state.events,
          hydrated.state.eventTombstones ?? [],
          hydrated.isFreshLaunch
        );
        void syncFinanceForUser(
          userResp.id,
          {
            transactions: hydrated.state.transactions,
            transactionTombstones: hydrated.state.transactionTombstones ?? [],
            bills: hydrated.state.bills,
            billTombstones: hydrated.state.billTombstones ?? [],
            subscriptions: hydrated.state.subscriptions,
            subscriptionTombstones: hydrated.state.subscriptionTombstones ?? [],
            budgets:
              hydrated.state.budgets && hydrated.state.budgets.length > 0
                ? hydrated.state.budgets
                : [buildDefaultBudgetRecord(hydrated.state.budgetLimit)],
            budgetTombstones: hydrated.state.budgetTombstones ?? [],
          },
          hydrated.isFreshLaunch
        );
        return userResp;
      } catch (err) {
        setCurrentUser(null);
        setAuthStatus('unauthenticated');
        setIsAuthenticated(false);
        throw err;
      }
    },
    [hydrateForUser, initializeAiSettingsForUser, syncTasksForUser, syncEventsForUser, syncFinanceForUser]
  );

  const register = useCallback(
    async (payload: RegisterRequest): Promise<UserResponse> => {
      setAuthStatus('loading');
      try {
        const userResp = await registerAndLogin(payload);
        await preserveGuestOnboardingForUser(userResp.id);
        const onboardingDone = await getHasCompletedOnboarding(userResp.id);
        setIsOnboardingCompleted(onboardingDone);
        setIsGuestAuthAllowed(false);
        setCurrentUser(userResp);
        setIsAuthenticated(true);
        setAuthStatus('authenticated');
        const hydrated = await hydrateForUser(userResp.id);
        void initializeAiSettingsForUser(userResp.id);
        void syncTasksForUser(
          userResp.id,
          hydrated.state.tasks,
          hydrated.state.taskTombstones ?? [],
          hydrated.isFreshLaunch
        );
        void syncEventsForUser(
          userResp.id,
          hydrated.state.events,
          hydrated.state.eventTombstones ?? [],
          hydrated.isFreshLaunch
        );
        void syncFinanceForUser(
          userResp.id,
          {
            transactions: hydrated.state.transactions,
            transactionTombstones: hydrated.state.transactionTombstones ?? [],
            bills: hydrated.state.bills,
            billTombstones: hydrated.state.billTombstones ?? [],
            subscriptions: hydrated.state.subscriptions,
            subscriptionTombstones: hydrated.state.subscriptionTombstones ?? [],
            budgets:
              hydrated.state.budgets && hydrated.state.budgets.length > 0
                ? hydrated.state.budgets
                : [buildDefaultBudgetRecord(hydrated.state.budgetLimit)],
            budgetTombstones: hydrated.state.budgetTombstones ?? [],
          },
          hydrated.isFreshLaunch
        );
        return userResp;
      } catch (err) {
        setCurrentUser(null);
        setAuthStatus('unauthenticated');
        setIsAuthenticated(false);
        throw err;
      }
    },
    [hydrateForUser, initializeAiSettingsForUser, syncTasksForUser, syncEventsForUser, syncFinanceForUser]
  );

  /**
   * Destructive "Reset Local Data to Defaults".
   * Clears ONLY the active scope's persisted data (current user's key, or the guest key
   * when unauthenticated) and resets in-memory state. It does not sign the user out
   * and is never invoked by ordinary logout.
   */
  const resetProfileAndPreferences = useCallback(async () => {
    isResettingRef.current = true;
    saveGenerationRef.current++; // invalidates any pending debounced writes
    taskSyncGenerationRef.current++;
    taskSyncInFlightRef.current = null;
    eventSyncGenerationRef.current++;
    eventSyncInFlightRef.current = null;
    financeSyncGenerationRef.current++;
    financeSyncInFlightRef.current = null;
    financeTrailingSyncRequestedRef.current = false;
    abortAndResetChatSession();
    setPendingProfileModalSync(null);

    await clearAllPersistedState(currentUserIdRef.current);

    const fresh = getInitialAppState();
    setUser(fresh.user);
    tasksRef.current = fresh.tasks;
    setTasks(fresh.tasks);
    taskTombstonesRef.current = [];
    setTaskTombstones([]);
    setIsTaskSyncing(false);
    setTaskSyncStatus('idle');
    eventsRef.current = fresh.events;
    setEvents(fresh.events);
    eventTombstonesRef.current = [];
    setEventTombstones([]);
    setIsEventSyncing(false);
    setEventSyncStatus('idle');
    setBills(fresh.bills);
    setBillTombstones([]);
    setTransactions(fresh.transactions);
    setTransactionTombstones([]);
    setSubscriptions(fresh.subscriptions);
    setSubscriptionTombstones([]);
    setBudgets(
      fresh.budgets ?? [buildDefaultBudgetRecord(fresh.budgetLimit, { syncStatus: undefined })]
    );
    setBudgetTombstones([]);
    setIsFinanceSyncing(false);
    setFinanceSyncStatus('idle');
    setChatMessages(fresh.chatMessages);
    setHasInsightDismissed(fresh.hasInsightDismissed);
    setIsInsightRescheduled(fresh.isInsightRescheduled);
    setUnreadNotificationsCount(fresh.unreadNotificationsCount);
    setBudgetLimitState(fresh.budgetLimit);

    setTimeout(() => {
      isResettingRef.current = false;
    }, 100);
  }, [abortAndResetChatSession, setPendingProfileModalSync]);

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
      isAuthenticated,
      isLoading,
      currentUser,
      authStatus,
      logout,
      signOut: logout,
      bootstrapAuth,
      login,
      register,
      isOnboardingCompleted,
      completeOnboarding,
      replayOnboarding,
      isGuestAuthAllowed,
      allowGuestAuth,
      isHydrated,
      taskTombstones,
      isTaskSyncing,
      taskSyncStatus,
      syncTasksNow,
      eventTombstones,
      isEventSyncing,
      eventSyncStatus,
      syncEventsNow,
      isFinanceSyncing,
      financeSyncStatus,
      syncFinanceNow,
      copilotSyncFeedback,
      user,
      tasks,
      priorityTasks,
      events,
      bills,
      transactions,
      subscriptions,
      chatMessages,
      chatOperationTraces,
      isAssistantThinking,
      assistantError,
      assistantErrorDetail,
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
      confirmPendingAction,
      cancelPendingAction,
      reconcileAiActionResult,
      acceptRecommendation,
      selectRecommendationAlternative,
      dismissRecommendation,
      submitApprovalAnswers,
      dismissApprovalPrompt,
      updateTaskComposerDraft,
      submitTaskComposerDraft,
      cancelTaskComposerDraft,
      sendChatMessage,
      cancelActiveChatRequest,
      clearAssistantError,
      conversations,
      activeConversationId,
      isLoadingConversations,
      refreshConversations,
      startNewConversation,
      selectConversation,
      deleteConversation,
      pendingProfileModal,
      requestOpenProfileModal,
      consumePendingProfileModal,
      aiPermissions,
      aiPreferences,
      isAiSettingsLoading,
      isAiPermissionsSaving,
      isAiPreferencesSaving,
      aiSettingsError,
      loadAiPermissions,
      updateAiPermissions,
      loadAiPreferences,
      updateAiPreferences,
      clearAiSettingsError,
      updateUserProfile,
      toggleConnectedAccount,
      clearCompanionHistory,
      resetProfileAndPreferences,
      exportLifeDataJson,
    }),
    [
      isAuthenticated,
      isLoading,
      currentUser,
      authStatus,
      logout,
      bootstrapAuth,
      login,
      register,
      isOnboardingCompleted,
      completeOnboarding,
      replayOnboarding,
      isGuestAuthAllowed,
      allowGuestAuth,
      isHydrated,
      taskTombstones,
      isTaskSyncing,
      taskSyncStatus,
      syncTasksNow,
      eventTombstones,
      isEventSyncing,
      eventSyncStatus,
      syncEventsNow,
      isFinanceSyncing,
      financeSyncStatus,
      syncFinanceNow,
      copilotSyncFeedback,
      user,
      tasks,
      priorityTasks,
      events,
      bills,
      transactions,
      subscriptions,
      chatMessages,
      chatOperationTraces,
      isAssistantThinking,
      assistantError,
      assistantErrorDetail,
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
      confirmPendingAction,
      cancelPendingAction,
      acceptRecommendation,
      selectRecommendationAlternative,
      dismissRecommendation,
      submitApprovalAnswers,
      dismissApprovalPrompt,
      updateTaskComposerDraft,
      submitTaskComposerDraft,
      cancelTaskComposerDraft,
      sendChatMessage,
      cancelActiveChatRequest,
      clearAssistantError,
      conversations,
      activeConversationId,
      isLoadingConversations,
      refreshConversations,
      startNewConversation,
      selectConversation,
      deleteConversation,
      pendingProfileModal,
      requestOpenProfileModal,
      consumePendingProfileModal,
      aiPermissions,
      aiPreferences,
      isAiSettingsLoading,
      isAiPermissionsSaving,
      isAiPreferencesSaving,
      aiSettingsError,
      loadAiPermissions,
      updateAiPermissions,
      loadAiPreferences,
      updateAiPreferences,
      clearAiSettingsError,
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
