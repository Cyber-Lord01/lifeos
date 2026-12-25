const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

// Initialize native storage / router mocks before loading compiled TS modules
const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const React = require('react');
const ReactDOMClient = require('react-dom/client');

const { API_ENDPOINTS } = require('../build-tests/src/constants/api');
const {
  AI_PERMISSION_FIELDS,
  DEFAULT_AI_PERMISSIONS,
  DEFAULT_AI_PREFERENCES,
  AiChatValidationError,
  isValidIanaTimezone,
  getDeviceIanaTimezone,
  getAiPermissions,
  updateAiPermissions,
  getAiPreferences,
  updateAiPreferences,
  formatAiSettingsError,
} = require('../build-tests/src/services/assistantService');
const { apiClient, ApiError } = require('../build-tests/src/services/apiClient');
const {
  saveTokens,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');
const { LifeOSProvider, useLifeOS } = require('../build-tests/src/context/LifeOSContext');

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function collectDomText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if (!Array.isArray(node.childNodes)) return '';
  return node.childNodes.map(collectDomText).join(' ').replace(/\s+/g, ' ').trim();
}

function installDomStub() {
  const noopClass = function () {};
  function makeNode(tag) {
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      nodeName: tag.toUpperCase(),
      children: [],
      childNodes: [],
      style: {},
      ownerDocument: null,
      parentNode: null,
      HTMLIFrameElement: noopClass,
      activeElement: null,
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
        this.childNodes.push(c);
        return c;
      },
      removeChild(c) {
        const idx = this.children.indexOf(c);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          this.childNodes.splice(idx, 1);
        }
        c.parentNode = null;
        return c;
      },
      insertBefore(c, ref) {
        const idx = ref ? this.children.indexOf(ref) : -1;
        c.parentNode = this;
        if (idx >= 0) {
          this.children.splice(idx, 0, c);
          this.childNodes.splice(idx, 0, c);
        } else {
          this.children.push(c);
          this.childNodes.push(c);
        }
        return c;
      },
      addEventListener() {},
      removeEventListener() {},
      setAttribute() {},
      removeAttribute() {},
      get firstChild() {
        return this.children[0] || null;
      },
      set textContent(val) {
        this.children.length = 0;
        this.childNodes.length = 0;
        if (val !== undefined && val !== null && String(val) !== '') {
          const tn = {
            nodeType: 3,
            nodeValue: String(val),
            ownerDocument: this.ownerDocument,
          };
          this.children.push(tn);
          this.childNodes.push(tn);
        }
      },
      get textContent() {
        return collectDomText(this);
      },
    };
  }

  const doc = makeNode('#document');
  doc.nodeType = 9;
  doc.defaultView = { HTMLIFrameElement: noopClass };
  doc.createElement = (t) => {
    const node = makeNode(t);
    node.ownerDocument = doc;
    return node;
  };
  doc.createTextNode = (t) => ({
    nodeType: 3,
    nodeValue: String(t),
    ownerDocument: doc,
  });
  doc.createComment = (t) => ({
    nodeType: 8,
    nodeValue: String(t),
    ownerDocument: doc,
  });

  const prevDoc = global.document;
  const prevWin = global.window;
  const prevAct = globalThis.IS_REACT_ACT_ENVIRONMENT;

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  global.document = doc;
  global.window = doc.defaultView;

  return {
    doc,
    restore() {
      global.document = prevDoc;
      global.window = prevWin;
      globalThis.IS_REACT_ACT_ENVIRONMENT = prevAct;
    },
  };
}

async function mountProvider(doc) {
  let latestCtx = null;
  function Probe() {
    latestCtx = useLifeOS();
    return null;
  }
  const container = doc.createElement('div');
  const root = ReactDOMClient.createRoot(container);
  await React.act(async () => {
    root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
  });
  return {
    getCtx: () => latestCtx,
    unmount: async () => {
      await React.act(async () => {
        root.unmount();
      });
    },
  };
}

function createRnProfileUiHarness() {
  const pressables = [];
  const textInputs = [];

  const mockIcons = new Proxy(
    {},
    {
      get: (_, iconName) => (props) =>
        React.createElement('rn-icon', { 'data-icon': String(iconName), ...props }),
    }
  );

  const mockRn = {
    Platform: { OS: 'ios' },
    StyleSheet: {
      create: (styles) => styles,
    },
    View: (props) => React.createElement('rn-view', null, props.children || null),
    Text: (props) => React.createElement('rn-text', null, props.children || null),
    ScrollView: (props) =>
      React.createElement('rn-scrollview', null, props.children || null),
    ActivityIndicator: () => React.createElement('rn-activity', null),
    Modal: (props) =>
      props.visible ? React.createElement('rn-modal', null, props.children || null) : null,
    Pressable: (props) => {
      pressables.push(props);
      const content =
        typeof props.children === 'function'
          ? props.children({ pressed: false })
          : props.children;
      return React.createElement('rn-pressable', null, content || null);
    },
    TextInput: (props) => {
      textInputs.push(props);
      return React.createElement('rn-textinput', null);
    },
  };

  return {
    mockRn,
    mockIcons,
    reset() {
      pressables.length = 0;
      textInputs.length = 0;
    },
    findLastPressable(label) {
      for (let i = pressables.length - 1; i >= 0; i -= 1) {
        if (pressables[i].accessibilityLabel === label) {
          return pressables[i];
        }
      }
      return null;
    },
    findLastTextInput(label) {
      for (let i = textInputs.length - 1; i >= 0; i -= 1) {
        if (textInputs[i].accessibilityLabel === label) {
          return textInputs[i];
        }
      }
      return null;
    },
  };
}

function loadProfileComponents(rnHarness) {
  const prevRequire = Module.prototype.require;
  const prevTsExt = require.extensions['.ts'];
  const prevTsxExt = require.extensions['.tsx'];

  Module.prototype.require = function (modulePath) {
    if (modulePath === 'react-native') {
      return rnHarness.mockRn;
    }
    if (modulePath === 'lucide-react-native') {
      return rnHarness.mockIcons;
    }
    return prevRequire.call(this, modulePath);
  };

  const compileHook = (mod, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        allowJs: true,
      },
      fileName: filename,
    });
    mod._compile(output.outputText, filename);
  };

  require.extensions['.ts'] = compileHook;
  require.extensions['.tsx'] = compileHook;

  try {
    const sectionsPath = require.resolve(
      '../src/components/profile/ProfileSettingsSections.tsx'
    );
    const modalsPath = require.resolve(
      '../src/components/profile/ProfileActionModals.tsx'
    );
    delete require.cache[sectionsPath];
    delete require.cache[modalsPath];

    const { ProfileSettingsSections } = require(sectionsPath);
    const { ProfileActionModals } = require(modalsPath);
    return { ProfileSettingsSections, ProfileActionModals };
  } finally {
    Module.prototype.require = prevRequire;
    if (prevTsExt) require.extensions['.ts'] = prevTsExt;
    else delete require.extensions['.ts'];
    if (prevTsxExt) require.extensions['.tsx'] = prevTsxExt;
    else delete require.extensions['.tsx'];
  }
}

