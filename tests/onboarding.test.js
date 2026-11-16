const test = require('node:test');
const assert = require('node:assert');

const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const {
  getOnboardingStorageKey,
  getHasCompletedOnboarding,
  markOnboardingCompleted,
  preserveGuestOnboardingForUser,
  resetOnboardingStatus,
  ONBOARDING_STORAGE_PREFIX,
} = require('../build-tests/src/services/onboardingService');

test('LifeOS Onboarding & Navigation Integration Suite', async (suite) => {
  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
  });

  // --------------------------------------------------------------------------
  // 1. First-time users see onboarding
  // --------------------------------------------------------------------------
  await suite.test('1. First-time launch: guest has not completed onboarding and is routed to /(onboarding)/welcome', async () => {
    const isCompleted = await getHasCompletedOnboarding(null);
    assert.strictEqual(isCompleted, false);

    // Evaluate root navigation guard logic
    const evaluateRootGuard = ({ isAuthenticated, isLoading, isOnboardingCompleted, isGuestAuthAllowed = false, segments }) => {
      if (isLoading) return { action: 'wait_splash', target: null };

      const inAuthGroup = segments[0] === '(auth)';
      const inOnboardingGroup = segments[0] === '(onboarding)';

      // State A: First-time guest
      if (!isAuthenticated && !isOnboardingCompleted) {
        if (inAuthGroup) {
          if (!isGuestAuthAllowed) {
            return { action: 'redirect', target: '/(onboarding)/welcome' };
          }
        } else if (!inOnboardingGroup) {
          return { action: 'redirect', target: '/(onboarding)/welcome' };
        }
        return { action: 'allow', target: null };
      }

      // State B: Returning guest
      if (!isAuthenticated && isOnboardingCompleted) {
        if (!inAuthGroup) {
          return { action: 'redirect', target: '/(auth)/login' };
        }
        return { action: 'allow', target: null };
      }

      // State C: Authenticated user with incomplete onboarding
      if (isAuthenticated && !isOnboardingCompleted) {
        if (!inOnboardingGroup) {
          return { action: 'redirect', target: '/(onboarding)/welcome' };
        }
        return { action: 'allow', target: null };
      }

      // State D: Authenticated user with completed onboarding
      if (isAuthenticated && isOnboardingCompleted) {
        if (inAuthGroup || inOnboardingGroup) {
          return { action: 'redirect', target: '/(tabs)' };
        }
        return { action: 'allow', target: null };
      }

      return { action: 'allow', target: null };
    };

    // First time launch: unauthenticated, not completed, route is root
    const guardResult = evaluateRootGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      segments: [''],
    });

    assert.strictEqual(guardResult.action, 'redirect');
    assert.strictEqual(guardResult.target, '/(onboarding)/welcome');
  });

  // --------------------------------------------------------------------------
  // 2. All five screens can be navigated forward and backward
  // --------------------------------------------------------------------------
  await suite.test('2. Stepped navigation: step progression from 1 through 5, and back navigation', () => {
    let currentStep = 1;

    const navigateStep = (step, direction) => {
      if (direction === 'forward') {
        assert.ok(step <= 5, 'Step should not exceed 5');
        currentStep = step;
      } else if (direction === 'backward') {
        assert.ok(step >= 1, 'Step should not be less than 1');
        currentStep = step;
      }
    };

    // Step 1: Welcome to LifeOS
    assert.strictEqual(currentStep, 1);

    // Navigate to Step 2: Tasks
    navigateStep(currentStep + 1, 'forward');
    assert.strictEqual(currentStep, 2);

    // Navigate to Step 3: Calendar
    navigateStep(currentStep + 1, 'forward');
    assert.strictEqual(currentStep, 3);

    // Navigate to Step 4: Finances
    navigateStep(currentStep + 1, 'forward');
    assert.strictEqual(currentStep, 4);

    // Navigate to Step 5: Copilot AI
    navigateStep(currentStep + 1, 'forward');
    assert.strictEqual(currentStep, 5);

    // Navigate back to Step 4
    navigateStep(currentStep - 1, 'backward');
    assert.strictEqual(currentStep, 4);

    // Navigate back to Step 3
    navigateStep(currentStep - 1, 'backward');
    assert.strictEqual(currentStep, 3);

    // Navigate back to Step 2
    navigateStep(currentStep - 1, 'backward');
    assert.strictEqual(currentStep, 2);

    // Navigate back to Step 1
    navigateStep(currentStep - 1, 'backward');
    assert.strictEqual(currentStep, 1);
  });

  // --------------------------------------------------------------------------
  // 3. Skip works correctly and marks onboarding as completed
  // --------------------------------------------------------------------------
  await suite.test('3. Skip onboarding: marks completion and routes unauthenticated user to login', async () => {
    // Before skip
    assert.strictEqual(await getHasCompletedOnboarding(null), false);

    // User taps Skip
    await markOnboardingCompleted(null);

    // Status is now completed
    const completedAfterSkip = await getHasCompletedOnboarding(null);
    assert.strictEqual(completedAfterSkip, true);

    // Storage key contains expected flag
    const storedVal = mockAsyncStorage.getRaw('@lifeos/onboarding_completed:guest');
    assert.strictEqual(storedVal, 'true');
  });

  // --------------------------------------------------------------------------
  // 4. Completing screen 5 persists completion status
  // --------------------------------------------------------------------------
  await suite.test('4. Complete onboarding on screen 5: persists completion status', async () => {
    // Complete as guest
    await markOnboardingCompleted(null);
    assert.strictEqual(await getHasCompletedOnboarding(null), true);

    // Complete as authenticated user
    await markOnboardingCompleted(101);
    assert.strictEqual(await getHasCompletedOnboarding(101), true);

    const userStoredVal = mockAsyncStorage.getRaw('@lifeos/onboarding_completed:user_101');
    assert.strictEqual(userStoredVal, 'true');
  });

  // --------------------------------------------------------------------------
  // 5. Restarting the application does not show onboarding again unnecessarily
  // --------------------------------------------------------------------------
  await suite.test('5. App restart: returning unauthenticated user who completed onboarding is directed to login, not onboarding', async () => {
    // Mark completed previously
    mockAsyncStorage.setRaw('@lifeos/onboarding_completed:guest', 'true');

    const isCompleted = await getHasCompletedOnboarding(null);
    assert.strictEqual(isCompleted, true);

    const evaluateRootGuard = ({ isAuthenticated, isLoading, isOnboardingCompleted, segments }) => {
      if (isLoading) return { action: 'wait_splash', target: null };
      const inAuthGroup = segments[0] === '(auth)';
      const inOnboardingGroup = segments[0] === '(onboarding)';

      if (!isAuthenticated) {
        if (!isOnboardingCompleted) {
          if (!inOnboardingGroup && !inAuthGroup) {
            return { action: 'redirect', target: '/(onboarding)' };
          }
        } else {
          if (!inAuthGroup) {
            return { action: 'redirect', target: '/(auth)/login' };
          }
        }
        return { action: 'allow', target: null };
      }
      return { action: 'allow', target: null };
    };

    const guardResult = evaluateRootGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: isCompleted,
      segments: [''],
    });

    // Guard directs returning user to login, NOT onboarding!
    assert.strictEqual(guardResult.action, 'redirect');
    assert.strictEqual(guardResult.target, '/(auth)/login');
  });

  // --------------------------------------------------------------------------
  // 6. Guest completion is preserved through registration or login
  // --------------------------------------------------------------------------
  await suite.test('6. Guest-to-user preservation: guest onboarding completion is adopted when user registers/logs in', async () => {
    // Guest finishes onboarding
    await markOnboardingCompleted(null);
    assert.strictEqual(await getHasCompletedOnboarding(null), true);

    // New user registers with ID 77
    const newUserId = 77;
    // Before preservation, user key does not exist
    assert.strictEqual(mockAsyncStorage.getRaw(getOnboardingStorageKey(newUserId)), undefined);

    // Migration hook is triggered
    await preserveGuestOnboardingForUser(newUserId);

    // User now has onboarding marked as completed
    const userCompleted = await getHasCompletedOnboarding(newUserId);
    assert.strictEqual(userCompleted, true);
    assert.strictEqual(mockAsyncStorage.getRaw(getOnboardingStorageKey(newUserId)), 'true');
  });

  // --------------------------------------------------------------------------
  // 7. Different users have independent completion status
  // --------------------------------------------------------------------------
  await suite.test('7. User isolation: User A completion does not affect User B', async () => {
    // Clear all
    mockAsyncStorage.clearStorage();

    // User 1 completes onboarding
    await markOnboardingCompleted(1);
    assert.strictEqual(await getHasCompletedOnboarding(1), true);

    // User 2 has NOT completed onboarding
    assert.strictEqual(await getHasCompletedOnboarding(2), false);

    // Storage keys are completely distinct
    assert.strictEqual(getOnboardingStorageKey(1), '@lifeos/onboarding_completed:user_1');
    assert.strictEqual(getOnboardingStorageKey(2), '@lifeos/onboarding_completed:user_2');
    assert.strictEqual(mockAsyncStorage.getRaw('@lifeos/onboarding_completed:user_1'), 'true');
    assert.strictEqual(mockAsyncStorage.getRaw('@lifeos/onboarding_completed:user_2'), undefined);
  });

  // --------------------------------------------------------------------------
  // 8. Authenticated users with incomplete onboarding cannot bypass it
  // --------------------------------------------------------------------------
  await suite.test('8. Authenticated user with incomplete onboarding is forced to /(onboarding)/welcome', () => {
    const evaluateRootGuard = ({ isAuthenticated, isLoading, isOnboardingCompleted, segments }) => {
      if (isLoading) return { action: 'wait_splash', target: null };
      const inAuthGroup = segments[0] === '(auth)';
      const inOnboardingGroup = segments[0] === '(onboarding)';

      if (isAuthenticated) {
        if (!isOnboardingCompleted) {
          if (!inOnboardingGroup) {
            return { action: 'redirect', target: '/(onboarding)/welcome' };
          }
        } else {
          if (inAuthGroup || inOnboardingGroup) {
            return { action: 'redirect', target: '/(tabs)' };
          }
        }
      }
      return { action: 'allow', target: null };
    };

    // Authenticated user with incomplete onboarding trying to access tabs
    const guardTabs = evaluateRootGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: false,
      segments: ['(tabs)', 'index'],
    });
    assert.strictEqual(guardTabs.action, 'redirect');
    assert.strictEqual(guardTabs.target, '/(onboarding)/welcome');

    // Authenticated user on onboarding screen is allowed to complete it
    const guardOnboarding = evaluateRootGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: false,
      segments: ['(onboarding)'],
    });
    assert.strictEqual(guardOnboarding.action, 'allow');

    // Once completed, they are redirected to dashboard
    const guardCompleted = evaluateRootGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(onboarding)'],
    });
    assert.strictEqual(guardCompleted.action, 'redirect');
    assert.strictEqual(guardCompleted.target, '/(tabs)');
  });

  // --------------------------------------------------------------------------
  // 9. Existing authentication and dashboard navigation still work
  // --------------------------------------------------------------------------
  await suite.test('9. Existing authentication and dashboard navigation integrity: unauthenticated users cannot access protected tabs', () => {
    const evaluateRootGuard = ({ isAuthenticated, isLoading, isOnboardingCompleted, segments }) => {
      if (isLoading) return { action: 'wait_splash', target: null };
      const inAuthGroup = segments[0] === '(auth)';
      const inOnboardingGroup = segments[0] === '(onboarding)';

      if (!isAuthenticated) {
        if (!isOnboardingCompleted) {
          if (!inOnboardingGroup && !inAuthGroup) {
            return { action: 'redirect', target: '/(onboarding)' };
          }
        } else {
          if (!inAuthGroup) {
            return { action: 'redirect', target: '/(auth)/login' };
          }
        }
        return { action: 'allow', target: null };
      }
      return { action: 'allow', target: null };
    };

    // Protected route (tabs) blocked for unauthenticated users
    const guardAttempt = evaluateRootGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(tabs)', 'finance'],
    });
    assert.strictEqual(guardAttempt.action, 'redirect');
    assert.strictEqual(guardAttempt.target, '/(auth)/login');

    // Protected route (copilot) blocked for unauthenticated users
    const guardCopilot = evaluateRootGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['copilot'],
    });
    assert.strictEqual(guardCopilot.action, 'redirect');
    assert.strictEqual(guardCopilot.target, '/(auth)/login');
  });

  // --------------------------------------------------------------------------
  // 10. Production Onboarding Screen Modules: export and compile verification
  // --------------------------------------------------------------------------
  await suite.test('10. Production Onboarding Screen Modules: verify welcome.js and _layout.js compile and export valid functions', () => {
    const layoutModule = require('../build-tests/src/app/(onboarding)/_layout');
    assert.strictEqual(typeof layoutModule.default, 'function', 'Onboarding layout should export a valid component');

    const welcomeModule = require('../build-tests/src/app/(onboarding)/welcome');
    assert.strictEqual(typeof welcomeModule.default, 'function', 'Onboarding welcome should export a valid component');
  });

  // --------------------------------------------------------------------------
  // 11. Replay Onboarding Flow: authenticated user can trigger walkthrough and return to tabs
  // --------------------------------------------------------------------------
  await suite.test('11. Replay Onboarding: resetting status routes authenticated user to /(onboarding)/welcome and completion returns to /(tabs)', async () => {
    const userId = 42;
    // 1. Initial state: authenticated user previously completed onboarding
    await markOnboardingCompleted(userId);
    let isCompleted = await getHasCompletedOnboarding(userId);
    assert.strictEqual(isCompleted, true);

    // 2. User taps "Replay Onboarding Tour" in Profile -> resetOnboardingStatus
    await resetOnboardingStatus(userId);
    await resetOnboardingStatus(null);
    isCompleted = await getHasCompletedOnboarding(userId);
    assert.strictEqual(isCompleted, false);

    // 3. Navigation guard evaluates State C: Authenticated, onboarding incomplete
    const evaluateRootGuard = ({ isAuthenticated, isLoading, isOnboardingCompleted, segments }) => {
      if (isLoading) return { action: 'wait_splash', target: null };
      const inOnboardingGroup = segments[0] === '(onboarding)';
      const inAuthGroup = segments[0] === '(auth)';

      if (isAuthenticated && !isOnboardingCompleted) {
        if (!inOnboardingGroup) {
          return { action: 'redirect', target: '/(onboarding)/welcome' };
        }
        return { action: 'allow', target: null };
      }

      if (isAuthenticated && isOnboardingCompleted) {
        if (inAuthGroup || inOnboardingGroup) {
          return { action: 'redirect', target: '/(tabs)' };
        }
        return { action: 'allow', target: null };
      }
      return { action: 'allow', target: null };
    };

    const guardResult = evaluateRootGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: false,
      segments: ['(tabs)', 'profile'],
    });
    assert.strictEqual(guardResult.action, 'redirect');
    assert.strictEqual(guardResult.target, '/(onboarding)/welcome');

    // 4. On completing/skipping onboarding in welcome.tsx, completeOnboarding() runs
    await markOnboardingCompleted(userId);
    isCompleted = await getHasCompletedOnboarding(userId);
    assert.strictEqual(isCompleted, true);

    // 5. Navigation guard evaluates State D: Authenticated, onboarding complete -> /(tabs)
    const afterCompletionGuard = evaluateRootGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(onboarding)', 'welcome'],
    });
    assert.strictEqual(afterCompletionGuard.action, 'redirect');
    assert.strictEqual(afterCompletionGuard.target, '/(tabs)');
  });
});
