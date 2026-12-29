const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const ReactDOMClient = require('react-dom/client');
const ReactDOMServer = require('react-dom/server');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

function createDomStub() {
  const createEl = (tag) => {
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      style: {},
      attributes: new Map(),
      children: [],
      parentNode: null,
      ownerDocument: null,
      setAttribute(name, val) {
        this.attributes.set(name, String(val));
      },
      getAttribute(name) {
        return this.attributes.has(name) ? this.attributes.get(name) : null;
      },
      removeAttribute(name) {
        this.attributes.delete(name);
      },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      insertBefore(node, ref) {
        node.parentNode = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, node);
        else this.children.push(node);
        return node;
      },
      addEventListener() {},
      removeEventListener() {},
      contains() {
        return true;
      },
      getBoundingClientRect() {
        return { left: 20, top: 80, width: 320, height: 60, right: 340, bottom: 140 };
      },
      scrollIntoView() {},
    };
    return el;
  };

  const doc = {
    nodeType: 9,
    createElement: (tag) => {
      const e = createEl(tag);
      e.ownerDocument = doc;
      return e;
    },
    createElementNS: (_ns, tag) => {
      const e = createEl(tag);
      e.ownerDocument = doc;
      return e;
    },
    createTextNode: (text) => ({ nodeType: 3, nodeValue: String(text), parentNode: null }),
    createComment: () => ({ nodeType: 8, parentNode: null }),
    body: createEl('body'),
    documentElement: createEl('html'),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  };

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNavigator = globalThis.navigator;
  const prevHTMLElement = globalThis.HTMLElement;

  const win = {
    document: doc,
    innerWidth: 390,
    innerHeight: 844,
    addEventListener() {},
    removeEventListener() {},
    Event: class Event {},
    HTMLIFrameElement: class HTMLIFrameElement {},
    navigator: { userAgent: 'node' },
  };
  doc.defaultView = win;

  globalThis.window = win;
  globalThis.document = doc;
  globalThis.navigator = win.navigator;
  globalThis.HTMLElement = class HTMLElement {};

  return {
    doc,
    win,
    restore() {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevDocument === undefined) delete globalThis.document;
      else globalThis.document = prevDocument;
      if (prevNavigator === undefined) delete globalThis.navigator;
      else globalThis.navigator = prevNavigator;
      if (prevHTMLElement === undefined) delete globalThis.HTMLElement;
      else globalThis.HTMLElement = prevHTMLElement;
    },
  };
}

function findNode(root, predicate) {
  if (!root || typeof root !== 'object') return null;
  if (predicate(root)) return root;
  const kids = root.children || [];
  for (const k of kids) {
    const found = findNode(k, predicate);
    if (found) return found;
  }
  return null;
}

function findAllNodes(root, predicate, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (predicate(root)) out.push(root);
  for (const k of root.children || []) {
    findAllNodes(k, predicate, out);
  }
  return out;
}

function getTextContent(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if ((node.children || []).length === 0 && typeof node.textContent === 'string') {
    return node.textContent;
  }
  return (node.children || []).map(getTextContent).join('');
}

function flattenStyle(style) {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.filter(Boolean).map(flattenStyle));
  return typeof style === 'object' ? style : {};
}

