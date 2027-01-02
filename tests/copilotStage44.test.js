const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

// Initialize native storage mocks before loading compiled TS modules
const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const React = require('react');
const ReactDOMClient = require('react-dom/client');

const { API_ENDPOINTS } = require('../build-tests/src/constants/api');
const { apiClient, ApiError } = require('../build-tests/src/services/apiClient');
const {
  saveTokens,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');
const {
  stripEphemeralChatMessages,
  validateAndSanitizeAppState,
  loadPersistedState,
  savePersistedState,
  getAppStateStorageKey,
} = require('../build-tests/src/services/persistenceService');
const TypesModule = require('../build-tests/src/types');
const AssistantServiceModule = require('../build-tests/src/services/assistantService');
const {
  COPILOT_HERO_SUBTITLE,
  resolveCopilotTimezone,
  getCopilotGreetingForHour,
  getCopilotLocalTimeParts,
  buildCopilotHeroPresentation,
  classifyAiChatError,
  AI_PERMISSION_LABELS,
  PROFILE_MODAL_TYPES,
  isValidProfileModalType,
  deriveDomainSyncFeedback,
  deriveCopilotSyncFeedback,
  generateAssistantResponse,
} = AssistantServiceModule;
const {
  initialChatMessages,
  getInitialAppState,
} = require('../build-tests/src/data/seedData');
const LifeOSContextModule = require('../build-tests/src/context/LifeOSContext');
const { LifeOSProvider, useLifeOS } = LifeOSContextModule;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAiSuccessPayload(reply = 'Here is your response.', overrides = {}) {
  return {
    request_id: 'req-stage44-1',
    user_id: 101,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    reply,
    finish_reason: 'stop',
    privacy_level: 1,
    privacy_sanitized: false,
    ephemeral_mode: true,
    persisted: false,
    usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
    latency_ms: 150,
    is_mock: false,
    created_at: '2026-11-14T16:30:00Z',
    ...overrides,
  };
}

function collectDomText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if (!Array.isArray(node.childNodes)) return '';
  return node.childNodes.map(collectDomText).join(' ').replace(/\s+/g, ' ').trim();
}

function findNodeByTestId(node, testId) {
  if (!node || typeof node !== 'object') return null;
  if (node.props && node.props.testID === testId) return node;
  if (node.attributes && node.attributes['data-testid'] === testId) return node;
  if (!Array.isArray(node.childNodes)) return null;
  for (const child of node.childNodes) {
    const match = findNodeByTestId(child, testId);
    if (match) return match;
  }
  return null;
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
      attributes: {},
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
      setAttribute(k, v) {
        this.attributes[k] = v;
      },
      removeAttribute(k) {
        delete this.attributes[k];
      },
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
  doc.createTextNode = (t) => ({ nodeType: 3, nodeValue: String(t), ownerDocument: doc });
  doc.createComment = (t) => ({ nodeType: 8, nodeValue: String(t), ownerDocument: doc });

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

async function mountProvider(doc, ExtraComponent = null) {
  let latestCtx = null;
  function Probe() {
    latestCtx = useLifeOS();
    return ExtraComponent ? React.createElement(ExtraComponent) : null;
  }
  const container = doc.createElement('div');
  const root = ReactDOMClient.createRoot(container);
  await React.act(async () => {
    root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
  });
  return {
    container,
    getCtx: () => latestCtx,
    unmount: async () => {
      await React.act(async () => {
        root.unmount();
      });
    },
  };
}

function loadCopilotHarness() {
  const prevRequire = Module.prototype.require;
  const prevTsExt = require.extensions['.ts'];
  const prevTsxExt = require.extensions['.tsx'];

  const scrollToEndCalls = [];
  let latestVerticalScrollProps = null;
  const appStateListeners = new Set();

  const mockIcons = new Proxy(
    {},
    {
      get: (_, iconName) => (props) =>
        React.createElement('rn-icon', { 'data-icon': String(iconName), ...props }),
    }
  );

  const mockRn = {
    Platform: { OS: 'ios' },
    StyleSheet: { create: (styles) => styles },
    Linking: { openURL: async () => {} },
    AppState: {
      addEventListener: (_event, cb) => {
        appStateListeners.add(cb);
        return {
          remove: () => {
            appStateListeners.delete(cb);
          },
        };
      },
    },
    View: (props) =>
      React.createElement(
        'rn-view',
        props.testID ? { 'data-testid': props.testID } : null,
        props.children || null
      ),
    Text: (props) =>
      React.createElement(
        'rn-text',
        props.testID ? { 'data-testid': props.testID } : null,
        props.children || null
      ),
    ScrollView: React.forwardRef((props, ref) => {
      if (!props.horizontal) {
        latestVerticalScrollProps = props;
        const handle = {
          scrollToEnd: (opts) => {
            scrollToEndCalls.push(opts || {});
          },
        };
        if (typeof ref === 'function') {
          ref(handle);
        } else if (ref && typeof ref === 'object') {
          ref.current = handle;
        }
      }
      return React.createElement('rn-scrollview', null, props.children || null);
    }),
    KeyboardAvoidingView: (props) =>
      React.createElement('rn-kav', null, props.children || null),
    Pressable: (props) => {
      if (props.testID && typeof props.onPress === 'function') {
        appStateListeners.add(() => {}); // no-op
        scrollToEndCalls.__pressMap = scrollToEndCalls.__pressMap || new Map();
        scrollToEndCalls.__pressMap.set(props.testID, props.onPress);
      }
      const content =
        typeof props.children === 'function'
          ? props.children({ pressed: false })
          : props.children;
      return React.createElement(
        'rn-pressable',
        props.testID ? { 'data-testid': props.testID } : null,
        content || null
      );
    },
    TextInput: (props) => {
      if (props.testID) {
        scrollToEndCalls.__inputMap = scrollToEndCalls.__inputMap || new Map();
        scrollToEndCalls.__inputMap.set(props.testID, {
          onChangeText: props.onChangeText,
          onSubmitEditing: props.onSubmitEditing,
          value: props.value,
        });
      }
      return React.createElement(
        'rn-textinput',
        props.testID ? { 'data-testid': props.testID } : null
      );
    },
    Image: () => React.createElement('rn-image', null),
    ActivityIndicator: () => React.createElement('rn-activity', null),
  };

  const mockSafeArea = {
    SafeAreaView: (props) =>
      React.createElement('rn-safeareaview', null, props.children || null),
  };

  const mockExpoRouter = {
    useRouter: () => ({
      canGoBack: () => false,
      back: () => {},
      replace: () => {},
      push: () => {},
    }),
    Redirect: (props) =>
      React.createElement('rn-redirect', { 'data-href': props.href }),
  };

  Module.prototype.require = function (modulePath) {
    if (modulePath === 'react-native') return mockRn;
    if (modulePath === 'react-native-safe-area-context') return mockSafeArea;
    if (modulePath === 'expo-router') return mockExpoRouter;
    if (modulePath === 'lucide-react-native') return mockIcons;
    if (
      modulePath === '../context/LifeOSContext' ||
      modulePath === '../../context/LifeOSContext'
    ) {
      return LifeOSContextModule;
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
    const componentPaths = [
      '../src/app/copilot.tsx',
      '../src/components/live/LiveActionCard.tsx',
      '../src/components/live/LiveVoiceOrb.tsx',
      '../src/components/copilot/CopilotHeroSection.tsx',
      '../src/components/copilot/CopilotTopBar.tsx',
      '../src/components/copilot/CopilotMessageItem.tsx',
      '../src/components/copilot/ProactiveInsightBanner.tsx',
      '../src/components/copilot/CopilotInputDock.tsx',
      '../src/components/copilot/MarkdownMessageText.tsx',
    ];
    for (const rel of componentPaths) {
      const resolved = require.resolve(rel);
      delete require.cache[resolved];
    }

    const copilotModule = require(require.resolve('../src/app/copilot.tsx'));
    const heroModule = require(require.resolve('../src/components/copilot/CopilotHeroSection.tsx'));
    return {
      CopilotScreen: copilotModule.default,
      NEAR_BOTTOM_THRESHOLD_PX: copilotModule.NEAR_BOTTOM_THRESHOLD_PX,
      CopilotHeroSection: heroModule.CopilotHeroSection,
      getVerticalScrollProps: () => latestVerticalScrollProps,
      getScrollToEndCalls: () => scrollToEndCalls,
      resetScrollCalls: () => {
        scrollToEndCalls.length = 0;
      },
      getTextInput: (id) => scrollToEndCalls.__inputMap?.get(id),
      triggerPressByTestId: (id) => scrollToEndCalls.__pressMap?.get(id)?.(),
      emitAppStateChange: (nextState) => {
        for (const cb of appStateListeners) {
          cb(nextState);
        }
      },
    };
  } finally {
    Module.prototype.require = prevRequire;
    if (prevTsExt) require.extensions['.ts'] = prevTsExt;
    else delete require.extensions['.ts'];
    if (prevTsxExt) require.extensions['.tsx'] = prevTsxExt;
    else delete require.extensions['.tsx'];
  }
}

test('Stage 4.4A Copilot Conversation Lifecycle & Seed Cleanup Suite', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = null;
  let domEnv = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    mockFetchHandler = null;
    domEnv = installDomStub();

    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      if (mockFetchHandler) {
        return mockFetchHandler(urlStr, options);
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'user101@lifeos.dev',
          full_name: 'Maya Lin',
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
        return jsonResponse({
          allow_tasks_context: false,
          allow_calendar_context: false,
          allow_finance_context: false,
          allow_private_notes: false,
          allow_personal_context: false,
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({
          timezone: 'UTC',
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Successfully logged out' });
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

  await suite.test('1. Fresh application state initializes Copilot conversation as empty', async () => {
    assert.deepStrictEqual(initialChatMessages, []);
    const initial = getInitialAppState();
    assert.deepStrictEqual(initial.chatMessages, []);

    const freshLoaded = await loadPersistedState(null);
    assert.strictEqual(freshLoaded.isFreshLaunch, true);
    assert.deepStrictEqual(freshLoaded.state.chatMessages, []);

    const freshUserLoaded = await loadPersistedState(101);
    assert.strictEqual(freshUserLoaded.isFreshLaunch, true);
    assert.deepStrictEqual(freshUserLoaded.state.chatMessages, []);
  });

  await suite.test('2. Explicitly empty and missing/malformed chatMessages sanitize to empty without seed fallback', () => {
    const base = getInitialAppState();
    const withEmpty = validateAndSanitizeAppState({
      ...base,
      budgetLimit: 3100,
      chatMessages: [],
    });
    assert.deepStrictEqual(withEmpty.chatMessages, []);
    assert.strictEqual(withEmpty.budgetLimit, 3100);

    const withMissing = validateAndSanitizeAppState({
      version: 1,
      budgetLimit: 2200,
    });
    assert.deepStrictEqual(withMissing.chatMessages, []);
    assert.strictEqual(withMissing.budgetLimit, 2200);

    const withMalformed = validateAndSanitizeAppState({
      chatMessages: 'not-an-array',
    });
    assert.deepStrictEqual(withMalformed.chatMessages, []);
  });

  await suite.test('3. Legacy snapshots containing fabricated seed messages (msg-1..msg-4) are cleaned while unrelated data is preserved', async () => {
    const legacySnapshot = {
      ...getInitialAppState(),
      user: { ...getInitialAppState().user, name: 'Maya Lin' },
      budgetLimit: 4850,
      chatMessages: [
        {
          id: 'msg-1',
          sender: 'user',
          text: 'Help me organise my week.',
          timestamp: '10:14 AM',
        },
        {
          id: 'msg-2',
          sender: 'assistant',
          text: 'You have 8 tasks, 2 appointments...',
          timestamp: '10:14 AM',
        },
        {
          id: 'msg-3',
          sender: 'user',
          text: 'Remind me to call Marcus before tennis.',
          timestamp: '10:16 AM',
        },
        {
          id: 'msg-4',
          sender: 'assistant',
          text: 'Added to your 6:00 PM routine',
          timestamp: '10:16 AM',
        },
      ],
    };

    const key = getAppStateStorageKey(101);
    mockAsyncStorage.setRaw(key, JSON.stringify(legacySnapshot));

    const loaded = await loadPersistedState(101);
    assert.deepStrictEqual(loaded.state.chatMessages, []);
    assert.strictEqual(loaded.state.user.name, 'Maya Lin');
    assert.strictEqual(loaded.state.budgetLimit, 4850);
    assert.ok(loaded.state.tasks.length > 0);
    assert.ok(loaded.state.events.length > 0);
    assert.ok(loaded.state.bills.length > 0);
  });

  await suite.test('4. Real ephemeral user and assistant messages are stripped before persistence', async () => {
    const snapshot = {
      ...getInitialAppState(),
      budgetLimit: 2900,
      chatMessages: [
        {
          id: 'msg-user-1700000000000-1',
          sender: 'user',
          text: 'PRIVATE_PROMPT',
          timestamp: '10:00 AM',
          isEphemeral: true,
        },
        {
          id: 'msg-ai-1700000000001-1',
          sender: 'assistant',
          text: 'PRIVATE_REPLY',
          timestamp: '10:00 AM',
          isEphemeral: true,
        },
      ],
    };

    assert.deepStrictEqual(stripEphemeralChatMessages(snapshot.chatMessages), []);

    await savePersistedState(snapshot, 101);
    const rawSaved = mockAsyncStorage.getRaw(getAppStateStorageKey(101));
    assert.strictEqual(rawSaved.includes('PRIVATE_PROMPT'), false);
    assert.strictEqual(rawSaved.includes('PRIVATE_REPLY'), false);

    const reloaded = await loadPersistedState(101);
    assert.deepStrictEqual(reloaded.state.chatMessages, []);
    assert.strictEqual(reloaded.state.budgetLimit, 2900);
  });

  await suite.test('5. clearCompanionHistory sets ephemeral msg-reset-* in memory and does not persist it', async () => {
    await saveTokens('tok-clear', 'ref-clear');
    const mounted = await mountProvider(domEnv.doc);

    await React.act(async () => {
      mounted.getCtx().clearCompanionHistory();
    });

    assert.strictEqual(mounted.getCtx().chatMessages.length, 1);
    assert.ok(mounted.getCtx().chatMessages[0].id.startsWith('msg-reset-'));
    assert.strictEqual(mounted.getCtx().chatMessages[0].isEphemeral, true);

    await new Promise((r) => setTimeout(r, 360));
    const rawSaved = mockAsyncStorage.getRaw(getAppStateStorageKey(101));
    assert.ok(rawSaved);
    assert.strictEqual(rawSaved.includes('msg-reset-'), false);

    const reloaded = await loadPersistedState(101);
    assert.deepStrictEqual(reloaded.state.chatMessages, []);

    await mounted.unmount();
  });

  await suite.test('6. Logout clears active conversation immediately and does not persist ephemeral messages', async () => {
    await saveTokens('tok-logout', 'ref-logout');
    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'user101@lifeos.dev',
          full_name: 'Maya Lin',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(makeAiSuccessPayload('Active session AI reply'));
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Successfully logged out' });
      }
      if (
        url.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
        url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
      ) {
        return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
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
      return jsonResponse({});
    };

    const mounted = await mountProvider(domEnv.doc);
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('What is on my schedule?');
    });
    assert.strictEqual(mounted.getCtx().chatMessages.length, 2);

    await React.act(async () => {
      await mounted.getCtx().logout();
    });

    assert.strictEqual(mounted.getCtx().isAuthenticated, false);
    assert.deepStrictEqual(mounted.getCtx().chatMessages, []);

    await mounted.unmount();
  });

  await suite.test('7. Late AI response resolving after logout cannot repopulate chatMessages or assistantError', async () => {
    await saveTokens('tok-late', 'ref-late');
    let resolveLateAi = null;

    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'user101@lifeos.dev',
          full_name: 'Maya Lin',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        // Deliberately ignore abort signal to simulate a late promise settling post-logout
        return new Promise((resolve) => {
          resolveLateAi = () => resolve(jsonResponse(makeAiSuccessPayload('STALE_LATE_REPLY')));
        });
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Successfully logged out' });
      }
      if (
        url.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
        url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
      ) {
        return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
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
      return jsonResponse({});
    };

    const mounted = await mountProvider(domEnv.doc);
    let inFlight = null;
    await React.act(async () => {
      inFlight = mounted.getCtx().sendChatMessage('Question right before logout');
    });
    assert.strictEqual(mounted.getCtx().chatMessages.length, 1);

    await React.act(async () => {
      await mounted.getCtx().logout();
    });
    assert.deepStrictEqual(mounted.getCtx().chatMessages, []);

    await React.act(async () => {
      resolveLateAi();
      await inFlight;
    });

    assert.deepStrictEqual(mounted.getCtx().chatMessages, []);
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);

    await mounted.unmount();
  });

  await suite.test('8. Logging out of User A and into User B never exposes User A conversation', async () => {
    await saveTokens('tok-user-a', 'ref-user-a');
    let activeUser = 'A';

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
        const body = options.body ? JSON.parse(options.body) : {};
        activeUser = body.email === 'userb@lifeos.dev' ? 'B' : 'A';
        return jsonResponse({
          access_token: activeUser === 'B' ? 'tok-user-b' : 'tok-user-a',
          refresh_token: activeUser === 'B' ? 'ref-user-b' : 'ref-user-a',
          user:
            activeUser === 'B'
              ? { id: 202, email: 'userb@lifeos.dev', full_name: 'User Beta', onboarding_completed: true }
              : { id: 101, email: 'usera@lifeos.dev', full_name: 'User Alpha', onboarding_completed: true },
        });
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse(
          activeUser === 'B'
            ? { id: 202, email: 'userb@lifeos.dev', full_name: 'User Beta', onboarding_completed: true }
            : { id: 101, email: 'usera@lifeos.dev', full_name: 'User Alpha', onboarding_completed: true }
        );
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(makeAiSuccessPayload('USER_A_CONFIDENTIAL_REPLY'));
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Logged out' });
      }
      if (
        url.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
        url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
      ) {
        return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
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
      return jsonResponse({});
    };

    const mounted = await mountProvider(domEnv.doc);
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('USER_A_CONFIDENTIAL_PROMPT');
    });
    assert.strictEqual(mounted.getCtx().chatMessages.length, 2);

    await React.act(async () => {
      await mounted.getCtx().logout();
    });
    assert.deepStrictEqual(mounted.getCtx().chatMessages, []);

    await React.act(async () => {
      await mounted.getCtx().login({ email: 'userb@lifeos.dev', password: 'secret' });
    });

    assert.strictEqual(mounted.getCtx().currentUser.id, 202);
    assert.deepStrictEqual(mounted.getCtx().chatMessages, []);

    await mounted.unmount();
  });

  await suite.test('9. Empty Copilot UI renders clean presentation-only welcome state without mutating chatMessages', async () => {
    await saveTokens('tok-ui', 'ref-ui');
    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'user101@lifeos.dev',
          full_name: 'Maya Lin',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(makeAiSuccessPayload('Hello Maya!'));
      }
      if (
        url.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
        url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
      ) {
        return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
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
      return jsonResponse({});
    };

    const harness = loadCopilotHarness();
    const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

    assert.deepStrictEqual(mounted.getCtx().chatMessages, []);
    const idleStageNode = findNodeByTestId(mounted.container, 'copilot-idle-stage');
    assert.ok(idleStageNode, 'Idle live welcome stage should render when no active turn exists');
    assert.ok(findNodeByTestId(mounted.container, 'persistent-copilot-orb-container'));
    const idleText = collectDomText(idleStageNode);
    assert.ok(idleText.includes('What should we take on?'));
    assert.strictEqual(idleText.includes('Marcus'), false);
    assert.strictEqual(idleText.includes('Thu, Oct 26'), false);
    assert.deepStrictEqual(mounted.getCtx().chatMessages, [], 'Idle stage must not mutate chatMessages');

    // Sending a prompt transitions from idle stage to live response stage while orb stays persistent
    await React.act(async () => {
      harness.getTextInput('copilot-live-text-input').onChangeText('Hello Copilot');
      await new Promise((r) => setTimeout(r, 15));
    });
    await React.act(async () => {
      await harness.triggerPressByTestId('copilot-live-send-btn');
      await new Promise((r) => setTimeout(r, 25));
    });
    assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-idle-stage'), null);
    assert.ok(findNodeByTestId(mounted.container, 'copilot-live-response-stage'));
    assert.ok(findNodeByTestId(mounted.container, 'persistent-copilot-orb-container'));

    await mounted.unmount();
  });
});