function makeSampleUserProfile() {
  return {
    id: 'user-101',
    name: 'Alex Rivera',
    roleTitle: 'Product Lead',
    tier: 'LifeOS Pro Member',
    email: 'alex@lifeos.dev',
    wakeTime: '7:00 AM',
    windDownTime: '10:30 PM',
    mindScoreStatus: 'Focused',
    activeDomains: ['work', 'health', 'finance', 'personal'],
    morningBriefingEnabled: true,
    morningBriefingTime: '8:00 AM',
    companionInsightFrequency: 'Calm & Balanced',
    smartBillWarnings: true,
    focusModeTriggers: false,
    hapticsEnabled: true,
    biometricLockEnabled: false,
    theme: 'system',
    connectedAccounts: [],
  };
}

test('Stage 4.3 AI Permissions, Preferences & Profile UI Suite', async (suite) => {
  const originalFetch = global.fetch;
  let requestsMade = [];
  let mockFetchHandler = null;
  let domEnv = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    requestsMade = [];
    mockFetchHandler = null;
    domEnv = installDomStub();

    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      let parsedBody;
      if (options.body !== undefined) {
        try {
          parsedBody = JSON.parse(options.body);
        } catch {
          parsedBody = String(options.body);
        }
      }
      const reqEntry = {
        url: urlStr,
        method: options.method || 'GET',
        headers: { ...(options.headers || {}) },
        body: parsedBody,
        signal: options.signal ?? null,
      };
      requestsMade.push(reqEntry);

      if (mockFetchHandler) {
        return mockFetchHandler(urlStr, options, reqEntry);
      }
      return jsonResponse({ status: 'ok' });
    };
  });

  suite.afterEach(() => {
    global.fetch = originalFetch;
    if (domEnv) {
      domEnv.restore();
      domEnv = null;
    }
  });

  await suite.test(
    '1. Endpoint constants, AI_PERMISSION_FIELDS, and fail-closed defaults match backend contract',
    () => {
      assert.strictEqual(API_ENDPOINTS.AI_PERMISSIONS, '/api/v1/ai/permissions');
      assert.strictEqual(API_ENDPOINTS.AI_PREFERENCES, '/api/v1/ai/preferences');
      assert.strictEqual(API_ENDPOINTS.AI_PROVIDERS, '/api/v1/ai/providers');

      assert.deepStrictEqual(AI_PERMISSION_FIELDS, [
        'allow_tasks_context',
        'allow_tasks_write',
        'allow_calendar_context',
        'allow_calendar_write',
        'allow_finance_context',
        'allow_private_notes',
        'allow_personal_context',
      ]);
      assert.strictEqual(
        AI_PERMISSION_FIELDS.includes('allow_general_chat'),
        false,
        'allow_general_chat is not part of backend AIPermissions schema (extra=forbid)'
      );

      assert.deepStrictEqual(DEFAULT_AI_PERMISSIONS, {
        allow_tasks_context: false,
        allow_calendar_context: false,
        allow_calendar_write: false,
        allow_finance_context: false,
        allow_private_notes: false,
        allow_personal_context: false,
        allow_tasks_write: false,
        updated_at: null,
      });

      assert.deepStrictEqual(DEFAULT_AI_PREFERENCES, {
        timezone: 'UTC',
        updated_at: null,
      });
    }
  );

  await suite.test(
    '2. Service functions validate inputs before HTTP calls, attach Bearer JWT, and handle 401 refresh',
    async () => {
      await saveTokens('stage43-access', 'stage43-refresh');

      assert.strictEqual(isValidIanaTimezone('UTC'), true);
      assert.strictEqual(isValidIanaTimezone('America/New_York'), true);
      assert.strictEqual(isValidIanaTimezone('Europe/Paris'), true);
      assert.strictEqual(isValidIanaTimezone(''), false);
      assert.strictEqual(isValidIanaTimezone('   '), false);
      assert.strictEqual(isValidIanaTimezone('Invalid/NonExistentZone'), false);
      assert.strictEqual(isValidIanaTimezone('EST+99'), false);

      const detectedDeviceTz = getDeviceIanaTimezone();
      assert.ok(
        detectedDeviceTz === null || isValidIanaTimezone(detectedDeviceTz),
        'Device timezone helper must return valid IANA timezone or null'
      );

      // Client validation rejects invalid inputs with ZERO HTTP calls
      await assert.rejects(
        () => updateAiPermissions({}),
        (err) => err instanceof AiChatValidationError
      );
      await assert.rejects(
        () => updateAiPermissions({ allow_general_chat: true }),
        (err) => err instanceof AiChatValidationError
      );
      await assert.rejects(
        () => updateAiPermissions({ allow_tasks_context: 'yes' }),
        (err) => err instanceof AiChatValidationError
      );
      await assert.rejects(
        () => updateAiPreferences('Not/A_Timezone'),
        (err) => err instanceof AiChatValidationError
      );
      assert.strictEqual(requestsMade.length, 0);

      let refreshed = false;
      mockFetchHandler = async (urlStr) => {
        if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          if (!refreshed) {
            return jsonResponse({ detail: 'Token expired' }, 401);
          }
          return jsonResponse({
            allow_tasks_context: true,
            allow_calendar_context: false,
            allow_finance_context: false,
            allow_private_notes: false,
            allow_personal_context: true,
            updated_at: '2026-11-14T15:00:00Z',
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_REFRESH)) {
          refreshed = true;
          return jsonResponse({
            access_token: 'stage43-refreshed-access',
            refresh_token: 'stage43-refreshed-refresh',
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
          return jsonResponse({
            timezone: 'America/New_York',
            updated_at: '2026-11-14T15:05:00Z',
          });
        }
        return jsonResponse({ status: 'ok' });
      };

      const perms = await updateAiPermissions({ allow_tasks_context: true });
      assert.strictEqual(perms.allow_tasks_context, true);
      assert.strictEqual(perms.allow_personal_context, true);
      assert.strictEqual(perms.allow_calendar_context, false);

      const refreshReq = requestsMade.find((r) =>
        r.url.endsWith(API_ENDPOINTS.AUTH_REFRESH)
      );
      assert.ok(refreshReq, 'Expected automatic token refresh on 401');

      const retriedPut = requestsMade.filter(
        (r) => r.method === 'PUT' && r.url.endsWith(API_ENDPOINTS.AI_PERMISSIONS)
      );
      assert.strictEqual(retriedPut.length, 2);
      assert.strictEqual(
        retriedPut[1].headers.Authorization,
        'Bearer stage43-refreshed-access'
      );
      assert.deepStrictEqual(retriedPut[1].body, { allow_tasks_context: true });

      const prefs = await updateAiPreferences('  America/New_York  ');
      assert.strictEqual(prefs.timezone, 'America/New_York');
      const prefPut = requestsMade.find(
        (r) => r.method === 'PUT' && r.url.endsWith(API_ENDPOINTS.AI_PREFERENCES)
      );
      assert.deepStrictEqual(prefPut.body, { timezone: 'America/New_York' });

      assert.match(
        formatAiSettingsError(new AiChatValidationError('Bad timezone')),
        /Bad timezone/
      );
      assert.match(
        formatAiSettingsError(
          new ApiError({ message: 'Forbidden', status: 403, statusText: 'Forbidden' })
        ),
        /permission/i
      );
      assert.match(
        formatAiSettingsError(
          new ApiError({
            message: 'Server temporarily unavailable',
            status: 500,
            statusText: 'Internal Server Error',
          })
        ),
        /Server temporarily unavailable/
      );
      assert.strictEqual(
        formatAiSettingsError(
          new ApiError({ message: '', status: 500, statusText: 'Internal Server Error' }),
          'Fallback error'
        ),
        'Fallback error'
      );
    }
  );

  await suite.test(
    '3. Unauthenticated LifeOSProvider mount makes zero AI permission/preference API calls',
    async () => {
      const mounted = await mountProvider(domEnv.doc);
      try {
        const ctx = mounted.getCtx();
        assert.strictEqual(ctx.isAuthenticated, false);
        assert.deepStrictEqual(ctx.aiPermissions, DEFAULT_AI_PERMISSIONS);
        assert.deepStrictEqual(ctx.aiPreferences, DEFAULT_AI_PREFERENCES);
        assert.strictEqual(
          requestsMade.filter(
            (r) =>
              r.url.includes(API_ENDPOINTS.AI_PERMISSIONS) ||
              r.url.includes(API_ENDPOINTS.AI_PREFERENCES)
          ).length,
          0
        );
      } finally {
        await mounted.unmount();
      }
    }
  );

  await suite.test(
    '4. LifeOSProvider single-flight deduplication, UTC preservation, update persistence, and failed PUT rollback safety',
    async () => {
      await saveTokens('auth-token-1', 'refresh-token-1');

      let serverPermissions = {
        allow_tasks_context: true,
        allow_calendar_context: false,
        allow_finance_context: false,
        allow_private_notes: false,
        allow_personal_context: true,
        updated_at: '2026-11-14T12:00:00Z',
      };
      let serverPreferences = {
        timezone: 'UTC',
        updated_at: '2026-11-14T12:00:00Z',
      };

      let resolveDeferredPerms;
      const deferredPermsPromise = new Promise((resolve) => {
        resolveDeferredPerms = resolve;
      });
      let permsGetCount = 0;
      let prefsGetCount = 0;
      let failNextPut = false;

      mockFetchHandler = async (urlStr, options, reqEntry) => {
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse({
            id: 101,
            email: 'alex@lifeos.dev',
            full_name: 'Alex Rivera',
            onboarding_completed: true,
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
          return jsonResponse({ tasks: [], deleted_client_ids: [] });
        }
        if (urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
          return jsonResponse({ events: [], deleted_client_ids: [] });
        }
        if (urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
          return jsonResponse({
            transactions: [],
            bills: [],
            subscriptions: [],
            budgets: [],
            deleted_transaction_client_ids: [],
            deleted_bill_client_ids: [],
            deleted_subscription_client_ids: [],
            deleted_budget_client_ids: [],
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          if (reqEntry.method === 'GET') {
            permsGetCount += 1;
            if (permsGetCount === 2) {
              await deferredPermsPromise;
            }
            return jsonResponse(serverPermissions);
          }
          if (reqEntry.method === 'PUT') {
            if (failNextPut) {
              return jsonResponse({ detail: 'Database write failed' }, 500);
            }
            serverPermissions = {
              ...serverPermissions,
              ...reqEntry.body,
              updated_at: '2026-11-14T15:10:00Z',
            };
            return jsonResponse(serverPermissions);
          }
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
          if (reqEntry.method === 'GET') {
            prefsGetCount += 1;
            return jsonResponse(serverPreferences);
          }
          if (reqEntry.method === 'PUT') {
            serverPreferences = {
              timezone: reqEntry.body.timezone,
              updated_at: '2026-11-14T15:11:00Z',
            };
            return jsonResponse(serverPreferences);
          }
        }
        return jsonResponse({ status: 'ok' });
      };

      const mounted = await mountProvider(domEnv.doc);
      try {
        const ctx = mounted.getCtx();
        assert.strictEqual(ctx.isAuthenticated, true);
        assert.strictEqual(ctx.aiPermissions.allow_tasks_context, true);
        assert.strictEqual(ctx.aiPermissions.allow_calendar_context, false);
        assert.strictEqual(
          ctx.aiPreferences.timezone,
          'UTC',
          'Backend UTC timezone must be preserved and never silently overwritten'
        );

        // Zero automatic PUT calls during startup
        assert.strictEqual(
          requestsMade.filter(
            (r) => r.method === 'PUT' && r.url.endsWith(API_ENDPOINTS.AI_PREFERENCES)
          ).length,
          0
        );

        // Single-flight deduplication when concurrent GET calls occur
        await React.act(async () => {
          const p1 = mounted.getCtx().loadAiPermissions();
          const p2 = mounted.getCtx().loadAiPermissions();
          resolveDeferredPerms();
          await Promise.all([p1, p2]);
        });
        assert.strictEqual(
          permsGetCount,
          2,
          '1 bootstrap GET + 1 deduplicated concurrent refresh = 2 total GET calls'
        );

        // Successful permission update
        await React.act(async () => {
          await mounted.getCtx().updateAiPermissions({ allow_calendar_context: true });
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_calendar_context, true);
        assert.strictEqual(mounted.getCtx().aiSettingsError, null);

        // Failed PUT must NOT mutate state to true and must expose aiSettingsError
        failNextPut = true;
        await React.act(async () => {
          await assert.rejects(() =>
            mounted.getCtx().updateAiPermissions({ allow_finance_context: true })
          );
        });
        failNextPut = false;
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_finance_context, false);
        assert.ok(mounted.getCtx().aiSettingsError, 'Error message should be populated');

        await React.act(async () => {
          mounted.getCtx().clearAiSettingsError();
        });
        assert.strictEqual(mounted.getCtx().aiSettingsError, null);

        // Explicit timezone update + invalid timezone rejection keeps existing saved value
        await React.act(async () => {
          await mounted.getCtx().updateAiPreferences('Europe/Paris');
        });
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'Europe/Paris');

        await React.act(async () => {
          await assert.rejects(
            () => mounted.getCtx().updateAiPreferences('Mars/Olympus'),
            (err) => err instanceof AiChatValidationError
          );
        });
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'Europe/Paris');
      } finally {
        await mounted.unmount();
      }
    }
  );

  await suite.test(
    '5. Logout, auth-expiry, stale in-flight cancellation, and multi-user isolation clear & isolate AI settings',
    async () => {
      await saveTokens('userA-access', 'userA-refresh');

      let activeUser = 'A';
      let releaseSlowGet;
      const slowGetGate = new Promise((resolve) => {
        releaseSlowGet = resolve;
      });
      let delayNextPermsGet = false;

      mockFetchHandler = async (urlStr, options, reqEntry) => {
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
          const rawBody =
            typeof reqEntry.body === 'string'
              ? reqEntry.body
              : JSON.stringify(reqEntry.body || '');
          activeUser = rawBody.includes('userb') ? 'B' : 'A';
          return jsonResponse({
            access_token: activeUser === 'B' ? 'userB-access' : 'userA-access',
            refresh_token: activeUser === 'B' ? 'userB-refresh' : 'userA-refresh',
            user:
              activeUser === 'B'
                ? {
                    id: 202,
                    email: 'userb@lifeos.dev',
                    full_name: 'User Beta',
                    onboarding_completed: true,
                  }
                : {
                    id: 101,
                    email: 'usera@lifeos.dev',
                    full_name: 'User Alpha',
                    onboarding_completed: true,
                  },
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse(
            activeUser === 'B'
              ? {
                  id: 202,
                  email: 'userb@lifeos.dev',
                  full_name: 'User Beta',
                  onboarding_completed: true,
                }
              : {
                  id: 101,
                  email: 'usera@lifeos.dev',
                  full_name: 'User Alpha',
                  onboarding_completed: true,
                }
          );
        }
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
          return jsonResponse({ detail: 'Logged out' });
        }
        if (
          urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
          urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
        ) {
          return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
        }
        if (urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
          return jsonResponse({
            transactions: [],
            bills: [],
            subscriptions: [],
            budgets: [],
            deleted_transaction_client_ids: [],
            deleted_bill_client_ids: [],
            deleted_subscription_client_ids: [],
            deleted_budget_client_ids: [],
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          if (delayNextPermsGet) {
            delayNextPermsGet = false;
            await slowGetGate;
          }
          if (activeUser === 'B') {
            return jsonResponse({
              allow_tasks_context: false,
              allow_calendar_context: false,
              allow_finance_context: false,
              allow_private_notes: false,
              allow_personal_context: false,
              updated_at: '2026-11-14T15:20:00Z',
            });
          }
          return jsonResponse({
            allow_tasks_context: true,
            allow_calendar_context: true,
            allow_finance_context: false,
            allow_private_notes: false,
            allow_personal_context: false,
            updated_at: '2026-11-14T15:15:00Z',
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
          return jsonResponse({
            timezone: activeUser === 'B' ? 'Europe/London' : 'America/Chicago',
            updated_at: '2026-11-14T15:20:00Z',
          });
        }
        return jsonResponse({ status: 'ok' });
      };

      const mounted = await mountProvider(domEnv.doc);
      try {
        // User A initial state
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, true);
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_calendar_context, true);
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'America/Chicago');

        // Start a slow in-flight load, then logout before it resolves
        delayNextPermsGet = true;
        let slowLoadPromise;
        await React.act(async () => {
          slowLoadPromise = mounted.getCtx().loadAiPermissions();
          await mounted.getCtx().logout();
        });
        assert.deepStrictEqual(mounted.getCtx().aiPermissions, DEFAULT_AI_PERMISSIONS);
        assert.deepStrictEqual(mounted.getCtx().aiPreferences, DEFAULT_AI_PREFERENCES);

        // Late resolution from stale User A request must be ignored
        await React.act(async () => {
          releaseSlowGet();
          await slowLoadPromise;
        });
        assert.deepStrictEqual(mounted.getCtx().aiPermissions, DEFAULT_AI_PERMISSIONS);

        // Login as User B -> clean User B settings with zero leakage from User A
        await React.act(async () => {
          await mounted.getCtx().login({
            email: 'userb@lifeos.dev',
            password: 'Password123!',
          });
        });
        // Flush non-blocking post-login initializeAiSettingsForUser fetches
        await React.act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 25));
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, false);
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_calendar_context, false);
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'Europe/London');

        // Auth-expired callback immediately clears AI settings to fail-closed defaults
        await React.act(async () => {
          apiClient.notifyAuthExpired();
        });
        assert.strictEqual(mounted.getCtx().isAuthenticated, false);
        assert.deepStrictEqual(mounted.getCtx().aiPermissions, DEFAULT_AI_PERMISSIONS);
        assert.deepStrictEqual(mounted.getCtx().aiPreferences, DEFAULT_AI_PREFERENCES);
      } finally {
        await mounted.unmount();
      }
    }
  );

  await suite.test(
    '6. Revoking task/calendar permissions and receiving 403 privacy_policy_blocked from /ai/chat surfaces clear error',
    async () => {
      await saveTokens('auth-token-privacy', 'refresh-token-privacy');

      let serverPermissions = {
        allow_tasks_context: true,
        allow_calendar_context: true,
        allow_finance_context: false,
        allow_private_notes: false,
        allow_personal_context: false,
        updated_at: '2026-11-14T15:00:00Z',
      };

      mockFetchHandler = async (urlStr, options, reqEntry) => {
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse({
            id: 101,
            email: 'alex@lifeos.dev',
            full_name: 'Alex Rivera',
            onboarding_completed: true,
          });
        }
        if (
          urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
          urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
        ) {
          return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
        }
        if (urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
          return jsonResponse({
            transactions: [],
            bills: [],
            subscriptions: [],
            budgets: [],
            deleted_transaction_client_ids: [],
            deleted_bill_client_ids: [],
            deleted_subscription_client_ids: [],
            deleted_budget_client_ids: [],
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          if (reqEntry.method === 'PUT') {
            serverPermissions = { ...serverPermissions, ...reqEntry.body };
          }
          return jsonResponse(serverPermissions);
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
          return jsonResponse({ timezone: 'UTC', updated_at: null });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_CHAT)) {
          return jsonResponse(
            {
              detail: {
                code: 'privacy_policy_blocked',
                message:
                  'Task and Calendar access is disabled in your AI privacy settings.',
              },
            },
            403
          );
        }
        return jsonResponse({ status: 'ok' });
      };

      const mounted = await mountProvider(domEnv.doc);
      try {
        await React.act(async () => {
          await mounted.getCtx().updateAiPermissions({
            allow_tasks_context: false,
            allow_calendar_context: false,
          });
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, false);
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_calendar_context, false);

        await React.act(async () => {
          await mounted.getCtx().sendChatMessage('What tasks and meetings do I have today?');
        });

        assert.ok(
          mounted.getCtx().assistantError &&
            /blocked|disabled|permission|privacy/i.test(mounted.getCtx().assistantError),
          '403 privacy_policy_blocked error should surface cleanly in assistantError'
        );
      } finally {
        await mounted.unmount();
      }
    }
  );

  await suite.test(
    '7. ProfileActionModals & ProfileSettingsSections render honest disclosure, switches, error handling, and timezone controls',
    async () => {
      const rnHarness = createRnProfileUiHarness();
      const { ProfileSettingsSections, ProfileActionModals } =
        loadProfileComponents(rnHarness);

      const sampleUser = makeSampleUserProfile();
      const deviceTz = getDeviceIanaTimezone();

      // 7a. ProfileSettingsSections row title & live subtitle
      const sectionContainer = domEnv.doc.createElement('div');
      const sectionRoot = ReactDOMClient.createRoot(sectionContainer);
      await React.act(async () => {
        sectionRoot.render(
          React.createElement(ProfileSettingsSections, {
            user: sampleUser,
            isAuthenticated: true,
            aiPermissions: {
              ...DEFAULT_AI_PERMISSIONS,
              allow_tasks_context: true,
              allow_calendar_context: true,
            },
            aiPreferences: {
              timezone: 'America/New_York',
              updated_at: '2026-11-14T15:00:00Z',
            },
            onOpenModal: () => {},
            onToggleSetting: () => {},
            onSelectTheme: () => {},
          })
        );
      });
      const sectionText = collectDomText(sectionContainer);
      assert.ok(sectionText.includes('AI Data & Privacy'));
      assert.ok(sectionText.includes('2 AI domains enabled'));
      assert.ok(sectionText.includes('America/New_York'));
      await React.act(async () => {
        sectionRoot.unmount();
      });

      // 7b. ProfileActionModals interactive rendering
      rnHarness.reset();
      const permCalls = [];
      const prefCalls = [];
      const feedbackCalls = [];
      let nextPermBehavior = 'succeed';

      let currentPerms = { ...DEFAULT_AI_PERMISSIONS };
      let currentPrefs = { timezone: 'UTC', updated_at: null };

      function ModalHarness() {
        const [perms, setPerms] = React.useState(currentPerms);
        const [prefs, setPrefs] = React.useState(currentPrefs);
        return React.createElement(ProfileActionModals, {
          activeModal: 'local_ai_privacy',
          onClose: () => {},
          user: sampleUser,
          tasksCount: 0,
          eventsCount: 0,
          billsCount: 0,
          transactionsCount: 0,
          onUpdateProfile: () => {},
          onToggleConnectedAccount: () => {},
          onClearCompanionHistory: () => {},
          onResetProfileAndPreferences: () => {},
          onExportLifeDataJson: () => '{}',
          onOpenCopilot: () => {},
          onFeedbackBanner: (msg) => feedbackCalls.push(msg),
          isAuthenticated: true,
          aiPermissions: perms,
          aiPreferences: prefs,
          isAiSettingsLoading: false,
          isAiPermissionsSaving: false,
          isAiPreferencesSaving: false,
          aiSettingsError: null,
          onUpdateAiPermissions: async (updates) => {
            permCalls.push(updates);
            if (nextPermBehavior === 'fail') {
              throw new ApiError({
                message: 'Server rejected permission write',
                status: 500,
                statusText: 'Internal Server Error',
              });
            }
            const next = {
              ...perms,
              ...updates,
              updated_at: '2026-11-14T15:30:00Z',
            };
            setPerms(next);
            return next;
          },
          onUpdateAiPreferences: async (tz) => {
            prefCalls.push(tz);
            const next = { timezone: tz, updated_at: '2026-11-14T15:31:00Z' };
            setPrefs(next);
            return next;
          },
          onReloadAiSettings: async () => {},
          onClearAiSettingsError: () => {},
        });
      }

      const modalContainer = domEnv.doc.createElement('div');
      const modalRoot = ReactDOMClient.createRoot(modalContainer);
      await React.act(async () => {
        modalRoot.render(React.createElement(ModalHarness));
      });

      const initialText = collectDomText(modalContainer);
      assert.ok(initialText.includes('AI Data & Privacy'));
      assert.ok(initialText.includes('LifeOS Copilot'));
      assert.strictEqual(
        /\bgroq\b/i.test(initialText),
        false,
        'Must not expose internal provider name Groq in user-facing privacy modal'
      );
      assert.strictEqual(
        /100% processed locally/i.test(initialText),
        false,
        'Must not falsely claim 100% local AI processing'
      );
      assert.ok(initialText.includes('General AI Conversation'));
      assert.ok(initialText.includes('Included'));
      assert.ok(initialText.includes('AI ACTION PERMISSIONS'));
      assert.ok(initialText.includes('Saved Timezone: UTC'));

      const expectedTitles = [
        'Task-Context Access',
        'Calendar-Context Access',
        'Finance-Context Access',
        'Personal-Context Access',
        'Private-Notes Access',
        'AI Task Proposals (Create & Complete)',
        'AI Calendar Proposals (Create, Update & Delete)',
      ];
      for (const title of expectedTitles) {
        const sw = rnHarness.findLastPressable(title);
        assert.ok(sw, `Expected switch control for "${title}"`);
        assert.strictEqual(sw.accessibilityRole, 'switch');
        assert.strictEqual(sw.accessibilityState.checked, false);
      }

      // Toggle Task-Context Access -> succeeds
      const taskSwitch = rnHarness.findLastPressable('Task-Context Access');
      await React.act(async () => {
        await taskSwitch.onPress();
      });
      assert.deepStrictEqual(permCalls[0], { allow_tasks_context: true });
      assert.strictEqual(
        rnHarness.findLastPressable('Task-Context Access').accessibilityState.checked,
        true
      );
      assert.strictEqual(
        rnHarness.findLastPressable('AI Task Proposals (Create & Complete)').accessibilityState.checked,
        false
      );
      assert.ok(
        feedbackCalls.some((m) => /Task-Context Access enabled/i.test(m)),
        'Success toggle should show feedback banner'
      );

      // Toggle AI Task Proposals (Create & Complete) -> updates allow_tasks_write independently
      const tasksWriteSwitch = rnHarness.findLastPressable('AI Task Proposals (Create & Complete)');
      await React.act(async () => {
        await tasksWriteSwitch.onPress();
      });
      assert.deepStrictEqual(permCalls[1], { allow_tasks_write: true });
      assert.strictEqual(
        rnHarness.findLastPressable('AI Task Proposals (Create & Complete)').accessibilityState.checked,
        true
      );
      assert.ok(
        feedbackCalls.some((m) => /AI Task Proposals \(Create & Complete\) enabled/i.test(m)),
        'Toggling allow_tasks_write should show feedback banner'
      );

      // Toggle Calendar-Context Access when PUT fails -> must show error, NOT show success, and stay unchecked
      const feedbackCountBeforeFail = feedbackCalls.length;
      nextPermBehavior = 'fail';
      const calendarSwitch = rnHarness.findLastPressable('Calendar-Context Access');
      await React.act(async () => {
        await calendarSwitch.onPress();
      });
      assert.deepStrictEqual(permCalls[2], { allow_calendar_context: true });
      assert.strictEqual(
        feedbackCalls.length,
        feedbackCountBeforeFail,
        'Failed PUT must never trigger a success feedback banner'
      );
      assert.strictEqual(
        rnHarness.findLastPressable('Calendar-Context Access').accessibilityState.checked,
        false
      );
      const afterFailText = collectDomText(modalContainer);
      assert.ok(
        /unavailable|server|failed|try again/i.test(afterFailText),
        'Failed PUT should render inline error banner'
      );

      // Device timezone button
      if (deviceTz) {
        const deviceBtn = rnHarness.findLastPressable(
          `Use device timezone ${deviceTz}`
        );
        assert.ok(deviceBtn, 'Explicit Use device timezone button should render');
        await React.act(async () => {
          await deviceBtn.onPress();
        });
        assert.strictEqual(prefCalls[0], deviceTz);
        assert.ok(collectDomText(modalContainer).includes(`Saved Timezone: ${deviceTz}`));
      }

      // Invalid manual timezone input -> validation error, zero PUT call
      const tzInput = rnHarness.findLastTextInput('IANA Timezone Input');
      assert.ok(tzInput);
      const prefCallsBeforeInvalid = prefCalls.length;
      await React.act(async () => {
        tzInput.onChangeText('Fake/NonExistent');
      });
      const saveTzBtn = rnHarness.findLastPressable('Save Timezone');
      await React.act(async () => {
        await saveTzBtn.onPress();
      });
      assert.strictEqual(prefCalls.length, prefCallsBeforeInvalid);
      assert.ok(
        /valid IANA timezone/i.test(collectDomText(modalContainer)),
        'Invalid manual timezone should display validation error'
      );

      // Valid manual timezone input -> calls onUpdateAiPreferences and updates display
      await React.act(async () => {
        rnHarness.findLastTextInput('IANA Timezone Input').onChangeText('Asia/Tokyo');
      });
      await React.act(async () => {
        await rnHarness.findLastPressable('Save Timezone').onPress();
      });
      assert.strictEqual(prefCalls[prefCalls.length - 1], 'Asia/Tokyo');
      assert.ok(collectDomText(modalContainer).includes('Saved Timezone: Asia/Tokyo'));

      await React.act(async () => {
        modalRoot.unmount();
      });
    }
  );

  await suite.test(
    '8. Concurrent permission and preference loading keeps isAiSettingsLoading true until both settle and prevents duplicate bootstrap/modal GETs',
    async () => {
      await saveTokens('stage43-conc-access', 'stage43-conc-refresh');

      let permsGetCount = 0;
      let prefsGetCount = 0;
      let resolvePermsStarted;
      let resolvePrefsStarted;
      let permsStarted = new Promise((r) => {
        resolvePermsStarted = r;
      });
      let prefsStarted = new Promise((r) => {
        resolvePrefsStarted = r;
      });

      let releasePerms;
      let releasePrefs;
      let deferredPerms = new Promise((r) => {
        releasePerms = r;
      });
      let deferredPrefs = new Promise((r) => {
        releasePrefs = r;
      });

      mockFetchHandler = async (urlStr, options, reqEntry) => {
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse({
            id: 101,
            email: 'alex@lifeos.dev',
            full_name: 'Alex Rivera',
            onboarding_completed: true,
          });
        }
        if (
          urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
          urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
        ) {
          return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
        }
        if (urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
          return jsonResponse({
            transactions: [],
            bills: [],
            subscriptions: [],
            budgets: [],
            deleted_transaction_client_ids: [],
            deleted_bill_client_ids: [],
            deleted_subscription_client_ids: [],
            deleted_budget_client_ids: [],
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS) && reqEntry.method === 'GET') {
          permsGetCount += 1;
          resolvePermsStarted();
          await deferredPerms;
          return jsonResponse({
            allow_tasks_context: true,
            allow_calendar_context: false,
            allow_finance_context: false,
            allow_private_notes: false,
            allow_personal_context: false,
            updated_at: '2026-11-14T16:00:00Z',
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES) && reqEntry.method === 'GET') {
          prefsGetCount += 1;
          resolvePrefsStarted();
          await deferredPrefs;
          return jsonResponse({
            timezone: 'Europe/Paris',
            updated_at: '2026-11-14T16:00:00Z',
          });
        }
        return jsonResponse({ status: 'ok' });
      };

      const mounted = await mountProvider(domEnv.doc);
      try {
        // Wait for bootstrap GETs to enter fetch (still held on deferred promises)
        await Promise.all([permsStarted, prefsStarted]);
        assert.strictEqual(mounted.getCtx().isAiSettingsLoading, true);
        assert.strictEqual(permsGetCount, 1);
        assert.strictEqual(prefsGetCount, 1);

        // Simulate overlapping modal open refresh during active bootstrap
        let overlapPermsPromise;
        let overlapPrefsPromise;
        await React.act(async () => {
          overlapPermsPromise = mounted.getCtx().loadAiPermissions();
          overlapPrefsPromise = mounted.getCtx().loadAiPreferences();
        });
        assert.strictEqual(
          permsGetCount,
          1,
          'Overlapping modal refresh must reuse in-flight bootstrap permissions GET'
        );
        assert.strictEqual(
          prefsGetCount,
          1,
          'Overlapping modal refresh must reuse in-flight bootstrap preferences GET'
        );

        // Settle permissions first while preferences stays pending -> loading stays true
        await React.act(async () => {
          releasePerms();
          await overlapPermsPromise;
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, true);
        assert.strictEqual(
          mounted.getCtx().isAiSettingsLoading,
          true,
          'isAiSettingsLoading must remain true until preferences also settles'
        );

        // Settle preferences -> loading clears
        await React.act(async () => {
          releasePrefs();
          await overlapPrefsPromise;
        });
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'Europe/Paris');
        assert.strictEqual(mounted.getCtx().isAiSettingsLoading, false);

        // Manual concurrent reload resolving in reverse order (preferences first, permissions second)
        permsStarted = new Promise((r) => {
          resolvePermsStarted = r;
        });
        prefsStarted = new Promise((r) => {
          resolvePrefsStarted = r;
        });
        deferredPerms = new Promise((r) => {
          releasePerms = r;
        });
        deferredPrefs = new Promise((r) => {
          releasePrefs = r;
        });

        let manualPerms;
        let manualPrefs;
        await React.act(async () => {
          manualPerms = mounted.getCtx().loadAiPermissions();
          manualPrefs = mounted.getCtx().loadAiPreferences();
          await Promise.all([permsStarted, prefsStarted]);
        });
        assert.strictEqual(mounted.getCtx().isAiSettingsLoading, true);

        await React.act(async () => {
          releasePrefs();
          await manualPrefs;
        });
        assert.strictEqual(
          mounted.getCtx().isAiSettingsLoading,
          true,
          'isAiSettingsLoading must remain true while permissions reload is still pending'
        );

        await React.act(async () => {
          releasePerms();
          await manualPerms;
        });
        assert.strictEqual(mounted.getCtx().isAiSettingsLoading, false);
        assert.strictEqual(permsGetCount, 2);
        assert.strictEqual(prefsGetCount, 2);
      } finally {
        await mounted.unmount();
      }
    }
  );

  await suite.test(
    '9. Manual GET requests abort on logout and user switching, and late PUT responses cannot mutate invalidated sessions',
    async () => {
      await saveTokens('userA-abort-access', 'userA-abort-refresh');

      let activeUser = 'A';
      let holdManualGets = false;
      let capturedSignals = { perms: null, prefs: null };
      let resolvePermsGetStarted = null;
      let resolvePrefsGetStarted = null;
      let permsGetStarted = null;
      let prefsGetStarted = null;
      let releasePermsGet = null;
      let releasePrefsGet = null;
      let deferredPermsGet = null;
      let deferredPrefsGet = null;

      let holdNextPut = false;
      let resolvePutStarted = null;
      let putStarted = null;
      let releasePut = null;
      let deferredPut = null;

      mockFetchHandler = async (urlStr, options, reqEntry) => {
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
          const rawBody =
            typeof reqEntry.body === 'string'
              ? reqEntry.body
              : JSON.stringify(reqEntry.body || '');
          activeUser = rawBody.includes('userb') ? 'B' : 'A';
          return jsonResponse({
            access_token: activeUser === 'B' ? 'userB-access' : 'userA-access',
            refresh_token: activeUser === 'B' ? 'userB-refresh' : 'userA-refresh',
            user:
              activeUser === 'B'
                ? {
                    id: 202,
                    email: 'userb@lifeos.dev',
                    full_name: 'User Beta',
                    onboarding_completed: true,
                  }
                : {
                    id: 101,
                    email: 'usera@lifeos.dev',
                    full_name: 'User Alpha',
                    onboarding_completed: true,
                  },
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse(
            activeUser === 'B'
              ? {
                  id: 202,
                  email: 'userb@lifeos.dev',
                  full_name: 'User Beta',
                  onboarding_completed: true,
                }
              : {
                  id: 101,
                  email: 'usera@lifeos.dev',
                  full_name: 'User Alpha',
                  onboarding_completed: true,
                }
          );
        }
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
          return jsonResponse({ detail: 'Logged out' });
        }
        if (
          urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
          urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
        ) {
          return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
        }
        if (urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
          return jsonResponse({
            transactions: [],
            bills: [],
            subscriptions: [],
            budgets: [],
            deleted_transaction_client_ids: [],
            deleted_bill_client_ids: [],
            deleted_subscription_client_ids: [],
            deleted_budget_client_ids: [],
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          if (reqEntry.method === 'PUT') {
            if (holdNextPut) {
              holdNextPut = false;
              resolvePutStarted?.();
              await deferredPut;
            }
            return jsonResponse({
              allow_tasks_context: true,
              allow_calendar_context: false,
              allow_finance_context: false,
              allow_private_notes: false,
              allow_personal_context: false,
              updated_at: '2026-11-14T16:01:00Z',
            });
          }
          if (holdManualGets) {
            capturedSignals.perms = reqEntry.signal;
            resolvePermsGetStarted?.();
            await deferredPermsGet;
          }
          return jsonResponse(
            activeUser === 'B'
              ? {
                  allow_tasks_context: false,
                  allow_calendar_context: true,
                  allow_finance_context: false,
                  allow_private_notes: false,
                  allow_personal_context: false,
                  updated_at: '2026-11-14T16:02:00Z',
                }
              : {
                  allow_tasks_context: true,
                  allow_calendar_context: false,
                  allow_finance_context: false,
                  allow_private_notes: false,
                  allow_personal_context: false,
                  updated_at: '2026-11-14T16:00:00Z',
                }
          );
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES) && reqEntry.method === 'GET') {
          if (holdManualGets) {
            capturedSignals.prefs = reqEntry.signal;
            resolvePrefsGetStarted?.();
            await deferredPrefsGet;
          }
          return jsonResponse({
            timezone: activeUser === 'B' ? 'Europe/London' : 'America/Chicago',
            updated_at: '2026-11-14T16:02:00Z',
          });
        }
        return jsonResponse({ status: 'ok' });
      };

      const mounted = await mountProvider(domEnv.doc);
      try {
        // Wait for User A initial load to complete
        await React.act(async () => {
          await new Promise((r) => setTimeout(r, 25));
        });
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'America/Chicago');

        // Part A: Abort manual GETs and neutralize late PUT on logout()
        holdManualGets = true;
        holdNextPut = true;
        permsGetStarted = new Promise((r) => {
          resolvePermsGetStarted = r;
        });
        prefsGetStarted = new Promise((r) => {
          resolvePrefsGetStarted = r;
        });
        deferredPermsGet = new Promise((r) => {
          releasePermsGet = r;
        });
        deferredPrefsGet = new Promise((r) => {
          releasePrefsGet = r;
        });
        putStarted = new Promise((r) => {
          resolvePutStarted = r;
        });
        deferredPut = new Promise((r) => {
          releasePut = r;
        });

        let pendingGetPerms;
        let pendingGetPrefs;
        let pendingPutPerms;
        await React.act(async () => {
          pendingGetPerms = mounted.getCtx().loadAiPermissions();
          pendingGetPrefs = mounted.getCtx().loadAiPreferences();
          pendingPutPerms = mounted.getCtx().updateAiPermissions({
            allow_tasks_context: true,
          });
          await Promise.all([permsGetStarted, prefsGetStarted, putStarted]);
        });
        holdManualGets = false;

        assert.ok(capturedSignals.perms && capturedSignals.prefs);
        assert.strictEqual(capturedSignals.perms.aborted, false);
        assert.strictEqual(capturedSignals.prefs.aborted, false);

        await React.act(async () => {
          await mounted.getCtx().logout();
        });

        assert.strictEqual(
          capturedSignals.perms.aborted,
          true,
          'Manual permissions GET signal must abort on logout'
        );
        assert.strictEqual(
          capturedSignals.prefs.aborted,
          true,
          'Manual preferences GET signal must abort on logout'
        );
        assert.deepStrictEqual(mounted.getCtx().aiPermissions, DEFAULT_AI_PERMISSIONS);
        assert.deepStrictEqual(mounted.getCtx().aiPreferences, DEFAULT_AI_PREFERENCES);

        // Late settlement of pre-logout GET and PUT must not corrupt logged-out state
        await React.act(async () => {
          releasePermsGet();
          releasePrefsGet();
          releasePut();
          await Promise.allSettled([pendingGetPerms, pendingGetPrefs, pendingPutPerms]);
        });
        assert.deepStrictEqual(mounted.getCtx().aiPermissions, DEFAULT_AI_PERMISSIONS);
        assert.deepStrictEqual(mounted.getCtx().aiPreferences, DEFAULT_AI_PREFERENCES);

        // Part B: Abort User A manual GETs when switching to User B via login()
        await React.act(async () => {
          await mounted.getCtx().login({
            email: 'usera@lifeos.dev',
            password: 'Password123!',
          });
          await new Promise((r) => setTimeout(r, 25));
        });
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'America/Chicago');

        capturedSignals = { perms: null, prefs: null };
        holdManualGets = true;
        permsGetStarted = new Promise((r) => {
          resolvePermsGetStarted = r;
        });
        prefsGetStarted = new Promise((r) => {
          resolvePrefsGetStarted = r;
        });
        deferredPermsGet = new Promise((r) => {
          releasePermsGet = r;
        });
        deferredPrefsGet = new Promise((r) => {
          releasePrefsGet = r;
        });

        let userAGetPerms;
        let userAGetPrefs;
        await React.act(async () => {
          userAGetPerms = mounted.getCtx().loadAiPermissions();
          userAGetPrefs = mounted.getCtx().loadAiPreferences();
          await Promise.all([permsGetStarted, prefsGetStarted]);
        });
        holdManualGets = false;

        assert.strictEqual(capturedSignals.perms.aborted, false);
        assert.strictEqual(capturedSignals.prefs.aborted, false);

        // Switching user via login triggers hydrateForUser(202) -> resetAiSettingsState()
        await React.act(async () => {
          await mounted.getCtx().login({
            email: 'userb@lifeos.dev',
            password: 'Password123!',
          });
          await new Promise((r) => setTimeout(r, 25));
        });

        assert.strictEqual(
          capturedSignals.perms.aborted,
          true,
          'In-flight permissions GET must abort on user switch'
        );
        assert.strictEqual(
          capturedSignals.prefs.aborted,
          true,
          'In-flight preferences GET must abort on user switch'
        );

        await React.act(async () => {
          releasePermsGet();
          releasePrefsGet();
          await Promise.allSettled([userAGetPerms, userAGetPrefs]);
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, false);
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_calendar_context, true);
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'Europe/London');
      } finally {
        await mounted.unmount();
      }
    }
  );

  await suite.test(
    '10. Stale GET resolving after a successful PUT does not overwrite authoritative permissions or timezone (while failed PUT preserves state)',
    async () => {
      await saveTokens('stage43-mv-access', 'stage43-mv-refresh');

      let serverPermissions = {
        allow_tasks_context: false,
        allow_calendar_context: false,
        allow_finance_context: false,
        allow_private_notes: false,
        allow_personal_context: false,
        updated_at: '2026-11-14T16:00:00Z',
      };
      let serverPreferences = {
        timezone: 'UTC',
        updated_at: '2026-11-14T16:00:00Z',
      };

      let holdNextPermsGet = false;
      let permsGetPayload = null;
      let resolvePermsStarted = null;
      let permsStarted = null;
      let releasePermsGet = null;
      let deferredPermsGet = null;

      let holdNextPrefsGet = false;
      let prefsGetPayload = null;
      let resolvePrefsStarted = null;
      let prefsStarted = null;
      let releasePrefsGet = null;
      let deferredPrefsGet = null;

      let failNextPut = false;

      mockFetchHandler = async (urlStr, options, reqEntry) => {
        if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse({
            id: 101,
            email: 'alex@lifeos.dev',
            full_name: 'Alex Rivera',
            onboarding_completed: true,
          });
        }
        if (
          urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
          urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
        ) {
          return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
        }
        if (urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
          return jsonResponse({
            transactions: [],
            bills: [],
            subscriptions: [],
            budgets: [],
            deleted_transaction_client_ids: [],
            deleted_bill_client_ids: [],
            deleted_subscription_client_ids: [],
            deleted_budget_client_ids: [],
          });
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          if (reqEntry.method === 'GET') {
            if (holdNextPermsGet) {
              holdNextPermsGet = false;
              const frozenSnapshot = { ...permsGetPayload };
              resolvePermsStarted?.();
              await deferredPermsGet;
              return jsonResponse(frozenSnapshot);
            }
            return jsonResponse(serverPermissions);
          }
          if (reqEntry.method === 'PUT') {
            if (failNextPut) {
              return jsonResponse({ detail: 'Simulated write error' }, 500);
            }
            serverPermissions = {
              ...serverPermissions,
              ...reqEntry.body,
              updated_at: '2026-11-14T16:05:00Z',
            };
            return jsonResponse(serverPermissions);
          }
        }
        if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
          if (reqEntry.method === 'GET') {
            if (holdNextPrefsGet) {
              holdNextPrefsGet = false;
              const frozenSnapshot = { ...prefsGetPayload };
              resolvePrefsStarted?.();
              await deferredPrefsGet;
              return jsonResponse(frozenSnapshot);
            }
            return jsonResponse(serverPreferences);
          }
          if (reqEntry.method === 'PUT') {
            serverPreferences = {
              timezone: reqEntry.body.timezone,
              updated_at: '2026-11-14T16:06:00Z',
            };
            return jsonResponse(serverPreferences);
          }
        }
        return jsonResponse({ status: 'ok' });
      };

      const mounted = await mountProvider(domEnv.doc);
      try {
        await React.act(async () => {
          await new Promise((r) => setTimeout(r, 25));
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, false);
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'UTC');

        // Part A: Stale permissions GET vs newer permissions PUT (while preferences GET stays unaffected)
        holdNextPermsGet = true;
        permsGetPayload = { ...serverPermissions, allow_tasks_context: false };
        permsStarted = new Promise((r) => {
          resolvePermsStarted = r;
        });
        deferredPermsGet = new Promise((r) => {
          releasePermsGet = r;
        });

        holdNextPrefsGet = true;
        prefsGetPayload = { timezone: 'Europe/Berlin', updated_at: '2026-11-14T16:03:00Z' };
        prefsStarted = new Promise((r) => {
          resolvePrefsStarted = r;
        });
        deferredPrefsGet = new Promise((r) => {
          releasePrefsGet = r;
        });

        let stalePermsGetPromise;
        let freshPrefsGetPromise;
        await React.act(async () => {
          stalePermsGetPromise = mounted.getCtx().loadAiPermissions();
          freshPrefsGetPromise = mounted.getCtx().loadAiPreferences();
          await Promise.all([permsStarted, prefsStarted]);
        });

        // Authoritative permissions PUT completes while stale permissions GET is still in flight
        await React.act(async () => {
          await mounted.getCtx().updateAiPermissions({ allow_tasks_context: true });
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, true);

        // Stale permissions GET resolves with old allow_tasks_context: false -> MUST NOT overwrite
        let stalePermsResult;
        await React.act(async () => {
          releasePermsGet();
          stalePermsResult = await stalePermsGetPromise;
        });
        assert.strictEqual(stalePermsResult, null);
        assert.strictEqual(
          mounted.getCtx().aiPermissions.allow_tasks_context,
          true,
          'Authoritative permissions PUT state must remain intact after stale GET resolves'
        );

        // Unaffected preferences GET completes cleanly because mutation versions are independent
        await React.act(async () => {
          releasePrefsGet();
          await freshPrefsGetPromise;
        });
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'Europe/Berlin');

        // Part B: Stale preferences GET vs newer preferences PUT
        holdNextPrefsGet = true;
        prefsGetPayload = { timezone: 'UTC', updated_at: '2026-11-14T16:04:00Z' };
        prefsStarted = new Promise((r) => {
          resolvePrefsStarted = r;
        });
        deferredPrefsGet = new Promise((r) => {
          releasePrefsGet = r;
        });

        let stalePrefsGetPromise;
        await React.act(async () => {
          stalePrefsGetPromise = mounted.getCtx().loadAiPreferences();
          await prefsStarted;
        });

        await React.act(async () => {
          await mounted.getCtx().updateAiPreferences('America/New_York');
        });
        assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'America/New_York');

        let stalePrefsResult;
        await React.act(async () => {
          releasePrefsGet();
          stalePrefsResult = await stalePrefsGetPromise;
        });
        assert.strictEqual(stalePrefsResult, null);
        assert.strictEqual(
          mounted.getCtx().aiPreferences.timezone,
          'America/New_York',
          'Authoritative timezone PUT state must remain intact after stale GET resolves'
        );

        // Part C: Failed PUT continues to preserve authoritative state and surface aiSettingsError
        failNextPut = true;
        await React.act(async () => {
          await assert.rejects(() =>
            mounted.getCtx().updateAiPermissions({ allow_calendar_context: true })
          );
        });
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, true);
        assert.strictEqual(mounted.getCtx().aiPermissions.allow_calendar_context, false);
        assert.ok(mounted.getCtx().aiSettingsError);
      } finally {
        await mounted.unmount();
      }
    }
  );
});