function loadLearningHarness({
  platformOs = 'android',
  colorScheme = 'dark',
  windowWidth = 390,
  windowHeight = 844,
  insets = { top: 24, bottom: 20, left: 0, right: 0 },
  prefersReducedMotion = false,
  isAuthenticated = true,
  isLoading = false,
  isOnboardingCompleted = true,
  userId = 1,
  segments = ['(tabs)', 'index'],
  querySelectorImpl = null,
} = {}) {
  const srcDir = path.resolve(__dirname, '../src');
  const prevRequire = Module.prototype.require;
  const origTs = require.extensions['.ts'];
  const origTsx = require.extensions['.tsx'];

  const compileHook = (mod, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        allowJs: true,
      },
      fileName: filename,
    });
    return mod._compile(transpiled.outputText, filename);
  };

  require.extensions['.ts'] = compileHook;
  require.extensions['.tsx'] = compileHook;

  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(srcDir)) delete require.cache[key];
  }

  const routerCalls = [];
  const handlers = new Map();
  const textChangeHandlers = new Map();
  const realDataMutations = { addTask: 0, addEvent: 0, addTransaction: 0, addBill: 0 };
  let activeSegments = segments;
  let authState = {
    isAuthenticated,
    isLoading,
    isOnboardingCompleted,
    currentUser: userId !== null ? { id: userId, email: `u${userId}@test.dev`, full_name: 'Test User' } : null,
  };

  function createHost(tag) {
    return function Host(props) {
      const next = { ...props };
      if (next.testID !== undefined) {
        next['data-testid'] = next.testID;
        delete next.testID;
      }
      if (next.style !== undefined) {
        next['data-style'] = JSON.stringify(flattenStyle(next.style));
        delete next.style;
      }
      if (next.accessibilityLabel !== undefined) {
        next['aria-label'] = next.accessibilityLabel;
        delete next.accessibilityLabel;
      }
      if (next.accessibilityRole !== undefined) {
        next['data-a11y-role'] = next.accessibilityRole;
        delete next.accessibilityRole;
      }
      if (next.accessibilityState !== undefined) {
        next['data-a11y-state'] = JSON.stringify(next.accessibilityState);
        delete next.accessibilityState;
      }
      const key = next['data-testid'] || next['aria-label'];
      if (key && typeof next.onPress === 'function') {
        handlers.set(key, next.onPress);
      }
      if (key && typeof next.onChangeText === 'function') {
        textChangeHandlers.set(key, next.onChangeText);
      }
      for (const k of Object.keys(next)) {
        if (typeof next[k] === 'function' || k === 'hitSlop' || k === 'showsVerticalScrollIndicator' || k === 'contentContainerStyle' || k === 'keyboardShouldPersistTaps' || k === 'pointerEvents' || k === 'numberOfLines' || k === 'collapsable' || k === 'placeholderTextColor') {
          delete next[k];
        }
      }
      return React.createElement(tag, next, props.children);
    };
  }

  const mockRn = {
    Platform: {
      OS: platformOs,
      select: (map) => map[platformOs] ?? map.default,
    },
    StyleSheet: {
      hairlineWidth: 1,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      create: (s) => s,
    },
    View: React.forwardRef((props, ref) => {
      if (ref && typeof ref === 'object') {
        ref.current = {
          measureInWindow: (cb) => cb(16, 120, 320, 64),
        };
      }
      return createHost('rn-view')(props);
    }),
    Text: createHost('rn-text'),
    TextInput: createHost('rn-input'),
    Pressable: (props) => {
      const styleVal = typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
      return createHost('rn-pressable')({ ...props, style: styleVal });
    },
    ScrollView: createHost('rn-scroll'),
    Animated: {
      View: createHost('rn-animated-view'),
      Text: createHost('rn-animated-text'),
      Value: function MockVal(v) {
        this._value = v;
        this.setValue = (n) => { this._value = n; };
        this.interpolate = () => 0;
      },
      timing: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      spring: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      parallel: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      sequence: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      loop: () => ({ start: () => {}, stop: () => {} }),
    },
    Keyboard: {
      addListener: () => ({ remove: () => {} }),
    },
    Easing: { cubic: (t) => t, out: (f) => f },
    useColorScheme: () => colorScheme,
    useWindowDimensions: () => ({ width: windowWidth, height: windowHeight }),
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => prefersReducedMotion,
      addEventListener: () => ({ remove: () => {} }),
    },
  };
  mockRn.Animated.Value.prototype.interpolate = () => 0;

  const mockIcons = new Proxy({}, {
    get: (_t, prop) => (props) =>
      React.createElement('rn-icon', { 'data-icon': String(prop), 'data-color': props?.color }),
  });

  Module.prototype.require = function patchedRequire(request) {
    if (request === 'react-native') return mockRn;
    if (request === 'lucide-react-native') return mockIcons;
    if (request === 'expo-router') {
      return {
        useRouter: () => ({
          push: (to) => routerCalls.push({ method: 'push', to }),
          replace: (to) => routerCalls.push({ method: 'replace', to }),
        }),
        useSegments: () => activeSegments,
        useLocalSearchParams: () => ({}),
      };
    }
    if (request === 'react-native-safe-area-context') {
      return { useSafeAreaInsets: () => insets };
    }
    if (request === '@react-native-async-storage/async-storage') {
      const store = mockAsyncStorage.getStorage();
      const adapter = {
        getItem: async (k) => (store.has(k) ? store.get(k) : null),
        setItem: async (k, v) => { store.set(k, String(v)); },
        removeItem: async (k) => { store.delete(k); },
        clear: async () => { store.clear(); },
        getAllKeys: async () => Array.from(store.keys()),
      };
      return { __esModule: true, default: adapter, ...adapter };
    }
    if (request.endsWith('LifeOSLogoMark')) {
      return { LifeOSLogoMark: () => React.createElement('rn-logo', { 'data-testid': 'lifeos-logo' }) };
    }
    if (request.endsWith('LifeOSContext')) {
      return {
        useLifeOS: () => ({
          ...authState,
          addTask: () => { realDataMutations.addTask += 1; },
          addEvent: () => { realDataMutations.addEvent += 1; },
          addTransaction: () => { realDataMutations.addTransaction += 1; },
          addBill: () => { realDataMutations.addBill += 1; },
        }),
      };
    }
    return prevRequire.apply(this, arguments);
  };

  try {
    const learningService = require(path.join(srcDir, 'services/learningService.ts'));
    const learningContent = require(path.join(srcDir, 'data/learningContent.ts'));
    const { ThemeProvider } = require(path.join(srcDir, 'context/ThemeContext.tsx'));
    const { LearningProvider, useLearning } = require(path.join(srcDir, 'context/LearningContext.tsx'));
    const { LearningSystemHost } = require(path.join(srcDir, 'components/learning/LearningSystemHost.tsx'));
    const { SpotlightAnchor } = require(path.join(srcDir, 'components/learning/SpotlightAnchor.tsx'));

    if (querySelectorImpl && globalThis.document) {
      globalThis.document.querySelector = querySelectorImpl;
    }

    return {
      learningService,
      learningContent,
      ThemeProvider,
      LearningProvider,
      useLearning,
      LearningSystemHost,
      SpotlightAnchor,
      routerCalls,
      handlers,
      textChangeHandlers,
      realDataMutations,
      setAuthState: (patch) => { authState = { ...authState, ...patch }; },
      setSegments: (next) => { activeSegments = next; },
    };
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = origTs;
    require.extensions['.tsx'] = origTsx;
  }
}