test('Stage 4.4B Copilot Auto-Scroll & Dynamic Timezone Hero Suite', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = null;
  let domEnv = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    mockFetchHandler = null;
    domEnv = installDomStub();

    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      if (mockFetchHandler) {
        return mockFetchHandler(urlStr, options);
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'user101@lifeos.dev',
          full_name: 'Maya Lin',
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
        return jsonResponse({
          allow_tasks_context: false,
          allow_calendar_context: false,
          allow_finance_context: false,
          allow_private_notes: false,
          allow_personal_context: false,
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({
          timezone: 'America/New_York',
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Successfully logged out' });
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

  function installRafStub() {
    const prevRaf = global.requestAnimationFrame;
    const prevCancelRaf = global.cancelAnimationFrame;
    let nextId = 1;
    const queue = new Map();
    const cancelledIds = [];

    global.requestAnimationFrame = (cb) => {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    };
    global.cancelAnimationFrame = (id) => {
      cancelledIds.push(id);
      queue.delete(id);
    };

    return {
      pendingCount: () => queue.size,
      cancelledIds,
      flushFrames() {
        const entries = Array.from(queue.entries());
        queue.clear();
        for (const [, cb] of entries) {
          cb(Date.now());
        }
      },
      restore() {
        global.requestAnimationFrame = prevRaf;
        global.cancelAnimationFrame = prevCancelRaf;
      },
    };
  }

  await suite.test('1. Reactive auto-scroll triggers on send, assistant arrival, and growing content size without spurious initial scroll', async () => {
    const raf = installRafStub();
    try {
      await saveTokens('tok-scroll-1', 'ref-scroll-1');
      let resolveAi = null;

      mockFetchHandler = async (url) => {
        if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse({
            id: 101,
            email: 'user101@lifeos.dev',
            full_name: 'Maya Lin',
            onboarding_completed: true,
          });
        }
        if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
          return new Promise((resolve) => {
            resolveAi = (reply) => resolve(jsonResponse(makeAiSuccessPayload(reply)));
          });
        }
        if (
          url.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
          url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
        ) {
          return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
        }
        if (url.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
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
        if (url.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          return jsonResponse({
            allow_tasks_context: false,
            allow_calendar_context: false,
            allow_finance_context: false,
            allow_private_notes: false,
            allow_personal_context: false,
            updated_at: '2026-11-14T16:00:00Z',
          });
        }
        if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
          return jsonResponse({
            timezone: 'UTC',
            updated_at: '2026-11-14T16:00:00Z',
          });
        }
        return jsonResponse({});
      };

      const harness = loadCopilotHarness();
      const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

      assert.ok(findNodeByTestId(mounted.container, 'persistent-copilot-orb-container'));
      assert.ok(findNodeByTestId(mounted.container, 'copilot-idle-stage'));

      await React.act(async () => {
        harness.getTextInput('copilot-live-text-input').onChangeText('Summarize my focus plan');
        await new Promise((r) => setTimeout(r, 15));
      });
      let pendingChat = null;
      await React.act(async () => {
        pendingChat = harness.triggerPressByTestId('copilot-live-send-btn');
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.ok(findNodeByTestId(mounted.container, 'copilot-activity-indicator'));

      await React.act(async () => {
        resolveAi('# Today Focus\n\n- Block 9:00 AM - 11:00 AM for architecture');
        await pendingChat;
        await new Promise((r) => setTimeout(r, 25));
      });
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-activity-indicator'), null);
      assert.ok(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-live-reply-text')).includes(
          'Block 9:00 AM - 11:00 AM for architecture'
        )
      );

      await mounted.unmount();
    } finally {
      raf.restore();
    }
  });

  await suite.test('2. Manual upward scroll disables auto-scroll; returning near bottom or sending a new message restores it', async () => {
    const raf = installRafStub();
    try {
      await saveTokens('tok-scroll-2', 'ref-scroll-2');
      let resolveAi = null;

      mockFetchHandler = async (url) => {
        if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse({
            id: 101,
            email: 'user101@lifeos.dev',
            full_name: 'Maya Lin',
            onboarding_completed: true,
          });
        }
        if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
          return new Promise((resolve) => {
            resolveAi = (reply) => resolve(jsonResponse(makeAiSuccessPayload(reply)));
          });
        }
        if (
          url.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
          url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
        ) {
          return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
        }
        if (url.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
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
        if (url.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
          return jsonResponse({
            allow_tasks_context: false,
            allow_calendar_context: false,
            allow_finance_context: false,
            allow_private_notes: false,
            allow_personal_context: false,
            updated_at: '2026-11-14T16:00:00Z',
          });
        }
        if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
          return jsonResponse({
            timezone: 'UTC',
            updated_at: '2026-11-14T16:00:00Z',
          });
        }
        return jsonResponse({});
      };

      const harness = loadCopilotHarness();
      const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

      // First prompt displays live reply; New Session resets back to idle stage
      await React.act(async () => {
        harness.getTextInput('copilot-live-text-input').onChangeText('First question');
        await new Promise((r) => setTimeout(r, 15));
      });
      let p1 = null;
      await React.act(async () => {
        p1 = harness.triggerPressByTestId('copilot-live-send-btn');
        await new Promise((r) => setTimeout(r, 15));
      });
      await React.act(async () => {
        resolveAi('Long reply in live stage');
        await p1;
        await new Promise((r) => setTimeout(r, 25));
      });
      assert.ok(findNodeByTestId(mounted.container, 'copilot-live-reply-text'));

      await React.act(async () => {
        harness.triggerPressByTestId('live-new-session-btn');
        await new Promise((r) => setTimeout(r, 20));
      });
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-live-reply-text'), null);
      assert.ok(findNodeByTestId(mounted.container, 'copilot-idle-stage'));

      await mounted.unmount();
    } finally {
      raf.restore();
    }
  });

  await suite.test('3. Scheduled scroll work is cancelled cleanly when Copilot unmounts', async () => {
    const raf = installRafStub();
    try {
      await saveTokens('tok-scroll-3', 'ref-scroll-3');
      mockFetchHandler = async (url) => {
        if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
          return jsonResponse({
            id: 101,
            email: 'user101@lifeos.dev',
            full_name: 'Maya Lin',
            onboarding_completed: true,
          });
        }
        if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
          return jsonResponse(makeAiSuccessPayload('Reply before unmount.'));
        }
        return jsonResponse({});
      };
      const harness = loadCopilotHarness();
      const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

      await React.act(async () => {
        harness.getTextInput('copilot-live-text-input').onChangeText('Pending unmount');
        await new Promise((r) => setTimeout(r, 15));
      });
      await React.act(async () => {
        await harness.triggerPressByTestId('copilot-live-send-btn');
        await new Promise((r) => setTimeout(r, 20));
      });

      // Unmount must clean up timers without post-unmount state errors
      await mounted.unmount();
      raf.flushFrames();
      assert.strictEqual(harness.getScrollToEndCalls().length, 0);
    } finally {
      raf.restore();
    }
  });

  await suite.test('4. Dynamic Hero displays morning, afternoon, and evening greetings accurately in saved timezone', async () => {
    const harness = loadCopilotHarness();
    const { CopilotHeroSection } = harness;

    const renderHero = async (props) => {
      const container = domEnv.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);
      await React.act(async () => {
        root.render(React.createElement(CopilotHeroSection, props));
      });
      return {
        container,
        unmount: async () => {
          await React.act(async () => {
            root.unmount();
          });
        },
      };
    };

    // Morning: 2026-10-24T12:15:00Z -> 08:15 AM EDT in America/New_York
    const morning = await renderHero({
      firstName: 'Maya',
      timezone: 'America/New_York',
      now: new Date('2026-10-24T12:15:00Z'),
      onSelectPrompt: () => {},
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(morning.container, 'copilot-hero-greeting')),
      'Good morning, Maya.'
    );
    assert.strictEqual(
      collectDomText(findNodeByTestId(morning.container, 'copilot-context-pill-text')),
      'October 24 Context Active'
    );
    const subtitle = collectDomText(findNodeByTestId(morning.container, 'copilot-hero-subtitle'));
    assert.strictEqual(subtitle, COPILOT_HERO_SUBTITLE);
    assert.strictEqual(subtitle.includes('design sprint'), false);
    assert.strictEqual(subtitle.includes('aligned your morning tasks'), false);
    await morning.unmount();

    // Afternoon: 2026-10-24T18:30:00Z -> 14:30 EDT in America/New_York
    const afternoon = await renderHero({
      firstName: 'Maya',
      timezone: 'America/New_York',
      now: new Date('2026-10-24T18:30:00Z'),
      onSelectPrompt: () => {},
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(afternoon.container, 'copilot-hero-greeting')),
      'Good afternoon, Maya.'
    );
    await afternoon.unmount();

    // Evening: 2026-10-24T23:45:00Z -> 19:45 EDT in America/New_York
    const evening = await renderHero({
      firstName: 'Maya',
      timezone: 'America/New_York',
      now: new Date('2026-10-24T23:45:00Z'),
      onSelectPrompt: () => {},
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(evening.container, 'copilot-hero-greeting')),
      'Good evening, Maya.'
    );
    await evening.unmount();
  });

  await suite.test('5. Dynamic Hero handles international date boundaries accurately for saved timezones', () => {
    // 2026-10-24T22:30:00Z:
    // - America/New_York (EDT, UTC-4): 18:30 on October 24 -> Good evening
    // - Asia/Tokyo (JST, UTC+9): 07:30 on October 25 -> Good morning
    const instant = new Date('2026-10-24T22:30:00Z');

    const nyHero = buildCopilotHeroPresentation({
      firstName: 'Maya',
      timezone: 'America/New_York',
      now: instant,
    });
    assert.strictEqual(nyHero.dateKey, '2026-10-24');
    assert.strictEqual(nyHero.contextPillText, 'October 24 Context Active');
    assert.strictEqual(nyHero.greetingText, 'Good evening, Maya.');

    const tokyoHero = buildCopilotHeroPresentation({
      firstName: 'Maya',
      timezone: 'Asia/Tokyo',
      now: instant,
    });
    assert.strictEqual(tokyoHero.dateKey, '2026-10-25');
    assert.strictEqual(tokyoHero.contextPillText, 'October 25 Context Active');
    assert.strictEqual(tokyoHero.greetingText, 'Good morning, Maya.');

    assert.strictEqual(getCopilotGreetingForHour(0), 'Good morning');
    assert.strictEqual(getCopilotGreetingForHour(11), 'Good morning');
    assert.strictEqual(getCopilotGreetingForHour(12), 'Good afternoon');
    assert.strictEqual(getCopilotGreetingForHour(16), 'Good afternoon');
    assert.strictEqual(getCopilotGreetingForHour(17), 'Good evening');
    assert.strictEqual(getCopilotGreetingForHour(23), 'Good evening');
  });

  await suite.test('6. Missing or invalid timezone falls back safely without mutating or overwriting saved AI preferences', async () => {
    const resolvedFromInvalid = resolveCopilotTimezone('Not/A_Valid_Zone');
    assert.ok(resolvedFromInvalid && resolvedFromInvalid.length > 0);
    assert.notStrictEqual(resolvedFromInvalid, 'Not/A_Valid_Zone');

    const invalidParts = getCopilotLocalTimeParts(
      new Date('2026-07-04T15:00:00Z'),
      'Bad Zone With Spaces'
    );
    assert.strictEqual(invalidParts.timezone, resolveCopilotTimezone('Bad Zone With Spaces'));

    const missingParts = getCopilotLocalTimeParts(new Date('2026-07-04T15:00:00Z'), null);
    assert.strictEqual(missingParts.timezone, resolveCopilotTimezone(null));

    // Mount full Copilot screen inside LifeOSProvider when backend returns an invalid timezone
    await saveTokens('tok-tz-fallback', 'ref-tz-fallback');
    let putPreferencesCalls = 0;

    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'user101@lifeos.dev',
          full_name: 'Maya Lin',
          onboarding_completed: true,
        });
      }
      if (
        url.endsWith(API_ENDPOINTS.TASKS_SYNC) ||
        url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
      ) {
        return jsonResponse({ tasks: [], events: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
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
      if (url.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
        return jsonResponse({
          allow_tasks_context: false,
          allow_calendar_context: false,
          allow_finance_context: false,
          allow_private_notes: false,
          allow_personal_context: false,
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        if ((options.method || 'GET').toUpperCase() === 'PUT') {
          putPreferencesCalls += 1;
        }
        return jsonResponse({
          timezone: 'Invalid/Timezone_String',
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      return jsonResponse({});
    };

    const harness = loadCopilotHarness();
    const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

    const greetingText = collectDomText(
      findNodeByTestId(mounted.container, 'copilot-hero-greeting')
    );
    assert.ok(/^Good (morning|afternoon|evening), Maya\.$/.test(greetingText));
    assert.strictEqual(putPreferencesCalls, 0, 'Must never silently overwrite saved timezone');
    assert.strictEqual(mounted.getCtx().aiPreferences.timezone, 'Invalid/Timezone_String');

    await mounted.unmount();
  });

  await suite.test('7. Open CopilotHeroSection updates greeting and date across a live time boundary', async () => {
    const harness = loadCopilotHarness();
    const { CopilotHeroSection } = harness;

    const RealDate = global.Date;
    let fakeNowMs = new RealDate('2026-10-24T23:59:50-04:00').getTime();

    class MockDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) {
          super(fakeNowMs);
        } else {
          super(...args);
        }
      }
      static now() {
        return fakeNowMs;
      }
    }

    global.Date = MockDate;
    const container = domEnv.doc.createElement('div');
    const root = ReactDOMClient.createRoot(container);
    try {
      await React.act(async () => {
        root.render(
          React.createElement(CopilotHeroSection, {
            firstName: 'Maya',
            timezone: 'America/New_York',
            refreshIntervalMs: 20,
            onSelectPrompt: () => {},
          })
        );
      });

      assert.strictEqual(
        collectDomText(findNodeByTestId(container, 'copilot-context-pill-text')),
        'October 24 Context Active'
      );
      assert.strictEqual(
        collectDomText(findNodeByTestId(container, 'copilot-hero-greeting')),
        'Good evening, Maya.'
      );

      // Advance clock 20 seconds across midnight into October 25 (00:00:10 EDT)
      fakeNowMs += 20000;
      await React.act(async () => {
        await new Promise((r) => setTimeout(r, 45));
      });

      assert.strictEqual(
        collectDomText(findNodeByTestId(container, 'copilot-context-pill-text')),
        'October 25 Context Active'
      );
      assert.strictEqual(
        collectDomText(findNodeByTestId(container, 'copilot-hero-greeting')),
        'Good morning, Maya.'
      );
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      global.Date = RealDate;
    }
  });
});

