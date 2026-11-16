const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

require('./mockSecureStore');

const mockPlatform = { OS: 'ios' };
const mockConstants = {
  isDevice: false,
  expoConfig: { hostUri: 'localhost:8000' },
};

const previousRequire = Module.prototype.require;
Module.prototype.require = function (modulePath) {
  if (modulePath === 'react-native') {
    return {
      ...previousRequire.call(this, modulePath),
      Platform: mockPlatform,
    };
  }
  if (modulePath === 'expo-constants') {
    return {
      __esModule: true,
      default: mockConstants,
    };
  }
  return previousRequire.apply(this, arguments);
};

delete require.cache[require.resolve('../build-tests/src/constants/api')];
delete require.cache[require.resolve('../build-tests/src/services/apiClient')];

const {
  getApiBaseUrl,
  getApiBaseUrlCandidates,
  isEphemeralTunnelUrl,
} = require('../build-tests/src/constants/api');
const { ApiClient, ApiError } = require('../build-tests/src/services/apiClient');

Module.prototype.require = previousRequire;

test('API Base URL Resolution & Failover Suite', async (suite) => {
  const originalFetch = global.fetch;
  const originalEnvUrl = process.env.EXPO_PUBLIC_API_URL;
  const originalWindow = globalThis.window;

  function restoreGlobals() {
    global.fetch = originalFetch;
    if (originalEnvUrl === undefined) {
      delete process.env.EXPO_PUBLIC_API_URL;
    } else {
      process.env.EXPO_PUBLIC_API_URL = originalEnvUrl;
    }
    mockPlatform.OS = 'ios';
    mockConstants.isDevice = false;
    mockConstants.expoConfig = { hostUri: 'localhost:8000' };
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }

  suite.beforeEach(() => {
    delete process.env.EXPO_PUBLIC_API_URL;
    mockPlatform.OS = 'ios';
    mockConstants.isDevice = false;
    mockConstants.expoConfig = { hostUri: 'localhost:8000' };
    delete globalThis.window;
  });

  suite.afterEach(() => {
    restoreGlobals();
  });

  await suite.test('1. Detects ephemeral tunnel domains accurately', () => {
    assert.strictEqual(
      isEphemeralTunnelUrl('https://dead-tunnel-name.trycloudflare.com'),
      true
    );
    assert.strictEqual(isEphemeralTunnelUrl('https://demo.ngrok-free.app'), true);
    assert.strictEqual(isEphemeralTunnelUrl('https://api.lifeos.app'), false);
    assert.strictEqual(isEphemeralTunnelUrl('http://10.94.109.1:8000'), false);
  });

  await suite.test('2. Web HTTP on LAN IP resolves directly to same-host :8000 even with stale quick tunnel env', () => {
    mockPlatform.OS = 'web';
    globalThis.window = {
      location: { protocol: 'http:', hostname: '10.94.109.1', port: '8081' },
    };
    process.env.EXPO_PUBLIC_API_URL = 'https://expired-tunnel.trycloudflare.com/';

    const candidates = getApiBaseUrlCandidates();
    assert.strictEqual(candidates[0], 'http://10.94.109.1:8000');
    assert.strictEqual(candidates[1], 'https://expired-tunnel.trycloudflare.com');
    assert.strictEqual(getApiBaseUrl(), 'http://10.94.109.1:8000');
  });

  await suite.test('3. Web HTTP on localhost without env resolves to localhost:8000', () => {
    mockPlatform.OS = 'web';
    globalThis.window = {
      location: { protocol: 'http:', hostname: 'localhost', port: '8081' },
    };

    const candidates = getApiBaseUrlCandidates();
    assert.deepStrictEqual(candidates, ['http://localhost:8000']);
    assert.strictEqual(getApiBaseUrl(), 'http://localhost:8000');
  });

  await suite.test('4. Web HTTP preserves non-ephemeral explicit backend URL first with same-host fallback', () => {
    mockPlatform.OS = 'web';
    globalThis.window = {
      location: { protocol: 'http:', hostname: '10.94.109.1', port: '8081' },
    };
    process.env.EXPO_PUBLIC_API_URL = 'https://staging.lifeos.app/';

    const candidates = getApiBaseUrlCandidates();
    assert.strictEqual(candidates[0], 'https://staging.lifeos.app');
    assert.strictEqual(candidates[1], 'http://10.94.109.1:8000');
  });

  await suite.test('5. Web HTTPS does not emit insecure http LAN IP fallback', () => {
    mockPlatform.OS = 'web';
    globalThis.window = {
      location: { protocol: 'https:', hostname: 'web.lifeos.app', port: '' },
    };
    process.env.EXPO_PUBLIC_API_URL = 'https://api.lifeos.app';

    const candidates = getApiBaseUrlCandidates();
    assert.deepStrictEqual(candidates, ['https://api.lifeos.app']);
  });

  await suite.test('6. Physical native device retains LAN Metro hostUri fallback behind quick tunnel', () => {
    mockPlatform.OS = 'android';
    mockConstants.isDevice = true;
    mockConstants.expoConfig = { hostUri: '10.94.109.1:8081' };
    process.env.EXPO_PUBLIC_API_URL = 'https://expired-tunnel.trycloudflare.com';

    const candidates = getApiBaseUrlCandidates();
    assert.deepStrictEqual(candidates, [
      'https://expired-tunnel.trycloudflare.com',
      'http://10.94.109.1:8000',
    ]);
  });

  await suite.test('7. ApiClient fails over on network error, caches working LAN base URL, and respects setBaseUrl pinning', async () => {
    mockPlatform.OS = 'android';
    mockConstants.isDevice = true;
    mockConstants.expoConfig = { hostUri: '10.94.109.1:8081' };
    process.env.EXPO_PUBLIC_API_URL = 'https://dead-tunnel.trycloudflare.com';

    const client = new ApiClient();
    const calledUrls = [];

    global.fetch = async (url) => {
      calledUrls.push(url);
      if (url.startsWith('https://dead-')) {
        throw new TypeError('Network request failed');
      }
      return new Response(
        JSON.stringify({ access_token: 'tok', refresh_token: 'ref', token_type: 'bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const loginRes = await client.post('/api/v1/auth/login', {
      email: 'user@example.com',
      password: 'Password123',
    });
    assert.strictEqual(loginRes.access_token, 'tok');
    assert.deepStrictEqual(calledUrls, [
      'https://dead-tunnel.trycloudflare.com/api/v1/auth/login',
      'http://10.94.109.1:8000/api/v1/auth/login',
    ]);

    // Subsequent call should go straight to cached reachable candidate without retrying dead tunnel
    calledUrls.length = 0;
    await client.get('/api/v1/auth/me', { token: 'tok' });
    assert.deepStrictEqual(calledUrls, ['http://10.94.109.1:8000/api/v1/auth/me']);

    // Explicit setBaseUrl disables candidate fallback
    calledUrls.length = 0;
    client.setBaseUrl('https://dead-pinned.example.com');
    await assert.rejects(
      async () => client.get('/api/v1/auth/me', { token: 'tok' }),
      (err) => err instanceof ApiError && err.isNetworkError === true
    );
    assert.deepStrictEqual(calledUrls, ['https://dead-pinned.example.com/api/v1/auth/me']);
  });

  await suite.test('8. ApiClient fails over on Cloudflare 530 tunnel error but does NOT fail over on backend 401/500 JSON', async () => {
    mockPlatform.OS = 'android';
    mockConstants.isDevice = true;
    mockConstants.expoConfig = { hostUri: '10.94.109.1:8081' };
    process.env.EXPO_PUBLIC_API_URL = 'https://stale-cf.trycloudflare.com';

    const client = new ApiClient();
    const calledUrls = [];

    global.fetch = async (url) => {
      calledUrls.push(url);
      if (url.startsWith('https://stale-cf.trycloudflare.com')) {
        return new Response('<html>error code: 1033</html>', {
          status: 530,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ detail: 'Incorrect email or password' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await assert.rejects(
      async () =>
        client.post('/api/v1/auth/login', { email: 'u@example.com', password: 'wrong' }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        assert.strictEqual(err.message, 'Incorrect email or password');
        return true;
      }
    );

    assert.deepStrictEqual(calledUrls, [
      'https://stale-cf.trycloudflare.com/api/v1/auth/login',
      'http://10.94.109.1:8000/api/v1/auth/login',
    ]);

    // Real backend 401/500 on working candidate must NOT trigger fallback back to stale-cf
    calledUrls.length = 0;
    await assert.rejects(
      async () =>
        client.post('/api/v1/auth/login', { email: 'u@example.com', password: 'wrong' }),
      (err) => err instanceof ApiError && err.status === 401
    );
    assert.deepStrictEqual(calledUrls, ['http://10.94.109.1:8000/api/v1/auth/login']);
  });

  await suite.test('9. Throws clean network ApiError when all candidates fail', async () => {
    mockPlatform.OS = 'web';
    globalThis.window = {
      location: { protocol: 'http:', hostname: '10.94.109.1', port: '8081' },
    };
    process.env.EXPO_PUBLIC_API_URL = 'https://dead-cf.trycloudflare.com';

    const client = new ApiClient();
    const calledUrls = [];

    global.fetch = async (url) => {
      calledUrls.push(url);
      throw new TypeError('Failed to fetch');
    };

    await assert.rejects(
      async () => client.post('/api/v1/auth/login', { email: 'a@b.com', password: 'x' }),
      (err) => err instanceof ApiError && err.isNetworkError === true && err.status === 0
    );
    assert.deepStrictEqual(calledUrls, [
      'http://10.94.109.1:8000/api/v1/auth/login',
      'https://dead-cf.trycloudflare.com/api/v1/auth/login',
    ]);
  });
});