async function flush() {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 15));
  await Promise.resolve();
}

test('LifeOS Interactive Learning System Suite', async (suite) => {
  suite.beforeEach(() => {
    mockAsyncStorage.clearStorage();
  });

  await suite.test('1. First-time user sees WelcomeExperienceModal, continues to step 2, and starts Dashboard walkthrough', async () => {
    const dom = createDomStub();
    try {
      const h = loadLearningHarness({ platformOs: 'android', userId: 101 });
      const container = dom.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);

      await React.act(async () => {
        root.render(
          React.createElement(
            h.ThemeProvider,
            { preference: 'dark', forcedViewportWidth: 390, storage: null },
            React.createElement(
              h.LearningProvider,
              null,
              React.createElement(h.SpotlightAnchor, { id: 'dashboard-top-bar' }, React.createElement('rn-view', { 'data-testid': 'dashboard-top-bar' })),
              React.createElement(h.LearningSystemHost)
            )
          )
        );
        await flush();
      });

      assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'welcome-experience-modal'));
      assert.ok(getTextContent(container).includes('Welcome to LifeOS'));

      await React.act(async () => {
        h.handlers.get('welcome-continue-btn')();
        await flush();
      });
      assert.ok(getTextContent(container).includes('How would you like to start?'));

      await React.act(async () => {
        h.handlers.get('welcome-start-walkthrough-btn')();
        await flush();
      });

      assert.equal(findNode(container, (n) => n.getAttribute?.('data-testid') === 'welcome-experience-modal'), null);
      assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'interactive-tutorial-overlay'));
      assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'tutorial-spotlight-ring'));
      assert.ok(getTextContent(container).includes('Step 1 of 5'));

      await React.act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });

  await suite.test('2. Returning user does not see WelcomeExperienceModal again', async () => {
    const { saveLearningProgress, createDefaultLearningProgress, markWelcomeComplete } = require('../build-tests/src/services/learningService');
    await saveLearningProgress(markWelcomeComplete(createDefaultLearningProgress()), 202);

    const dom = createDomStub();
    try {
      const h = loadLearningHarness({ platformOs: 'android', userId: 202 });
      const container = dom.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);

      await React.act(async () => {
        root.render(
          React.createElement(
            h.ThemeProvider,
            { preference: 'light', forcedViewportWidth: 390, storage: null },
            React.createElement(h.LearningProvider, null, React.createElement(h.LearningSystemHost))
          )
        );
        await flush();
      });

      assert.equal(findNode(container, (n) => n.getAttribute?.('data-testid') === 'welcome-experience-modal'), null);
      assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'floating-help-centre-btn'));

      await React.act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });

  await suite.test('3. Skipping welcome and skipping a module tutorial preserves state for resume', async () => {
    const dom = createDomStub();
    try {
      const h = loadLearningHarness({ platformOs: 'web', userId: 303 });
      let ctxApi = null;
      const Capture = () => { ctxApi = h.useLearning(); return null; };
      const container = dom.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);

      await React.act(async () => {
        root.render(
          React.createElement(
            h.ThemeProvider,
            { preference: 'dark', forcedViewportWidth: 390, storage: null },
            React.createElement(h.LearningProvider, null, React.createElement(Capture), React.createElement(h.LearningSystemHost))
          )
        );
        await flush();
      });

      await React.act(async () => {
        h.handlers.get('welcome-skip-btn')();
        await flush();
      });
      assert.equal(ctxApi.progress.welcomeSeen, true);
      assert.equal(ctxApi.progress.welcomeSkipped, true);

      await React.act(async () => {
        ctxApi.startTutorial('tasks');
        await flush();
      });
      await React.act(async () => {
        ctxApi.nextStep();
        ctxApi.nextStep();
        await flush();
      });
      await React.act(async () => {
        h.handlers.get('tutorial-skip-btn')();
        await flush();
      });
      assert.equal(ctxApi.progress.activeTutorialId, null);
      assert.equal(ctxApi.progress.modules.tasks.status, 'skipped');
      assert.equal(ctxApi.progress.modules.tasks.currentStepIndex, 2);

      // Resume brings user back to step 3 (index 2)
      await React.act(async () => {
        ctxApi.startTutorial('tasks', { resume: true });
        await flush();
      });
      assert.equal(ctxApi.progress.modules.tasks.currentStepIndex, 2);
      assert.ok(getTextContent(container).includes('Step 3 of 7'));

      await React.act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });

  await suite.test('4. Tasks, Calendar, Finance, and Copilot hands-on sandboxes complete cleanly with zero real data mutations', async () => {
    const dom = createDomStub();
    try {
      const h = loadLearningHarness({ platformOs: 'android', userId: 404 });
      let ctxApi = null;
      const Capture = () => { ctxApi = h.useLearning(); return null; };
      const container = dom.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);

      await React.act(async () => {
        root.render(
          React.createElement(
            h.ThemeProvider,
            { preference: 'dark', forcedViewportWidth: 390, storage: null },
            React.createElement(h.LearningProvider, null, React.createElement(Capture), React.createElement(h.LearningSystemHost))
          )
        );
        await flush();
      });

      // Dismiss welcome
      await React.act(async () => { ctxApi.dismissWelcome(false); await flush(); });

      for (const modDef of h.learningContent.TUTORIAL_MODULES) {
        await React.act(async () => { ctxApi.startTutorial(modDef.id, { resume: false }); await flush(); });
        for (let i = 0; i < modDef.steps.length; i++) {
          const step = modDef.steps[i];
          if (step.practiceKind === 'task_save_preview') {
            await React.act(async () => { h.handlers.get('sandbox-task-save-btn')?.(); await flush(); });
            assert.ok(getTextContent(container).includes('Saved in Practice Sandbox'));
          }
          if (step.practiceKind === 'task_complete_check') {
            await React.act(async () => { h.handlers.get('sandbox-task-complete-btn')?.(); await flush(); });
          }
          if (step.practiceKind === 'calendar_save_preview') {
            await React.act(async () => { h.handlers.get('sandbox-event-save-btn')?.(); await flush(); });
          }
          if (step.practiceKind === 'finance_log_expense') {
            await React.act(async () => { h.handlers.get('sandbox-expense-save-btn')?.(); await flush(); });
            assert.ok(getTextContent(container).includes('real balance untouched'));
          }
          if (step.practiceKind === 'copilot_try_prompt') {
            await React.act(async () => { h.handlers.get('sandbox-copilot-prompt-btn')?.(); await flush(); });
          }
          if (step.practiceKind === 'copilot_approval_demo') {
            await React.act(async () => { h.handlers.get('sandbox-copilot-confirm-btn')?.(); await flush(); });
            assert.ok(getTextContent(container).includes('Status: Confirmed (Practice)'));
          }
          if (step.practiceKind === 'quick_actions_quiz') {
            await React.act(async () => { h.handlers.get('sandbox-qa-correct')?.(); await flush(); });
            assert.ok(getTextContent(container).includes('Correct!'));
          }
          await React.act(async () => { ctxApi.nextStep(); await flush(); });
        }
        assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'tutorial-completion-card'));
        assert.equal(ctxApi.progress.modules[modDef.id].status, 'completed');
      }

      // All 7 completed and zero real user data modified
      assert.equal(ctxApi.completedCount, 7);
      assert.equal(ctxApi.completionPercentage, 100);
      assert.deepEqual(h.realDataMutations, { addTask: 0, addEvent: 0, addTransaction: 0, addBill: 0 });

      // Replay single module resets only that module
      await React.act(async () => { ctxApi.replayTutorial('finance'); await flush(); });
      assert.equal(ctxApi.progress.modules.finance.status, 'in_progress');
      assert.equal(ctxApi.progress.modules.finance.currentStepIndex, 0);
      assert.equal(ctxApi.progress.modules.tasks.status, 'completed');

      await React.act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });

  await suite.test('5. Contextual Help Centre tracks active module, opens FAQ & Copilot questions, and supports Replay Introduction', async () => {
    const dom = createDomStub();
    try {
      const h = loadLearningHarness({ platformOs: 'web', userId: 505, segments: ['(tabs)', 'finance'] });
      let ctxApi = null;
      const Capture = () => { ctxApi = h.useLearning(); return null; };
      const container = dom.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);

      await React.act(async () => {
        root.render(
          React.createElement(
            h.ThemeProvider,
            { preference: 'light', forcedViewportWidth: 1200, storage: null },
            React.createElement(h.LearningProvider, null, React.createElement(Capture), React.createElement(h.LearningSystemHost))
          )
        );
        await flush();
      });

      await React.act(async () => { ctxApi.dismissWelcome(false); await flush(); });
      await React.act(async () => { h.handlers.get('floating-help-centre-btn')(); await flush(); });

      assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'contextual-help-centre-modal'));
      assert.ok(getTextContent(container).includes('Current Screen · Finance & Budgets'));

      await React.act(async () => { h.handlers.get('help-centre-tab-faq')(); await flush(); });
      assert.ok(getTextContent(container).includes('Do tutorial practice exercises change my real data?'));

      await React.act(async () => { h.handlers.get('help-centre-tab-copilot')(); await flush(); });
      await React.act(async () => { h.handlers.get('help-centre-copilot-q-cp-fin-1')(); await flush(); });
      assert.ok(h.routerCalls.some((c) => c.to.startsWith('/copilot?prompt=')));

      await React.act(async () => { h.handlers.get('floating-help-centre-btn')(); await flush(); });
      await React.act(async () => { h.handlers.get('help-centre-replay-intro-btn')(); await flush(); });
      assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'welcome-experience-modal'));

      await React.act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });

  await suite.test('6. Persistence, legacy migration, corrupt-JSON recovery, logout, and account switching isolation', async () => {
    const svc = require('../build-tests/src/services/learningService');

    // Legacy migration
    mockAsyncStorage.setRaw(svc.LEGACY_APP_TOUR_STORAGE_KEY, '1');
    const migrated = await svc.loadLearningProgress(1);
    assert.equal(migrated.welcomeSeen, true);

    // Corrupt JSON recovery
    mockAsyncStorage.setRaw(svc.getLearningStorageKey(2), '{not valid json!!!');
    const recovered = await svc.loadLearningProgress(2);
    assert.equal(recovered.welcomeSeen, false);
    assert.equal(recovered.modules.tasks.status, 'not_started');

    // Per-user isolation
    let u1 = svc.startModuleTutorial(svc.createDefaultLearningProgress(), 'tasks');
    u1 = svc.advanceTutorialStep(u1, 'tasks', 2, 's1');
    u1 = svc.advanceTutorialStep(u1, 'tasks', 2, 's2');
    await svc.saveLearningProgress(u1, 'alice');

    const u2Loaded = await svc.loadLearningProgress('bob');
    assert.equal(u2Loaded.modules.tasks.status, 'not_started');
    assert.equal(u2Loaded.welcomeSeen, true); // legacy key still migrated cleanly when absent

    const u1Loaded = await svc.loadLearningProgress('alice');
    assert.equal(u1Loaded.modules.tasks.status, 'completed');

    // Live UI logout + account switching isolation
    mockAsyncStorage.clearStorage();
    const dom = createDomStub();
    try {
      const h = loadLearningHarness({ platformOs: 'android', userId: 801 });
      let ctxApi = null;
      let forceRender = null;
      const Capture = () => { ctxApi = h.useLearning(); return null; };
      const Shell = () => {
        const [, setTick] = React.useState(0);
        forceRender = () => setTick((t) => t + 1);
        return React.createElement(
          h.ThemeProvider,
          { preference: 'dark', forcedViewportWidth: 390, storage: null },
          React.createElement(
            h.LearningProvider,
            null,
            React.createElement(Capture),
            React.createElement(h.LearningSystemHost)
          )
        );
      };
      const container = dom.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);

      await React.act(async () => { root.render(React.createElement(Shell)); await flush(); });
      assert.equal(ctxApi.welcomeVisible, true);

      await React.act(async () => { ctxApi.startTutorial('tasks'); await flush(); });
      assert.equal(ctxApi.progress.activeTutorialId, 'tasks');

      // Logout hides overlays and clears active tutorial
      h.setAuthState({ isAuthenticated: false, currentUser: null });
      await React.act(async () => { forceRender(); await flush(); });
      assert.equal(ctxApi.welcomeVisible, false);
      assert.equal(ctxApi.progress.activeTutorialId, null);

      // Login as a different account (user 802) shows fresh welcome, not user 801's progress
      h.setAuthState({
        isAuthenticated: true,
        currentUser: { id: 802, email: 'u802@test.dev', full_name: 'Second User' },
      });
      await React.act(async () => { forceRender(); await flush(); });
      assert.equal(ctxApi.welcomeVisible, true);
      assert.equal(ctxApi.progress.modules.tasks.status, 'not_started');

      await React.act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }

    // Route mapping
    assert.equal(svc.resolveModuleFromRoute(['(tabs)', 'tasks']), 'tasks');
    assert.equal(svc.resolveModuleFromRoute(['(tabs)', 'calendar']), 'calendar');
    assert.equal(svc.resolveModuleFromRoute(['(tabs)', 'finance']), 'finance');
    assert.equal(svc.resolveModuleFromRoute(['copilot']), 'copilot');
    assert.equal(svc.resolveModuleFromRoute(['(tabs)', 'profile']), 'profile');
    assert.equal(svc.resolveModuleFromRoute(['(tabs)', 'index']), 'dashboard');
  });

  await suite.test('7. Desktop vs Mobile web target resolution and Copilot hidden Help button', async () => {
    const dom = createDomStub();
    try {
      const h = loadLearningHarness({
        platformOs: 'web',
        windowWidth: 1200,
        userId: 707,
        segments: ['copilot'],
      });
      const container = dom.doc.createElement('div');
      const root = ReactDOMClient.createRoot(container);

      await React.act(async () => {
        root.render(
          React.createElement(
            h.ThemeProvider,
            { preference: 'dark', forcedViewportWidth: 1200, storage: null },
            React.createElement(h.LearningProvider, null, React.createElement(h.LearningSystemHost))
          )
        );
        await flush();
      });

      // On /copilot, FloatingHelpButton is hidden (CopilotTopBar renders ?)
      assert.equal(findNode(container, (n) => n.getAttribute?.('data-testid') === 'floating-help-centre-btn'), null);

      // Verify Tasks module includes both mobile & desktop add button targets
      const tasksMod = h.learningContent.getTutorialModuleById('tasks');
      const addStep = tasksMod.steps.find((s) => s.id === 'tasks-add-button');
      assert.ok(addStep.targetIds.includes('tasks-add-fab'));
      assert.ok(addStep.targetIds.includes('tasks-desktop-add-btn'));

      await React.act(async () => { root.unmount(); });
    } finally {
      dom.restore();
    }
  });

  await suite.test('8. Copilot learning assistance returns accurate LifeOS guidance without mutating state', () => {
    const {
      recognizeAssistantIntent,
      getCopilotLearningAnswer,
      generateAssistantResponse,
    } = require('../build-tests/src/services/assistantService');

    const questions = [
      ['How do I create a task?', 'Remind me (Alarm)'],
      ['How do I schedule an event?', 'overlaps'],
      ['How do I track expenses?', 'Edit budget'],
      ['How do I organise my day?', 'Today’s Focus'],
      ['What does this dashboard information mean?', 'Morning Briefing'],
    ];

    const emptySnapshot = {
      userName: 'Alex',
      tasks: [],
      priorityTasks: [],
      activeTasksCount: 0,
      completedTasksCount: 0,
      totalTasksCount: 0,
      momentumPercentage: 0,
      events: [],
      meetingsCount: 0,
      bills: [],
      subscriptions: [],
      budgetLimit: 2000,
      currentSpending: 0,
      monthlyIncome: 0,
      netSavings: 0,
      isAuthenticated: true,
      isHydrated: true,
    };

    for (const [q, expectedSnippet] of questions) {
      assert.equal(recognizeAssistantIntent(q), 'lifeos_help', `Expected lifeos_help for: ${q}`);
      const answer = getCopilotLearningAnswer(q);
      assert.ok(answer && answer.includes(expectedSnippet), `Missing "${expectedSnippet}" in answer for: ${q}`);
      const reply = generateAssistantResponse(q, emptySnapshot, '9:00 AM');
      assert.equal(reply.bentoAction, undefined, 'Help response must never attach auto-mutating Bento actions');
      assert.ok(reply.text.includes(expectedSnippet));
    }

    // Existing analytical & action intents remain unaffected
    assert.equal(recognizeAssistantIntent('How is my budget looking this month?'), 'spending_and_budget');
    assert.equal(recognizeAssistantIntent('Help me organize my week'), 'organize_week');
    assert.equal(recognizeAssistantIntent('Please check off the task'), 'propose_complete_task');
  });

  await suite.test('9. Safe outside LearningProvider and Android SSR renders cleanly with reduced motion', () => {
    const h = loadLearningHarness({ platformOs: 'android', prefersReducedMotion: true });
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        h.ThemeProvider,
        { preference: 'light', forcedViewportWidth: 390, storage: null },
        React.createElement(
          h.SpotlightAnchor,
          { id: 'safe-anchor' },
          React.createElement('rn-text', null, 'Safe child')
        )
      )
    );
    assert.ok(html.includes('Safe child'));
  });
});
