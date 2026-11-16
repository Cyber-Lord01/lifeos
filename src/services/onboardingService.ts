import AsyncStorage from '@react-native-async-storage/async-storage';

export const ONBOARDING_STORAGE_PREFIX = '@lifeos/onboarding_completed';

/**
 * Derives the onboarding storage key.
 * - Authenticated user: `@lifeos/onboarding_completed:user_${userId}`
 * - Guest / unauthenticated: `@lifeos/onboarding_completed:guest`
 */
export function getOnboardingStorageKey(userId?: number | string | null): string {
  if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
    return `${ONBOARDING_STORAGE_PREFIX}:user_${userId}`;
  }
  return `${ONBOARDING_STORAGE_PREFIX}:guest`;
}

/**
 * Checks whether onboarding has been completed for the specified user or guest.
 * If user has no record, checks if guest completed it and auto-migrates if so.
 */
export async function getHasCompletedOnboarding(
  userId?: number | string | null
): Promise<boolean> {
  try {
    const key = getOnboardingStorageKey(userId);
    const stored = await AsyncStorage.getItem(key);
    if (stored === 'true') {
      return true;
    }

    // If an authenticated user has no record, check if a guest completed onboarding previously
    if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
      const guestKey = getOnboardingStorageKey(null);
      const guestStored = await AsyncStorage.getItem(guestKey);
      if (guestStored === 'true') {
        // Adopt the guest completion for this user
        await AsyncStorage.setItem(key, 'true');
        return true;
      }
    }

    return false;
  } catch (err) {
    console.warn('[OnboardingService] Error checking onboarding status:', err);
    return false;
  }
}

/**
 * Marks onboarding as completed for the specified user or guest.
 */
export async function markOnboardingCompleted(
  userId?: number | string | null
): Promise<boolean> {
  try {
    const key = getOnboardingStorageKey(userId);
    await AsyncStorage.setItem(key, 'true');
    return true;
  } catch (err) {
    console.warn('[OnboardingService] Error marking onboarding completed:', err);
    return false;
  }
}

/**
 * Preserves guest onboarding completion when a user logs in or registers.
 * If the user already has an explicit onboarding record, does not overwrite it.
 */
export async function preserveGuestOnboardingForUser(
  userId: number | string
): Promise<boolean> {
  try {
    const guestKey = getOnboardingStorageKey(null);
    const guestStored = await AsyncStorage.getItem(guestKey);
    if (guestStored === 'true') {
      const userKey = getOnboardingStorageKey(userId);
      const userStored = await AsyncStorage.getItem(userKey);
      if (userStored === null) {
        await AsyncStorage.setItem(userKey, 'true');
        return true;
      }
    }
    return false;
  } catch (err) {
    console.warn('[OnboardingService] Error preserving guest onboarding for user:', err);
    return false;
  }
}

/**
 * Resets onboarding completion (for tests or debug).
 */
export async function resetOnboardingStatus(
  userId?: number | string | null
): Promise<void> {
  try {
    const key = getOnboardingStorageKey(userId);
    await AsyncStorage.removeItem(key);
  } catch (err) {
    console.warn('[OnboardingService] Error resetting onboarding status:', err);
  }
}
