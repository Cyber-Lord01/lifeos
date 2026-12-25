import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LifeOSPersistedState,
  getInitialAppState,
  initialUser,
} from '../data/seedData';
import { ChatMessage, UserProfile } from '../types';
import {
  sanitizeRestoredApprovalPrompt,
  sanitizeRestoredRecommendation,
} from '../utils/aiCards';
import { sanitizeRestoredTaskComposer } from '../utils/aiTaskComposer';
import { sanitizeTombstones } from './syncUtils';

const LEGACY_FABRICATED_CHAT_MESSAGE_IDS = new Set([
  'msg-1',
  'msg-2',
  'msg-3',
  'msg-4',
]);

/**
 * Filter out live Copilot session exchanges, legacy fabricated seed messages,
 * and any messages carrying server-issued AI pending actions so they remain
 * in-memory only and are never persisted to or restored from AsyncStorage.
 */
export function stripEphemeralChatMessages(
  messages: unknown
): ChatMessage[] {
  if (!Array.isArray(messages)) {
    return [];
  }
  return messages
    .filter((msg): msg is ChatMessage => {
      if (!msg || typeof msg !== 'object') {
        return false;
      }
      const candidate = msg as Partial<ChatMessage>;
      if (candidate.isEphemeral === true) {
        return false;
      }
      if (candidate.pendingAction !== undefined && candidate.pendingAction !== null) {
        return false;
      }
      if (typeof candidate.id === 'string') {
        if (LEGACY_FABRICATED_CHAT_MESSAGE_IDS.has(candidate.id)) {
          return false;
        }
        if (
          candidate.id.startsWith('msg-user-') ||
          candidate.id.startsWith('msg-ai-') ||
          candidate.id.startsWith('msg-reset-')
        ) {
          return false;
        }
        if (/^msg-\d{10,}$/.test(candidate.id)) {
          return false;
        }
      }
      return (
        typeof candidate.id === 'string' &&
        (candidate.sender === 'user' || candidate.sender === 'assistant') &&
        typeof candidate.text === 'string' &&
        typeof candidate.timestamp === 'string'
      );
    })
    .map((msg) => {
      if (
        msg.recommendation === undefined &&
        msg.approvalPrompt === undefined &&
        msg.taskComposer === undefined
      ) {
        return msg;
      }
      const nextMsg: ChatMessage = { ...msg };
      if (msg.recommendation !== undefined) {
        const sanitizedRec = sanitizeRestoredRecommendation(msg.recommendation);
        if (sanitizedRec) {
          nextMsg.recommendation = sanitizedRec;
        } else {
          delete nextMsg.recommendation;
        }
      }
      if (msg.approvalPrompt !== undefined) {
        const sanitizedApproval = sanitizeRestoredApprovalPrompt(msg.approvalPrompt);
        if (sanitizedApproval) {
          nextMsg.approvalPrompt = sanitizedApproval;
        } else {
          delete nextMsg.approvalPrompt;
        }
      }
      if (msg.taskComposer !== undefined) {
        const sanitizedComposer = sanitizeRestoredTaskComposer(msg.taskComposer);
        if (sanitizedComposer) {
          nextMsg.taskComposer = sanitizedComposer;
        } else {
          delete nextMsg.taskComposer;
        }
      }
      return nextMsg;
    });
}

export const APP_STATE_STORAGE_KEY = '@lifeos/app_state_v1';
export const LEGACY_PROFILE_STORAGE_KEY = '@lifeos/user_profile_v1';
export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Derives the storage key for a specific user.
 * - When `userId` is provided (e.g. 42 or '42'), uses `@lifeos/app_state_v1:user_${userId}`.
 * - When `userId` is null/undefined/empty, returns the default `@lifeos/app_state_v1` (guest/shared).
 */
export function getAppStateStorageKey(userId?: number | string | null): string {
  if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
    return `${APP_STATE_STORAGE_KEY}:user_${userId}`;
  }
  return APP_STATE_STORAGE_KEY;
}

export interface LoadStateResult {
  state: LifeOSPersistedState;
  isMigratedFromLegacy: boolean;
  isFreshLaunch: boolean;
  isCorruptedRecovered: boolean;
}

/**
 * Validates and deeply sanitizes raw deserialized data, merging with seed defaults
 * if any fields are missing, malformed, or of incorrect types.
 */