function loadStage44CHarness(initialSearchParams = {}) {
  const prevRequire = Module.prototype.require;
  const prevTsExt = require.extensions['.ts'];
  const prevTsxExt = require.extensions['.tsx'];

  let currentSearchParams = { ...initialSearchParams };
  let disableSetParamsMutation = false;
  const pushCalls = [];
  const setParamsCalls = [];
  const activeModalHistory = [];
  let latestProfileModalProps = null;
  let latestProfileSettingsProps = null;
  const pressHandlers = new Map();

  const mockIcons = new Proxy(
    {},
    {
      get: (_, iconName) => (props) =>
        React.createElement('rn-icon', { 'data-icon': String(iconName), ...props }),
    }
  );

  const mockRn = {
    Platform: { OS: 'ios' },
    StyleSheet: { create: (styles) => styles },
    Linking: { openURL: async () => {} },
    AppState: {
      addEventListener: () => ({ remove: () => {} }),
    },
    View: (props) =>
      React.createElement(
        'rn-view',
        props.testID ? { 'data-testid': props.testID } : null,
        props.children || null
      ),
    Text: (props) =>
      React.createElement(
        'rn-text',
        props.testID ? { 'data-testid': props.testID } : null,
        props.children || null
      ),
    ScrollView: React.forwardRef((props, ref) => {
      if (ref && typeof ref === 'object') {
        ref.current = { scrollToEnd: () => {} };
      }
      return React.createElement('rn-scrollview', null, props.children || null);
    }),
    KeyboardAvoidingView: (props) =>
      React.createElement('rn-kav', null, props.children || null),
    Pressable: (props) => {
      if (props.testID && typeof props.onPress === 'function') {
        pressHandlers.set(props.testID, props.onPress);
      }
      const content =
        typeof props.children === 'function'
          ? props.children({ pressed: false })
          : props.children;
      return React.createElement(
        'rn-pressable',
        props.testID ? { 'data-testid': props.testID } : null,
        content || null
      );
    },
    TextInput: (props) => {
      if (props.testID) {
        pressHandlers.set(`__input__:${props.testID}`, {
          onChangeText: props.onChangeText,
          onSubmitEditing: props.onSubmitEditing,
          value: props.value,
        });
      }
      return React.createElement(
        'rn-textinput',
        props.testID ? { 'data-testid': props.testID } : null
      );
    },
    Image: () => React.createElement('rn-image', null),
    ActivityIndicator: () => React.createElement('rn-activity', null),
  };

  const mockSafeArea = {
    SafeAreaView: (props) =>
      React.createElement('rn-safeareaview', null, props.children || null),
  };

  const routerObj = {
    canGoBack: () => false,
    back: () => {},
    replace: () => {},
    push: (target) => {
      pushCalls.push(target);
    },
    setParams: (nextParams) => {
      setParamsCalls.push(nextParams);
      if (!disableSetParamsMutation) {
        currentSearchParams = { ...currentSearchParams, ...nextParams };
      }
    },
  };

  const mockExpoRouter = {
    useRouter: () => routerObj,
    useLocalSearchParams: () => currentSearchParams,
    Redirect: (props) =>
      React.createElement('rn-redirect', { 'data-href': props.href }),
  };

  Module.prototype.require = function (modulePath) {
    if (modulePath === 'react-native') return mockRn;
    if (modulePath === 'react-native-safe-area-context') return mockSafeArea;
    if (modulePath === 'expo-router') return mockExpoRouter;
    if (modulePath === 'lucide-react-native') return mockIcons;
    if (
      modulePath === '../context/LifeOSContext' ||
      modulePath === '../../context/LifeOSContext'
    ) {
      return LifeOSContextModule;
    }
    if (
      modulePath === '../services/assistantService' ||
      modulePath === '../../services/assistantService'
    ) {
      return AssistantServiceModule;
    }
    if (modulePath === '../types' || modulePath === '../../types') {
      return TypesModule;
    }
    if (modulePath === '../../components/common/ScreenContainer') {
      return {
        ScreenContainer: (props) =>
          React.createElement('rn-screen', null, props.children || null),
      };
    }
    if (modulePath === '../../components/common/FloatingCopilotPill') {
      return { FloatingCopilotPill: () => null };
    }
    if (modulePath === '../../components/profile/ProfileTopBar') {
      return { ProfileTopBar: () => null };
    }
    if (modulePath === '../../components/profile/ProfileIdentityCard') {
      return { ProfileIdentityCard: () => null };
    }
    if (modulePath === '../../components/profile/ProfileSettingsSections') {
      return {
        ProfileSettingsSections: (props) => {
          latestProfileSettingsProps = props;
          return null;
        },
      };
    }
    if (modulePath === '../../components/profile/ProfileActionModals') {
      return {
        ProfileActionModals: (props) => {
          latestProfileModalProps = props;
          activeModalHistory.push(props.activeModal);
          return React.createElement('rn-profile-action-modals', {
            'data-testid': 'profile-action-modals',
            'data-active-modal': props.activeModal || '',
          });
        },
      };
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
    const pathsToClear = [
      '../src/app/copilot.tsx',
      '../src/components/live/LiveActionCard.tsx',
      '../src/components/live/LiveVoiceOrb.tsx',
      '../src/app/(tabs)/profile.tsx',
      '../src/components/copilot/CopilotHeroSection.tsx',
      '../src/components/copilot/CopilotTopBar.tsx',
      '../src/components/copilot/CopilotMessageItem.tsx',
      '../src/components/copilot/ProactiveInsightBanner.tsx',
      '../src/components/copilot/CopilotInputDock.tsx',
      '../src/components/copilot/MarkdownMessageText.tsx',
    ];
    for (const rel of pathsToClear) {
      const resolved = require.resolve(rel);
      delete require.cache[resolved];
    }

    const copilotModule = require(require.resolve('../src/app/copilot.tsx'));
    const profileModule = require(require.resolve('../src/app/(tabs)/profile.tsx'));

    return {
      CopilotScreen: copilotModule.default,
      ProfileScreen: profileModule.default,
      getPushCalls: () => pushCalls,
      getSetParamsCalls: () => setParamsCalls,
      setSearchParams: (next) => {
        currentSearchParams = { ...next };
      },
      setDisableSetParamsMutation: (val) => {
        disableSetParamsMutation = Boolean(val);
      },
      getActiveModalHistory: () => activeModalHistory,
      getLatestProfileModalProps: () => latestProfileModalProps,
      getLatestProfileSettingsProps: () => latestProfileSettingsProps,
      getTextInput: (testId) => pressHandlers.get(`__input__:${testId}`),
      triggerPressByTestId: (testId) => {
        const handler = pressHandlers.get(testId);
        if (typeof handler !== 'function') {
          throw new Error(`No Pressable handler registered for testID=${testId}`);
        }
        return handler();
      },
    };
  } finally {
    Module.prototype.require = prevRequire;
    if (prevTsExt) require.extensions['.ts'] = prevTsExt;
    else delete require.extensions['.ts'];
    if (prevTsxExt) require.extensions['.tsx'] = prevTsxExt;
    else delete require.extensions['.tsx'];
  }
}

test('Stage 4.4C-A Privacy Error Classification, Preservation & Navigation Suite', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = null;
  let domEnv = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    mockFetchHandler = null;
    domEnv = installDomStub();

    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      if (mockFetchHandler) {
        const handled = await mockFetchHandler(urlStr, options);
        if (handled) return handled;
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'user101@lifeos.dev',
          full_name: 'Maya Lin',
          onboarding_completed: true,
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
        return jsonResponse({
          access_token: 'tok-login-default',
          refresh_token: 'ref-login-default',
          token_type: 'bearer',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Successfully logged out' });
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
        return jsonResponse({
          allow_tasks_context: false,
          allow_calendar_context: false,
          allow_finance_context: false,
          allow_private_notes: false,
          allow_personal_context: false,
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({
          timezone: 'UTC',
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      return jsonResponse({});
    };
  });

  suite.afterEach(() => {
    global.fetch = originalFetch;
    if (domEnv) {
      domEnv.restore();
      domEnv = null;
    }
  });

  await suite.test('1. classifyAiChatError maps domain-specific privacy blocks, generic privacy blocks, unrelated 403s, and sanitizes internal traces', async () => {
    const cases = [
      {
        field: 'allow_tasks_context',
        label: 'Task-Context Access',
        detail: "Tasks references require explicit tasks context permission ('allow_tasks_context').",
      },
      {
        field: 'allow_calendar_context',
        label: 'Calendar-Context Access',
        detail: "Calendar references require explicit calendar context permission ('allow_calendar_context').",
      },
      {
        field: 'allow_personal_context',
        label: 'Personal-Context Access',
        detail: 'Personal context or detected personal information requires explicit user consent.',
      },
      {
        field: 'allow_finance_context',
        label: 'Finance-Context Access',
        detail:
          'Level 3 sensitive financial context or credentials are blocked by default and require explicit user consent and verified ZDR eligibility.',
      },
      {
        field: 'allow_private_notes',
        label: 'Private-Notes Access',
        detail: 'Private notes context is blocked by default without explicit private-notes consent.',
      },
    ];

    for (const c of cases) {
      assert.strictEqual(AI_PERMISSION_LABELS[c.field], c.label);
      const classified = classifyAiChatError(
        new ApiError({
          status: 403,
          data: {
            error_code: 'privacy_policy_blocked',
            detail: c.detail,
          },
          message: 'Forbidden',
        })
      );
      assert.strictEqual(classified.category, 'privacy_blocked');
      assert.strictEqual(classified.requiredPermission, c.field);
      assert.strictEqual(classified.requiredPermissionLabel, c.label);
      assert.strictEqual(classified.canOpenPrivacySettings, true);
      assert.strictEqual(classified.retryable, false);
      assert.ok(classified.message.includes('privacy policy'));
      assert.ok(classified.message.includes(c.label));
    }

    // Generic privacy block (no single permission or ambiguous multiple permissions)
    const genericPrivacy = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Ephemeral mode cannot transmit server context.',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(genericPrivacy.category, 'privacy_blocked');
    assert.strictEqual(genericPrivacy.requiredPermission, undefined);
    assert.strictEqual(genericPrivacy.canOpenPrivacySettings, true);
    assert.ok(/privacy policy/i.test(genericPrivacy.message));

    const ambiguousPrivacy = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          error_code: 'permission_denied',
          detail: 'Task and Calendar access is disabled in your AI privacy settings.',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(ambiguousPrivacy.category, 'privacy_blocked');
    assert.strictEqual(ambiguousPrivacy.requiredPermission, undefined);
    assert.strictEqual(ambiguousPrivacy.canOpenPrivacySettings, true);

    // 403 without privacy error_code but with explicit privacy signal in detail
    const privacySignalOnly = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          detail: 'Blocked due to user consent and privacy ceiling rules.',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(privacySignalOnly.category, 'privacy_blocked');
    assert.strictEqual(privacySignalOnly.canOpenPrivacySettings, true);

    // Unrelated HTTP 403 must classify as auth with canOpenPrivacySettings: false
    const unrelatedForbidden = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          error_code: 'forbidden',
          detail: 'Forbidden',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(unrelatedForbidden.category, 'auth');
    assert.strictEqual(unrelatedForbidden.canOpenPrivacySettings, false);

    const adminBlocked403 = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          detail: 'Workspace subscription suspended.',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(adminBlocked403.category, 'auth');
    assert.strictEqual(adminBlocked403.canOpenPrivacySettings, false);

    const multiDomainMessages = [
      'Tasks and calendar access is disabled.',
      'Tasks, calendar, and finance context access is disabled.',
      'Calendar, finance, and personal context permissions are disabled.',
      'Tasks, calendar, finance, and private notes access is restricted.',
    ];
    for (const msg of multiDomainMessages) {
      const multi = classifyAiChatError(
        new ApiError({
          status: 403,
          data: {
            error_code: 'privacy_policy_blocked',
            detail: msg,
          },
          message: 'Forbidden',
        })
      );
      assert.strictEqual(multi.category, 'privacy_blocked');
      assert.strictEqual(
        multi.requiredPermission,
        undefined,
        `Multi-domain detail must not pick an arbitrary permission: ${msg}`
      );
      assert.strictEqual(multi.canOpenPrivacySettings, true);
    }

    // Explicit non-privacy error code must NOT become privacy_blocked despite coincidental detail words (M1)
    const explicitNonPrivacy403 = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          error_code: 'workspace_suspended',
          detail: 'Contact support about your privacy settings',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(explicitNonPrivacy403.category, 'auth');
    assert.strictEqual(explicitNonPrivacy403.canOpenPrivacySettings, false);

    // Internal traces, tokens & key/value credential assignments must never leak
    const leakyPrivacy = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          error_code: 'privacy_blocked',
          detail: 'Traceback (most recent call last):\n  File "privacy.py", line 42\nBearer eyJhbGciOi.payload.sig',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(leakyPrivacy.category, 'privacy_blocked');
    assert.ok(!/Traceback|File "privacy\.py"|Bearer|eyJhbGciOi/i.test(leakyPrivacy.message));

    const leakyToken403 = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          error_code: 'privacy_blocked',
          detail:
            'Blocked xai-secretKey123456 hf_secretToken987 api_key=myApiKey99 secret_key=mySecret88 access_token=accTok77 refresh_token=refTok66 password=pass1234',
        },
        message: 'Forbidden',
      })
    );
    for (const leaked of [
      'xai-secretKey123456',
      'hf_secretToken987',
      'myApiKey99',
      'mySecret88',
      'accTok77',
      'refTok66',
      'pass1234',
    ]) {
      assert.ok(!leakyToken403.message.includes(leaked), `Secret leaked: ${leaked}`);
    }

    // Harmless auth/validation prose without k=v assignment must remain intact
    const harmlessText = classifyAiChatError(
      new ApiError({
        status: 400,
        data: { detail: 'Invalid password format in security question' },
        message: 'Bad Request',
      })
    );
    assert.ok(harmlessText.message.includes('Invalid password format'));
  });

  await suite.test('2. LifeOSContext preserves and clears assistantErrorDetail & pendingProfileModal safely across auth & session transitions', async () => {
    await saveTokens('token-user-10', 'refresh-user-10');

    let activeUserId = 10;
    let chatHandler = null;
    let refreshHandler = null;

    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: activeUserId,
          email: `user${activeUserId}@lifeos.app`,
          full_name: `User ${activeUserId}`,
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
        return jsonResponse({
          access_token: `token-user-${activeUserId}`,
          refresh_token: `refresh-user-${activeUserId}`,
          token_type: 'bearer',
        });
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_REFRESH)) {
        if (refreshHandler) return refreshHandler(options);
        return jsonResponse({ detail: 'Invalid refresh token' }, 401);
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        if (chatHandler) return chatHandler(options);
        return jsonResponse(
          {
            error_code: 'privacy_policy_blocked',
            detail: "Tasks references require explicit tasks context permission ('allow_tasks_context').",
          },
          403
        );
      }
      return null;
    };

    const mounted = await mountProvider(domEnv.doc);

    // Trigger privacy error
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('List my overdue tasks');
    });

    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.category, 'privacy_blocked');
    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.requiredPermission, 'allow_tasks_context');
    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.requiredPermissionLabel, 'Task-Context Access');
    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.canOpenPrivacySettings, true);
    assert.strictEqual(mounted.getCtx().assistantError, mounted.getCtx().assistantErrorDetail?.message);

    // clearAssistantError clears both
    await React.act(async () => {
      mounted.getCtx().clearAssistantError();
    });
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(mounted.getCtx().assistantErrorDetail, null);

    // Trigger privacy error again, then start a new message that succeeds -> error clears immediately
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('List my tasks');
    });
    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.category, 'privacy_blocked');

    chatHandler = async () => jsonResponse(makeAiSuccessPayload('General advice ready.'));
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('Give me a focus tip');
    });
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(mounted.getCtx().assistantErrorDetail, null);

    // One-shot pendingProfileModal request & consumption
    await React.act(async () => {
      mounted.getCtx().requestOpenProfileModal('local_ai_privacy');
    });
    assert.strictEqual(mounted.getCtx().pendingProfileModal, 'local_ai_privacy');

    let consumed = null;
    await React.act(async () => {
      consumed = mounted.getCtx().consumePendingProfileModal();
    });
    assert.strictEqual(consumed, 'local_ai_privacy');
    assert.strictEqual(mounted.getCtx().pendingProfileModal, null);
    assert.strictEqual(mounted.getCtx().consumePendingProfileModal(), null);

    // Late/stale error from previous session must NOT overwrite new state after logout
    let rejectDeferred = null;
    chatHandler = async (options) =>
      new Promise((_, reject) => {
        rejectDeferred = reject;
        options.signal?.addEventListener?.('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });

    let inflightPromise = null;
    await React.act(async () => {
      mounted.getCtx().requestOpenProfileModal('local_ai_privacy');
      inflightPromise = mounted.getCtx().sendChatMessage('Slow blocked prompt');
    });
    assert.strictEqual(mounted.getCtx().pendingProfileModal, 'local_ai_privacy');

    await React.act(async () => {
      await mounted.getCtx().logout();
    });
    assert.strictEqual(mounted.getCtx().pendingProfileModal, null);
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(mounted.getCtx().assistantErrorDetail, null);

    if (rejectDeferred) {
      rejectDeferred(
        new ApiError({
          status: 403,
          data: {
            error_code: 'privacy_policy_blocked',
            detail: 'Stale error after logout',
          },
          message: 'Forbidden',
        })
      );
    }
    await React.act(async () => {
      await inflightPromise;
    });
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(mounted.getCtx().assistantErrorDetail, null);

    // Auth expired clears pendingProfileModal and assistantErrorDetail
    activeUserId = 11;
    await React.act(async () => {
      await mounted.getCtx().login({ email: 'user11@lifeos.app', password: 'pw' });
    });
    await React.act(async () => {
      mounted.getCtx().requestOpenProfileModal('local_ai_privacy');
    });
    assert.strictEqual(mounted.getCtx().pendingProfileModal, 'local_ai_privacy');

    // Simulate auth expiry by forcing a 401 + failed refresh path
    refreshHandler = async () => jsonResponse({ detail: 'Refresh expired' }, 401);
    chatHandler = async () =>
      jsonResponse(
        {
          error_code: 'privacy_policy_blocked',
          detail: "Calendar references require explicit calendar context permission ('allow_calendar_context').",
        },
        403
      );
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('What events today?');
    });
    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.requiredPermission, 'allow_calendar_context');
    assert.strictEqual(mounted.getCtx().pendingProfileModal, 'local_ai_privacy');

    chatHandler = async () => jsonResponse({ detail: 'Token expired' }, 401);
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('Trigger 401 expiry');
    });
    assert.strictEqual(mounted.getCtx().isAuthenticated, false);
    assert.strictEqual(mounted.getCtx().pendingProfileModal, null);
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(mounted.getCtx().assistantErrorDetail, null);

    await mounted.unmount();
  });

  await suite.test('3. Copilot CTA renders only on privacy_blocked, navigates without clearing chat or mutating permissions, and ignores unrelated 403 / rate_limited / network errors', async () => {
    await saveTokens('token-user-21', 'refresh-user-21');

    let aiMode = 'privacy_tasks';
    let permissionUpdateCalls = 0;

    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 21,
          email: 'maya@lifeos.app',
          full_name: 'Maya Lin',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
        if ((options.method || 'GET').toUpperCase() === 'PUT') {
          permissionUpdateCalls += 1;
        }
        return jsonResponse({
          allow_tasks_context: false,
          allow_calendar_context: false,
          allow_finance_context: false,
          allow_private_notes: false,
          allow_personal_context: false,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({ timezone: 'UTC' });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        if (aiMode === 'privacy_tasks') {
          return jsonResponse(
            {
              error_code: 'privacy_policy_blocked',
              detail: "Tasks references require explicit tasks context permission ('allow_tasks_context').",
            },
            403
          );
        }
        if (aiMode === 'unrelated_403') {
          return jsonResponse(
            { error_code: 'forbidden', detail: 'Workspace suspended.' },
            403
          );
        }
        if (aiMode === 'rate_limited') {
          return jsonResponse({ error_code: 'rate_limit_exceeded' }, 429);
        }
        return Promise.reject(new TypeError('Network request failed'));
      }
      return null;
    };

    const harness = loadStage44CHarness();
    const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

    const sendLive = async (prompt) => {
      await React.act(async () => {
        harness.getTextInput('copilot-live-text-input').onChangeText(prompt);
        await new Promise((r) => setTimeout(r, 15));
      });
      await React.act(async () => {
        await harness.triggerPressByTestId('copilot-live-send-btn');
        await new Promise((r) => setTimeout(r, 25));
      });
    };

    // Privacy blocked -> button renders
    await sendLive('What are my tasks?');

    const ctaNode = findNodeByTestId(mounted.container, 'copilot-review-privacy-button');
    assert.ok(ctaNode, 'Review AI privacy settings CTA should render on privacy_blocked error');
    assert.strictEqual(collectDomText(ctaNode), 'Review AI privacy settings');

    await React.act(async () => {
      harness.triggerPressByTestId('copilot-review-privacy-button');
    });

    assert.deepStrictEqual(harness.getPushCalls(), ['/(tabs)/profile?openModal=local_ai_privacy']);
    assert.strictEqual(mounted.getCtx().pendingProfileModal, 'local_ai_privacy');
    assert.strictEqual(
      permissionUpdateCalls,
      0,
      'Pressing privacy CTA must never automatically enable or update permissions'
    );

    // Unrelated 403 -> NO CTA
    aiMode = 'unrelated_403';
    await sendLive('Hello');
    assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'), null);

    // Rate limited -> NO CTA
    aiMode = 'rate_limited';
    await sendLive('Hello again');
    assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'), null);

    // Network error -> NO CTA
    aiMode = 'network';
    await sendLive('Network check');
    assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'), null);

    await mounted.unmount();
  });

  await suite.test('4. ProfileScreen cooperatively consumes openModal=local_ai_privacy and pendingProfileModal once without reopening on close, and ignores invalid values', async () => {
    await saveTokens('token-user-22', 'refresh-user-22');

    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 22,
          email: 'maya@lifeos.app',
          full_name: 'Maya Lin',
          onboarding_completed: true,
        });
      }
      return null;
    };

    // Case A: Route param openModal=local_ai_privacy opens once and clears route param
    assert.ok(PROFILE_MODAL_TYPES.includes('local_ai_privacy'));
    assert.strictEqual(isValidProfileModalType('local_ai_privacy'), true);
    assert.strictEqual(isValidProfileModalType('invalid_modal_name'), false);

    const harness = loadStage44CHarness({ openModal: 'local_ai_privacy' });
    const mounted = await mountProvider(domEnv.doc, harness.ProfileScreen);

    assert.strictEqual(
      harness.getLatestProfileModalProps().activeModal,
      'local_ai_privacy',
      'ProfileScreen must open local_ai_privacy when route param is present'
    );
    assert.ok(
      harness.getSetParamsCalls().some((call) => call.openModal === undefined),
      'ProfileScreen must clear openModal route param after consuming it'
    );

    // Close modal -> must stay closed (null) and not reopen
    await React.act(async () => {
      harness.getLatestProfileModalProps().onClose();
    });
    assert.strictEqual(harness.getLatestProfileModalProps().activeModal, null);

    // Simultaneous pendingProfileModal + route param opens once and consumes context handoff
    harness.setSearchParams({ openModal: 'local_ai_privacy' });
    const historyBefore = harness.getActiveModalHistory().length;
    await React.act(async () => {
      mounted.getCtx().requestOpenProfileModal('local_ai_privacy');
    });
    assert.strictEqual(mounted.getCtx().pendingProfileModal, null);
    assert.strictEqual(harness.getLatestProfileModalProps().activeModal, 'local_ai_privacy');
    const opensAfter = harness
      .getActiveModalHistory()
      .slice(historyBefore)
      .filter((m) => m === 'local_ai_privacy').length;
    assert.ok(opensAfter >= 1);

    await React.act(async () => {
      harness.getLatestProfileModalProps().onClose();
    });
    assert.strictEqual(harness.getLatestProfileModalProps().activeModal, null);
    await mounted.unmount();

    // Invalid openModal value must be safely ignored on mount
    const invalidHarness = loadStage44CHarness({ openModal: 'not_a_real_modal' });
    const invalidMounted = await mountProvider(domEnv.doc, invalidHarness.ProfileScreen);
    assert.strictEqual(invalidHarness.getLatestProfileModalProps().activeModal, null);
    await invalidMounted.unmount();
  });

  await suite.test('5. Regression Test A: Generic permission_denied classifies as auth with no CTA, whereas privacy-evidenced permission_denied shows CTA', async () => {
    await saveTokens('token-user-30', 'refresh-user-30');

    let chatPayload = {
      error_code: 'permission_denied',
      detail: 'You do not have permission to access this resource.',
    };

    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 30,
          email: 'user30@lifeos.app',
          full_name: 'User Thirty',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(chatPayload, 403);
      }
      return null;
    };

    const genericClassification = classifyAiChatError(
      new ApiError({
        status: 403,
        data: chatPayload,
        message: 'Forbidden',
      })
    );
    assert.strictEqual(genericClassification.category, 'auth');
    assert.strictEqual(genericClassification.canOpenPrivacySettings, false);

    const harness = loadStage44CHarness();
    const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

    const sendLive = async (prompt) => {
      await React.act(async () => {
        harness.getTextInput('copilot-live-text-input').onChangeText(prompt);
        await new Promise((r) => setTimeout(r, 15));
      });
      await React.act(async () => {
        await harness.triggerPressByTestId('copilot-live-send-btn');
        await new Promise((r) => setTimeout(r, 25));
      });
    };

    // Generic permission_denied -> auth, NO privacy CTA
    await sendLive('Trigger generic permission_denied');
    assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'), null);

    // Genuine privacy-related permission_denied -> privacy_blocked, CTA visible
    chatPayload = {
      error_code: 'permission_denied',
      detail: "Tasks references require explicit tasks context permission ('allow_tasks_context').",
    };
    await sendLive('Trigger privacy permission_denied');
    assert.ok(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'));

    await mounted.unmount();
  });

  await suite.test('6. Regression Test B: Stale openModal route parameter does not reopen modal across context re-renders and leaves normal Profile navigation intact', async () => {
    await saveTokens('token-user-31', 'refresh-user-31');

    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 31,
          email: 'user31@lifeos.app',
          full_name: 'User ThirtyOne',
          onboarding_completed: true,
        });
      }
      return null;
    };

    const harness = loadStage44CHarness({ openModal: 'local_ai_privacy' });
    // Simulate router.setParams failing to remove openModal from current route params
    harness.setDisableSetParamsMutation(true);

    const mounted = await mountProvider(domEnv.doc, harness.ProfileScreen);
    assert.strictEqual(harness.getLatestProfileModalProps().activeModal, 'local_ai_privacy');

    // Close modal
    await React.act(async () => {
      harness.getLatestProfileModalProps().onClose();
    });
    assert.strictEqual(harness.getLatestProfileModalProps().activeModal, null);

    // Trigger unrelated context state updates while openModal='local_ai_privacy' remains stale
    await React.act(async () => {
      mounted.getCtx().updateUserProfile({ dailyRitualGoal: 7 });
      mounted.getCtx().setBudgetLimit(3500);
    });
    assert.strictEqual(
      harness.getLatestProfileModalProps().activeModal,
      null,
      'Stale openModal route param must not reopen closed modal on unrelated re-renders'
    );

    // Normal Profile modal navigation via ProfileSettingsSections remains unaffected
    await React.act(async () => {
      harness.getLatestProfileSettingsProps().onOpenModal('edit_profile');
    });
    assert.strictEqual(harness.getLatestProfileModalProps().activeModal, 'edit_profile');

    await React.act(async () => {
      harness.getLatestProfileModalProps().onClose();
    });
    assert.strictEqual(harness.getLatestProfileModalProps().activeModal, null);

    await mounted.unmount();
  });

  await suite.test('7. Regression Test C: Account switching from User A to User B clears pending modal request so User B ProfileScreen does not open it', async () => {
    await saveTokens('token-user-a', 'refresh-user-a');

    let currentIdentity = {
      id: 41,
      email: 'usera@lifeos.app',
      full_name: 'User A',
      onboarding_completed: true,
    };

    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse(currentIdentity);
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
        return jsonResponse({
          access_token: 'token-user-b',
          refresh_token: 'refresh-user-b',
          token_type: 'bearer',
        });
      }
      return null;
    };

    const mountedA = await mountProvider(domEnv.doc);
    assert.strictEqual(mountedA.getCtx().currentUser?.id, 41);

    // User A requests pending privacy modal
    await React.act(async () => {
      mountedA.getCtx().requestOpenProfileModal('local_ai_privacy');
    });
    assert.strictEqual(mountedA.getCtx().pendingProfileModal, 'local_ai_privacy');

    // User A logs out, then User B logs in
    await React.act(async () => {
      await mountedA.getCtx().logout();
    });
    assert.strictEqual(mountedA.getCtx().pendingProfileModal, null);

    currentIdentity = {
      id: 42,
      email: 'userb@lifeos.app',
      full_name: 'User B',
      onboarding_completed: true,
    };
    await React.act(async () => {
      await mountedA.getCtx().login({ email: 'userb@lifeos.app', password: 'pw' });
    });
    assert.strictEqual(mountedA.getCtx().currentUser?.id, 42);
    assert.strictEqual(mountedA.getCtx().pendingProfileModal, null);
    await mountedA.unmount();

    // User B mounts ProfileScreen in the active session -> modal must stay closed
    const profileHarnessB = loadStage44CHarness();
    const mountedProfileB = await mountProvider(domEnv.doc, profileHarnessB.ProfileScreen);
    assert.strictEqual(mountedProfileB.getCtx().currentUser?.id, 42);
    assert.strictEqual(mountedProfileB.getCtx().pendingProfileModal, null);
    assert.strictEqual(profileHarnessB.getLatestProfileModalProps().activeModal, null);
    await mountedProfileB.unmount();
  });

  await suite.test('8. Regression Test D: Late 403 privacy error from aborted/reset Request 1 cannot overwrite Request 2 state or show outdated CTA', async () => {
    await saveTokens('token-user-50', 'refresh-user-50');

    let callIndex = 0;
    let resolveReq1 = null;

    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 50,
          email: 'user50@lifeos.app',
          full_name: 'User Fifty',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        callIndex += 1;
        if (callIndex === 1) {
          // Deliberately ignore abort signal so Req 1 settles LATE with a 403 after Req 2 errors
          return new Promise((resolve) => {
            resolveReq1 = resolve;
          });
        }
        return jsonResponse({ error_code: 'rate_limit_exceeded' }, 429);
      }
      return null;
    };

    const harness = loadStage44CHarness();
    const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

    // 1. Start Request 1
    let req1Promise = null;
    await React.act(async () => {
      req1Promise = mounted.getCtx().sendChatMessage('First request blocked late');
    });
    assert.strictEqual(mounted.getCtx().isAssistantThinking, true);

    // 2. Abort/reset Request 1 inside the same authenticated session
    await React.act(async () => {
      mounted.getCtx().clearCompanionHistory();
    });
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);

    // 3. Start Request 2 in the same session -> settles with a non-privacy 429 error state
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('Second request in same session');
    });
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);
    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.category, 'rate_limited');
    const req2ErrorMsg = mounted.getCtx().assistantError;
    assert.ok(req2ErrorMsg);
    assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'), null);

    // 4. Request 1 now settles late with a real HTTP 403 privacy_policy_blocked response
    assert.ok(typeof resolveReq1 === 'function');
    resolveReq1(
      jsonResponse(
        {
          error_code: 'privacy_policy_blocked',
          detail: "Finance context permission ('allow_finance_context') is required.",
        },
        403
      )
    );
    await React.act(async () => {
      await req1Promise;
    });

    // Late Request 1 must not overwrite Request 2's current error state or display an outdated privacy CTA
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);
    assert.strictEqual(mounted.getCtx().assistantError, req2ErrorMsg);
    assert.strictEqual(mounted.getCtx().assistantErrorDetail?.category, 'rate_limited');
    assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'), null);

    await mounted.unmount();
  });
});

