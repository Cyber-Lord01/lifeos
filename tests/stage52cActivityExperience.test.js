const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const React = require('react');
const ReactDOMClient = require('react-dom/client');

const { API_ENDPOINTS } = require('../build-tests/src/constants/api');
const { saveTokens, NativeSecureStoreDriver, setStorageDriver } = require(
  '../build-tests/src/services/tokenStorage'
);
const { LifeOSProvider, useLifeOS } = require(
  '../build-tests/src/context/LifeOSContext'
);
const {
  formatElapsedDuration,
  formatThoughtSummary,
  isSafeHttpUrl,
  applyCorrelatedTraceUpdate,
  pruneOperationTraces,
  MAX_SETTLED_OPERATION_TRACES,
  startChatOperationTrace,
  completeChatOperationTrace,
  failChatOperationTrace,
  cancelChatOperationTrace,
} = require('../build-tests/src/utils/aiActivityTrace');

function flattenStyle(styleProp) {
  if (!styleProp) return {};
  if (Array.isArray(styleProp)) {
    return Object.assign({}, ...styleProp.map(flattenStyle));
  }
  return typeof styleProp === 'object' ? styleProp : {};
}

function collectDomText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return String(node.nodeValue ?? '');
  if (!Array.isArray(node.children)) return '';
  return node.children.map(collectDomText).join('');
}

function findNodeByTestId(node, testId) {
  if (!node || typeof node !== 'object') return null;
  if (node.attributes && node.attributes['data-testid'] === testId) {
    return node;
  }
  if (!Array.isArray(node.children)) return null;
  for (const child of node.children) {
    const found = findNodeByTestId(child, testId);
    if (found) return found;
  }
  return null;
}

function installDomStub() {
  function noopClass() {}

  function makeNode(tag) {
    return {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      nodeName: String(tag).toUpperCase(),
      props: {},
      attributes: {},
      children: [],
      childNodes: [],
      parentNode: null,
      style: {},
      ownerDocument: null,
      HTMLIFrameElement: noopClass,
      activeElement: null,
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        this.props[name] = String(value);
      },
      removeAttribute(name) {
        delete this.attributes[name];
        delete this.props[name];
      },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        this.childNodes.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = this;
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx === -1) {
          this.children.push(child);
          this.childNodes.push(child);
        } else {
          this.children.splice(idx, 0, child);
          this.childNodes.splice(idx, 0, child);
        }
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx !== -1) {
          this.children.splice(idx, 1);
          this.childNodes.splice(idx, 1);
        }
        child.parentNode = null;
        return child;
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
      addEventListener() {},
      removeEventListener() {},
    };
  }

  const doc = makeNode('#document');
  doc.nodeType = 9;
  doc.defaultView = { HTMLIFrameElement: noopClass };
  doc.createElement = (tag) => {
    const node = makeNode(tag);
    node.ownerDocument = doc;
    return node;
  };
  doc.createElementNS = (_ns, tag) => {
    const node = makeNode(tag);
    node.ownerDocument = doc;
    return node;
  };
  doc.createTextNode = (text) => ({
    nodeType: 3,
    nodeValue: String(text),
    textContent: String(text),
    parentNode: null,
    ownerDocument: doc,
  });
  doc.createComment = (text) => ({
    nodeType: 8,
    nodeValue: String(text),
    parentNode: null,
    ownerDocument: doc,
  });

  const rootNode = doc.createElement('div');
  const prevWindow = global.window;
  const prevDocument = global.document;
  const prevNode = global.Node;
  const prevElement = global.Element;
  const prevSelf = global.self;
  const prevActEnv = global.IS_REACT_ACT_ENVIRONMENT;

  const win = {
    document: doc,
    HTMLIFrameElement: noopClass,
    addEventListener() {},
    removeEventListener() {},
  };

  global.window = win;
  global.self = win;
  global.document = doc;
  global.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
  global.Element = function Element() {};
  global.IS_REACT_ACT_ENVIRONMENT = true;

  return {
    rootNode,
    restore() {
      global.window = prevWindow;
      global.self = prevSelf;
      global.document = prevDocument;
      global.Node = prevNode;
      global.Element = prevElement;
      global.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    },
  };
}