export function validateAndSanitizeAppState(raw: unknown): LifeOSPersistedState {
  const seed = getInitialAppState();

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return seed;
  }

  const data = raw as Record<string, any>;

  // Sanitize user profile
  const rawUser = data.user && typeof data.user === 'object' ? data.user : {};
  const sanitizedUser: UserProfile = {
    ...seed.user,
    ...rawUser,
    activeDomains:
      Array.isArray(rawUser.activeDomains) && rawUser.activeDomains.length > 0
        ? rawUser.activeDomains
        : seed.user.activeDomains,
    connectedAccounts:
      Array.isArray(rawUser.connectedAccounts) && rawUser.connectedAccounts.length > 0
        ? rawUser.connectedAccounts
        : seed.user.connectedAccounts,
  };

  return {
    version:
      typeof data.version === 'number' && data.version > 0
        ? data.version
        : CURRENT_SCHEMA_VERSION,
    lastSavedAt:
      typeof data.lastSavedAt === 'string' ? data.lastSavedAt : new Date().toISOString(),
    user: sanitizedUser,
    tasks: Array.isArray(data.tasks) ? data.tasks : seed.tasks,
    taskTombstones: sanitizeTombstones(data.taskTombstones),
    events: Array.isArray(data.events) ? data.events : seed.events,
    eventTombstones: sanitizeTombstones(data.eventTombstones),
    bills: Array.isArray(data.bills) ? data.bills : seed.bills,
    billTombstones: sanitizeTombstones(data.billTombstones),
    transactions: Array.isArray(data.transactions) ? data.transactions : seed.transactions,
    transactionTombstones: sanitizeTombstones(data.transactionTombstones),
    subscriptions: Array.isArray(data.subscriptions) ? data.subscriptions : seed.subscriptions,
    subscriptionTombstones: sanitizeTombstones(data.subscriptionTombstones),
    budgets: Array.isArray(data.budgets) ? data.budgets : seed.budgets,
    budgetTombstones: sanitizeTombstones(data.budgetTombstones),
    chatMessages: stripEphemeralChatMessages(data.chatMessages),
    budgetLimit:
      typeof data.budgetLimit === 'number' && !isNaN(data.budgetLimit) && data.budgetLimit >= 0
        ? data.budgetLimit
        : seed.budgetLimit,
    hasInsightDismissed:
      typeof data.hasInsightDismissed === 'boolean'
        ? data.hasInsightDismissed
        : seed.hasInsightDismissed,
    isInsightRescheduled:
      typeof data.isInsightRescheduled === 'boolean'
        ? data.isInsightRescheduled
        : seed.isInsightRescheduled,
    unreadNotificationsCount:
      typeof data.unreadNotificationsCount === 'number' && !isNaN(data.unreadNotificationsCount)
        ? data.unreadNotificationsCount
        : seed.unreadNotificationsCount,
  };
}

/**
 * Handles schema transformations between versions.
 * In Version 1, passes data through the sanitizer.
 */
export function migrateAppState(raw: unknown, fromVersion: number): LifeOSPersistedState {
  if (fromVersion === 1) {
    return validateAndSanitizeAppState(raw);
  }

  // Future migrations:
  // if (fromVersion === 1) { ... upgrade to v2 ... }

  return validateAndSanitizeAppState(raw);
}

/**
 * Loads the application state from local persistence.
 * Checks versioned storage first, then checks for legacy profile storage,
 * and falls back safely to default seed data if anything is missing or malformed.
 *
 * @param userId - Optional authenticated user ID to load user-isolated state.
 */
