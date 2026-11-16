const test = require('node:test');
const assert = require('node:assert');

// Ensure native module interceptors are loaded
require('./mockSecureStore');

const {
  AuthService,
  authService,
  register,
  login,
  refreshToken,
  getCurrentUser,
  logout,
} = require('../build-tests/src/services/authService');
const { ApiError } = require('../build-tests/src/services/apiClient');

test('Authentication API Service Suite', async (suite) => {
  const originalFetch = global.fetch;
  let lastRequest = null;
  let mockResponseGenerator = null;

  suite.beforeEach(() => {
    lastRequest = null;
    mockResponseGenerator = null;

    global.fetch = async (url, options) => {
      lastRequest = { url, options };
      if (mockResponseGenerator) {
        return mockResponseGenerator(url, options);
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

  await suite.test('1. register() sends UserCreate payload to /api/v1/auth/register and parses UserResponse', async () => {
    const registerPayload = {
      email: 'alex.rivera@example.com',
      full_name: 'Alex Rivera',
      password: 'StrongPassword123!',
    };

    const mockUserResponse = {
      id: 42,
      email: 'alex.rivera@example.com',
      full_name: 'Alex Rivera',
      is_active: true,
      is_verified: false,
      created_at: '2026-11-11T12:00:00Z',
    };

    mockResponseGenerator = async (url, options) => {
      assert.strictEqual(options.method, 'POST');
      assert.deepStrictEqual(JSON.parse(options.body), registerPayload);
      return new Response(JSON.stringify(mockUserResponse), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await register(registerPayload);
    assert.deepStrictEqual(result, mockUserResponse);
    assert.ok(lastRequest.url.endsWith('/api/v1/auth/register'));
  });

  await suite.test('2. register() handles duplicate email failure (HTTP 400)', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({ detail: 'A user with this email already exists' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await register({
          email: 'duplicate@example.com',
          full_name: 'Duplicate User',
          password: 'Password123!',
        });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 400);
        assert.strictEqual(err.message, 'A user with this email already exists');
        return true;
      }
    );
  });

  await suite.test('3. login() sends UserLogin payload to /api/v1/auth/login and parses Token response', async () => {
    const loginPayload = {
      email: 'alex.rivera@example.com',
      password: 'StrongPassword123!',
    };

    const mockTokenResponse = {
      access_token: 'mock_access_token_jwt',
      refresh_token: 'mock_refresh_token_jwt',
      token_type: 'bearer',
    };

    mockResponseGenerator = async (url, options) => {
      assert.strictEqual(options.method, 'POST');
      assert.deepStrictEqual(JSON.parse(options.body), loginPayload);
      return new Response(JSON.stringify(mockTokenResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await login(loginPayload);
    assert.deepStrictEqual(result, mockTokenResponse);
    assert.ok(lastRequest.url.endsWith('/api/v1/auth/login'));
  });

  await suite.test('4. login() handles invalid credentials failure (HTTP 401)', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({ detail: 'Incorrect email or password' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await login({ email: 'alex@example.com', password: 'wrongpassword' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        assert.strictEqual(err.message, 'Incorrect email or password');
        return true;
      }
    );
  });

  await suite.test('5. refreshToken() sends RefreshTokenRequest to /api/v1/auth/refresh and parses rotated Token', async () => {
    const refreshPayload = {
      refresh_token: 'existing_valid_refresh_token',
    };

    const mockRotatedToken = {
      access_token: 'new_fresh_access_token',
      refresh_token: 'new_fresh_refresh_token',
      token_type: 'bearer',
    };

    mockResponseGenerator = async (url, options) => {
      assert.strictEqual(options.method, 'POST');
      assert.deepStrictEqual(JSON.parse(options.body), refreshPayload);
      return new Response(JSON.stringify(mockRotatedToken), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await refreshToken(refreshPayload);
    assert.deepStrictEqual(result, mockRotatedToken);
    assert.ok(lastRequest.url.endsWith('/api/v1/auth/refresh'));
  });

  await suite.test('6. refreshToken() handles invalid/expired/revoked token (HTTP 401)', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({ detail: 'Invalid or expired refresh token' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await refreshToken({ refresh_token: 'revoked_or_expired_token' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        assert.strictEqual(err.message, 'Invalid or expired refresh token');
        return true;
      }
    );
  });

  await suite.test('7. getCurrentUser() sends GET to /api/v1/auth/me with Bearer token header', async () => {
    const accessToken = 'valid_active_access_jwt';
    const mockUserResponse = {
      id: 42,
      email: 'alex.rivera@example.com',
      full_name: 'Alex Rivera',
      is_active: true,
      is_verified: true,
      created_at: '2026-11-11T12:00:00Z',
    };

    mockResponseGenerator = async (url, options) => {
      assert.strictEqual(options.method, 'GET');
      assert.strictEqual(options.headers['Authorization'], `Bearer ${accessToken}`);
      assert.strictEqual(options.body, undefined);
      return new Response(JSON.stringify(mockUserResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await getCurrentUser(accessToken);
    assert.deepStrictEqual(result, mockUserResponse);
    assert.ok(lastRequest.url.endsWith('/api/v1/auth/me'));
  });

  await suite.test('8. getCurrentUser() handles expired token failure (HTTP 401)', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({ detail: 'Token has expired' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await getCurrentUser('expired_token');
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        assert.strictEqual(err.message, 'Token has expired');
        return true;
      }
    );
  });

  await suite.test('9. logout() with specific refresh token revokes single session', async () => {
    const accessToken = 'active_access_token';
    const specificRefreshToken = 'device_refresh_token_to_revoke';

    mockResponseGenerator = async (url, options) => {
      assert.strictEqual(options.method, 'POST');
      assert.strictEqual(options.headers['Authorization'], `Bearer ${accessToken}`);
      assert.deepStrictEqual(JSON.parse(options.body), {
        refresh_token: specificRefreshToken,
      });
      return new Response(JSON.stringify({ message: 'Logged out successfully' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await logout(accessToken, { refresh_token: specificRefreshToken });
    assert.deepStrictEqual(result, { message: 'Logged out successfully' });
    assert.ok(lastRequest.url.endsWith('/api/v1/auth/logout'));
  });

  await suite.test('10. logout() without refresh token revokes all user sessions', async () => {
    const accessToken = 'active_access_token';

    mockResponseGenerator = async (url, options) => {
      assert.strictEqual(options.method, 'POST');
      assert.strictEqual(options.headers['Authorization'], `Bearer ${accessToken}`);
      assert.strictEqual(options.body, undefined);
      return new Response(JSON.stringify({ message: 'Logged out successfully' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await logout(accessToken);
    assert.deepStrictEqual(result, { message: 'Logged out successfully' });
    assert.ok(lastRequest.url.endsWith('/api/v1/auth/logout'));
  });

  await suite.test('11. logout() handles missing credentials failure (HTTP 401)', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({ detail: 'Authentication credentials were not provided' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await logout('');
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        return true;
      }
    );
  });
});