function loadStage52cHarness(options = {}) {
  const prevRequire = Module.prototype.require;
  const prevCompileTs = require.extensions['.ts'];
  const prevCompileTsx = require.extensions['.tsx'];

  let reduceMotionEnabled = Boolean(options.initialReduceMotion);
  const reduceMotionListeners = new Set();
  const startedLoops = [];
  const stoppedLoops = [];
  const openedUrls = [];
  const pressHandlers = new Map();

  function FakeAnimatedValue(initial) {
    this._value = initial;
    this.setValue = (v) => {
      this._value = v;
    };
  }

  function toDomProps(props) {
    const out = {};
    if (props.testID) out['data-testid'] = props.testID;
    if (props.accessibilityRole) out['data-accessibility-role'] = props.accessibilityRole;
    if (props.accessibilityLabel) out['data-accessibility-label'] = props.accessibilityLabel;
    if (props.accessibilityLiveRegion) {
      out['data-accessibility-live-region'] = props.accessibilityLiveRegion;
    }
    if (props.accessibilityState) {
      out['data-accessibility-expanded'] = String(Boolean(props.accessibilityState.expanded));
    }
    if (props.accessibilityElementsHidden !== undefined) {
      out['data-accessibility-hidden'] = String(props.accessibilityElementsHidden);
    }
    if (props.style !== undefined) {
      const flat = flattenStyle(props.style);
      if (flat.borderRadius !== undefined) out['data-border-radius'] = String(flat.borderRadius);
      if (flat.opacity !== undefined) {
        out['data-opacity'] =
          flat.opacity instanceof FakeAnimatedValue
            ? `anim:${flat.opacity._value}`
            : String(flat.opacity);
      }
    }
    return out;
  }

  const mockAnimated = {
    Value: FakeAnimatedValue,
    View: (props) =>
      React.createElement('rn-animated-view', toDomProps(props), props.children || null),
    timing: (val, config) => ({ val, config, type: 'timing' }),
    delay: (ms) => ({ ms, type: 'delay' }),
    sequence: (items) => ({ items, type: 'sequence' }),
    loop: (inner) => {
      const token = {
        inner,
        stopped: false,
        start() {
          startedLoops.push(token);
        },
        stop() {
          token.stopped = true;
          stoppedLoops.push(token);
        },
      };
      return token;
    },
  };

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
    Linking: {
      openURL: async (url) => {
        openedUrls.push(String(url));
      },
    },
    Easing: {
      sin: (t) => t,
      inOut: (fn) => fn,
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => reduceMotionEnabled,
      addEventListener: (event, cb) => {
        if (event === 'reduceMotionChanged') {
          reduceMotionListeners.add(cb);
          return {
            remove: () => {
              reduceMotionListeners.delete(cb);
            },
          };
        }
        return { remove: () => {} };
      },
    },
    Animated: mockAnimated,
    AppState: {
      addEventListener: () => ({ remove: () => {} }),
    },
    View: (props) =>
      React.createElement('rn-view', toDomProps(props), props.children || null),
    Text: (props) =>
      React.createElement('rn-text', toDomProps(props), props.children || null),
    ScrollView: React.forwardRef((props, ref) => {
      if (ref && typeof ref === 'object') {
        ref.current = { scrollToEnd: () => {} };
      }
      return React.createElement('rn-scrollview', null, props.children || null);
    }),
    KeyboardAvoidingView: (props) =>
      React.createElement('rn-kav', null, props.children || null),
    Pressable: (props) => {
      if (props.testID) {
        pressHandlers.set(props.testID, {
          onPress: props.onPress,
          disabled: Boolean(props.disabled),
        });
      }
      const domProps = toDomProps(props);
      return React.createElement(
        'rn-pressable',
        domProps,
        typeof props.children === 'function'
          ? props.children({ pressed: false })
          : props.children || null
      );
    },
    TextInput: () => React.createElement('rn-textinput', null),
    Image: () => React.createElement('rn-image', null),
    ActivityIndicator: () => React.createElement('rn-activity', null),
  };

  const mockSafeArea = {
    SafeAreaView: (props) => React.createElement('rn-safeareaview', null, props.children || null),
  };
  const mockExpoRouter = {
    useRouter: () => ({ canGoBack: () => false, back: () => {}, replace: () => {}, push: () => {} }),
    Redirect: (props) => React.createElement('rn-redirect', { 'data-href': props.href }),
  };

  const chatStreamingExports = require('../build-tests/src/utils/chatStreaming');
  const aiActivityTraceExports = require('../build-tests/src/utils/aiActivityTrace');
  const lifeOsContextExports = require('../build-tests/src/context/LifeOSContext');
  const themeExports = require('../build-tests/src/constants/theme');

  Module.prototype.require = function (modulePath) {
    if (modulePath === 'react-native') return mockRn;
    if (modulePath === 'react-native-safe-area-context') return mockSafeArea;
    if (modulePath === 'expo-router') return mockExpoRouter;
    if (modulePath === 'lucide-react-native') return mockIcons;
    if (
      modulePath === '../context/LifeOSContext' ||
      modulePath === '../../context/LifeOSContext'
    ) {
      return lifeOsContextExports;
    }
    if (
      modulePath === '../utils/chatStreaming' ||
      modulePath === '../../utils/chatStreaming'
    ) {
      return chatStreamingExports;
    }
    if (
      modulePath === '../utils/aiActivityTrace' ||
      modulePath === '../../utils/aiActivityTrace'
    ) {
      return aiActivityTraceExports;
    }
    if (
      modulePath === '../constants/theme' ||
      modulePath === '../../constants/theme'
    ) {
      return themeExports;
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
    const modulesToClear = [
      '../src/app/copilot.tsx',
      '../src/components/copilot/CopilotActivityIndicator.tsx',
      '../src/components/copilot/AIActivityLoader.tsx',
      '../src/components/copilot/AIThinkingTrace.tsx',
      '../src/components/copilot/CopilotMessageItem.tsx',
      '../src/components/copilot/MarkdownMessageText.tsx',
      '../src/components/copilot/PendingTaskActionCard.tsx',
      '../src/components/copilot/CopilotHeroSection.tsx',
      '../src/components/copilot/CopilotTopBar.tsx',
      '../src/components/copilot/CopilotInputDock.tsx',
      '../src/components/copilot/ProactiveInsightBanner.tsx',
    ];
    for (const modPath of modulesToClear) {
      try {
        delete require.cache[require.resolve(modPath)];
      } catch {
        // Ignore uncached modules
      }
    }

    const aiActivityLoaderExports = require('../src/components/copilot/AIActivityLoader.tsx');
    const { AIThinkingTrace } = require('../src/components/copilot/AIThinkingTrace.tsx');
    const copilotModule = require('../src/app/copilot.tsx');

    return {
      ...aiActivityLoaderExports,
      AIThinkingTrace,
      CopilotScreen: copilotModule.default,
      getStartedLoops: () => startedLoops,
      getStoppedLoops: () => stoppedLoops,
      getOpenedUrls: () => openedUrls,
      getPressHandler: (id) => pressHandlers.get(id),
      resetLoopTracking: () => {
        startedLoops.length = 0;
        stoppedLoops.length = 0;
      },
      emitReduceMotionChanged: (enabled) => {
        reduceMotionEnabled = Boolean(enabled);
        reduceMotionListeners.forEach((cb) => cb(reduceMotionEnabled));
      },
      getReduceMotionListenerCount: () => reduceMotionListeners.size,
    };
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = prevCompileTs;
    require.extensions['.tsx'] = prevCompileTsx;
  }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAiPayload(reply, extra = {}) {
  return {
    request_id: `req-${Math.random().toString(36).slice(2, 8)}`,
    user_id: 101,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    reply,
    finish_reason: 'stop',
    privacy_level: 1,
    privacy_sanitized: false,
    ephemeral_mode: false,
    persisted: false,
    usage: { prompt_tokens: 15, completion_tokens: 40, total_tokens: 55 },
    latency_ms: 140,
    is_mock: false,
    pending_action: null,
    created_at: '2026-11-16T13:45:00Z',
    ...extra,
  };
}

function makePendingTaskProposal(overrides = {}) {
  return {
    action_id: 'act-52c-1',
    action_type: 'create_task',
    status: 'pending',
    expires_at: '2099-12-31T23:59:59Z',
    proposed_task: {
      title: 'Prepare design spec',
      priority: 'high',
      domain: 'work',
      schedule_bucket: 'today',
      due_date: '2026-11-20',
    },
    ...overrides,
  };
}

async function flushReact(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('Stage 5.2C AI Activity Loader & Expandable Thinking Trace Suite', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = null;

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    mockFetchHandler = null;
    global.fetch = async (url, options = {}) => {
      if (mockFetchHandler) {
        return mockFetchHandler(String(url), options);
      }
      return jsonResponse({});
    };
  });

  suite.afterEach(() => {
    global.fetch = originalFetch;
  });

  // ---------------------------------------------------------------------------
  // 1. Loader: Drive (default), Dots, Orbit, Timer Formatting, Reset, Cleanup & Reduced Motion
  // ---------------------------------------------------------------------------
  await suite.test('1. AIActivityLoader supports drive/dots/orbit variants, elapsed timer lifecycle, and reduced motion', async () => {
    assert.strictEqual(formatElapsedDuration(-1), '0.0s');
    assert.strictEqual(formatElapsedDuration(4200), '4.2s');
    assert.strictEqual(formatElapsedDuration(12800), '12.8s');
    assert.strictEqual(formatElapsedDuration(59990), '59.9s');
    assert.strictEqual(formatElapsedDuration(60000), '1m 0.0s');
    assert.strictEqual(formatElapsedDuration(72400), '1m 12.4s');
    assert.strictEqual(formatThoughtSummary(4200), 'Thought for 4.2 seconds');

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const harness = loadStage52cHarness();
    const {
      AIActivityLoader,
      getChevronPixelDelayMs,
      getPixelSchedule,
      ORBIT_PERIMETER_ORDER,
      CENTER_PIXEL_INDEX,
    } = harness;

    const prevSetInterval = global.setInterval;
    const prevClearInterval = global.clearInterval;
    const prevDateNow = Date.now;
    let fakeNow = 1_000_000;
    const activeIntervals = new Map();
    let nextTimerId = 1;
    let clearedIntervals = 0;

    Date.now = () => fakeNow;
    global.setInterval = (cb, ms) => {
      const id = nextTimerId++;
      activeIntervals.set(id, { cb, ms });
      return id;
    };
    global.clearInterval = (id) => {
      if (activeIntervals.delete(id)) {
        clearedIntervals++;
      }
    };

    let unmounted = false;
    try {
      // Chevron & Orbit schedule invariants
      assert.deepStrictEqual(
        Array.from({ length: 9 }, (_, i) => getChevronPixelDelayMs(i)),
        [90, 180, 270, 0, 90, 180, 90, 180, 270]
      );
      assert.deepStrictEqual(ORBIT_PERIMETER_ORDER, [0, 1, 2, 5, 8, 7, 6, 3]);
      assert.strictEqual(getPixelSchedule(CENTER_PIXEL_INDEX, 'orbit').animated, false);

      // Default Drive variant
      await React.act(async () => {
        root.render(
          React.createElement(AIActivityLoader, {
            label: 'Thinking...',
            operationKey: 'op-1',
          })
        );
      });
      const matrixBeforeTick = findNodeByTestId(dom.rootNode, 'pixel-grid-matrix');
      assert.strictEqual(harness.getStartedLoops().length, 10);
      for (let i = 0; i < 9; i++) {
        const cell = findNodeByTestId(dom.rootNode, `pixel-grid-cell-${i}`);
        assert.strictEqual(cell.tagName, 'RN-ANIMATED-VIEW');
        assert.strictEqual(cell.attributes['data-border-radius'], '1');
      }

      // Tick 100ms timer without mutating or restarting pixel loops
      assert.strictEqual(activeIntervals.size, 1);
      const timerEntry = Array.from(activeIntervals.values())[0];
      assert.strictEqual(timerEntry.ms, 100);
      fakeNow += 4_200;
      await React.act(async () => {
        timerEntry.cb();
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '4.2s'
      );
      assert.strictEqual(harness.getStartedLoops().length, 10);
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'pixel-grid-matrix'),
        matrixBeforeTick
      );

      // Timer resets when new operationKey starts and formats >= 60s properly
      await React.act(async () => {
        root.render(
          React.createElement(AIActivityLoader, {
            variant: 'dots',
            label: 'Searching...',
            operationKey: 'op-2',
          })
        );
      });
      assert.ok(clearedIntervals >= 1);
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '0.0s'
      );
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'pixel-grid-cell-0').attributes['data-border-radius'],
        '2'
      );

      fakeNow += 72_400;
      await React.act(async () => {
        Array.from(activeIntervals.values())[0].cb();
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '1m 12.4s'
      );

      // Orbit variant keeps center inactive & animates 8 perimeter cells + shimmer
      harness.resetLoopTracking();
      await React.act(async () => {
        root.render(
          React.createElement(AIActivityLoader, {
            variant: 'orbit',
            label: 'Running tools...',
            operationKey: 'op-3',
          })
        );
      });
      assert.strictEqual(harness.getStartedLoops().length, 9);
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, `pixel-grid-cell-${CENTER_PIXEL_INDEX}`).tagName,
        'RN-VIEW'
      );

      // Reduced motion stops continuous pixel loops while timer stays functional
      harness.resetLoopTracking();
      await React.act(async () => {
        harness.emitReduceMotionChanged(true);
      });
      for (let i = 0; i < 9; i++) {
        const cell = findNodeByTestId(dom.rootNode, `pixel-grid-cell-${i}`);
        assert.strictEqual(cell.tagName, 'RN-VIEW');
        assert.strictEqual(cell.attributes['data-opacity'], '0.22');
      }
      fakeNow += 1_500;
      await React.act(async () => {
        Array.from(activeIntervals.values())[0].cb();
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '1.5s'
      );

      // Finding C: startedAtMs initial anchor, post-mount population & mid-operation re-anchor without recreating interval
      const clearedBeforeReanchor = clearedIntervals;
      await React.act(async () => {
        root.render(
          React.createElement(AIActivityLoader, {
            variant: 'drive',
            label: 'Anchored...',
            operationKey: 'op-anchor',
            startedAtMs: undefined,
          })
        );
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '0.0s'
      );
      const clearedOnOpSwitch = clearedIntervals;
      assert.ok(clearedOnOpSwitch > clearedBeforeReanchor);

      // Populate startedAtMs after initial mount (2.3s earlier) without recreating interval
      const activeTimerIdBefore = Array.from(activeIntervals.keys())[0];
      await React.act(async () => {
        root.render(
          React.createElement(AIActivityLoader, {
            variant: 'drive',
            label: 'Anchored...',
            operationKey: 'op-anchor',
            startedAtMs: fakeNow - 2_300,
          })
        );
      });
      assert.strictEqual(
        clearedIntervals,
        clearedOnOpSwitch,
        'Populating startedAtMs after mount must not recreate interval'
      );
      assert.strictEqual(Array.from(activeIntervals.keys())[0], activeTimerIdBefore);
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '2.3s'
      );

      // Change startedAtMs mid-operation (5.7s earlier) and advance tick cleanly
      await React.act(async () => {
        root.render(
          React.createElement(AIActivityLoader, {
            variant: 'drive',
            label: 'Anchored...',
            operationKey: 'op-anchor',
            startedAtMs: fakeNow - 5_700,
          })
        );
      });
      assert.strictEqual(clearedIntervals, clearedOnOpSwitch);
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '5.7s'
      );
      fakeNow += 300;
      await React.act(async () => {
        Array.from(activeIntervals.values())[0].cb();
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-timer')),
        '6.0s'
      );

      // Unmount cleans timers & listeners
      await React.act(async () => {
        root.unmount();
        unmounted = true;
      });
      assert.strictEqual(activeIntervals.size, 0);
      assert.strictEqual(harness.getReduceMotionListenerCount(), 0);
    } finally {
      if (!unmounted) {
        await React.act(async () => {
          root.unmount();
        });
      }
      Date.now = prevDateNow;
      global.setInterval = prevSetInterval;
      global.clearInterval = prevClearInterval;
      dom.restore();
    }
  });

  // ---------------------------------------------------------------------------
  // 2. AIThinkingTrace: auto expand/collapse, manual choice, 4 presentations, error/cancel/empty & correlation
  // ---------------------------------------------------------------------------
  await suite.test('2. AIThinkingTrace supports auto-expand/collapse, manual toggle persistence, all four presentations, error/cancel/empty states, and correlation isolation', async () => {
    // Finding A: structural HTTP/HTTPS URL validation
    assert.strictEqual(isSafeHttpUrl('https://docs.lifeos.example/guide?a=1'), true);
    assert.strictEqual(isSafeHttpUrl('http://localhost:8000/docs'), true);
    assert.strictEqual(isSafeHttpUrl('https://'), false);
    assert.strictEqual(isSafeHttpUrl('https://not valid with spaces'), false);
    assert.strictEqual(isSafeHttpUrl('javascript:alert(1)'), false);
    assert.strictEqual(isSafeHttpUrl('data:text/html,<script>'), false);
    assert.strictEqual(isSafeHttpUrl('file:///etc/passwd'), false);
    assert.strictEqual(isSafeHttpUrl('/relative/path'), false);

    // Informational #7: pruneOperationTraces bounds settled history while pinning active/awaiting/protected traces
    const syntheticTraces = [];
    for (let i = 0; i < MAX_SETTLED_OPERATION_TRACES + 5; i += 1) {
      syntheticTraces.push(
        completeChatOperationTrace(
          startChatOperationTrace(`settled-${i}`, `u-${i}`, 1000 + i),
          { messageId: `m-${i}` },
          1100 + i
        )
      );
    }
    syntheticTraces.splice(
      1,
      0,
      completeChatOperationTrace(
        startChatOperationTrace('pinned-awaiting', 'u-await', 1050),
        {
          messageId: 'm-await',
          pendingAction: makePendingTaskProposal(),
        },
        1150
      )
    );
    syntheticTraces.splice(2, 0, startChatOperationTrace('pinned-active', 'u-act', 1060));
    const pruned = pruneOperationTraces(syntheticTraces, {
      protectedOperationIds: new Set(['settled-0']),
    });
    assert.ok(pruned.some((t) => t.operationId === 'pinned-awaiting'));
    assert.ok(pruned.some((t) => t.operationId === 'pinned-active'));
    assert.ok(pruned.some((t) => t.operationId === 'settled-0'));
    assert.strictEqual(
      pruned.some((t) => t.operationId === 'settled-1'),
      false,
      'Oldest unpinned settled trace should be evicted first'
    );
    assert.ok(
      pruned.some((t) => t.operationId === `settled-${MAX_SETTLED_OPERATION_TRACES + 4}`)
    );

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const harness = loadStage52cHarness();
    const { AIThinkingTrace } = harness;

    let unmounted = false;
    try {
      // Correlation isolation at model level
      const t1 = startChatOperationTrace('op-a', 'u-1', 1000);
      const t2 = startChatOperationTrace('op-b', 'u-2', 2000);
      const updated = applyCorrelatedTraceUpdate([t1, t2], 'op-a', (tr) =>
        completeChatOperationTrace(tr, { messageId: 'm-1', provider: 'groq', model: 'm', latencyMs: 120 }, 5200)
      );
      assert.strictEqual(updated[0].status, 'completed');
      assert.strictEqual(updated[1].status, 'active');

      // Auto-expand during active work
      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: t1 }));
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-trace-body'), 'Active trace expands automatically');
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-step-status-active'));

      // User manually collapses during active work -> incoming step event MUST NOT override manual collapse
      await React.act(async () => {
        harness.getPressHandler('ai-trace-toggle').onPress();
      });
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'ai-trace-body'), null);

      const t1WithNewStep = {
        ...t1,
        items: [
          ...t1.items,
          {
            id: 'op-a:extra',
            operationId: 'op-a',
            type: 'step',
            title: 'Processing your request',
            status: 'active',
          },
        ],
      };
      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: t1WithNewStep }));
      });
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'ai-trace-body'),
        null,
        'Manual collapse must persist across incoming activity updates'
      );

      // Fresh active operation starts expanded -> auto-collapses on completion -> user can reopen anytime
      const tFresh = startChatOperationTrace('op-fresh', 'u-fresh', 10000);
      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: tFresh }));
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-trace-body'));

      const tFreshDone = completeChatOperationTrace(
        tFresh,
        { messageId: 'm-fresh', provider: 'groq', model: 'openai/gpt-oss-20b', latencyMs: 420 },
        14200
      );
      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: tFreshDone }));
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'ai-trace-header-label')),
        'Thought for 4.2 seconds'
      );
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'ai-trace-body'),
        null,
        'Completed trace must collapse automatically'
      );

      // Reopen manually to inspect all four presentations (Steps, Reasoning, Search, Tool)
      const richTrace = {
        ...tFreshDone,
        items: [
          ...tFreshDone.items,
          {
            id: 'search-1',
            operationId: 'op-fresh',
            type: 'search',
            title: 'Web lookup',
            description: 'Checked official documentation.',
            status: 'completed',
            metadata: { searchQuery: 'lifeos deployment' },
            sources: [
              {
                id: 'src-1',
                title: 'LifeOS Docs',
                domain: 'docs.lifeos.example',
                url: 'https://docs.lifeos.example/guide',
              },
              {
                id: 'src-bad',
                title: 'Unsafe script URI',
                domain: 'invalid',
                url: 'javascript:alert(1)',
              },
            ],
          },
          {
            id: 'tool-1',
            operationId: 'op-fresh',
            type: 'tool',
            title: 'Inspect repository',
            description: 'Read safe workspace metadata.',
            status: 'completed',
            metadata: {
              toolName: 'repo_scan',
              filesAccessed: ['app/copilot.tsx'],
              commandsExecuted: ['npx tsc --noEmit'],
              outcomeLabel: 'Executed',
            },
          },
        ],
      };

      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: richTrace }));
      });
      await React.act(async () => {
        harness.getPressHandler('ai-trace-toggle').onPress();
      });

      assert.ok(findNodeByTestId(dom.rootNode, 'ai-trace-steps'));
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-trace-reasoning'));
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-trace-search'));
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-trace-tools'));
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-step-status-completed'));
      const traceText = collectDomText(dom.rootNode);
      assert.ok(traceText.includes('docs.lifeos.example'));
      assert.ok(traceText.includes('app/copilot.tsx'));
      assert.ok(traceText.includes('npx tsc --noEmit'));

      // Safe http/https link opens; javascript: link is NOT clickable
      await React.act(async () => {
        harness.getPressHandler('ai-trace-source-link-src-1').onPress();
      });
      assert.deepStrictEqual(harness.getOpenedUrls(), ['https://docs.lifeos.example/guide']);
      assert.strictEqual(harness.getPressHandler('ai-trace-source-link-src-bad'), undefined);

      // Failed presentation (never displays completion summary)
      const failedTrace = failChatOperationTrace(
        startChatOperationTrace('op-fail', 'u-fail', 1000),
        'Provider timed out.',
        3500
      );
      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: failedTrace }));
      });
      const failHeader = collectDomText(findNodeByTestId(dom.rootNode, 'ai-trace-header-label'));
      assert.ok(failHeader.includes('Failed'));
      assert.ok(!failHeader.includes('Thought for'));
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-step-status-failed'));

      // Cancelled presentation (marks unfinished steps cancelled, never completed)
      const cancelledTrace = cancelChatOperationTrace(
        startChatOperationTrace('op-cancel', 'u-cancel', 1000),
        'Cancelled by user.',
        2100
      );
      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: cancelledTrace }));
      });
      assert.ok(
        collectDomText(findNodeByTestId(dom.rootNode, 'ai-trace-header-label')).includes('Cancelled')
      );
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-step-status-cancelled'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'ai-step-status-completed'), null);

      // Empty activity state
      const emptyTrace = {
        operationId: 'op-empty',
        status: 'active',
        statusLabel: 'Working...',
        startedAtMs: 0,
        items: [],
      };
      await React.act(async () => {
        root.render(React.createElement(AIThinkingTrace, { trace: emptyTrace }));
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'ai-trace-empty'));

      await React.act(async () => {
        root.unmount();
        unmounted = true;
      });
    } finally {
      if (!unmounted) {
        await React.act(async () => {
          root.unmount();
        });
      }
      dom.restore();
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Chat Integration: Normal, Streaming, Pending Action -> Confirm/Fail, Cancel & Follow-up Isolation
  // ---------------------------------------------------------------------------
  await suite.test('3. CopilotScreen integrates AIActivityLoader and AIThinkingTrace end-to-end across all chat & pending-action flows', async () => {
    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    await saveTokens('tok-52c-chat', 'ref-52c-chat');

    let resolveChat = null;
    let rejectChat = null;
    let confirmMode = 'success';
    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'stage52c@lifeos.dev',
          full_name: 'Tester 52C',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return new Promise((resolve, reject) => {
          const sig = options && options.signal;
          const cleanupSig = () => {
            if (sig && typeof sig.removeEventListener === 'function') {
              sig.removeEventListener('abort', onAbort);
            }
          };
          const onAbort = () => {
            cleanupSig();
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          };
          if (sig && sig.aborted) {
            onAbort();
            return;
          }
          if (sig && typeof sig.addEventListener === 'function') {
            sig.addEventListener('abort', onAbort);
          }
          resolveChat = (reply, extra = {}) => {
            cleanupSig();
            resolve(jsonResponse(makeAiPayload(reply, extra)));
          };
          rejectChat = (err) => {
            cleanupSig();
            reject(err);
          };
        });
      }
      if (url.endsWith('/api/v1/ai/actions/act-52c-1/confirm')) {
        if (confirmMode === 'fail') {
          return jsonResponse({ detail: 'Action rejected.' }, 409);
        }
        return jsonResponse({
          action_id: 'act-52c-1',
          action_type: 'create_task',
          status: 'executed',
          confirmed_at: '2026-11-16T13:46:00Z',
          executed_entity_client_id: 'task-52c-1',
          task: {
            id: 91,
            client_id: 'task-52c-1',
            title: 'Prepare design spec',
            description: null,
            priority: 'high',
            domain: 'work',
            category: 'General',
            project_tag: 'General',
            ritual_time: 'anytime',
            schedule_bucket: 'today',
            show_on_today_view: true,
            is_daily_goal: false,
            is_routine: false,
            is_priority: false,
            completed: false,
            completed_at: null,
            due_date: '2026-11-20T00:00:00Z',
            time_slot: null,
            checklist: [],
            updated_at: '2026-11-16T13:46:00Z',
          },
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
          updated_at: '2026-11-16T13:00:00Z',
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({ timezone: 'UTC', updated_at: '2026-11-16T13:00:00Z' });
      }
      return jsonResponse({});
    };

    const harness = loadStage52cHarness();
    let latestCtx = null;
    function ScreenHarness() {
      latestCtx = useLifeOS();
      return React.createElement(harness.CopilotScreen);
    }

    let unmounted = false;
    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(ScreenHarness)));
        await flushReact(8);
      });

      // A. Normal/Streaming request -> active loader & auto-expanded trace -> collapses after completion
      let req1 = null;
      await React.act(async () => {
        req1 = latestCtx.sendChatMessage('Summarize today');
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'copilot-activity-indicator'));
      assert.ok(findNodeByTestId(dom.rootNode, 'pixel-grid-cell-0'));
      assert.ok(findNodeByTestId(dom.rootNode, 'copilot-activity-timer'));
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'ai-trace-body'),
        null,
        'Expandable trace box is hidden during work'
      );

      await React.act(async () => {
        resolveChat('Focus on architecture review and sprint priorities cleanly today.');
        await req1;
      });
      // Streaming reveal finishes within ~200ms
      await React.act(async () => {
        await new Promise((r) => setTimeout(r, 250));
      });
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'copilot-activity-indicator'), null);
      assert.strictEqual(latestCtx.chatOperationTraces.length, 1);
      assert.strictEqual(latestCtx.chatOperationTraces[0].status, 'completed');
      const firstTraceId = latestCtx.chatOperationTraces[0].operationId;

      // B. Pending action awaiting confirmation -> Confirm -> Executed & completed
      let req2 = null;
      await React.act(async () => {
        req2 = latestCtx.sendChatMessage('Add a task to prepare design spec');
      });
      await React.act(async () => {
        resolveChat('Drafted this task for you to review.', {
          pending_action: makePendingTaskProposal(),
        });
        await req2;
        await new Promise((r) => setTimeout(r, 200));
      });
      assert.strictEqual(latestCtx.chatOperationTraces.length, 2);
      const pendingTrace = latestCtx.chatOperationTraces[1];
      assert.strictEqual(pendingTrace.status, 'awaiting_confirmation');
      assert.ok(pendingTrace.statusLabel.includes('Waiting for your confirmation'));
      const proposalTool = pendingTrace.items.find((i) => i.type === 'tool');
      assert.strictEqual(proposalTool.status, 'pending');
      assert.strictEqual(proposalTool.metadata.outcomeLabel, 'Waiting for your confirmation');
      // First trace stays untouched
      assert.strictEqual(latestCtx.chatOperationTraces[0].operationId, firstTraceId);
      assert.strictEqual(latestCtx.chatOperationTraces[0].status, 'completed');

      // Click Confirm -> backend executes -> trace marks action completed
      await React.act(async () => {
        await new Promise((r) => setTimeout(r, 450));
      });
      confirmMode = 'success';
      await React.act(async () => {
        await harness.getPressHandler('confirm-pending-task-btn').onPress();
        await flushReact(2);
      });
      const confirmedTrace = latestCtx.chatOperationTraces[1];
      assert.strictEqual(confirmedTrace.status, 'completed');
      assert.strictEqual(
        confirmedTrace.items.find((i) => i.type === 'tool').status,
        'completed'
      );
      assert.strictEqual(
        confirmedTrace.items.find((i) => i.type === 'tool').metadata.outcomeLabel,
        'Executed & synced'
      );

      // C. Failed request -> loader stops, failed trace preserved cleanly without success summary
      let req3 = null;
      await React.act(async () => {
        req3 = latestCtx.sendChatMessage('Trigger network failure');
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'copilot-activity-indicator'));
      await React.act(async () => {
        rejectChat(new Error('Network offline'));
        await req3;
      });
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'copilot-activity-indicator'), null);
      assert.strictEqual(latestCtx.chatOperationTraces.length, 3);
      assert.strictEqual(latestCtx.chatOperationTraces[2].status, 'failed');
      assert.strictEqual(latestCtx.chatOperationTraces[2].summaryText, undefined);

      // D. Cancelled request -> loader stops, unfinished steps marked cancelled, preserved in trace list
      await React.act(async () => {
        void latestCtx.sendChatMessage('Trigger cancellation');
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'copilot-activity-indicator'));
      await React.act(async () => {
        latestCtx.cancelActiveChatRequest();
        await flushReact(2);
      });
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'copilot-activity-indicator'), null);
      assert.strictEqual(latestCtx.chatOperationTraces.length, 4);
      assert.strictEqual(latestCtx.chatOperationTraces[3].status, 'cancelled');
      assert.ok(
        latestCtx.chatOperationTraces[3].items.every((i) => i.status !== 'completed')
      );

      // E. New request after previous cancelled/completed requests does NOT inherit stale trace items
      let req5 = null;
      await React.act(async () => {
        req5 = latestCtx.sendChatMessage('Fresh turn');
      });
      assert.strictEqual(latestCtx.chatOperationTraces.length, 5);
      assert.strictEqual(latestCtx.chatOperationTraces[4].status, 'active');
      assert.strictEqual(latestCtx.chatOperationTraces[3].status, 'cancelled');
      await React.act(async () => {
        resolveChat('Fresh reply.');
        await req5;
      });
      assert.strictEqual(latestCtx.chatOperationTraces[4].status, 'completed');
      assert.strictEqual(latestCtx.chatOperationTraces[0].operationId, firstTraceId);

      // Verify bounded settled trace history retains awaiting_confirmation traces even across long sessions
      let holdProposalReq = null;
      await React.act(async () => {
        holdProposalReq = latestCtx.sendChatMessage('Draft an unconfirmed proposal');
      });
      await React.act(async () => {
        resolveChat('Proposal awaiting confirmation.', {
          pending_action: makePendingTaskProposal({ action_id: 'act-52c-pinned' }),
        });
        await holdProposalReq;
      });
      const awaitingTrace = latestCtx.chatOperationTraces.find(
        (t) => t.status === 'awaiting_confirmation'
      );
      assert.ok(awaitingTrace);
      const pinnedOpId = awaitingTrace.operationId;

      for (let t = 0; t < MAX_SETTLED_OPERATION_TRACES + 2; t += 1) {
        let loopReq = null;
        await React.act(async () => {
          loopReq = latestCtx.sendChatMessage(`Turn ${t}`);
        });
        await React.act(async () => {
          resolveChat(`Reply ${t}.`);
          await loopReq;
        });
      }
      const settledAfter = latestCtx.chatOperationTraces.filter(
        (t) => t.status === 'completed' || t.status === 'failed' || t.status === 'cancelled'
      );
      assert.ok(
        settledAfter.length <= MAX_SETTLED_OPERATION_TRACES,
        'Settled trace history must be bounded by MAX_SETTLED_OPERATION_TRACES'
      );
      assert.ok(
        latestCtx.chatOperationTraces.some(
          (t) => t.operationId === pinnedOpId && t.status === 'awaiting_confirmation'
        ),
        'Traces awaiting confirmation must never be evicted by settled-history pruning'
      );

      await React.act(async () => {
        root.unmount();
        unmounted = true;
      });
    } finally {
      if (!unmounted) {
        await React.act(async () => {
          root.unmount();
        });
      }
      dom.restore();
    }
  });
});
