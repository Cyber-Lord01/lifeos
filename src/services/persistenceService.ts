import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LifeOSPersistedState,
  getInitialAppState,
  initialUser,
} from '../data/seedData';
import { UserProfile } from '../types';

export const APP_STATE_STORAGE_KEY = '@lifeos/app_state_v1';
export const LEGACY_PROFILE_STORAGE_KEY = '@lifeos/user_profile_v1';
export const CURRENT_SCHEMA_VERSION = 1;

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
    events: Array.isArray(data.events) ? data.events : seed.events,
    bills: Array.isArray(data.bills) ? data.bills : seed.bills,
    transactions: Array.isArray(data.transactions) ? data.transactions : seed.transactions,
    subscriptions:
      Array.isArray(data.subscriptions) && data.subscriptions.length > 0
        ? data.subscriptions
        : seed.subscriptions,
    chatMessages:
      Array.isArray(data.chatMessages) && data.chatMessages.length > 0
        ? data.chatMessages
        : seed.chatMessages,
    budgetLimit:
      typeof data.budgetLimit === 'number' && !isNaN(data.budgetLimit) && data.budgetLimit > 0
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
 */
export async function loadPersistedState(): Promise<LoadStateResult> {
  try {
    // 1. Try reading the unified v1 app state
    const rawJson = await AsyncStorage.getItem(APP_STATE_STORAGE_KEY);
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
          '[LifeOS Persistence] Malformed stored JSON encountered. Recovering safely with seed data.',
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

    // 2. No unified v1 state found. Check for legacy @lifeos/user_profile_v1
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

    // 3. First-time launch: No prior state exists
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
 */
export async function savePersistedState(state: LifeOSPersistedState): Promise<boolean> {
  try {
    const payload: LifeOSPersistedState = {
      ...state,
      version: CURRENT_SCHEMA_VERSION,
      lastSavedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch (error) {
    console.warn('[LifeOS Persistence] AsyncStorage write failure.', error);
    return false;
  }
}

/**
 * Clears all persisted LifeOS keys from AsyncStorage.
 */
export async function clearAllPersistedState(): Promise<boolean> {
  try {
    await Promise.all([
      AsyncStorage.removeItem(APP_STATE_STORAGE_KEY),
      AsyncStorage.removeItem(LEGACY_PROFILE_STORAGE_KEY),
    ]);
    return true;
  } catch (error) {
    console.warn('[LifeOS Persistence] AsyncStorage clear failure.', error);
    return false;
  }
}
