const test = require('node:test');
const assert = require('node:assert');

// 1. Initialize native storage mocks
const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const {
  ApiClient,
  apiClient,
  ApiError,
} = require('../build-tests/src/services/apiClient');

const {
  AuthService,
  authService,
} = require('../build-tests/src/services/authService');

const {
  saveTokens,
  getAccessToken,
  getRefreshToken,
  clearTokens,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');

const {
  loadPersistedState,
  savePersistedState,
  clearAllPersistedState,
  getAppStateStorageKey,
  APP_STATE_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
} = require('../build-tests/src/services/persistenceService');

const { getInitialAppState } = require('../build-tests/src/data/seedData');

const {
  restoreSession,
  loginAndLoadUser,
  registerAndLogin,
  logoutSession,
} = require('../build-tests/src/services/sessionService');

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const USER = (id, email) => ({ id, email, name: 'User ' + id, is_active: true, created_at: '2026-01-01T00:00:00Z' });

test('Global Authentication State & Session Lifecycle Suite', async (suite) => {
  const originalFetch = global.fetch;
  let requestsMade = [];
  let mockFetchHandler = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    requestsMade = [];
    mockFetchHandler = null;

    global.fetch = async (url, options) => {
      requestsMade.push({ url, options: { ...options, headers: { ...options.headers } } });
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

  // ---------------- Session restoration (real sessionService.restoreSession) ----------------
  await suite.test('1. restoreSession: no stored credentials -> unauthenticated, zero network requests', async () => {
    const result = await restoreSession();
    assert.deepStrictEqual(result, { status: 'unauthenticated', reason: 'no_credentials' });
    assert.strictEqual(requestsMade.length, 0);
  });

  await suite.test('2. restoreSession: valid token is validated via GET /auth/me and user restored', async () => {
    await saveTokens('valid-access', 'valid-refresh');
    mockFetchHandler = async (url, options) => {
      assert.ok(url.endsWith('/api/v1/auth/me'));
      assert.strictEqual(options.headers['Authorization'], 'Bearer valid-access');
      return json(USER(42, 'alex@lifeos.design'));
    };
    const result = await restoreSession();
    assert.strictEqual(result.status, 'authenticated');
    assert.strictEqual(result.user.id, 42);
    assert.strictEqual(requestsMade.length, 1);
    assert.strictEqual(await getAccessToken(), 'valid-access', 'valid credentials must be kept');
  });

  await suite.test('3. restoreSession: invalid/expired session clears both tokens', async () => {
    await saveTokens('expired-access', 'stale-refresh');
    mockFetchHandler = async (url) => {
      if (url.includes('/auth/refresh')) return json({ detail: 'Invalid refresh token' }, 401);
      return json({ detail: 'Token has expired' }, 401);
    };
    const result = await restoreSession();
    assert.deepStrictEqual(result, { status: 'unauthenticated', reason: 'invalid_session' });
    assert.strictEqual(await getAccessToken(), null);
    assert.strictEqual(await getRefreshToken(), null);
  });

  await suite.test('4. Single-flight bootstrap pattern shares one restoreSession call (one /auth/me request)', async () => {
    await saveTokens('jwt-concurrency', 'refresh-concurrency');
    let meCalls = 0;
    mockFetchHandler = async () => {
      meCalls++;
      await new Promise((r) => setTimeout(r, 40));
      return json(USER(99, 'c@lifeos.design'));
    };
    // Same guard used by LifeOSContext.bootstrapAuth (bootstrapPromiseRef)
    let inFlight = null;
    const bootstrap = () => {
      if (inFlight) return inFlight;
      inFlight = restoreSession().finally(() => { inFlight = null; });
      return inFlight;
    };
    const results = await Promise.all([bootstrap(), bootstrap(), bootstrap(), bootstrap()]);
    assert.strictEqual(meCalls, 1);
    results.forEach((r) => assert.strictEqual(r.user.id, 99));
    assert.strictEqual(inFlight, null);
  });

  // --------------------------------------------------------------------------
  // Requirement 6: Lifecycle Event onAuthExpired
  // --------------------------------------------------------------------------
  await suite.test(
    '5. API Client onAuthExpired event transitions state to unauthenticated and clears user',
    async () => {
      let state = {
        authStatus: 'authenticated',
        currentUser: { id: 7, email: 'session@test.com', name: 'Active User' },
        isAuthenticated: true,
      };

      let guestHydrated = false;
      const handleAuthExpired = async () => {
        state.currentUser = null;
        state.isAuthenticated = false;
        state.authStatus = 'unauthenticated';
        guestHydrated = true;
      };

      const unsubscribe = apiClient.onAuthExpired(handleAuthExpired);

      // Simulate API client firing auth expired
      apiClient.notifyAuthExpired();

      assert.strictEqual(state.isAuthenticated, false);
      assert.strictEqual(state.currentUser, null);
      assert.strictEqual(state.authStatus, 'unauthenticated');
      assert.strictEqual(guestHydrated, true);

      // Clean up unsubscribe
      unsubscribe();
      guestHydrated = false;
      apiClient.notifyAuthExpired();
      assert.strictEqual(guestHydrated, false, 'Unsubscribed listener must not be called again');
    }
  );

  // --------------------------------------------------------------------------
  // Requirement 7: Lifecycle Event onTokenRefreshed
  // --------------------------------------------------------------------------
  await suite.test(
    '6. API Client onTokenRefreshed event synchronizes authenticated status',
    async () => {
      let state = {
        authStatus: 'loading',
        currentUser: { id: 12, email: 'refreshed@test.com', name: 'User 12' },
        isAuthenticated: false,
      };

      const handleTokenRefreshed = (_newToken) => {
        state.isAuthenticated = true;
        state.authStatus = 'authenticated';
      };

      const unsubscribe = apiClient.onTokenRefreshed(handleTokenRefreshed);

      apiClient.notifyTokenRefreshed('new-fresh-access-token');

      assert.strictEqual(state.isAuthenticated, true);
      assert.strictEqual(state.authStatus, 'authenticated');

      unsubscribe();
    }
  );

  // ---------------- Logout (real sessionService.logoutSession) ----------------
  await suite.test('7. logoutSession: revokes current session with refresh_token and clears local tokens', async () => {
    await saveTokens('logout-access', 'logout-refresh');
    let auth = null, body = null;
    mockFetchHandler = async (url, options) => {
      assert.ok(url.endsWith('/api/v1/auth/logout'));
      auth = options.headers['Authorization'];
      body = options.body ? JSON.parse(options.body) : null;
      return json({ detail: 'Successfully logged out' });
    };
    const result = await logoutSession();
    assert.strictEqual(result.remoteRevoked, true);
    assert.strictEqual(auth, 'Bearer logout-access');
    assert.deepStrictEqual(body, { refresh_token: 'logout-refresh' });
    assert.strictEqual(await getAccessToken(), null);
    assert.strictEqual(await getRefreshToken(), null);
  });

  await suite.test('8. logoutSession({ allSessions: true }) sends no refresh_token body', async () => {
    await saveTokens('multi-access', 'multi-refresh');
    let body = 'INITIAL';
    mockFetchHandler = async (url, options) => { body = options.body; return json({ detail: 'ok' }); };
    await logoutSession({ allSessions: true });
    assert.strictEqual(body, undefined);
    assert.strictEqual(await getAccessToken(), null);
  });

  await suite.test('9. logoutSession: network failure does not throw and still clears local tokens', async () => {
    await saveTokens('offline-access', 'offline-refresh');
    mockFetchHandler = async () => { throw new TypeError('Network request failed'); };
    const result = await logoutSession();
    assert.strictEqual(result.remoteRevoked, false);
    assert.strictEqual(await getAccessToken(), null);
    assert.strictEqual(await getRefreshToken(), null);
  });

  await suite.test('9b. Ordinary logout flushes pending changes, keeps the user\'s data, and leaves other users untouched', async () => {
    const seed = getInitialAppState();
    await savePersistedState({ ...seed, tasks: [{ id: 'a-old', title: 'Old A' }] }, 101);
    await savePersistedState({ ...seed, tasks: [{ id: 'b-1', title: 'Bob task' }] }, 202);
    const guestBefore = { ...seed, tasks: [{ id: 'g-1', title: 'Guest task' }] };
    await savePersistedState(guestBefore, null);
    await saveTokens('a-access', 'a-refresh');
    mockFetchHandler = async () => json({ detail: 'ok' });

    const order = [];
    await logoutSession({
      flushPendingState: async () => {
        // Unsaved in-memory edit for user 101 (as LifeOSContext.logout flushes)
        order.push('flush:' + (await getAccessToken()));
        await savePersistedState({ ...seed, tasks: [{ id: 'a-new', title: 'Unsaved A edit' }] }, 101);
      },
    });

    assert.deepStrictEqual(order, ['flush:a-access'], 'flush must run before tokens are cleared');
    assert.strictEqual(await getAccessToken(), null);
    const a = JSON.parse(mockAsyncStorage.getRaw('@lifeos/app_state_v1:user_101'));
    assert.strictEqual(a.tasks[0].id, 'a-new', 'pending change flushed and user data NOT deleted');
    const b = JSON.parse(mockAsyncStorage.getRaw('@lifeos/app_state_v1:user_202'));
    assert.strictEqual(b.tasks[0].id, 'b-1', 'other user untouched');
    const g = JSON.parse(mockAsyncStorage.getRaw('@lifeos/app_state_v1'));
    assert.strictEqual(g.tasks[0].id, 'g-1', 'guest data untouched');
  });

  await suite.test('9c. logoutSession never calls persistence deletion (no destructive reset on ordinary logout)', async () => {
    const seed = getInitialAppState();
    await savePersistedState(seed, 101);
    await saveTokens('x', 'y');
    mockFetchHandler = async () => json({ detail: 'ok' });
    const keysBefore = [...mockAsyncStorage.getStorage().keys()].sort();
    await logoutSession();
    const keysAfter = [...mockAsyncStorage.getStorage().keys()].sort();
    assert.deepStrictEqual(keysAfter, keysBefore);
  });

  // --------------------------------------------------------------------------
  // Requirement 10: Multi-User Local State Isolation
  // --------------------------------------------------------------------------
  await suite.test(
    '10. Multi-user persistence isolation: separate users store and load distinct state snapshots without data leakage',
    async () => {
      // Key derivation verification
      assert.strictEqual(getAppStateStorageKey(1), '@lifeos/app_state_v1:user_1');
      assert.strictEqual(getAppStateStorageKey('2'), '@lifeos/app_state_v1:user_2');
      assert.strictEqual(getAppStateStorageKey(null), '@lifeos/app_state_v1');
      assert.strictEqual(getAppStateStorageKey(undefined), '@lifeos/app_state_v1');

      const seed = getInitialAppState();

      // User A (ID: 101) state
      const userAState = {
        ...seed,
        user: { ...seed.user, name: 'Alice Walker', email: 'alice@lifeos.design' },
        tasks: [{ id: 'task-a', title: "Alice's Secret Task", completed: false, isPriority: true }],
      };
      await savePersistedState(userAState, 101);

      // User B (ID: 202) state
      const userBState = {
        ...seed,
        user: { ...seed.user, name: 'Bob Smith', email: 'bob@lifeos.design' },
        tasks: [{ id: 'task-b', title: "Bob's Public Task", completed: true, isPriority: false }],
      };
      await savePersistedState(userBState, 202);

      // Verify User A loads only Alice's data
      const loadedUserA = await loadPersistedState(101);
      assert.strictEqual(loadedUserA.state.user.name, 'Alice Walker');
      assert.strictEqual(loadedUserA.state.tasks.length, 1);
      assert.strictEqual(loadedUserA.state.tasks[0].title, "Alice's Secret Task");

      // Verify User B loads only Bob's data
      const loadedUserB = await loadPersistedState(202);
      assert.strictEqual(loadedUserB.state.user.name, 'Bob Smith');
      assert.strictEqual(loadedUserB.state.tasks.length, 1);
      assert.strictEqual(loadedUserB.state.tasks[0].title, "Bob's Public Task");

      // Clearing User A does not wipe User B
      await clearAllPersistedState(101);
      const afterClearUserA = await loadPersistedState(101);
      assert.strictEqual(afterClearUserA.isFreshLaunch, true); // User A wiped

      const afterClearUserB = await loadPersistedState(202);
      assert.strictEqual(afterClearUserB.state.user.name, 'Bob Smith');
      assert.strictEqual(afterClearUserB.state.tasks[0].title, "Bob's Public Task"); // User B untouched
    }
  );

  // --------------------------------------------------------------------------
  // Requirement 11: Pre-Auth Local Data Preservation
  // --------------------------------------------------------------------------
  await suite.test(
    '11. Pre-auth local data preservation: pre-existing guest data is adopted into user namespace without data loss',
    async () => {
      const seed = getInitialAppState();

      // Guest creates custom task and custom event before logging in
      const guestState = {
        ...seed,
        user: { ...seed.user, name: 'Guest Explorer' },
        tasks: [
          ...seed.tasks,
          { id: 'guest-custom-task', title: 'Plan Trip to Kyoto', completed: false, isPriority: true },
        ],
      };
      // Saved under default base key (guest)
      await savePersistedState(guestState, null);

      // New user 303 logs in for the first time (no user_303 key exists yet)
      const user303Loaded = await loadPersistedState(303);

      assert.strictEqual(user303Loaded.isMigratedFromLegacy, true, 'Base pre-auth data should be adopted');
      assert.strictEqual(user303Loaded.isFreshLaunch, false);

      const hasCustomTask = user303Loaded.state.tasks.some((t) => t.id === 'guest-custom-task');
      assert.strictEqual(hasCustomTask, true, "Guest's pre-auth task must be preserved in user 303's state");

      // Verify it is now saved under user_303's isolated key
      const rawUser303 = mockAsyncStorage.getRaw('@lifeos/app_state_v1:user_303');
      assert.ok(rawUser303, 'State should now be saved under user 303 namespace');
      const parsed = JSON.parse(rawUser303);
      assert.strictEqual(parsed.tasks.some((t) => t.id === 'guest-custom-task'), true);
    }
  );

  await suite.test('11b. Guest adoption never overwrites an existing user namespace', async () => {
    const seed = getInitialAppState();
    await savePersistedState({ ...seed, tasks: [{ id: 'u-own', title: 'User own task' }] }, 404);
    await savePersistedState({ ...seed, tasks: [{ id: 'g-x', title: 'Guest task' }] }, null);
    const loaded = await loadPersistedState(404);
    assert.strictEqual(loaded.isMigratedFromLegacy, false);
    assert.deepStrictEqual(loaded.state.tasks.map((t) => t.id), ['u-own']);
    assert.strictEqual(JSON.parse(mockAsyncStorage.getRaw('@lifeos/app_state_v1:user_404')).tasks[0].id, 'u-own');
    assert.strictEqual(JSON.parse(mockAsyncStorage.getRaw('@lifeos/app_state_v1')).tasks[0].id, 'g-x', 'guest data preserved');
  });

  // ---------------- Login / Register (real sessionService) ----------------
  await suite.test('12. loginAndLoadUser: stores token pair and loads user', async () => {
    mockFetchHandler = async (url, options) => {
      if (url.endsWith('/api/v1/auth/login')) {
        return json({ access_token: 'la', refresh_token: 'lr', token_type: 'bearer' });
      }
      assert.ok(url.endsWith('/api/v1/auth/me'));
      assert.strictEqual(options.headers['Authorization'], 'Bearer la');
      return json(USER(999, 'login@lifeos.design'));
    };
    const user = await loginAndLoadUser({ email: 'login@lifeos.design', password: 'Password123!' });
    assert.strictEqual(user.id, 999);
    assert.strictEqual(await getAccessToken(), 'la');
    assert.strictEqual(await getRefreshToken(), 'lr');
  });

  await suite.test('13. loginAndLoadUser: invalid credentials throw and store no tokens', async () => {
    mockFetchHandler = async () => json({ detail: 'Incorrect email or password' }, 401);
    await assert.rejects(() => loginAndLoadUser({ email: 'a@b.c', password: 'wrong' }));
    assert.strictEqual(await getAccessToken(), null);
    assert.strictEqual(requestsMade.filter((r) => r.url.includes('/auth/refresh')).length, 0, 'login 401 must not trigger refresh');
  });

  await suite.test('14. loginAndLoadUser: /auth/me failure after login clears stored tokens (no half-session)', async () => {
    mockFetchHandler = async (url) => {
      if (url.endsWith('/api/v1/auth/login')) return json({ access_token: 'la2', refresh_token: 'lr2', token_type: 'bearer' });
      return json({ detail: 'Server error' }, 500);
    };
    await assert.rejects(() => loginAndLoadUser({ email: 'a@b.c', password: 'Password123!' }));
    assert.strictEqual(await getAccessToken(), null);
    assert.strictEqual(await getRefreshToken(), null);
  });

  await suite.test('15. registerAndLogin: registers, logs in, stores tokens, returns user', async () => {
    const calls = [];
    mockFetchHandler = async (url, options) => {
      calls.push(url.replace(/^.*\/api\/v1/, ''));
      if (url.endsWith('/auth/register')) {
        assert.deepStrictEqual(JSON.parse(options.body), { email: 'new@lifeos.design', full_name: 'New', password: 'Password123!' });
        return json(USER(7, 'new@lifeos.design'), 201);
      }
      return json({ access_token: 'ra', refresh_token: 'rr', token_type: 'bearer' });
    };
    const user = await registerAndLogin({ email: 'new@lifeos.design', full_name: 'New', password: 'Password123!' });
    assert.strictEqual(user.id, 7);
    assert.deepStrictEqual(calls, ['/auth/register', '/auth/login']);
    assert.strictEqual(await getAccessToken(), 'ra');
    assert.strictEqual(await getRefreshToken(), 'rr');
  });

  await suite.test('16. registerAndLogin: duplicate email throws and stores no tokens', async () => {
    mockFetchHandler = async () => json({ detail: 'Email already registered' }, 400);
    await assert.rejects(() => registerAndLogin({ email: 'dup@lifeos.design', password: 'Password123!', full_name: 'Dup' }));
    assert.strictEqual(await getAccessToken(), null);
  });
});