export async function loadPersistedState(
  userId?: number | string | null
): Promise<LoadStateResult> {
  const targetKey = getAppStateStorageKey(userId);
  try {
    // 1. Try reading the user's specific state
    const rawJson = await AsyncStorage.getItem(targetKey);
    if (rawJson !== null) {
      try {
        const parsed = JSON.parse(rawJson);
        const storedVersion =
          typeof parsed?.version === 'number' ? parsed.version : CURRENT_SCHEMA_VERSION;
        const state = migrateAppState(parsed, storedVersion);
        return {
          state,
          isMigratedFromLegacy: false,
          isFreshLaunch: false,
          isCorruptedRecovered: false,
        };
      } catch (parseError) {
        console.warn(
          `[LifeOS Persistence] Malformed stored JSON encountered for key ${targetKey}. Recovering safely with seed data.`,
          parseError
        );
        return {
          state: getInitialAppState(),
          isMigratedFromLegacy: false,
          isFreshLaunch: false,
          isCorruptedRecovered: true,
        };
      }
    }

    // 2. If user-specific key is missing, but a userId is provided:
    // Check if the legacy/base key has pre-existing local data to preserve
    if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
      const baseRawJson = await AsyncStorage.getItem(APP_STATE_STORAGE_KEY);
      if (baseRawJson !== null) {
        try {
          const parsed = JSON.parse(baseRawJson);
          const storedVersion =
            typeof parsed?.version === 'number' ? parsed.version : CURRENT_SCHEMA_VERSION;
          const state = migrateAppState(parsed, storedVersion);
          // Adopt the existing local data into this user's namespace
          await AsyncStorage.setItem(targetKey, JSON.stringify(state));
          return {
            state,
            isMigratedFromLegacy: true,
            isFreshLaunch: false,
            isCorruptedRecovered: false,
          };
        } catch (err) {
          console.warn('[LifeOS Persistence] Error adopting base state for user:', err);
        }
      }
    }

    // 3. No unified v1 state found. Check for legacy @lifeos/user_profile_v1
    if (targetKey === APP_STATE_STORAGE_KEY) {
      const legacyProfileJson = await AsyncStorage.getItem(LEGACY_PROFILE_STORAGE_KEY);
      if (legacyProfileJson !== null) {
        try {
          const legacyProfile = JSON.parse(legacyProfileJson);
          if (legacyProfile && typeof legacyProfile === 'object') {
            const seed = getInitialAppState();
            const migratedState: LifeOSPersistedState = {
              ...seed,
              user: {
                ...seed.user,
                ...legacyProfile,
                activeDomains:
                  Array.isArray(legacyProfile.activeDomains) && legacyProfile.activeDomains.length > 0
                    ? legacyProfile.activeDomains
                    : seed.user.activeDomains,
                connectedAccounts:
                  Array.isArray(legacyProfile.connectedAccounts) &&
                  legacyProfile.connectedAccounts.length > 0
                    ? legacyProfile.connectedAccounts
                    : seed.user.connectedAccounts,
              },
            };

            // Save migrated state to the new key and clean up legacy storage
            await AsyncStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(migratedState));
            await AsyncStorage.removeItem(LEGACY_PROFILE_STORAGE_KEY).catch(() => {});

            return {
              state: migratedState,
              isMigratedFromLegacy: true,
              isFreshLaunch: false,
              isCorruptedRecovered: false,
            };
          }
        } catch (legacyError) {
          console.warn(
            '[LifeOS Persistence] Malformed legacy profile JSON encountered.',
            legacyError
          );
        }
      }
    }

    // 4. First-time launch: No prior state exists
    return {
      state: getInitialAppState(),
      isMigratedFromLegacy: false,
      isFreshLaunch: true,
      isCorruptedRecovered: false,
    };
  } catch (storageError) {
    console.warn(
      '[LifeOS Persistence] AsyncStorage read failure. Falling back safely to seed data.',
      storageError
    );
    return {
      state: getInitialAppState(),
      isMigratedFromLegacy: false,
      isFreshLaunch: true,
      isCorruptedRecovered: false,
    };
  }
}

/**
 * Atomically writes the entire LifeOS state snapshot to AsyncStorage.
 *
 * @param state - The state snapshot to persist.
 * @param userId - Optional authenticated user ID to save user-isolated state.
 */
export async function savePersistedState(
  state: LifeOSPersistedState,
  userId?: number | string | null
): Promise<boolean> {
  const targetKey = getAppStateStorageKey(userId);
  try {
    const payload: LifeOSPersistedState = {
      ...state,
      chatMessages: stripEphemeralChatMessages(state.chatMessages),
      version: CURRENT_SCHEMA_VERSION,
      lastSavedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(targetKey, JSON.stringify(payload));
    return true;
  } catch (error) {
    console.warn(`[LifeOS Persistence] AsyncStorage write failure for key ${targetKey}.`, error);
    return false;
  }
}

/**
 * Clears all persisted LifeOS keys from AsyncStorage.
 *
 * @param userId - Optional user ID to clear specific user state; if omitted, clears base state.
 */
export async function clearAllPersistedState(
  userId?: number | string | null
): Promise<boolean> {
  const targetKey = getAppStateStorageKey(userId);
  try {
    if (targetKey === APP_STATE_STORAGE_KEY) {
      await Promise.all([
        AsyncStorage.removeItem(APP_STATE_STORAGE_KEY),
        AsyncStorage.removeItem(LEGACY_PROFILE_STORAGE_KEY),
      ]);
    } else {
      await AsyncStorage.removeItem(targetKey);
    }
    return true;
  } catch (error) {
    console.warn(`[LifeOS Persistence] AsyncStorage clear failure for key ${targetKey}.`, error);
    return false;
  }
}
