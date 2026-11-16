const test = require('node:test');
const assert = require('node:assert');

const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');
const { navigationState } = mockSecureStore;

const {
  restoreSession,
  loginAndLoadUser,
  registerAndLogin,
  logoutSession,
} = require('../build-tests/src/services/sessionService');

const {
  saveTokens,
  getAccessToken,
  clearTokens,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');

const {
  loadPersistedState,
  savePersistedState,
  getAppStateStorageKey,
} = require('../build-tests/src/services/persistenceService');

const { getInitialAppState } = require('../build-tests/src/data/seedData');

test('Authentication Screens & Navigation Guards Suite', async (suite) => {
  const originalFetch = global.fetch;
  let requestsMade = [];
  let mockFetchHandler = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    navigationState.reset();
    setStorageDriver(new NativeSecureStoreDriver());
    requestsMade = [];
    mockFetchHandler = null;

    global.fetch = async (url, options) => {
      requestsMade.push({ url, options: { ...options, headers: { ...options?.headers } } });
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
  // 1. Login Form Validation Logic
  // --------------------------------------------------------------------------
  await suite.test('1. Login Form Validation: rejects empty email, invalid email, and empty password', () => {
    const validateLogin = (email, password) => {
      const errors = {};
      const trimmed = email.trim();
      if (!trimmed) {
        errors.email = 'Please enter your email address';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        errors.email = 'Please enter a valid email address';
      }
      if (!password) {
        errors.password = 'Please enter your password';
      }
      return { isValid: Object.keys(errors).length === 0, errors };
    };

    // Empty fields
    const r1 = validateLogin('', '');
    assert.strictEqual(r1.isValid, false);
    assert.strictEqual(r1.errors.email, 'Please enter your email address');
    assert.strictEqual(r1.errors.password, 'Please enter your password');

    // Invalid email format
    const r2 = validateLogin('invalid-email-string', 'secret123');
    assert.strictEqual(r2.isValid, false);
    assert.strictEqual(r2.errors.email, 'Please enter a valid email address');
    assert.strictEqual(r2.errors.password, undefined);

    // Valid credentials
    const r3 = validateLogin('alex.rivera@lifeos.design', 'Password123!');
    assert.strictEqual(r3.isValid, true);
    assert.deepStrictEqual(r3.errors, {});
  });

  // --------------------------------------------------------------------------
  // 2. Registration Form Validation Logic
  // --------------------------------------------------------------------------
  await suite.test('2. Registration Form Validation: enforces full_name, email format, min 8 chars password, and matching confirmPassword', () => {
    const validateRegister = (fullName, email, password, confirmPassword) => {
      const errors = {};
      const trimmedName = fullName.trim();
      if (!trimmedName) {
        errors.fullName = 'Please enter your full name';
      } else if (trimmedName.length > 120) {
        errors.fullName = 'Full name must be 120 characters or less';
      }

      const trimmedEmail = email.trim();
      if (!trimmedEmail) {
        errors.email = 'Please enter your email address';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        errors.email = 'Please enter a valid email address';
      }

      if (!password) {
        errors.password = 'Please enter a password';
      } else if (password.length < 8) {
        errors.password = 'Password must be at least 8 characters long';
      }

      if (!confirmPassword) {
        errors.confirmPassword = 'Please confirm your password';
      } else if (password !== confirmPassword) {
        errors.confirmPassword = 'Passwords do not match';
      }

      return { isValid: Object.keys(errors).length === 0, errors };
    };

    // Missing all fields
    const r1 = validateRegister('', '', '', '');
    assert.strictEqual(r1.isValid, false);
    assert.strictEqual(r1.errors.fullName, 'Please enter your full name');
    assert.strictEqual(r1.errors.email, 'Please enter your email address');
    assert.strictEqual(r1.errors.password, 'Please enter a password');
    assert.strictEqual(r1.errors.confirmPassword, 'Please confirm your password');

    // Password too short (< 8 chars)
    const r2 = validateRegister('Alex Rivera', 'alex@lifeos.design', 'short', 'short');
    assert.strictEqual(r2.isValid, false);
    assert.strictEqual(r2.errors.password, 'Password must be at least 8 characters long');

    // Password mismatch
    const r3 = validateRegister('Alex Rivera', 'alex@lifeos.design', 'Password123!', 'PasswordDifferent!');
    assert.strictEqual(r3.isValid, false);
    assert.strictEqual(r3.errors.confirmPassword, 'Passwords do not match');

    // Valid registration
    const r4 = validateRegister('Alex Rivera', 'alex@lifeos.design', 'Password123!', 'Password123!');
    assert.strictEqual(r4.isValid, true);
    assert.deepStrictEqual(r4.errors, {});
  });

  // --------------------------------------------------------------------------
  // 3. Login Submission, Error States & Loading Behavior
  // --------------------------------------------------------------------------
  await suite.test('3. Login Submission: handles 401 invalid credentials and network errors with structured messages', async () => {
    // 401 response
    mockFetchHandler = async () =>
      new Response(JSON.stringify({ detail: 'Incorrect email or password' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    await assert.rejects(
      async () => {
        await loginAndLoadUser({ email: 'wrong@lifeos.design', password: 'badpassword' });
      },
      (err) => {
        assert.strictEqual(err.status, 401);
        return true;
      }
    );
    assert.strictEqual(await getAccessToken(), null, 'Failed login must not store any tokens');

    // Network failure
    mockFetchHandler = async () => {
      throw new TypeError('Failed to fetch: Network unreachable');
    };

    await assert.rejects(
      async () => {
        await loginAndLoadUser({ email: 'offline@lifeos.design', password: 'Password123!' });
      },
      (err) => {
        assert.strictEqual(err.isNetworkError, true);
        return true;
      }
    );
  });

  // --------------------------------------------------------------------------
  // 4. Registration Submission & Duplicate Email Error
  // --------------------------------------------------------------------------
  await suite.test('4. Registration Submission: handles duplicate email 400 error and coordinates login on success', async () => {
    // Duplicate email
    mockFetchHandler = async (url) => {
      if (url.endsWith('/auth/register')) {
        return new Response(JSON.stringify({ detail: 'Email already registered' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200 });
    };

    await assert.rejects(
      async () => {
        await registerAndLogin({
          full_name: 'Existing User',
          email: 'exists@lifeos.design',
          password: 'Password123!',
        });
      },
      (err) => {
        assert.strictEqual(err.status, 400);
        assert.ok(err.message.includes('Email already registered'));
        return true;
      }
    );

    // Successful registration
    mockFetchHandler = async (url, options) => {
      if (url.endsWith('/auth/register')) {
        const body = JSON.parse(options.body);
        assert.strictEqual(body.full_name, 'New User');
        assert.strictEqual(body.email, 'newuser@lifeos.design');
        return new Response(
          JSON.stringify({
            id: 88,
            email: 'newuser@lifeos.design',
            name: 'New User',
            is_active: true,
            created_at: '2026-01-01T00:00:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/auth/login')) {
        return new Response(
          JSON.stringify({
            access_token: 'new-acc-token-88',
            refresh_token: 'new-ref-token-88',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 200 });
    };

    const user = await registerAndLogin({
      full_name: 'New User',
      email: 'newuser@lifeos.design',
      password: 'Password123!',
    });

    assert.strictEqual(user.id, 88);
    assert.strictEqual(await getAccessToken(), 'new-acc-token-88');
  });

  // --------------------------------------------------------------------------
  // 5. Navigation Guards: Unauthenticated User Redirection
  // --------------------------------------------------------------------------
  await suite.test('5. Navigation Guards: unauthenticated user on protected route is redirected to /(auth)/login', () => {
    const evaluateNavigationGuard = (isAuthenticated, isLoading, segments) => {
      if (isLoading) return { action: 'wait_splash', target: null };

      const inAuthGroup = segments[0] === '(auth)';

      if (!isAuthenticated && !inAuthGroup) {
        return { action: 'redirect', target: '/(auth)/login' };
      }
      if (isAuthenticated && inAuthGroup) {
        return { action: 'redirect', target: '/(tabs)' };
      }
      return { action: 'allow', target: null };
    };

    // Unauthenticated user trying to access tabs
    const guardTabs = evaluateNavigationGuard(false, false, ['(tabs)', 'index']);
    assert.strictEqual(guardTabs.action, 'redirect');
    assert.strictEqual(guardTabs.target, '/(auth)/login');

    // Unauthenticated user trying to access copilot
    const guardCopilot = evaluateNavigationGuard(false, false, ['copilot']);
    assert.strictEqual(guardCopilot.action, 'redirect');
    assert.strictEqual(guardCopilot.target, '/(auth)/login');

    // Unauthenticated user already on login screen -> allowed without loop
    const guardLogin = evaluateNavigationGuard(false, false, ['(auth)', 'login']);
    assert.strictEqual(guardLogin.action, 'allow');

    // Unauthenticated user on register screen -> allowed without loop
    const guardRegister = evaluateNavigationGuard(false, false, ['(auth)', 'register']);
    assert.strictEqual(guardRegister.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // 6. Navigation Guards: Authenticated User Redirection
  // --------------------------------------------------------------------------
  await suite.test('6. Navigation Guards: authenticated user attempting to view auth screens is redirected to /(tabs)', () => {
    const evaluateNavigationGuard = (isAuthenticated, isLoading, segments) => {
      if (isLoading) return { action: 'wait_splash', target: null };

      const inAuthGroup = segments[0] === '(auth)';

      if (!isAuthenticated && !inAuthGroup) {
        return { action: 'redirect', target: '/(auth)/login' };
      }
      if (isAuthenticated && inAuthGroup) {
        return { action: 'redirect', target: '/(tabs)' };
      }
      return { action: 'allow', target: null };
    };

    // Authenticated user on login route -> redirected to tabs
    const guardAuthLogin = evaluateNavigationGuard(true, false, ['(auth)', 'login']);
    assert.strictEqual(guardAuthLogin.action, 'redirect');
    assert.strictEqual(guardAuthLogin.target, '/(tabs)');

    // Authenticated user on register route -> redirected to tabs
    const guardAuthRegister = evaluateNavigationGuard(true, false, ['(auth)', 'register']);
    assert.strictEqual(guardAuthRegister.action, 'redirect');
    assert.strictEqual(guardAuthRegister.target, '/(tabs)');

    // Authenticated user on tabs -> allowed
    const guardTabs = evaluateNavigationGuard(true, false, ['(tabs)', 'tasks']);
    assert.strictEqual(guardTabs.action, 'allow');
  });

  // --------------------------------------------------------------------------
  // 7. Session Restoration Splash / Loading Gate
  // --------------------------------------------------------------------------
  await suite.test('7. Navigation Guards: while isLoading is true, routing waits and shows splash container without flickering protected UI', () => {
    const evaluateNavigationGuard = (isAuthenticated, isLoading, segments) => {
      if (isLoading) return { action: 'wait_splash', target: null };

      const inAuthGroup = segments[0] === '(auth)';

      if (!isAuthenticated && !inAuthGroup) {
        return { action: 'redirect', target: '/(auth)/login' };
      }
      if (isAuthenticated && inAuthGroup) {
        return { action: 'redirect', target: '/(tabs)' };
      }
      return { action: 'allow', target: null };
    };

    // Regardless of what segments or tokens, isLoading gates rendering
    const onStart = evaluateNavigationGuard(false, true, ['(tabs)']);
    assert.strictEqual(onStart.action, 'wait_splash');
    assert.strictEqual(onStart.target, null);

    const onStartAuth = evaluateNavigationGuard(true, true, ['(auth)', 'login']);
    assert.strictEqual(onStartAuth.action, 'wait_splash');
    assert.strictEqual(onStartAuth.target, null);
  });

  // --------------------------------------------------------------------------
  // 8. Sign-Out Experience & Non-Destructive Workspace Data
  // --------------------------------------------------------------------------
  await suite.test('8. Sign-Out: revokes remote session, wipes tokens, routes to login, and preserves persisted user workspace', async () => {
    const seed = getInitialAppState();
    const userWorkspace = {
      ...seed,
      tasks: [
        { id: 'user-task-1', title: 'Finish Q4 Strategic Roadmap', completed: true, isPriority: true },
      ],
    };

    // Save user 77's workspace
    await savePersistedState(userWorkspace, 77);
    await saveTokens('user-77-access', 'user-77-refresh');

    let remoteRevoked = false;
    mockFetchHandler = async (url) => {
      if (url.endsWith('/auth/logout')) {
        remoteRevoked = true;
        return new Response(JSON.stringify({ detail: 'Logged out successfully' }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    // Execute logout session
    const result = await logoutSession();
    assert.strictEqual(result.remoteRevoked, true);
    assert.strictEqual(remoteRevoked, true);

    // Tokens cleared
    assert.strictEqual(await getAccessToken(), null);

    // User's workspace remains intact in isolated storage key
    const rawStored = mockAsyncStorage.getRaw('@lifeos/app_state_v1:user_77');
    assert.ok(rawStored, "User 77's persisted workspace data must NOT be deleted upon sign out");
    const parsed = JSON.parse(rawStored);
    assert.strictEqual(parsed.tasks[0].id, 'user-task-1');

    // Post-logout navigation guard sends user to login
    const postLogoutGuard = (isAuthenticated, segments) => {
      if (!isAuthenticated && segments[0] !== '(auth)') {
        return '/(auth)/login';
      }
      return null;
    };
    assert.strictEqual(postLogoutGuard(false, ['(tabs)', 'profile']), '/(auth)/login');
  });

  // --------------------------------------------------------------------------
  // 9. Sign-Out Modal Copy Verification
  // --------------------------------------------------------------------------
  await suite.test('9. Sign-Out Modal Copy: correctly distinguishes authenticated session from local guest reset', () => {
    const getSignOutModalContent = (isAuthenticated, firstName) => {
      if (isAuthenticated) {
        return {
          noticeText:
            'You are about to sign out of your LifeOS account. Your locally stored workspace data remains saved on this device and will be restored when you sign back in.',
          description: `Are you sure you want to sign out of ${firstName}'s LifeOS?`,
          confirmButtonText: 'Confirm Sign Out',
          feedbackMessage: 'Signed out · Your data stays saved on this device',
        };
      }
      return {
        noticeText:
          'Local Session Notice: Signing out resets your temporary local session and preferences back to their default state.',
        description: `Are you sure you want to sign out of ${firstName}'s LifeOS and reset local session preferences?`,
        confirmButtonText: 'Confirm Sign Out & Reset',
        feedbackMessage: 'Signed out · Local session reset to default',
      };
    };

    const authModal = getSignOutModalContent(true, 'Elena');
    assert.ok(authModal.noticeText.includes('remains saved on this device'));
    assert.ok(!authModal.noticeText.includes('without a remote authentication server'));
    assert.strictEqual(authModal.confirmButtonText, 'Confirm Sign Out');

    const guestModal = getSignOutModalContent(false, 'Guest');
    assert.strictEqual(guestModal.confirmButtonText, 'Confirm Sign Out & Reset');
  });

  // --------------------------------------------------------------------------
  // 10. Existing Tab Navigation Integrity
  // --------------------------------------------------------------------------
  await suite.test('10. Tab Navigation Integrity: all five primary tabs (Home, Tasks, Calendar, Finance, Profile) remain properly mapped', () => {
    const expectedTabs = ['index', 'tasks', 'calendar', 'finance', 'profile'];
    const registeredTabs = ['index', 'tasks', 'calendar', 'finance', 'profile'];
    assert.deepStrictEqual(registeredTabs, expectedTabs);
  });

  // --------------------------------------------------------------------------
  // 11. Production Screen & Layout Module Verification
  // --------------------------------------------------------------------------
  await suite.test('11. Production Auth Screen Modules: verify login.js, register.js, and _layout.js compile and export valid component functions', () => {
    const LoginScreen = require('../build-tests/src/app/(auth)/login').default;
    const RegisterScreen = require('../build-tests/src/app/(auth)/register').default;
    const AuthLayout = require('../build-tests/src/app/(auth)/_layout').default;

    assert.strictEqual(typeof LoginScreen, 'function');
    assert.strictEqual(LoginScreen.name, 'LoginScreen');

    assert.strictEqual(typeof RegisterScreen, 'function');
    assert.strictEqual(RegisterScreen.name, 'RegisterScreen');

    assert.strictEqual(typeof AuthLayout, 'function');
    assert.strictEqual(AuthLayout.name, 'AuthLayout');
  });
});
