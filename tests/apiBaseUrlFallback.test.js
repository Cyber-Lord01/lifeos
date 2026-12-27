const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');
const React = require('react');
const ReactDOMServer = require('react-dom/server');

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
  getApiConfigurationError,
  getApiConfigurationStatus,
  isEphemeralTunnelUrl,
  isNativeReleaseMode,
  validateReleaseApiUrl,
} = require('../build-tests/src/constants/api');
const { ApiClient, ApiError } = require('../build-tests/src/services/apiClient');

Module.prototype.require = previousRequire;

test('API Base URL Resolution & Failover Suite', async (suite) => {
  const originalFetch = global.fetch;
  const originalEnvUrl = process.env.EXPO_PUBLIC_API_URL;
  const originalWebSameOriginEnv = process.env.EXPO_PUBLIC_WEB_SAME_ORIGIN_API;
  const originalWindow = globalThis.window;
  const hasOriginalDev = Object.prototype.hasOwnProperty.call(globalThis, '__DEV__');
  const originalDev = globalThis.__DEV__;

  function restoreGlobals() {
    global.fetch = originalFetch;
    if (originalEnvUrl === undefined) {
      delete process.env.EXPO_PUBLIC_API_URL;
    } else {
      process.env.EXPO_PUBLIC_API_URL = originalEnvUrl;
    }
    if (originalWebSameOriginEnv === undefined) {
      delete process.env.EXPO_PUBLIC_WEB_SAME_ORIGIN_API;
    } else {
      process.env.EXPO_PUBLIC_WEB_SAME_ORIGIN_API = originalWebSameOriginEnv;
    }
    if (hasOriginalDev) {
      globalThis.__DEV__ = originalDev;
    } else {
      delete globalThis.__DEV__;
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
    delete process.env.EXPO_PUBLIC_WEB_SAME_ORIGIN_API;
    delete globalThis.__DEV__;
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

  await suite.test('10. Development mode preserves Android emulator, physical-device, and custom dev URL behavior', () => {
    mockPlatform.OS = 'android';
    mockConstants.isDevice = false;
    mockConstants.expoConfig = { hostUri: '10.94.109.1:8081' };
    process.env.EXPO_PUBLIC_API_URL = 'http://10.94.109.1:8000/';

    assert.deepStrictEqual(getApiBaseUrlCandidates(), [
      'http://10.94.109.1:8000',
      'http://10.0.2.2:8000',
      'http://localhost:8000',
    ]);

    delete process.env.EXPO_PUBLIC_API_URL;
    mockConstants.expoConfig = {};
    assert.deepStrictEqual(getApiBaseUrlCandidates(), [
      'http://10.0.2.2:8000',
      'http://localhost:8000',
    ]);

    mockConstants.isDevice = true;
    mockConstants.expoConfig = { hostUri: '192.168.1.44:8081' };
    assert.deepStrictEqual(getApiBaseUrlCandidates(), ['http://192.168.1.44:8000']);
  });

  await suite.test('11. Native release builds fail closed on missing or empty EXPO_PUBLIC_API_URL without falling back', () => {
    globalThis.__DEV__ = false;

    for (const os of ['android', 'ios']) {
      mockPlatform.OS = os;
      mockConstants.isDevice = true;
      mockConstants.expoConfig = { hostUri: '10.94.109.1:8081' };

      delete process.env.EXPO_PUBLIC_API_URL;
      assert.throws(
        () => getApiBaseUrlCandidates(),
        /Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL/
      );
      assert.throws(
        () => getApiBaseUrl(),
        /Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL/
      );

      process.env.EXPO_PUBLIC_API_URL = '   ';
      assert.throws(
        () => getApiBaseUrlCandidates(),
        /Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL/
      );
    }
  });

  await suite.test('12. Native release builds reject insecure, malformed, credential-bearing, loopback, private, and link-local URLs', () => {
    globalThis.__DEV__ = false;
    mockPlatform.OS = 'android';
    mockConstants.isDevice = false;

    const invalidCases = [
      ['http://staging.lifeos.app', /require HTTPS/],
      ['not-a-valid-url', /not a valid absolute URL/],
      ['staging.lifeos.app', /not a valid absolute URL/],
      ['https://..', /valid non-empty hostname/],
      ['https://backend', /forbid single-label API hostnames/],
      ['https://intranet:8000', /forbid single-label API hostnames/],
      ['https://api.example.com/v1?x=1', /without query strings or URL fragments|must not contain query strings/],
      ['https://api.example.com/v1#frag', /must not contain query strings or URL fragments/],
      ['https://api.example.com?', /must not contain query strings or URL fragments/],
      ['https://api.example.com#', /must not contain query strings or URL fragments/],
      ['https://user:secret@api.example.com', /embedded username or password/],
      ['https://token@api.example.com', /embedded username or password/],
      ['https://localhost:8000', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://api.localhost', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://lifeos.local', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://127.0.0.1:8000', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://127.5.6.7', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://127.1', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://0', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://0177.0.0.1', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://0x7f.0.0.1', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://2130706433', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[::1]:8000', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[::127.0.0.1]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[::10.0.0.1]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[::ffff:127.0.0.1]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[0:0:0:0:0:ffff:7f00:1]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[::ffff:a5e:6d01]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[fe80::1]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[fc00::1]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://[fd12:3456::1]', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://0.0.0.0', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://10.94.109.1:8000', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://172.16.0.10', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://172.31.255.254', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://192.168.1.100:8000', /forbid localhost, loopback, private LAN, or link-local/],
      ['https://169.254.169.254', /forbid localhost, loopback, private LAN, or link-local/],
    ];

    for (const [candidate, pattern] of invalidCases) {
      process.env.EXPO_PUBLIC_API_URL = candidate;
      assert.throws(() => getApiBaseUrlCandidates(), pattern, `Expected rejection for ${candidate}`);
      assert.throws(() => validateReleaseApiUrl(candidate), pattern);
    }
  });

  await suite.test('13. Native release builds accept valid public domains, ports, path prefixes, and public IPv6 without fallback candidates', () => {
    globalThis.__DEV__ = false;
    mockPlatform.OS = 'android';
    mockConstants.isDevice = false;
    mockConstants.expoConfig = { hostUri: '10.94.109.1:8081' };

    const validUrls = [
      ['https://api.example.com/', 'https://api.example.com'],
      ['https://staging.lifeos.app/', 'https://staging.lifeos.app'],
      ['https://api.lifeos.app', 'https://api.lifeos.app'],
      ['https://api.example.com:8443/v1/', 'https://api.example.com:8443/v1'],
      ['https://172.32.10.5/api/', 'https://172.32.10.5/api'],
      ['https://[2606:4700:4700::1111]:8443/v1/', 'https://[2606:4700:4700::1111]:8443/v1'],
    ];

    for (const [input, expected] of validUrls) {
      process.env.EXPO_PUBLIC_API_URL = input;
      const candidates = getApiBaseUrlCandidates();
      assert.deepStrictEqual(candidates, [expected]);
      assert.strictEqual(getApiBaseUrl(), expected);
    }
  });

  await suite.test('14. ApiClient cached failover URL cannot bypass native release fail-closed guard', async () => {
    mockPlatform.OS = 'android';
    mockConstants.isDevice = true;
    mockConstants.expoConfig = { hostUri: '10.94.109.1:8081' };
    process.env.EXPO_PUBLIC_API_URL = 'https://dead-tunnel.trycloudflare.com';

    const client = new ApiClient();
    global.fetch = async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await client.get('/health');

    // Switch to native release mode without explicit release EXPO_PUBLIC_API_URL
    globalThis.__DEV__ = false;
    delete process.env.EXPO_PUBLIC_API_URL;
    await assert.rejects(
      async () => client.get('/health'),
      /Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL/
    );
  });

  await suite.test('15. Importing API modules with invalid release configuration does not throw at module load and reports structured status', () => {
    globalThis.__DEV__ = false;
    mockPlatform.OS = 'android';
    delete process.env.EXPO_PUBLIC_API_URL;

    const modReq = Module.prototype.require;
    Module.prototype.require = function (modulePath) {
      if (modulePath === 'react-native') {
        return { ...modReq.call(this, modulePath), Platform: mockPlatform };
      }
      if (modulePath === 'expo-constants') {
        return { __esModule: true, default: mockConstants };
      }
      return modReq.apply(this, arguments);
    };
    try {
      const apiPath = require.resolve('../build-tests/src/constants/api');
      const clientPath = require.resolve('../build-tests/src/services/apiClient');
      delete require.cache[apiPath];
      delete require.cache[clientPath];

      const freshApi = require('../build-tests/src/constants/api');
      assert.doesNotThrow(() => require('../build-tests/src/services/apiClient'));
      assert.strictEqual(freshApi.isNativeReleaseMode(), true);
      const status = freshApi.getApiConfigurationStatus();
      assert.strictEqual(status.isValid, false);
      assert.ok(status.error instanceof Error);
      assert.ok(freshApi.getApiConfigurationError() instanceof Error);
    } finally {
      Module.prototype.require = modReq;
    }

    assert.strictEqual(getApiConfigurationStatus().isValid, false);
    assert.ok(getApiConfigurationError() instanceof Error);
  });

  await suite.test('16. ApiClient blocks requests while release config is invalid, blocks unsafe setBaseUrl/absolute URLs, and allows valid HTTPS absolute requests with query params', async () => {
    globalThis.__DEV__ = false;
    mockPlatform.OS = 'android';

    let fetchCount = 0;
    global.fetch = async (url) => {
      fetchCount += 1;
      return new Response(JSON.stringify({ url }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = new ApiClient();
    delete process.env.EXPO_PUBLIC_API_URL;
    await assert.rejects(() => client.get('/health'), /Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL/);
    await assert.rejects(
      () => client.get('https://api.example.com/health'),
      /Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL/
    );
    assert.strictEqual(fetchCount, 0);

    // Unsafe programmatic setBaseUrl overrides rejected in release mode
    process.env.EXPO_PUBLIC_API_URL = 'https://staging.lifeos.app';
    for (const badOverride of [
      'http://staging.lifeos.app',
      'https://localhost:8000',
      'https://backend',
      'https://[::10.0.0.1]',
      'https://staging.lifeos.app?foo=bar',
      '   ',
    ]) {
      assert.throws(() => client.setBaseUrl(badOverride));
    }

    // Unsafe absolute endpoint URLs cannot bypass release validation even with valid base config
    for (const badEndpoint of [
      'http://api.example.com/v1/items',
      'https://10.0.0.1/v1/items',
      'https://127.0.0.1/v1/items',
      'https://backend/v1/items',
      'https://[::127.0.0.1]/v1/items',
      'https://user:pass@api.example.com/v1/items',
    ]) {
      await assert.rejects(() => client.get(badEndpoint));
    }
    assert.strictEqual(fetchCount, 0);

    // Valid absolute HTTPS endpoint with query params preserves path and query params cleanly
    const res1 = await client.get('https://api.example.com/v1/tasks?filter=active');
    assert.strictEqual(res1.url, 'https://api.example.com/v1/tasks?filter=active');
    const res2 = await client.get('https://api.example.com/v1/tasks', { params: { page: 2 } });
    assert.strictEqual(res2.url, 'https://api.example.com/v1/tasks?page=2');
    assert.strictEqual(fetchCount, 2);

    // Valid release setBaseUrl + relative request with normal query params succeeds
    client.setBaseUrl('https://prod-api.example.com/v1/');
    const res3 = await client.get('/tasks', { params: { limit: 10 } });
    assert.strictEqual(res3.url, 'https://prod-api.example.com/v1/tasks?limit=10');
    assert.strictEqual(fetchCount, 3);
  });

  await suite.test('17. RootLayout renders controlled ConfigurationErrorScreen without mounting LifeOSProvider or calling fetch when release config is invalid', () => {
    globalThis.__DEV__ = false;
    mockPlatform.OS = 'android';
    delete process.env.EXPO_PUBLIC_API_URL;

    let providerMounted = false;
    let guardMounted = false;
    let fetchCalled = false;
    let splashHidden = false;
    global.fetch = async () => {
      fetchCalled = true;
      throw new Error('fetch should not be called');
    };

    const prevReq = Module.prototype.require;
    const prevTs = require.extensions['.ts'];
    const prevTsx = require.extensions['.tsx'];
    const compileTsx = (mod, filename) => {
      const src = fs.readFileSync(filename, 'utf8');
      const compiled = ts.transpileModule(src, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
          jsx: ts.JsxEmit.React,
          esModuleInterop: true,
        },
        fileName: filename,
      });
      mod._compile(compiled.outputText, filename);
    };

    require.extensions['.ts'] = compileTsx;
    require.extensions['.tsx'] = compileTsx;
    Module.prototype.require = function (modulePath) {
      if (modulePath === 'react-native') {
        return {
          Platform: mockPlatform,
          StyleSheet: { create: (obj) => obj },
          View: ({ children, ...props }) => React.createElement('div', { 'data-testid': props.testID }, children),
          Text: ({ children }) => React.createElement('span', null, children),
          ActivityIndicator: () => React.createElement('span', null, 'loading'),
        };
      }
      if (modulePath === 'expo-constants') {
        return { __esModule: true, default: mockConstants };
      }
      if (modulePath === 'expo-router') {
        return {
          Stack: Object.assign(
            ({ children }) => React.createElement('div', null, children),
            { Screen: () => null }
          ),
          useRouter: () => ({ replace: () => {} }),
          useSegments: () => [],
        };
      }
      if (modulePath === 'expo-status-bar') {
        return { StatusBar: () => null };
      }
      if (modulePath === 'react-native-safe-area-context') {
        return { SafeAreaProvider: ({ children }) => React.createElement('div', null, children) };
      }
      if (modulePath === 'expo-splash-screen') {
        return {
          preventAutoHideAsync: async () => {},
          hideAsync: async () => {
            splashHidden = true;
          },
        };
      }
      if (modulePath === '@expo-google-fonts/dm-sans') {
        return {
          useFonts: () => [true, null],
          DMSans_400Regular: 'DMSans_400Regular',
          DMSans_500Medium: 'DMSans_500Medium',
          DMSans_600SemiBold: 'DMSans_600SemiBold',
          DMSans_700Bold: 'DMSans_700Bold',
        };
      }
      if (modulePath.endsWith('context/ThemeContext')) {
        return {
          ThemeProvider: ({ children }) => React.createElement(React.Fragment, null, children),
        };
      }
      if (modulePath.endsWith('context/LifeOSContext')) {
        return {
          LifeOSProvider: ({ children }) => {
            providerMounted = true;
            return React.createElement('div', { 'data-testid': 'lifeos-provider' }, children);
          },
          useLifeOS: () => {
            guardMounted = true;
            return {
              isAuthenticated: false,
              isLoading: false,
              isOnboardingCompleted: false,
              isGuestAuthAllowed: false,
            };
          },
        };
      }
      if (modulePath.endsWith('constants/api')) {
        return prevReq.call(this, path.resolve(__dirname, '../build-tests/src/constants/api'));
      }
      return prevReq.apply(this, arguments);
    };

    try {
      const layoutPath = require.resolve('../src/app/_layout.tsx');
      delete require.cache[layoutPath];
      const RootLayout = require('../src/app/_layout.tsx').default;

      // Invalid release configuration: must render controlled error screen and NOT mount LifeOSProvider
      const invalidMarkup = ReactDOMServer.renderToStaticMarkup(React.createElement(RootLayout));
      assert.strictEqual(invalidMarkup.includes('data-testid="api-config-error-screen"'), true);
      assert.strictEqual(invalidMarkup.includes('Unable to Connect Safely'), true);
      assert.strictEqual(invalidMarkup.includes('EXPO_PUBLIC_API_URL'), false);
      assert.strictEqual(invalidMarkup.includes('api.lifeos.app'), false);
      assert.strictEqual(providerMounted, false);
      assert.strictEqual(guardMounted, false);
      assert.strictEqual(fetchCalled, false);
      assert.strictEqual(isNativeReleaseMode(), true);

      // Valid release configuration: must render normal app provider tree
      process.env.EXPO_PUBLIC_API_URL = 'https://staging.lifeos.app';
      const validMarkup = ReactDOMServer.renderToStaticMarkup(React.createElement(RootLayout));
      assert.strictEqual(validMarkup.includes('data-testid="api-config-error-screen"'), false);
      assert.strictEqual(validMarkup.includes('data-testid="lifeos-provider"'), true);
      assert.strictEqual(providerMounted, true);
      assert.strictEqual(splashHidden, false);
    } finally {
      Module.prototype.require = prevReq;
      if (prevTs) require.extensions['.ts'] = prevTs;
      else delete require.extensions['.ts'];
      if (prevTsx) require.extensions['.tsx'] = prevTsx;
      else delete require.extensions['.tsx'];
    }
  });

  await suite.test('18. Expo runtime URL parser (whatwg-url-minimum) enforces identical release URL validation rules', () => {
    const { URL: ExpoRuntimeUrl } = require('whatwg-url-minimum');
    const prevUrl = globalThis.URL;
    globalThis.URL = ExpoRuntimeUrl;
    globalThis.__DEV__ = false;
    mockPlatform.OS = 'android';
    try {
      for (const blocked of [
        'http://staging.lifeos.app',
        'https://backend',
        'https://127.1',
        'https://0177.0.0.1',
        'https://2130706433',
        'https://[::127.0.0.1]',
        'https://[::10.0.0.1]',
        'https://[::ffff:127.0.0.1]',
        'https://api.example.com/v1?x=1',
        'https://user@api.example.com',
      ]) {
        assert.throws(() => validateReleaseApiUrl(blocked), undefined, `Expected rejection with Expo URL for ${blocked}`);
      }
      assert.strictEqual(
        validateReleaseApiUrl('https://staging.lifeos.app:8443/api/'),
        'https://staging.lifeos.app:8443/api'
      );
    } finally {
      globalThis.URL = prevUrl;
    }
  });

  await suite.test('19. Opt-in EXPO_PUBLIC_WEB_SAME_ORIGIN_API puts window.location.origin first in Web dev and is ignored in native release mode', () => {
    mockPlatform.OS = 'web';
    process.env.EXPO_PUBLIC_WEB_SAME_ORIGIN_API = 'true';
    process.env.EXPO_PUBLIC_API_URL = 'https://live-tunnel.trycloudflare.com';

    // HTTP localhost preview origin (constructed when origin property is absent)
    globalThis.window = {
      location: { protocol: 'http:', hostname: 'localhost', port: '8081' },
    };
    const httpCandidates = getApiBaseUrlCandidates();
    assert.deepStrictEqual(httpCandidates, [
      'http://localhost:8081',
      'http://localhost:8000',
      'https://live-tunnel.trycloudflare.com',
    ]);
    assert.strictEqual(getApiBaseUrl(), 'http://localhost:8081');

    // HTTPS proxied preview origin (explicit origin property)
    globalThis.window = {
      location: {
        protocol: 'https:',
        hostname: 'preview.example.com',
        port: '',
        origin: 'https://preview.example.com/',
      },
    };
    const httpsCandidates = getApiBaseUrlCandidates();
    assert.deepStrictEqual(httpsCandidates, [
      'https://preview.example.com',
      'https://live-tunnel.trycloudflare.com',
    ]);
    assert.strictEqual(getApiBaseUrl(), 'https://preview.example.com');

    // Native release mode ignores EXPO_PUBLIC_WEB_SAME_ORIGIN_API and still fails closed
    globalThis.__DEV__ = false;
    mockPlatform.OS = 'android';
    mockConstants.isDevice = true;
    delete process.env.EXPO_PUBLIC_API_URL;
    assert.throws(
      () => getApiBaseUrlCandidates(),
      /Release builds require an explicit HTTPS EXPO_PUBLIC_API_URL/
    );
    process.env.EXPO_PUBLIC_API_URL = 'https://api.lifeos.app';
    assert.deepStrictEqual(getApiBaseUrlCandidates(), ['https://api.lifeos.app']);
  });
});
