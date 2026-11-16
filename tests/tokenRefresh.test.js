const test = require('node:test');
const assert = require('node:assert');

// 1. Initialize native mocks
const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const {
  ApiClient,
  apiClient,
  ApiError,
} = require('../build-tests/src/services/apiClient');

const {
  saveTokens,
  getAccessToken,
  getRefreshToken,
  clearTokens,
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');

const { API_ENDPOINTS } = require('../build-tests/src/constants/api');

test('Token Refresh Flow & Interceptor Infrastructure Suite', async (suite) => {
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

  suite.after(() => {
    global.fetch = originalFetch;
  });

  await suite.test('1. Successful refresh and retry after initial 401', async () => {
    // Seed initial expired access token and valid refresh token in SecureStore
    await saveTokens('expired_access_token_aaa', 'valid_refresh_token_bbb');

    let refreshedNotified = false;
    let notifiedToken = '';
    const unsubscribe = apiClient.onTokenRefreshed((newToken) => {
      refreshedNotified = true;
      notifiedToken = newToken;
    });

    // Custom fetch handler:
    // Call 1: GET /api/v1/auth/me with expired token -> returns 401
    // Call 2: POST /api/v1/auth/refresh with valid_refresh_token_bbb -> returns 200 with new tokens
    // Call 3: GET /api/v1/auth/me retry with new_access_token_ccc -> returns 200 with user data
    mockFetchHandler = async (url, options) => {
      if (url.includes('/api/v1/auth/refresh')) {
        const body = JSON.parse(options.body);
        assert.strictEqual(body.refresh_token, 'valid_refresh_token_bbb');
        return new Response(
          JSON.stringify({
            access_token: 'new_access_token_ccc',
            refresh_token: 'new_refresh_token_ddd',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/api/v1/auth/me')) {
        const authHeader = options.headers['Authorization'];
        if (authHeader === 'Bearer new_access_token_ccc') {
          return new Response(
            JSON.stringify({
              id: 42,
              email: 'alex@example.com',
              full_name: 'Alex Rivera',
              is_active: true,
              is_verified: true,
              created_at: '2026-01-01T00:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        // First attempt with expired token
        return new Response(
          JSON.stringify({ detail: 'Access token expired' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({}), { status: 404 });
    };

    const user = await apiClient.get('/api/v1/auth/me', {
      token: 'expired_access_token_aaa',
    });

    // Verify successful retry response
    assert.strictEqual(user.id, 42);
    assert.strictEqual(user.email, 'alex@example.com');

    // Verify 3 HTTP requests occurred in correct sequence
    assert.strictEqual(requestsMade.length, 3);
    assert.ok(requestsMade[0].url.includes('/api/v1/auth/me'));
    assert.strictEqual(requestsMade[0].options.headers['Authorization'], 'Bearer expired_access_token_aaa');

    assert.ok(requestsMade[1].url.includes('/api/v1/auth/refresh'));
    assert.strictEqual(requestsMade[1].options.method, 'POST');

    assert.ok(requestsMade[2].url.includes('/api/v1/auth/me'));
    assert.strictEqual(requestsMade[2].options.headers['Authorization'], 'Bearer new_access_token_ccc');

    // Verify newly rotated tokens were persisted in SecureStore
    const currentAccess = await getAccessToken();
    const currentRefresh = await getRefreshToken();
    assert.strictEqual(currentAccess, 'new_access_token_ccc');
    assert.strictEqual(currentRefresh, 'new_refresh_token_ddd');

    // Verify listener was notified
    assert.strictEqual(refreshedNotified, true);
    assert.strictEqual(notifiedToken, 'new_access_token_ccc');

    unsubscribe();
  });

  await suite.test('2. Failed refresh clears stored credentials and notifies onAuthExpired', async () => {
    // Seed tokens in storage
    await saveTokens('expired_access_token_1', 'revoked_refresh_token_2');

    let expiredNotified = false;
    const unsubscribe = apiClient.onAuthExpired(() => {
      expiredNotified = true;
    });

    // Mock fetch: refresh endpoint responds with HTTP 401 (token revoked or reuse detected)
    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        return new Response(
          JSON.stringify({ detail: 'Invalid, expired, or revoked refresh token' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ detail: 'Signature has expired' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/tasks', { token: 'expired_access_token_1' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );

    // Verify tokens were wiped from SecureStore
    const storedAccess = await getAccessToken();
    const storedRefresh = await getRefreshToken();
    assert.strictEqual(storedAccess, null);
    assert.strictEqual(storedRefresh, null);

    // Verify expired listener was triggered
    assert.strictEqual(expiredNotified, true);

    unsubscribe();
  });

  await suite.test('3. Missing refresh token in storage clears credentials without calling refresh endpoint', async () => {
    // Storage has NO refresh token
    let refreshEndpointCalled = false;
    let expiredNotified = false;
    const unsubscribe = apiClient.onAuthExpired(() => {
      expiredNotified = true;
    });

    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshEndpointCalled = true;
        return new Response(JSON.stringify({}), { status: 200 });
      }
      return new Response(
        JSON.stringify({ detail: 'Not authenticated' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/tasks', { token: 'unregistered_token' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );

    // Backend refresh was NEVER called because no refresh token was present
    assert.strictEqual(refreshEndpointCalled, false);
    assert.strictEqual(expiredNotified, true);

    unsubscribe();
  });

  await suite.test('4. Multiple simultaneous requests share ONE single-flight refresh operation', async () => {
    await saveTokens('expired_token_shared', 'valid_refresh_token_shared');

    let refreshCallCount = 0;
    mockFetchHandler = async (url, options) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCallCount++;
        // Simulate minor async network delay
        await new Promise((r) => setTimeout(r, 25));
        return new Response(
          JSON.stringify({
            access_token: 'coalesced_new_access_token',
            refresh_token: 'coalesced_new_refresh_token',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const authHeader = options.headers['Authorization'];
      if (authHeader === 'Bearer coalesced_new_access_token') {
        return new Response(
          JSON.stringify({ endpoint: url, status: 'success' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Initial request with expired token fails with 401
      return new Response(
        JSON.stringify({ detail: 'Access token expired' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    // Dispatch 5 concurrent requests simultaneously
    const results = await Promise.all([
      apiClient.get('/api/v1/tasks', { token: 'expired_token_shared' }),
      apiClient.get('/api/v1/calendar', { token: 'expired_token_shared' }),
      apiClient.get('/api/v1/finance', { token: 'expired_token_shared' }),
      apiClient.get('/api/v1/profile', { token: 'expired_token_shared' }),
      apiClient.get('/api/v1/settings', { token: 'expired_token_shared' }),
    ]);

    // All 5 requests must succeed
    assert.strictEqual(results.length, 5);
    for (const res of results) {
      assert.strictEqual(res.status, 'success');
    }

    // CRITICAL: Refresh endpoint must have been called EXACTLY ONCE
    assert.strictEqual(refreshCallCount, 1);

    // Verify storage has newly rotated tokens
    const access = await getAccessToken();
    assert.strictEqual(access, 'coalesced_new_access_token');
  });

  await suite.test('5. No recursive refresh attempt on auth lifecycle endpoints', async () => {
    await saveTokens('stale_access', 'stale_refresh');

    let refreshCallCount = 0;
    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCallCount++;
        return new Response(
          JSON.stringify({ detail: 'Refresh token invalid' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({ detail: 'Incorrect email or password' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    };

    // Directly calling POST /api/v1/auth/refresh should NOT trigger recursive refresh
    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/refresh', { refresh_token: 'xyz' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );
    assert.strictEqual(refreshCallCount, 1);

    // Calling POST /api/v1/auth/login should NOT trigger refresh
    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/login', {
          email: 'wrong@example.com',
          password: 'wrongpassword',
        });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );
    // Refresh count must remain 1 (no refresh attempted during login)
    assert.strictEqual(refreshCallCount, 1);
  });

  await suite.test('6. Original request is retried only once (prevent infinite retry loops)', async () => {
    await saveTokens('old_token', 'valid_refresh_token');

    let endpointCallCount = 0;
    let refreshCallCount = 0;

    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCallCount++;
        return new Response(
          JSON.stringify({
            access_token: 'new_token_but_forbidden',
            refresh_token: 'next_refresh',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/api/v1/admin/privileged')) {
        endpointCallCount++;
        // Even with new token, endpoint returns 401
        return new Response(
          JSON.stringify({ detail: 'Insufficient permissions' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({}), { status: 404 });
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/admin/privileged', { token: 'old_token' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );

    // Endpoint was called twice: 1 initial attempt + 1 retry
    assert.strictEqual(endpointCallCount, 2);
    // Refresh was called once
    assert.strictEqual(refreshCallCount, 1);
  });

  await suite.test('7. Existing request headers, query params, and body are preserved during retry', async () => {
    await saveTokens('old_token', 'valid_refresh');

    mockFetchHandler = async (url, options) => {
      if (url.includes('/api/v1/auth/refresh')) {
        return new Response(
          JSON.stringify({
            access_token: 'preservation_new_token',
            refresh_token: 'preservation_new_refresh',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/api/v1/tasks')) {
        const auth = options.headers['Authorization'];
        if (auth === 'Bearer preservation_new_token') {
          return new Response(
            JSON.stringify({ success: true, createdId: 'task-999' }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ detail: 'Token expired' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({}), { status: 404 });
    };

    const taskPayload = { title: 'Implement interceptor', priority: 'high' };
    const result = await apiClient.post('/api/v1/tasks', taskPayload, {
      token: 'old_token',
      headers: {
        'X-Client-Version': '2.1.0',
        'X-Custom-Trace-Id': 'trace-uuid-42',
      },
      params: { scope: 'active', priority: 'high' },
    });

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.createdId, 'task-999');

    // Inspect the retry request (the 3rd HTTP call)
    const retryRequest = requestsMade[2];
    assert.ok(retryRequest.url.includes('/api/v1/tasks?scope=active&priority=high'));
    assert.strictEqual(retryRequest.options.method, 'POST');
    assert.strictEqual(retryRequest.options.headers['X-Client-Version'], '2.1.0');
    assert.strictEqual(retryRequest.options.headers['X-Custom-Trace-Id'], 'trace-uuid-42');
    assert.strictEqual(retryRequest.options.headers['Authorization'], 'Bearer preservation_new_token');
    assert.strictEqual(retryRequest.options.headers['Content-Type'], 'application/json');
    assert.strictEqual(retryRequest.options.body, JSON.stringify(taskPayload));
  });

  await suite.test('8. Secure token storage failure during saveTokens clears state safely', async () => {
    await saveTokens('old_token', 'valid_refresh');

    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        return new Response(
          JSON.stringify({
            access_token: 'hardware_fault_access',
            refresh_token: 'hardware_fault_refresh',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ detail: 'Expired' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    // Simulate SecureStore write failure during saveTokens
    mockSecureStore.failNextSetItem(ACCESS_TOKEN_KEY);

    let expiredNotified = false;
    const unsubscribe = apiClient.onAuthExpired(() => {
      expiredNotified = true;
    });

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/tasks', { token: 'old_token' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );

    assert.strictEqual(expiredNotified, true);
    unsubscribe();
  });

  await suite.test('9. skipAuthRefresh option bypasses 401 interceptor entirely', async () => {
    await saveTokens('old_token', 'valid_refresh');

    let refreshCalled = false;
    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCalled = true;
        return new Response(JSON.stringify({}), { status: 200 });
      }
      return new Response(
        JSON.stringify({ detail: 'Unauthorized probe' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/probe', {
          token: 'old_token',
          skipAuthRefresh: true,
        });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );

    // Refresh must NOT have been called
    assert.strictEqual(refreshCalled, false);
  });

  await suite.test('10. Network errors and timeout behaviour remain preserved', async () => {
    // 10a. Network error
    mockFetchHandler = async () => {
      throw new Error('Failed to fetch / network unreachable');
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/tasks');
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.isNetworkError, true);
        assert.strictEqual(err.isTimeout, false);
        return true;
      }
    );

    // 10b. Request timeout
    mockFetchHandler = async (url, options) => {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          resolve(new Response(JSON.stringify({}), { status: 200 }));
        }, 150);
        if (options.signal) {
          options.signal.addEventListener('abort', () => {
            clearTimeout(timeout);
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }
      });
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/tasks', { timeoutMs: 30 });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.isTimeout, true);
        assert.strictEqual(err.isNetworkError, true);
        return true;
      }
    );
  });

  await suite.test('11. Event listeners unsubscribe cleanly', async () => {
    let callCount = 0;
    const unsub = apiClient.onAuthExpired(() => {
      callCount++;
    });

    unsub();

    // Trigger refreshTokensSingleFlight with empty storage to cause auth expired
    await apiClient.refreshTokensSingleFlight();
    assert.strictEqual(callCount, 0);
  });

  await suite.test('12. Delayed 401 response recognizes stale access token and retries using existing rotated token without duplicate refresh', async () => {
    // 1. Seed initial expired access token and valid refresh token
    await saveTokens('stale_access_1', 'initial_refresh_1');

    let refreshCallCount = 0;
    mockFetchHandler = async (url, options) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCallCount++;
        return new Response(
          JSON.stringify({
            access_token: 'fresh_access_2',
            refresh_token: 'fresh_refresh_2',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/api/v1/tasks')) {
        const authHeader = options.headers['Authorization'];
        if (authHeader === 'Bearer fresh_access_2') {
          return new Response(
            JSON.stringify({ tasks: ['task A', 'task B'] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (authHeader === 'Bearer stale_access_1') {
          return new Response(
            JSON.stringify({ detail: 'Token expired' }),
            { status: 401, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      return new Response(JSON.stringify({}), { status: 404 });
    };

    // Request A gets 401, refreshes tokens, stores fresh_access_2, and succeeds on retry
    const resA = await apiClient.get('/api/v1/tasks', { token: 'stale_access_1' });
    assert.deepStrictEqual(resA, { tasks: ['task A', 'task B'] });
    assert.strictEqual(refreshCallCount, 1);

    // Verify storage now has fresh_access_2
    const currentAccess = await getAccessToken();
    assert.strictEqual(currentAccess, 'fresh_access_2');

    // Request B was sent with stale_access_1, but its 401 response arrives AFTER Request A completed
    // Request B must recognize that stale_access_1 is already stale, use fresh_access_2 from storage,
    // and succeed on retry WITHOUT calling /api/v1/auth/refresh a second time.
    const resB = await apiClient.get('/api/v1/tasks', { token: 'stale_access_1' });
    assert.deepStrictEqual(resB, { tasks: ['task A', 'task B'] });

    // CRITICAL: Refresh endpoint must NOT have been called again!
    assert.strictEqual(refreshCallCount, 1);
  });

  await suite.test('13. Unauthenticated requests encountering 401 do not trigger token refresh', async () => {
    // Storage has no tokens
    let refreshCalled = false;
    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCalled = true;
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.includes('/api/v1/public-probe')) {
        return new Response(
          JSON.stringify({ detail: 'Authentication credentials were not provided' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/public-probe');
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );

    // Refresh must NOT have been triggered
    assert.strictEqual(refreshCalled, false);
  });

  await suite.test('14. Authentication lifecycle endpoints (/login, /register, /logout) do not trigger token refresh on 401', async () => {
    await saveTokens('valid_access', 'valid_refresh');

    let refreshCalled = false;
    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCalled = true;
        return new Response(JSON.stringify({}), { status: 200 });
      }
      return new Response(
        JSON.stringify({ detail: 'Invalid credentials or expired session' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    // 14a. Login 401
    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/login', { email: 'user@test.com', password: 'bad' });
      },
      (err) => {
        assert.strictEqual(err.status, 401);
        return true;
      }
    );
    assert.strictEqual(refreshCalled, false);

    // 14b. Register 401
    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/register', { email: 'user@test.com', password: 'bad' });
      },
      (err) => {
        assert.strictEqual(err.status, 401);
        return true;
      }
    );
    assert.strictEqual(refreshCalled, false);

    // 14c. Logout 401
    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/logout', {});
      },
      (err) => {
        assert.strictEqual(err.status, 401);
        return true;
      }
    );
    assert.strictEqual(refreshCalled, false);
  });

  await suite.test('15. Concurrency Race: Request B receiving delayed 401 while Request A is in-flight joins Request A without duplicate refresh', async () => {
    await saveTokens('old_access_token_race', 'valid_refresh_token_race');

    let resolveRefreshPromise;
    const backendRefreshGate = new Promise((resolve) => {
      resolveRefreshPromise = resolve;
    });

    let refreshCallCount = 0;
    mockFetchHandler = async (url, options) => {
      if (url.includes('/api/v1/auth/refresh')) {
        refreshCallCount++;
        // Suspend until we explicitly release the gate
        await backendRefreshGate;
        return new Response(
          JSON.stringify({
            access_token: 'gated_new_access_token',
            refresh_token: 'gated_new_refresh_token',
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/api/v1/tasks') || url.includes('/api/v1/calendar')) {
        const authHeader = options.headers['Authorization'];
        if (authHeader === 'Bearer gated_new_access_token') {
          return new Response(
            JSON.stringify({ endpoint: url, status: 'ok' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (authHeader === 'Bearer old_access_token_race') {
          return new Response(
            JSON.stringify({ detail: 'Token expired' }),
            { status: 401, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      return new Response(JSON.stringify({}), { status: 404 });
    };

    // 1. Dispatch Request A. It hits 401 and calls /refresh, where it suspends on backendRefreshGate
    const reqAPromise = apiClient.get('/api/v1/tasks', { token: 'old_access_token_race' });

    // Wait microtasks so Request A enters refresh and reaches the gate
    await new Promise((r) => setTimeout(r, 20));

    // 2. Now while Request A is suspended inside /refresh:
    // Dispatch Request B using the same old access token.
    // Request B receives 401, enters refreshTokensSingleFlight, and MUST join Request A's refreshPromise synchronously!
    const reqBPromise = apiClient.get('/api/v1/calendar', { token: 'old_access_token_race' });

    // Wait microtasks so Request B hits 401 and joins
    await new Promise((r) => setTimeout(r, 20));

    // 3. Now release the refresh gate
    resolveRefreshPromise();

    // 4. Both requests must succeed
    const [resA, resB] = await Promise.all([reqAPromise, reqBPromise]);
    assert.strictEqual(resA.status, 'ok');
    assert.strictEqual(resB.status, 'ok');

    // CRITICAL: Refresh endpoint must have been called EXACTLY ONCE
    assert.strictEqual(refreshCallCount, 1);
  });
});
