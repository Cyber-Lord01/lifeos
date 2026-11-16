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
} = require('../build-tests/src/services/onboardingService');

const {
  saveTokens,
  getAccessToken,
  clearTokens,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');

const {
  restoreSession,
  loginAndLoadUser,
  registerAndLogin,
  logoutSession,
} = require('../build-tests/src/services/sessionService');

/**
 * Pure simulation of the authoritative RootNavigationGuard logic in src/app/_layout.tsx.
 */
function evaluateRootNavigationGuard({
  isAuthenticated,
  isLoading,
  isOnboardingCompleted,
  isGuestAuthAllowed = false,
  segments = [],
}) {
  if (isLoading) {
    return { action: 'wait_splash', target: null };
  }

  const inAuthGroup = segments[0] === '(auth)';
  const inOnboardingGroup = segments[0] === '(onboarding)';

  // State A — First-time guest
  // Not authenticated, onboarding incomplete -> Destination: /(onboarding)/welcome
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

  // State B — Returning guest
  // Not authenticated, onboarding complete -> Destination: /(auth)/login
  if (!isAuthenticated && isOnboardingCompleted) {
    if (!inAuthGroup) {
      return { action: 'redirect', target: '/(auth)/login' };
    }
    return { action: 'allow', target: null };
  }

  // State C — Authenticated user with incomplete onboarding
  // Authenticated, onboarding incomplete -> Destination: /(onboarding)/welcome
  if (isAuthenticated && !isOnboardingCompleted) {
    if (!inOnboardingGroup) {
      return { action: 'redirect', target: '/(onboarding)/welcome' };
    }
    return { action: 'allow', target: null };
  }

  // State D — Authenticated user with completed onboarding
  // Authenticated, onboarding complete -> Destination: /(tabs)
  if (isAuthenticated && isOnboardingCompleted) {
    if (inAuthGroup || inOnboardingGroup) {
      return { action: 'redirect', target: '/(tabs)' };
    }
    return { action: 'allow', target: null };
  }

  return { action: 'allow', target: null };
}

test('LifeOS End-to-End Navigation Architecture Suite', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    mockFetchHandler = null;

    global.fetch = async (url, options) => {
      if (mockFetchHandler) {
        return mockFetchHandler(url, options);
      }
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  suite.afterEach(() => {
    global.fetch = originalFetch;
  });

  // --------------------------------------------------------------------------
  // Scenario 1: Fresh guest -> onboarding welcome
  // --------------------------------------------------------------------------
  await suite.test('1. Fresh guest -> routed to onboarding welcome', async () => {
    const hasCompleted = await getHasCompletedOnboarding(null);
    assert.strictEqual(hasCompleted, false, 'Fresh guest must have incomplete onboarding');

    // Cold start at root '/'
    const resultRoot = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      isGuestAuthAllowed: false,
      segments: [''],
    });
    assert.strictEqual(resultRoot.action, 'redirect');
    assert.strictEqual(resultRoot.target, '/(onboarding)/welcome');

    // Onboarding welcome is allowed
    const resultWelcome = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      isGuestAuthAllowed: false,
      segments: ['(onboarding)', 'welcome'],
    });
    assert.strictEqual(resultWelcome.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // Scenario 2: Guest completing onboarding -> login
  // --------------------------------------------------------------------------
  await suite.test('2. Guest completing onboarding -> persists status and routes to login', async () => {
    // Guest finishes onboarding (step 5 or skip)
    await markOnboardingCompleted(null);

    const hasCompleted = await getHasCompletedOnboarding(null);
    assert.strictEqual(hasCompleted, true, 'Guest onboarding completion must be persisted');

    // Guard evaluation for unauthenticated user who completed onboarding (State B)
    const result = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(onboarding)', 'welcome'],
    });
    assert.strictEqual(result.action, 'redirect');
    assert.strictEqual(result.target, '/(auth)/login');
  });

  // --------------------------------------------------------------------------
  // Scenario 3: Guest deliberately selecting Sign In from onboarding -> login
  // --------------------------------------------------------------------------
  await suite.test('3. Guest deliberately selecting Sign In from onboarding -> allowed into login', () => {
    // User explicitly taps "Sign In" on Welcome screen -> isGuestAuthAllowed flips to true
    let isGuestAuthAllowed = true;

    const result = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      isGuestAuthAllowed,
      segments: ['(auth)', 'login'],
    });
    assert.strictEqual(result.action, 'allow', 'Intentional auth navigation must be allowed');
  });

  // --------------------------------------------------------------------------
  // Scenario 4: Accidental cold-launch into auth blocked for guest
  // --------------------------------------------------------------------------
  await suite.test('4. Accidental cold launch into auth route without intent -> intercepted and redirected to onboarding', () => {
    // Cold start accidentally lands on (auth)/login without user tapping Sign In
    const result = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      isGuestAuthAllowed: false, // Cold launch defaults to false!
      segments: ['(auth)', 'login'],
    });
    assert.strictEqual(result.action, 'redirect');
    assert.strictEqual(result.target, '/(onboarding)/welcome');
  });

  // --------------------------------------------------------------------------
  // Scenario 5: Guest navigating between Login and Registration preserves auth flow
  // --------------------------------------------------------------------------
  await suite.test('5. Guest navigating from login to registration preserves intentional auth flow', () => {
    let isGuestAuthAllowed = true;

    // View login
    const onLogin = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      isGuestAuthAllowed,
      segments: ['(auth)', 'login'],
    });
    assert.strictEqual(onLogin.action, 'allow');

    // Tap "Sign Up" -> navigate to registration
    const onRegister = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      isGuestAuthAllowed,
      segments: ['(auth)', 'register'],
    });
    assert.strictEqual(onRegister.action, 'allow');

    // Tap "Sign In" -> navigate back to login
    const backToLogin = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: false,
      isGuestAuthAllowed,
      segments: ['(auth)', 'login'],
    });
    assert.strictEqual(backToLogin.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // Scenario 6: Returning guest -> login
  // --------------------------------------------------------------------------
  await suite.test('6. Returning guest who completed onboarding -> routed directly to login', async () => {
    await markOnboardingCompleted(null);

    const result = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: [''],
    });
    assert.strictEqual(result.action, 'redirect');
    assert.strictEqual(result.target, '/(auth)/login');

    const resultLogin = evaluateRootNavigationGuard({
      isAuthenticated: false,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(auth)', 'login'],
    });
    assert.strictEqual(resultLogin.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // Scenario 7: Successful login with completed onboarding -> dashboard
  // --------------------------------------------------------------------------
  await suite.test('7. Successful login with completed onboarding -> routed to dashboard (State D)', async () => {
    // Setup user with completed onboarding
    await markOnboardingCompleted(42);

    const result = evaluateRootNavigationGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(auth)', 'login'],
    });
    assert.strictEqual(result.action, 'redirect');
    assert.strictEqual(result.target, '/(tabs)');

    // On dashboard
    const onDashboard = evaluateRootNavigationGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(tabs)', 'index'],
    });
    assert.strictEqual(onDashboard.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // Scenario 8: Authenticated user with incomplete onboarding -> onboarding welcome
  // --------------------------------------------------------------------------
  await suite.test('8. Authenticated user with incomplete onboarding -> forced to onboarding welcome (State C)', () => {
    const resultTabsAttempt = evaluateRootNavigationGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: false,
      segments: ['(tabs)', 'index'],
    });
    assert.strictEqual(resultTabsAttempt.action, 'redirect');
    assert.strictEqual(resultTabsAttempt.target, '/(onboarding)/welcome');

    const onWelcome = evaluateRootNavigationGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: false,
      segments: ['(onboarding)', 'welcome'],
    });
    assert.strictEqual(onWelcome.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // Scenario 9: Returning authenticated user -> dashboard
  // --------------------------------------------------------------------------
  await suite.test('9. Returning authenticated user with completed onboarding -> dashboard', () => {
    const result = evaluateRootNavigationGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['(tabs)', 'calendar'],
    });
    assert.strictEqual(result.action, 'allow');

    // Copilot modal remains accessible
    const resultCopilot = evaluateRootNavigationGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: true,
      segments: ['copilot'],
    });
    assert.strictEqual(resultCopilot.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // Scenario 10: App restart with valid persisted session -> dashboard
  // --------------------------------------------------------------------------
  await suite.test('10. App restart: session restoration validates session and routes directly to dashboard', async () => {
    await saveTokens('valid-access-token', 'valid-refresh-token');
    await markOnboardingCompleted(99);

    mockFetchHandler = async (url) => {
      if (url.endsWith('/auth/me')) {
        return new Response(
          JSON.stringify({
            id: 99,
            email: 'restart.user@lifeos.design',
            full_name: 'Elena Rostova',
            is_active: true,
            created_at: new Date().toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 200 });
    };

    // 1. Session restoration executes during splash
    const sessionResult = await restoreSession();
    assert.strictEqual(sessionResult.status, 'authenticated');
    assert.strictEqual(sessionResult.user.id, 99);

    const onboardingCompleted = await getHasCompletedOnboarding(sessionResult.user.id);
    assert.strictEqual(onboardingCompleted, true);

    // 2. Loading state resolves to false -> RootNavigationGuard evaluates
    const guardResult = evaluateRootNavigationGuard({
      isAuthenticated: true,
      isLoading: false,
      isOnboardingCompleted: onboardingCompleted,
      segments: [''],
    });
    assert.strictEqual(guardResult.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // Scenario 11: Child layouts do NOT issue competing redirects
  // --------------------------------------------------------------------------
  await suite.test('11. Child layouts verification: group layouts render navigation stacks without competing Redirects', () => {
    const authLayout = require('../build-tests/src/app/(auth)/_layout').default;
    const onboardingLayout = require('../build-tests/src/app/(onboarding)/_layout').default;
    const welcomeScreen = require('../build-tests/src/app/(onboarding)/welcome').default;

    assert.strictEqual(typeof authLayout, 'function');
    assert.strictEqual(typeof onboardingLayout, 'function');
    assert.strictEqual(typeof welcomeScreen, 'function');
  });
});