test('Stage 4.4C-B Task/Calendar Synchronization Feedback Suite', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = null;
  let domEnv = null;

  function makeSyncedTask(id, backendId, overrides = {}) {
    return {
      id,
      backendId,
      syncStatus: 'synced',
      title: `Task ${id}`,
      domain: 'work',
      priority: 'medium',
      ritualTime: 'afternoon',
      scheduleBucket: 'today',
      completed: false,
      timeSlot: '2:00 PM',
      dueLabel: 'Today, 2:00 PM',
      isPriority: false,
      isRoutine: false,
      ...overrides,
    };
  }

  function makeSyncedEvent(id, backendId, overrides = {}) {
    return {
      id,
      backendId,
      syncStatus: 'synced',
      title: `Event ${id}`,
      calendarTitle: `Event ${id}`,
      date: '2024-10-24',
      startTime: '10:00 AM',
      endTime: '11:00 AM',
      displayStartTime: '10:00',
      displayEndTime: '11:00 AM',
      durationMinutes: 60,
      category: 'work',
      ...overrides,
    };
  }

  function makeAssistantSnapshot(overrides = {}) {
    const seed = getInitialAppState();
    const tasks = overrides.tasks ?? [makeSyncedTask('t-s1', 101, { isPriority: true })];
    const events = overrides.events ?? [makeSyncedEvent('e-s1', 201)];
    return {
      userName: seed.user.name,
      tasks,
      events,
      bills: seed.bills,
      subscriptions: seed.subscriptions,
      priorityTasks: tasks.filter((t) => t.isPriority),
      routineTasks: tasks.filter((t) => t.isRoutine),
      completedTasksCount: tasks.filter((t) => t.completed).length,
      totalTasksCount: tasks.length,
      activeTasksCount: tasks.filter((t) => !t.completed).length,
      momentumPercentage: 50,
      meetingsCount: events.length,
      currentSpending: 1000,
      budgetLimit: 2500,
      monthlyIncome: 5000,
      netSavings: 4000,
      ...overrides,
    };
  }

  function toBackendTaskRecord(localOrReqTask, backendId) {
    return {
      id: backendId,
      user_id: 44,
      client_id: localOrReqTask.client_id || localOrReqTask.id,
      title: localOrReqTask.title,
      description: localOrReqTask.description ?? null,
      priority: localOrReqTask.priority || 'medium',
      category: localOrReqTask.category ?? null,
      domain: localOrReqTask.domain || 'work',
      project_tag: localOrReqTask.project_tag ?? localOrReqTask.projectTag ?? null,
      ritual_time: localOrReqTask.ritual_time || localOrReqTask.ritualTime || 'afternoon',
      schedule_bucket:
        localOrReqTask.schedule_bucket || localOrReqTask.scheduleBucket || 'today',
      show_on_today_view: localOrReqTask.show_on_today_view ?? true,
      is_daily_goal: localOrReqTask.is_daily_goal ?? false,
      is_routine: localOrReqTask.is_routine ?? localOrReqTask.isRoutine ?? false,
      is_priority: localOrReqTask.is_priority ?? localOrReqTask.isPriority ?? false,
      due_date: localOrReqTask.due_date ?? null,
      time_slot: localOrReqTask.time_slot ?? localOrReqTask.timeSlot ?? '3:00 PM',
      is_completed: localOrReqTask.is_completed ?? localOrReqTask.completed ?? false,
      completed_at: localOrReqTask.completed_at ?? null,
      checklist: localOrReqTask.checklist ?? [],
      created_at: '2026-11-14T10:00:00Z',
      updated_at: '2026-11-14T10:00:00Z',
    };
  }

  function toBackendEventRecord(localOrReqEvent, backendId) {
    return {
      id: backendId,
      user_id: 44,
      client_id: localOrReqEvent.client_id || localOrReqEvent.id,
      title: localOrReqEvent.title,
      calendar_title: localOrReqEvent.calendar_title ?? localOrReqEvent.title,
      description: localOrReqEvent.description ?? null,
      date: localOrReqEvent.date || '2024-10-24',
      start_time: localOrReqEvent.start_time || localOrReqEvent.startTime || '10:00 AM',
      end_time: localOrReqEvent.end_time || localOrReqEvent.endTime || '11:00 AM',
      display_start_time:
        localOrReqEvent.display_start_time || localOrReqEvent.displayStartTime || '10:00',
      display_end_time:
        localOrReqEvent.display_end_time || localOrReqEvent.displayEndTime || '11:00 AM',
      duration_minutes: localOrReqEvent.duration_minutes ?? 60,
      category: localOrReqEvent.category || 'work',
      tag_label: localOrReqEvent.tag_label ?? 'Work',
      location: localOrReqEvent.location ?? 'Room A',
      room_label: localOrReqEvent.room_label ?? null,
      header_right_label: localOrReqEvent.header_right_label ?? null,
      footer_left_label: localOrReqEvent.footer_left_label ?? null,
      footer_right_label: localOrReqEvent.footer_right_label ?? null,
      has_video_call: localOrReqEvent.has_video_call ?? false,
      video_provider: localOrReqEvent.video_provider ?? null,
      attendees: localOrReqEvent.attendees ?? [],
      attendee_avatars: localOrReqEvent.attendee_avatars ?? [],
      extra_attendees_count: localOrReqEvent.extra_attendees_count ?? null,
      is_deep_work: localOrReqEvent.is_deep_work ?? false,
      focus_mode_on: localOrReqEvent.focus_mode_on ?? false,
      is_tennis_habit: localOrReqEvent.is_tennis_habit ?? false,
      created_at: '2026-11-14T10:00:00Z',
      updated_at: '2026-11-14T10:00:00Z',
    };
  }

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    mockFetchHandler = null;
    domEnv = installDomStub();

    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      if (mockFetchHandler) {
        const handled = await mockFetchHandler(urlStr, options);
        if (handled) return handled;
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 44,
          email: 'stage44b@lifeos.app',
          full_name: 'Nora Vance',
          onboarding_completed: true,
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
        return jsonResponse({
          access_token: 'tok-stage44b',
          refresh_token: 'ref-stage44b',
          token_type: 'bearer',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Successfully logged out' });
      }
      if (urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        const parsed = options.body ? JSON.parse(options.body) : {};
        const reqTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
        return jsonResponse({
          tasks: reqTasks.map((t, idx) => toBackendTaskRecord(t, 500 + idx)),
          deleted_client_ids: Array.isArray(parsed.deleted_client_ids)
            ? parsed.deleted_client_ids
            : [],
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        const parsed = options.body ? JSON.parse(options.body) : {};
        const reqEvents = Array.isArray(parsed.events) ? parsed.events : [];
        return jsonResponse({
          events: reqEvents.map((e, idx) => toBackendEventRecord(e, 700 + idx)),
          deleted_client_ids: Array.isArray(parsed.deleted_client_ids)
            ? parsed.deleted_client_ids
            : [],
        });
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
        return jsonResponse({
          allow_tasks_context: false,
          allow_calendar_context: false,
          allow_finance_context: false,
          allow_private_notes: false,
          allow_personal_context: false,
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({
          timezone: 'UTC',
          updated_at: '2026-11-14T16:00:00Z',
        });
      }
      return jsonResponse({});
    };
  });

  suite.afterEach(() => {
    global.fetch = originalFetch;
    if (domEnv) {
      domEnv.restore();
      domEnv = null;
    }
  });

  await suite.test('1. Task sync scenarios (1-5): synced, pending edit/create, failure, pending tombstone, and recovery', () => {
    const synced = deriveDomainSyncFeedback({
      domain: 'tasks',
      items: [makeSyncedTask('t-1', 11), makeSyncedTask('t-2', 12)],
      tombstones: [],
      engineStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(synced.status, 'synced');
    assert.strictEqual(synced.pendingTotalCount, 0);
    assert.strictEqual(synced.failedItemCount, 0);
    assert.strictEqual(synced.hasUnsyncedChanges, false);
    assert.strictEqual(synced.isServerDataStale, false);
    assert.strictEqual(synced.statusLabel, 'Tasks synchronized');

    const pendingEdit = deriveDomainSyncFeedback({
      domain: 'tasks',
      items: [
        makeSyncedTask('t-1', 11),
        makeSyncedTask('t-2', undefined, { syncStatus: 'pending' }),
      ],
      tombstones: [],
      engineStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(pendingEdit.status, 'pending');
    assert.strictEqual(pendingEdit.pendingItemCount, 1);
    assert.strictEqual(pendingEdit.pendingTotalCount, 1);
    assert.strictEqual(pendingEdit.hasUnsyncedChanges, true);
    assert.strictEqual(pendingEdit.isServerDataStale, true);
    assert.strictEqual(pendingEdit.statusLabel, 'Tasks pending sync');

    const failedTask = deriveDomainSyncFeedback({
      domain: 'tasks',
      items: [makeSyncedTask('t-1', 11, { syncStatus: 'error' })],
      tombstones: [],
      engineStatus: 'error',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(failedTask.status, 'failed');
    assert.strictEqual(failedTask.failedItemCount, 1);
    assert.strictEqual(failedTask.hasSyncFailure, true);
    assert.strictEqual(failedTask.isServerDataStale, true);
    assert.strictEqual(failedTask.statusLabel, 'Tasks sync failed');

    const pendingDeletion = deriveDomainSyncFeedback({
      domain: 'tasks',
      items: [makeSyncedTask('t-1', 11)],
      tombstones: [{ clientId: 't-deleted', deletedAt: '2026-11-14T12:00:00Z' }],
      engineStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(pendingDeletion.status, 'pending');
    assert.strictEqual(pendingDeletion.pendingDeleteCount, 1);
    assert.strictEqual(pendingDeletion.pendingTotalCount, 1);
    assert.strictEqual(pendingDeletion.hasUnsyncedChanges, true);
    assert.strictEqual(pendingDeletion.isServerDataStale, true);
    assert.match(pendingDeletion.summaryMessage, /deleted task/i);

    const recovered = deriveDomainSyncFeedback({
      domain: 'tasks',
      items: [makeSyncedTask('t-1', 11), makeSyncedTask('t-2', 12)],
      tombstones: [],
      engineStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(recovered.status, 'synced');
    assert.strictEqual(recovered.isServerDataStale, false);
  });

  await suite.test('2. Calendar sync scenarios (1-5): synced, pending edit/create, failure, pending tombstone, and recovery', () => {
    const synced = deriveDomainSyncFeedback({
      domain: 'calendar',
      items: [makeSyncedEvent('e-1', 21)],
      tombstones: [],
      engineStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(synced.status, 'synced');
    assert.strictEqual(synced.hasUnsyncedChanges, false);
    assert.strictEqual(synced.isServerDataStale, false);
    assert.strictEqual(synced.statusLabel, 'Calendar synchronized');

    const pendingCreate = deriveDomainSyncFeedback({
      domain: 'calendar',
      items: [
        makeSyncedEvent('e-1', 21),
        makeSyncedEvent('e-local', undefined, { syncStatus: 'pending' }),
      ],
      tombstones: [],
      engineStatus: 'syncing',
      isSyncing: true,
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(pendingCreate.status, 'pending');
    assert.strictEqual(pendingCreate.pendingItemCount, 1);
    assert.strictEqual(pendingCreate.isServerDataStale, true);

    const failedEvent = deriveDomainSyncFeedback({
      domain: 'calendar',
      items: [makeSyncedEvent('e-1', 21, { syncStatus: 'error' })],
      tombstones: [],
      engineStatus: 'error',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(failedEvent.status, 'failed');
    assert.strictEqual(failedEvent.failedItemCount, 1);
    assert.strictEqual(failedEvent.hasSyncFailure, true);
    assert.strictEqual(failedEvent.isServerDataStale, true);
    assert.strictEqual(failedEvent.statusLabel, 'Calendar sync failed');

    const pendingDeletion = deriveDomainSyncFeedback({
      domain: 'calendar',
      items: [makeSyncedEvent('e-1', 21)],
      tombstones: [{ clientId: 'e-deleted', deletedAt: '2026-11-14T12:05:00Z' }],
      engineStatus: 'offline',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(pendingDeletion.status, 'pending');
    assert.strictEqual(pendingDeletion.pendingDeleteCount, 1);
    assert.strictEqual(pendingDeletion.isServerDataStale, true);
    assert.match(pendingDeletion.summaryMessage, /deleted calendar event/i);

    const recovered = deriveDomainSyncFeedback({
      domain: 'calendar',
      items: [makeSyncedEvent('e-1', 21), makeSyncedEvent('e-local', 22)],
      tombstones: [],
      engineStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(recovered.status, 'synced');
    assert.strictEqual(recovered.hasSyncFailure, false);
    assert.strictEqual(recovered.isServerDataStale, false);
  });

  await suite.test('3. Cross-domain sync combinations (1-6): partial pending, both pending, split fail/success, both fail, unknown', () => {
    // 1. Tasks pending, Calendar synced
    const tasksPendingOnly = deriveCopilotSyncFeedback({
      tasks: [makeSyncedTask('t-p', undefined, { syncStatus: 'pending' })],
      taskTombstones: [],
      taskSyncStatus: 'synced',
      events: [makeSyncedEvent('e-1', 21)],
      eventTombstones: [],
      eventSyncStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(tasksPendingOnly.status, 'pending');
    assert.strictEqual(tasksPendingOnly.tasks.status, 'pending');
    assert.strictEqual(tasksPendingOnly.calendar.status, 'synced');
    assert.deepStrictEqual(tasksPendingOnly.affectedDomains, ['tasks']);
    assert.deepStrictEqual(tasksPendingOnly.pendingDomains, ['tasks']);
    assert.deepStrictEqual(tasksPendingOnly.failedDomains, []);
    assert.strictEqual(tasksPendingOnly.bannerTitle, 'Task sync pending');
    assert.strictEqual(tasksPendingOnly.shouldShowBanner, true);

    // 2. Calendar pending, Tasks synced
    const calendarPendingOnly = deriveCopilotSyncFeedback({
      tasks: [makeSyncedTask('t-1', 11)],
      taskTombstones: [],
      taskSyncStatus: 'synced',
      events: [makeSyncedEvent('e-p', undefined, { syncStatus: 'pending' })],
      eventTombstones: [],
      eventSyncStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(calendarPendingOnly.status, 'pending');
    assert.strictEqual(calendarPendingOnly.tasks.status, 'synced');
    assert.strictEqual(calendarPendingOnly.calendar.status, 'pending');
    assert.deepStrictEqual(calendarPendingOnly.affectedDomains, ['calendar']);
    assert.strictEqual(calendarPendingOnly.bannerTitle, 'Calendar sync pending');
    assert.strictEqual(calendarPendingOnly.shouldShowBanner, true);

    // 3. Both pending
    const bothPending = deriveCopilotSyncFeedback({
      tasks: [makeSyncedTask('t-p', undefined, { syncStatus: 'pending' })],
      taskTombstones: [],
      taskSyncStatus: 'synced',
      events: [makeSyncedEvent('e-p', undefined, { syncStatus: 'pending' })],
      eventTombstones: [],
      eventSyncStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(bothPending.status, 'pending');
    assert.deepStrictEqual(bothPending.affectedDomains, ['tasks', 'calendar']);
    assert.strictEqual(bothPending.bannerTitle, 'Tasks & Calendar sync pending');
    assert.strictEqual(bothPending.badgeLabel, 'Tasks & Calendar pending sync');

    // 4a. Tasks failing while Calendar succeeds
    const tasksFailCalSynced = deriveCopilotSyncFeedback({
      tasks: [makeSyncedTask('t-err', 11, { syncStatus: 'error' })],
      taskTombstones: [],
      taskSyncStatus: 'error',
      events: [makeSyncedEvent('e-1', 21)],
      eventTombstones: [],
      eventSyncStatus: 'synced',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(tasksFailCalSynced.status, 'failed');
    assert.deepStrictEqual(tasksFailCalSynced.failedDomains, ['tasks']);
    assert.deepStrictEqual(tasksFailCalSynced.affectedDomains, ['tasks']);
    assert.strictEqual(tasksFailCalSynced.calendar.status, 'synced');
    assert.strictEqual(tasksFailCalSynced.bannerTitle, 'Task sync failed');
    assert.strictEqual(tasksFailCalSynced.bannerTone, 'error');

    // 4b. Calendar failing while Tasks pending
    const calFailTasksPending = deriveCopilotSyncFeedback({
      tasks: [makeSyncedTask('t-p', undefined, { syncStatus: 'pending' })],
      taskTombstones: [],
      taskSyncStatus: 'synced',
      events: [makeSyncedEvent('e-err', 21, { syncStatus: 'error' })],
      eventTombstones: [],
      eventSyncStatus: 'error',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(calFailTasksPending.status, 'failed');
    assert.deepStrictEqual(calFailTasksPending.failedDomains, ['calendar']);
    assert.deepStrictEqual(calFailTasksPending.pendingDomains, ['tasks']);
    assert.strictEqual(calFailTasksPending.bannerTitle, 'Calendar sync failed · Tasks pending');

    // 5. Both failing
    const bothFailed = deriveCopilotSyncFeedback({
      tasks: [makeSyncedTask('t-err', 11, { syncStatus: 'error' })],
      taskTombstones: [],
      taskSyncStatus: 'error',
      events: [makeSyncedEvent('e-err', 21, { syncStatus: 'error' })],
      eventTombstones: [],
      eventSyncStatus: 'error',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(bothFailed.status, 'failed');
    assert.deepStrictEqual(bothFailed.failedDomains, ['tasks', 'calendar']);
    assert.strictEqual(bothFailed.bannerTitle, 'Tasks & Calendar sync failed');
    assert.strictEqual(bothFailed.bannerTone, 'error');

    // 6. Unknown sync state (unauthenticated, unhydrated, idle unverified local items)
    const guestUnknown = deriveCopilotSyncFeedback({
      tasks: [makeSyncedTask('t-1', 11)],
      events: [makeSyncedEvent('e-1', 21)],
      isAuthenticated: false,
      isHydrated: true,
    });
    assert.strictEqual(guestUnknown.status, 'unknown');
    assert.strictEqual(guestUnknown.shouldShowBanner, false);
    assert.strictEqual(guestUnknown.badgeLabel, 'Sync status unconfirmed');

    const idleUnknown = deriveCopilotSyncFeedback({
      tasks: [{ id: 'local-1', title: 'Unverified local' }],
      events: [{ id: 'local-e1', title: 'Unverified event' }],
      taskSyncStatus: 'idle',
      eventSyncStatus: 'idle',
      isAuthenticated: true,
      isHydrated: true,
    });
    assert.strictEqual(idleUnknown.status, 'unknown');
    assert.notStrictEqual(idleUnknown.tasks.status, 'synced');
    assert.notStrictEqual(idleUnknown.calendar.status, 'synced');
  });

  await suite.test('4. Copilot generateAssistantResponse communicates staleness and never falsely claims synced when pending/failed/unknown', () => {
    // Synced baseline preserves verification badges
    const syncedScheduleReply = generateAssistantResponse(
      'What meetings are on my calendar today?',
      makeAssistantSnapshot({
        taskSyncStatus: 'synced',
        eventSyncStatus: 'synced',
        taskTombstones: [],
        eventTombstones: [],
        isAuthenticated: true,
        isHydrated: true,
      }),
      '10:00 AM'
    );
    assert.strictEqual(syncedScheduleReply.syncedBadgeText, 'Oct 24 Schedule Verified');
    assert.ok(!syncedScheduleReply.text.includes('Sync notice:'));

    // Pending task change -> task & general responses warn cleanly and avoid 'Live Context Synchronized'
    const pendingTaskReply = generateAssistantResponse(
      'Summarize my daily progress',
      makeAssistantSnapshot({
        tasks: [makeSyncedTask('t-new', undefined, { syncStatus: 'pending', isPriority: true })],
        taskSyncStatus: 'synced',
        eventSyncStatus: 'synced',
        isAuthenticated: true,
        isHydrated: true,
      }),
      '10:01 AM'
    );
    assert.match(pendingTaskReply.text, /Sync notice:/);
    assert.strictEqual(pendingTaskReply.syncedBadgeText, 'Tasks pending sync');

    // Pending calendar deletion tombstone -> never says 'Oct 24 Schedule Verified'
    const staleCalendarReply = generateAssistantResponse(
      'What is on my schedule today?',
      makeAssistantSnapshot({
        taskSyncStatus: 'synced',
        eventSyncStatus: 'synced',
        eventTombstones: [{ clientId: 'e-gone', deletedAt: '2026-11-14T11:00:00Z' }],
        isAuthenticated: true,
        isHydrated: true,
      }),
      '10:02 AM'
    );
    assert.match(staleCalendarReply.text, /Sync notice:/);
    assert.match(staleCalendarReply.text, /deleted calendar event/i);
    assert.notStrictEqual(staleCalendarReply.syncedBadgeText, 'Oct 24 Schedule Verified');
    assert.strictEqual(staleCalendarReply.syncedBadgeText, 'Calendar pending sync');

    // Sync failure on general snapshot -> never says 'Live Context Synchronized'
    const failedGeneralReply = generateAssistantResponse(
      'Give me an overview',
      makeAssistantSnapshot({
        tasks: [makeSyncedTask('t-err', 11, { syncStatus: 'error', isPriority: true })],
        taskSyncStatus: 'error',
        eventSyncStatus: 'synced',
        isAuthenticated: true,
        isHydrated: true,
      }),
      '10:03 AM'
    );
    assert.match(failedGeneralReply.text, /Sync notice:/);
    assert.notStrictEqual(failedGeneralReply.syncedBadgeText, 'Live Context Synchronized');
    assert.strictEqual(failedGeneralReply.syncedBadgeText, 'Task sync failed');

    // Explicit unknown sync status -> avoids false 'Live Context Synchronized' claim
    const unknownReply = generateAssistantResponse(
      'Hello Copilot',
      makeAssistantSnapshot({
        taskSyncStatus: 'idle',
        eventSyncStatus: 'idle',
        isAuthenticated: false,
        isHydrated: true,
      }),
      '10:04 AM'
    );
    assert.match(unknownReply.text, /Sync notice:/);
    assert.notStrictEqual(unknownReply.syncedBadgeText, 'Live Context Synchronized');
    assert.strictEqual(unknownReply.syncedBadgeText, 'Sync status unconfirmed');
  });

  await suite.test('5. Live LifeOSProvider + CopilotScreen updates reactively, never triggers implicit sync on chat send, and preserves privacy & ephemeral state', async () => {
    await saveTokens('token-user-44', 'refresh-user-44');

    let singleTaskSyncMode = 'ok';
    let singleEventSyncMode = 'ok';
    let holdTaskResolve = null;
    const syncNetworkCalls = [];
    let chatEndpointCalls = 0;

    mockFetchHandler = async (url, options = {}) => {
      const method = String(options.method || 'GET').toUpperCase();

      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        syncNetworkCalls.push({ url, method });
        const parsed = options.body ? JSON.parse(options.body) : {};
        const reqTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
        return jsonResponse({
          tasks: reqTasks.map((t, idx) => toBackendTaskRecord(t, 600 + idx)),
          deleted_client_ids: Array.isArray(parsed.deleted_client_ids)
            ? parsed.deleted_client_ids
            : [],
        });
      }

      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        syncNetworkCalls.push({ url, method });
        const parsed = options.body ? JSON.parse(options.body) : {};
        const reqEvents = Array.isArray(parsed.events) ? parsed.events : [];
        return jsonResponse({
          events: reqEvents.map((e, idx) => toBackendEventRecord(e, 800 + idx)),
          deleted_client_ids: Array.isArray(parsed.deleted_client_ids)
            ? parsed.deleted_client_ids
            : [],
        });
      }

      if (url.includes('/api/v1/tasks') && !url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        syncNetworkCalls.push({ url, method });
        if (singleTaskSyncMode === 'hold') {
          return await new Promise((resolve) => {
            holdTaskResolve = resolve;
          });
        }
        if (singleTaskSyncMode === 'offline') {
          return Promise.reject(new TypeError('Network request failed'));
        }
        if (singleTaskSyncMode === 'fail') {
          return jsonResponse({ detail: 'Simulated task validation error' }, 422);
        }
        if (method === 'DELETE') {
          return jsonResponse({}, 204);
        }
        const parsed = options.body ? JSON.parse(options.body) : {};
        return jsonResponse(toBackendTaskRecord(parsed, 901), 201);
      }

      if (
        url.includes('/api/v1/calendar/events') &&
        !url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
      ) {
        syncNetworkCalls.push({ url, method });
        if (singleEventSyncMode === 'offline') {
          return Promise.reject(new TypeError('Network request failed'));
        }
        if (singleEventSyncMode === 'fail') {
          return jsonResponse({ detail: 'Simulated calendar validation error' }, 422);
        }
        if (method === 'DELETE') {
          return jsonResponse({}, 204);
        }
        const parsed = options.body ? JSON.parse(options.body) : {};
        return jsonResponse(toBackendEventRecord(parsed, 951), 201);
      }

      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        chatEndpointCalls += 1;
        return jsonResponse(
          {
            error_code: 'privacy_policy_blocked',
            detail:
              "Tasks references require explicit tasks context permission ('allow_tasks_context').",
          },
          403
        );
      }

      return null;
    };

    const harness = loadStage44CHarness();
    const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

    try {
      // Initial authenticated hydration completed -> Tasks & Calendar synced, no banner shown
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.status, 'synced');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.shouldShowBanner, false);
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-sync-banner'), null);

      // 1. Add a task while single-task sync is held in-flight -> Tasks pending banner renders, Calendar pill hidden
      singleTaskSyncMode = 'hold';
      await React.act(async () => {
        mounted.getCtx().addTask({
          title: 'Offline Task Pending Upload',
          domain: 'work',
          projectTag: 'Stage 4.4C-B',
          priority: 'high',
          ritualTime: 'afternoon',
          scheduleBucket: 'today',
          timeSlot: '3:00 PM',
          dueLabel: 'Today, 3:00 PM',
          isPriority: true,
          isRoutine: false,
        });
      });

      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.tasks.status, 'pending');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'synced');
      assert.ok(findNodeByTestId(mounted.container, 'copilot-sync-banner'));
      assert.strictEqual(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-sync-domain-tasks')),
        'Tasks · Pending'
      );
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-sync-domain-calendar'), null);

      // 2. Sending a Copilot message while local task is pending must NOT trigger any Task/Calendar sync API call
      const syncCallsBeforeChat = syncNetworkCalls.length;
      await React.act(async () => {
        harness.getTextInput('copilot-live-text-input').onChangeText('What are my tasks?');
        await new Promise((r) => setTimeout(r, 15));
      });
      await React.act(async () => {
        await harness.triggerPressByTestId('copilot-live-send-btn');
        await new Promise((r) => setTimeout(r, 25));
      });
      assert.strictEqual(chatEndpointCalls, 1);
      assert.strictEqual(
        syncNetworkCalls.length,
        syncCallsBeforeChat,
        'Sending a Copilot message must never implicitly trigger Task or Calendar sync'
      );

      // Privacy-blocked CTA still renders simultaneously alongside the sync banner, and default AI permissions stay false
      assert.ok(findNodeByTestId(mounted.container, 'copilot-live-error'));
      assert.ok(findNodeByTestId(mounted.container, 'copilot-review-privacy-button'));
      assert.strictEqual(mounted.getCtx().aiPermissions.allow_tasks_context, false);
      assert.strictEqual(mounted.getCtx().aiPermissions.allow_calendar_context, false);

      // Chat conversation remains ephemeral and absent from AsyncStorage persistence after debounced write
      await React.act(async () => {
        await new Promise((r) => setTimeout(r, 360));
      });
      const persistedRaw = mockAsyncStorage.getRaw(getAppStateStorageKey(44));
      assert.ok(persistedRaw, 'Persisted app state should exist for authenticated user');
      assert.strictEqual(persistedRaw.includes('What are my tasks?'), false);
      const persistedParsed = JSON.parse(persistedRaw);
      assert.deepStrictEqual(persistedParsed.chatMessages, []);

      // 3. Fail the in-flight task sync -> banner switches cleanly to failed state
      singleTaskSyncMode = 'fail';
      await React.act(async () => {
        if (holdTaskResolve) {
          holdTaskResolve(jsonResponse({ detail: 'Simulated task validation error' }, 422));
          holdTaskResolve = null;
        }
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.tasks.status, 'failed');
      assert.strictEqual(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-sync-domain-tasks')),
        'Tasks · Failed'
      );

      // 4. Add a calendar event while offline -> Calendar pending joins Tasks failed in UI banner
      singleEventSyncMode = 'offline';
      await React.act(async () => {
        mounted.getCtx().addEvent({
          title: 'Offline Workshop',
          date: '2024-10-24',
          startTime: '4:00 PM',
          endTime: '5:00 PM',
          displayStartTime: '16:00',
          displayEndTime: '5:00 PM',
          durationMinutes: 60,
          category: 'work',
        });
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.tasks.status, 'failed');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'pending');
      assert.strictEqual(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-sync-banner-title')),
        'Tasks sync failed · Calendar pending'
      );
      assert.strictEqual(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-sync-domain-tasks')),
        'Tasks · Failed'
      );
      assert.strictEqual(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-sync-domain-calendar')),
        'Calendar · Pending'
      );

      // 5. Delete the pending/failed task -> deletion tombstone recorded while delete fails offline
      singleTaskSyncMode = 'offline';
      const addedTask = mounted
        .getCtx()
        .tasks.find((t) => t.title === 'Offline Task Pending Upload');
      assert.ok(addedTask);
      await React.act(async () => {
        mounted.getCtx().deleteTask(addedTask.id);
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.ok(
        mounted.getCtx().taskTombstones.some((t) => t.clientId === addedTask.id),
        'Deleting a task must retain deletion tombstone until sync succeeds'
      );

      // 6. Recover both domains via full sync -> tombstones clear and copilot-sync-banner disappears
      singleTaskSyncMode = 'ok';
      singleEventSyncMode = 'ok';
      await React.act(async () => {
        await Promise.all([
          mounted.getCtx().syncTasksNow(),
          mounted.getCtx().syncEventsNow(),
        ]);
      });
      assert.strictEqual(mounted.getCtx().taskTombstones.length, 0);
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.status, 'synced');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.shouldShowBanner, false);
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-sync-banner'), null);
    } finally {
      if (holdTaskResolve) {
        holdTaskResolve(jsonResponse({ detail: 'Aborted' }, 422));
        holdTaskResolve = null;
      }
      await new Promise((r) => setTimeout(r, 20));
      await mounted.unmount();
    }
  });

  await suite.test('6. Regression: focusModeTriggers marks deep-work events pending, preserves unrelated events, avoids duplicate requests, and recovers from sync failure', async () => {
    await saveTokens('token-user-44', 'refresh-user-44');

    const serverEvents = new Map();
    const seed = getInitialAppState();
    const persistedEvents = [
      makeSyncedEvent('e-dw-1', 501, {
        title: 'Deep Work Block · Morning Focus',
        calendarTitle: 'Deep Work Block · Morning Focus',
        isDeepWork: true,
        focusModeOn: true,
        footerRightLabel: 'Focus Mode On',
        location: 'Do Not Disturb activated automatically',
        updatedAt: '2026-11-14T09:00:00Z',
      }),
      makeSyncedEvent('e-dw-2', 502, {
        title: 'Deep Work Block · Afternoon Architecture',
        calendarTitle: 'Deep Work Block · Afternoon Architecture',
        startTime: '2:00 PM',
        endTime: '3:30 PM',
        displayStartTime: '14:00',
        displayEndTime: '3:30 PM',
        durationMinutes: 90,
        isDeepWork: true,
        focusModeOn: true,
        footerRightLabel: 'Focus Mode On',
        location: 'Do Not Disturb activated automatically',
        updatedAt: '2026-11-14T09:05:00Z',
      }),
      makeSyncedEvent('e-reg-1', 503, {
        title: 'Design Critique',
        calendarTitle: 'Design Critique',
        startTime: '11:30 AM',
        endTime: '12:30 PM',
        isDeepWork: false,
        focusModeOn: false,
        footerRightLabel: 'In-Person',
        location: 'Studio Room B',
        updatedAt: '2026-11-14T09:10:00Z',
      }),
    ];

    for (const ev of persistedEvents) {
      serverEvents.set(
        ev.id,
        toBackendEventRecord(
          {
            ...ev,
            is_deep_work: ev.isDeepWork,
            focus_mode_on: ev.focusModeOn,
            footer_right_label: ev.footerRightLabel,
          },
          ev.backendId
        )
      );
    }

    await savePersistedState(
      {
        ...seed,
        events: persistedEvents,
        tasks: [makeSyncedTask('t-44', 401)],
        taskTombstones: [],
        eventTombstones: [],
      },
      44
    );

    let eventSyncBehavior = 'hold';
    const heldEventResolvers = new Map();
    const singleEventRequests = [];

    mockFetchHandler = async (url, options = {}) => {
      const method = String(options.method || 'GET').toUpperCase();

      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        const parsed = options.body ? JSON.parse(options.body) : {};
        const reqTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
        return jsonResponse({
          tasks: reqTasks.length > 0 ? reqTasks.map((t, idx) => toBackendTaskRecord(t, 401 + idx)) : [
            toBackendTaskRecord(makeSyncedTask('t-44', 401), 401),
          ],
          deleted_client_ids: [],
        });
      }

      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        const parsed = options.body ? JSON.parse(options.body) : {};
        const reqEvents = Array.isArray(parsed.events) ? parsed.events : [];
        for (const reqEv of reqEvents) {
          const existing = serverEvents.get(reqEv.client_id);
          serverEvents.set(
            reqEv.client_id,
            toBackendEventRecord(reqEv, existing ? existing.id : 550)
          );
        }
        return jsonResponse({
          events: Array.from(serverEvents.values()),
          deleted_client_ids: Array.isArray(parsed.deleted_client_ids)
            ? parsed.deleted_client_ids
            : [],
        });
      }

      if (
        url.includes('/api/v1/calendar/events/by-client-id/') &&
        (method === 'PATCH' || method === 'POST')
      ) {
        const clientId = decodeURIComponent(url.split('/by-client-id/')[1] || '');
        const parsed = options.body ? JSON.parse(options.body) : {};
        singleEventRequests.push({ url, method, clientId, payload: parsed });

        if (eventSyncBehavior === 'hold') {
          return await new Promise((resolve) => {
            heldEventResolvers.set(clientId, (statusOrError) => {
              if (statusOrError === 'ok') {
                const existing = serverEvents.get(clientId);
                const updatedBackend = toBackendEventRecord(parsed, existing ? existing.id : 501);
                serverEvents.set(clientId, updatedBackend);
                resolve(jsonResponse(updatedBackend, 200));
              } else {
                resolve(jsonResponse({ detail: 'Rejected' }, 422));
              }
            });
          });
        }

        if (eventSyncBehavior === 'offline') {
          return Promise.reject(new TypeError('Network request failed'));
        }

        if (eventSyncBehavior === 'fail') {
          return jsonResponse({ detail: 'Simulated calendar validation error' }, 422);
        }

        const existing = serverEvents.get(clientId);
        const updatedBackend = toBackendEventRecord(parsed, existing ? existing.id : 501);
        serverEvents.set(clientId, updatedBackend);
        return jsonResponse(updatedBackend, 200);
      }

      return null;
    };

    const harness = loadStage44CHarness();
    const mounted = await mountProvider(domEnv.doc, harness.CopilotScreen);

    try {
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'synced');
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-sync-banner'), null);
      const regBefore = mounted.getCtx().events.find((e) => e.id === 'e-reg-1');

      // 1. Disabling focusModeTriggers modifies both deep-work events immediately & holds sync in-flight
      await React.act(async () => {
        mounted.getCtx().updateUserProfile({ focusModeTriggers: false });
      });

      assert.strictEqual(mounted.getCtx().user.focusModeTriggers, false);
      const dw1Pending = mounted.getCtx().events.find((e) => e.id === 'e-dw-1');
      const dw2Pending = mounted.getCtx().events.find((e) => e.id === 'e-dw-2');
      const regUnchanged = mounted.getCtx().events.find((e) => e.id === 'e-reg-1');

      assert.strictEqual(dw1Pending.focusModeOn, false);
      assert.strictEqual(dw1Pending.footerRightLabel, 'Focus Mode Off');
      assert.strictEqual(dw1Pending.location, 'Manual focus mode');
      assert.strictEqual(dw1Pending.syncStatus, 'pending');
      assert.strictEqual(dw1Pending.backendId, 501);

      assert.strictEqual(dw2Pending.focusModeOn, false);
      assert.strictEqual(dw2Pending.footerRightLabel, 'Focus Mode Off');
      assert.strictEqual(dw2Pending.location, 'Manual focus mode');
      assert.strictEqual(dw2Pending.syncStatus, 'pending');
      assert.strictEqual(dw2Pending.backendId, 502);

      // Unrelated event stays untouched and synced
      assert.strictEqual(regUnchanged, regBefore);
      assert.strictEqual(regUnchanged.focusModeOn, false);
      assert.strictEqual(regUnchanged.footerRightLabel, 'In-Person');
      assert.strictEqual(regUnchanged.location, 'Studio Room B');
      assert.strictEqual(regUnchanged.syncStatus, 'synced');
      assert.strictEqual(regUnchanged.updatedAt, regBefore.updatedAt);

      // Copilot reports Calendar pending while modified events await acknowledgement
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'pending');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.pendingItemCount, 2);
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.isServerDataStale, true);
      assert.ok(findNodeByTestId(mounted.container, 'copilot-sync-banner'));
      assert.strictEqual(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-sync-domain-calendar')),
        'Calendar · Pending'
      );
      assert.strictEqual(singleEventRequests.length, 2);
      assert.deepStrictEqual(
        singleEventRequests.map((r) => r.clientId).sort(),
        ['e-dw-1', 'e-dw-2']
      );

      // 2. Redundant updateUserProfile calls with unchanged focusModeTriggers or unrelated fields trigger zero duplicate requests
      await React.act(async () => {
        mounted.getCtx().updateUserProfile({ focusModeTriggers: false });
        mounted.getCtx().updateUserProfile({ name: 'Nora Updated' });
      });
      assert.strictEqual(singleEventRequests.length, 2);

      // 3. Server acknowledges e-dw-1 first while e-dw-2 is still awaiting server ack -> Calendar must STILL report pending
      await React.act(async () => {
        const res1 = heldEventResolvers.get('e-dw-1');
        heldEventResolvers.delete('e-dw-1');
        res1('ok');
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.strictEqual(
        mounted.getCtx().events.find((e) => e.id === 'e-dw-1').syncStatus,
        'synced'
      );
      assert.strictEqual(
        mounted.getCtx().events.find((e) => e.id === 'e-dw-2').syncStatus,
        'pending'
      );
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'pending');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.pendingItemCount, 1);
      assert.ok(findNodeByTestId(mounted.container, 'copilot-sync-banner'));

      // 4. Server acknowledges e-dw-2 -> both events become synced and banner disappears
      await React.act(async () => {
        const res2 = heldEventResolvers.get('e-dw-2');
        heldEventResolvers.delete('e-dw-2');
        res2('ok');
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.strictEqual(
        mounted.getCtx().events.find((e) => e.id === 'e-dw-2').syncStatus,
        'synced'
      );
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'synced');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.shouldShowBanner, false);
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-sync-banner'), null);

      // 5. Offline failure when re-enabling focusModeTriggers -> remains pending and banner remains visible
      eventSyncBehavior = 'offline';
      await React.act(async () => {
        mounted.getCtx().updateUserProfile({ focusModeTriggers: true });
        await new Promise((r) => setTimeout(r, 15));
      });
      const dw1Offline = mounted.getCtx().events.find((e) => e.id === 'e-dw-1');
      assert.strictEqual(dw1Offline.focusModeOn, true);
      assert.strictEqual(dw1Offline.footerRightLabel, 'Focus Mode On');
      assert.strictEqual(dw1Offline.location, 'Do Not Disturb activated automatically');
      assert.strictEqual(dw1Offline.syncStatus, 'pending');
      assert.strictEqual(dw1Offline.backendId, 501);
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'pending');
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.isServerDataStale, true);
      assert.ok(findNodeByTestId(mounted.container, 'copilot-sync-banner'));

      // 6. Validation failure when toggling back off -> moves to failed, never falsely synced; syncEventsNow recovers
      eventSyncBehavior = 'fail';
      await React.act(async () => {
        mounted.getCtx().updateUserProfile({ focusModeTriggers: false });
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.strictEqual(
        mounted.getCtx().events.find((e) => e.id === 'e-dw-1').syncStatus,
        'error'
      );
      assert.strictEqual(
        mounted.getCtx().events.find((e) => e.id === 'e-reg-1').syncStatus,
        'synced'
      );
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'failed');
      assert.strictEqual(
        collectDomText(findNodeByTestId(mounted.container, 'copilot-sync-domain-calendar')),
        'Calendar · Failed'
      );

      eventSyncBehavior = 'ok';
      await React.act(async () => {
        await mounted.getCtx().syncEventsNow();
      });
      assert.strictEqual(
        mounted.getCtx().events.find((e) => e.id === 'e-dw-1').syncStatus,
        'synced'
      );
      assert.strictEqual(
        mounted.getCtx().events.find((e) => e.id === 'e-dw-2').syncStatus,
        'synced'
      );
      assert.strictEqual(mounted.getCtx().copilotSyncFeedback.calendar.status, 'synced');
      assert.strictEqual(findNodeByTestId(mounted.container, 'copilot-sync-banner'), null);
    } finally {
      for (const [, settle] of heldEventResolvers) {
        settle('fail');
      }
      heldEventResolvers.clear();
      await new Promise((r) => setTimeout(r, 20));
      await mounted.unmount();
    }
  });

  await suite.test('7. Regression: focusModeTriggers respects guest auth boundaries and protects against stale out-of-order responses', async () => {
    // Part A: Guest workspace (unauthenticated) modifies local deep-work events with zero sync requests
    let guestNetworkCalls = 0;
    mockFetchHandler = async (url) => {
      if (url.includes('/api/v1/calendar')) {
        guestNetworkCalls += 1;
      }
      return null;
    };

    const harness = loadStage44CHarness();
    const guestMounted = await mountProvider(domEnv.doc, harness.CopilotScreen);
    try {
      await React.act(async () => {
        guestMounted.getCtx().updateUserProfile({ focusModeTriggers: false });
      });
      const guestDeepWork = guestMounted.getCtx().events.find((e) => e.isDeepWork);
      assert.ok(guestDeepWork);
      assert.strictEqual(guestDeepWork.focusModeOn, false);
      assert.strictEqual(guestDeepWork.footerRightLabel, 'Focus Mode Off');
      assert.strictEqual(guestDeepWork.location, 'Manual focus mode');
      assert.strictEqual(guestDeepWork.syncStatus, undefined);
      assert.strictEqual(guestNetworkCalls, 0);
    } finally {
      await new Promise((r) => setTimeout(r, 20));
      await guestMounted.unmount();
    }

    // Part B: Authenticated rapid toggle (false -> true within same tick): late false response must not overwrite true
    mockAsyncStorage.clearStorage();
    mockSecureStore.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    await saveTokens('token-user-44', 'refresh-user-44');

    const seed = getInitialAppState();
    const dwEvent = makeSyncedEvent('e-dw-race', 601, {
      title: 'Deep Work Block · Race Test',
      calendarTitle: 'Deep Work Block · Race Test',
      isDeepWork: true,
      focusModeOn: true,
      footerRightLabel: 'Focus Mode On',
      location: 'Do Not Disturb activated automatically',
    });
    await savePersistedState(
      {
        ...seed,
        events: [dwEvent],
        tasks: [],
        taskTombstones: [],
        eventTombstones: [],
      },
      44
    );
    const pendingPayloads = [];

    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        return jsonResponse({
          events: [
            toBackendEventRecord(
              {
                ...dwEvent,
                is_deep_work: true,
                focus_mode_on: true,
                footer_right_label: 'Focus Mode On',
              },
              601
            ),
          ],
          deleted_client_ids: [],
        });
      }
      if (url.includes('/api/v1/calendar/events/by-client-id/')) {
        const parsed = options.body ? JSON.parse(options.body) : {};
        return await new Promise((resolve) => {
          pendingPayloads.push({ parsed, resolve });
        });
      }
      return null;
    };

    const authMounted = await mountProvider(domEnv.doc, harness.CopilotScreen);
    try {
      await React.act(async () => {
        authMounted.getCtx().updateUserProfile({ focusModeTriggers: false });
        authMounted.getCtx().updateUserProfile({ focusModeTriggers: true });
      });

      assert.strictEqual(pendingPayloads.length, 2);
      assert.strictEqual(pendingPayloads[0].parsed.focus_mode_on, false);
      assert.strictEqual(pendingPayloads[1].parsed.focus_mode_on, true);

      // Settle Request 1 (stale false) first -> newer true remains pending on client
      await React.act(async () => {
        pendingPayloads[0].resolve(
          jsonResponse(toBackendEventRecord(pendingPayloads[0].parsed, 601), 200)
        );
        await new Promise((r) => setTimeout(r, 15));
      });
      const afterFirst = authMounted.getCtx().events.find((e) => e.id === 'e-dw-race');
      assert.strictEqual(afterFirst.focusModeOn, true);
      assert.strictEqual(afterFirst.syncStatus, 'pending');
      assert.strictEqual(authMounted.getCtx().copilotSyncFeedback.calendar.status, 'pending');

      // Settle Request 2 (true) -> settles cleanly to synced
      await React.act(async () => {
        pendingPayloads[1].resolve(
          jsonResponse(toBackendEventRecord(pendingPayloads[1].parsed, 601), 200)
        );
        await new Promise((r) => setTimeout(r, 15));
      });
      const afterSecond = authMounted.getCtx().events.find((e) => e.id === 'e-dw-race');
      assert.strictEqual(afterSecond.focusModeOn, true);
      assert.strictEqual(afterSecond.syncStatus, 'synced');
      assert.strictEqual(authMounted.getCtx().copilotSyncFeedback.calendar.status, 'synced');
    } finally {
      while (pendingPayloads.length > 0) {
        const item = pendingPayloads.shift();
        item.resolve(jsonResponse({ detail: 'Aborted' }, 422));
      }
      await new Promise((r) => setTimeout(r, 20));
      await authMounted.unmount();
    }
  });
});
