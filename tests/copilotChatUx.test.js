const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const React = require('react');
const ReactDOMClient = require('react-dom/client');

const {
  PROGRESSIVE_REVEAL_INTERVAL_MS,
  computeProgressiveChunkSize,
  findSafeMarkdownRevealIndex,
  selectRelevantPendingAction,
  deriveCopilotActivity,
} = require('../build-tests/src/utils/chatStreaming');

const { API_ENDPOINTS } = require('../build-tests/src/constants/api');
const { saveTokens, NativeSecureStoreDriver, setStorageDriver } = require(
  '../build-tests/src/services/tokenStorage'
);
const { LifeOSProvider, useLifeOS } = require(
  '../build-tests/src/context/LifeOSContext'
);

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
    doc,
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

function installRafStub() {
  const prevRaf = global.requestAnimationFrame;
  const prevCancel = global.cancelAnimationFrame;
  let nextId = 1;
  const pending = new Map();

  global.requestAnimationFrame = (cb) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  };
  global.cancelAnimationFrame = (id) => {
    pending.delete(id);
  };

  return {
    flushFrames() {
      let guard = 0;
      while (pending.size > 0 && guard < 20) {
        guard++;
        const entries = Array.from(pending.entries());
        pending.clear();
        for (const [, cb] of entries) {
          cb(Date.now());
        }
      }
    },
    pendingCount() {
      return pending.size;
    },
    restore() {
      global.requestAnimationFrame = prevRaf;
      global.cancelAnimationFrame = prevCancel;
    },
  };
}

function loadCopilotUxHarness() {
  const prevRequire = Module.prototype.require;
  const prevCompileTs = require.extensions['.ts'];
  const prevCompileTsx = require.extensions['.tsx'];

  const scrollToEndCalls = [];
  let latestVerticalScrollProps = null;
  const appStateListeners = new Set();
  const startedLoops = [];
  const stoppedLoops = [];
  const pressHandlers = new Map();

  function FakeAnimatedValue(initial) {
    this._value = initial;
    this.setValue = (v) => {
      this._value = v;
    };
  }

  const mockAnimated = {
    Value: FakeAnimatedValue,
    View: (props) =>
      React.createElement(
        'rn-animated-view',
        props.testID ? { 'data-testid': props.testID } : null,
        props.children || null
      ),
    timing: (val, config) => ({ val, config, type: 'timing' }),
    delay: (ms) => ({ ms, type: 'delay' }),
    sequence: (items) => ({ items, type: 'sequence' }),
    loop: (inner) => {
      const token = {
        inner,
        start() {
          startedLoops.push(token);
        },
        stop() {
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
    Linking: { openURL: async () => {} },
    Easing: {
      sin: (t) => t,
      inOut: (fn) => fn,
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
    },
    Animated: mockAnimated,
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
      if (props.testID) {
        pressHandlers.set(props.testID, {
          onPress: props.onPress,
          disabled: Boolean(props.disabled),
        });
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
    TextInput: () => React.createElement('rn-textinput', null),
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

  const chatStreamingExports = require('../build-tests/src/utils/chatStreaming');
  const lifeOsContextExports = require('../build-tests/src/context/LifeOSContext');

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
      '../src/components/copilot/CopilotMessageItem.tsx',
      '../src/components/copilot/CopilotActivityIndicator.tsx',
      '../src/components/copilot/AIActivityLoader.tsx',
      '../src/components/copilot/AIThinkingTrace.tsx',
      '../src/components/copilot/AIRecommendationCard.tsx',
      '../src/components/copilot/AIApprovalCard.tsx',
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

    const copilotModule = require('../src/app/copilot.tsx');
    const { CopilotMessageItem } = require(
      '../src/components/copilot/CopilotMessageItem.tsx'
    );
    const { CopilotActivityIndicator } = require(
      '../src/components/copilot/CopilotActivityIndicator.tsx'
    );

    return {
      CopilotScreen: copilotModule.default,
      CopilotMessageItem,
      CopilotActivityIndicator,
      getScrollToEndCalls: () => scrollToEndCalls,
      resetScrollCalls: () => {
        scrollToEndCalls.length = 0;
      },
      getVerticalScrollProps: () => latestVerticalScrollProps,
      getStartedLoopsCount: () => startedLoops.length,
      getStoppedLoopsCount: () => stoppedLoops.length,
      getPressHandler: (id) => pressHandlers.get(id),
      clearPressHandlers: () => pressHandlers.clear(),
      emitAppStateChange: (nextState) => {
        appStateListeners.forEach((cb) => cb(nextState));
      },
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
    latency_ms: 120,
    is_mock: false,
    pending_action: null,
    created_at: '2026-11-15T01:55:00Z',
    ...extra,
  };
}

function makePendingProposal(overrides = {}) {
  return {
    action_id: 'act-ux-1',
    action_type: 'create_task',
    status: 'pending',
    expires_at: '2099-12-31T23:59:59Z',
    proposed_task: {
      title: 'Finalize roadmap',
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

/**
 * Deterministic timer controller for UI streaming tests:
 * intercepts progressive-reveal timeouts (`PROGRESSIVE_REVEAL_INTERVAL_MS`) and
 * `setInterval`/`clearInterval` so streaming reveals advance only when stepped,
 * while leaving `flushReact` (`10ms`) and React scheduler timers untouched.
 */
function installControlledStreamingTimers() {
  const prevSetInterval = global.setInterval;
  const prevClearInterval = global.clearInterval;
  const prevSetTimeout = global.setTimeout;
  const prevClearTimeout = global.clearTimeout;
  const activeIntervals = new Map();
  const pendingRevealTimeouts = new Map();
  let nextId = 1;

  global.setInterval = (cb, ms, ...args) => {
    const id = nextId++;
    const handle = {
      id,
      cb: () => cb(...args),
      ms,
      unref() {
        return this;
      },
    };
    activeIntervals.set(id, handle);
    return handle;
  };
  global.clearInterval = (handleOrId) => {
    const id =
      handleOrId && typeof handleOrId === 'object' ? handleOrId.id : handleOrId;
    activeIntervals.delete(id);
  };

  global.setTimeout = (cb, ms, ...args) => {
    if (ms === PROGRESSIVE_REVEAL_INTERVAL_MS) {
      const id = nextId++;
      const handle = {
        id,
        cb: () => cb(...args),
        ms,
        unref() {
          return this;
        },
      };
      pendingRevealTimeouts.set(id, handle);
      return handle;
    }
    return prevSetTimeout(cb, ms, ...args);
  };
  global.clearTimeout = (handleOrId) => {
    const id =
      handleOrId && typeof handleOrId === 'object' ? handleOrId.id : handleOrId;
    if (pendingRevealTimeouts.delete(id)) {
      return;
    }
    prevClearTimeout(handleOrId);
  };

  return {
    async advanceSteps(count = 1) {
      for (let i = 0; i < count; i += 1) {
        const timeoutEntries = Array.from(pendingRevealTimeouts.values());
        pendingRevealTimeouts.clear();
        for (const entry of timeoutEntries) {
          entry.cb();
        }
        const intervalEntries = Array.from(activeIntervals.values());
        for (const entry of intervalEntries) {
          if (activeIntervals.has(entry.id)) {
            entry.cb();
          }
        }
        await Promise.resolve();
      }
    },
    activeCount: () => activeIntervals.size + pendingRevealTimeouts.size,
    restore() {
      activeIntervals.clear();
      pendingRevealTimeouts.clear();
      global.setInterval = prevSetInterval;
      global.clearInterval = prevClearInterval;
      global.setTimeout = prevSetTimeout;
      global.clearTimeout = prevClearTimeout;
    },
  };
}

function createAbortAwareDeferredResponse(options, assignSettler) {
  return new Promise((resolve, reject) => {
    const sig = options && options.signal;
    const cleanup = () => {
      if (sig && typeof sig.removeEventListener === 'function') {
        sig.removeEventListener('abort', onAbort);
      }
    };
    const onAbort = () => {
      cleanup();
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
    assignSettler(
      (payload) => {
        cleanup();
        resolve(jsonResponse(payload));
      },
      (err) => {
        cleanup();
        reject(err);
      }
    );
  });
}

test('Stage 5.0-M3 Chat Experience & Streaming UX Suite', async (suite) => {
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
  // 1. Progressive chunking & Markdown safety (pure utilities)
  // ---------------------------------------------------------------------------
  await suite.test('1. findSafeMarkdownRevealIndex preserves Markdown links, headings, code blocks, short & long text without loss or duplication', () => {
    const shortReply = 'Done!';
    assert.strictEqual(
      findSafeMarkdownRevealIndex(shortReply, 0, computeProgressiveChunkSize(shortReply.length)),
      shortReply.length
    );

    const mdSample = [
      '# Sprint Summary',
      '',
      'Review [LifeOS Spec](https://lifeos.example.com/docs/m3) and run `npm test` cleanly.',
      '',
      '```ts',
      'const ok = true;',
      '```',
      '',
      '- Shipped progressive rendering',
      '- Preserved task confirmation flow',
    ].join('\n');

    let offset = 0;
    const chunksSeen = [];
    while (offset < mdSample.length) {
      const next = findSafeMarkdownRevealIndex(mdSample, offset, 18);
      assert.ok(next > offset, `Progress must be monotonic (${next} > ${offset})`);
      const slice = mdSample.slice(0, next);
      chunksSeen.push(slice);

      // Must never split inside the Markdown link `[LifeOS Spec](https://...)`
      const hasOpenLink = slice.includes('[LifeOS Spec](');
      if (hasOpenLink) {
        assert.ok(
          slice.includes('[LifeOS Spec](https://lifeos.example.com/docs/m3)'),
          `Markdown link must not be exposed half-open: "${slice}"`
        );
      }

      // Must never expose bare `#` without heading word
      const lastLine = slice.split('\n').pop() || '';
      assert.notStrictEqual(lastLine.trim(), '#');

      offset = next;
    }

    assert.strictEqual(chunksSeen[chunksSeen.length - 1], mdSample);
    assert.ok(chunksSeen.length >= 4, 'Long Markdown should reveal progressively across multiple steps');
  });

  // ---------------------------------------------------------------------------
  // 2. CopilotMessageItem progressive reveal, completion & cleanup
  // ---------------------------------------------------------------------------
  await suite.test('2. CopilotMessageItem reveals long Markdown progressively, emits onStreamComplete, avoids duplicate text, and cleans up timers on unmount', async () => {
    const dom = installDomStub();
    const intervals = installControlledStreamingTimers();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const harness = loadCopilotUxHarness();
    const { CopilotMessageItem } = harness;
    let unmounted = false;

    const longMarkdown = [
      '## Focus Recommendations',
      '',
      'Here is your structured plan for deep work today with clear milestones and review checkpoints.',
      '',
      '```js',
      'const focusMinutes = 90;',
      '```',
      '',
      '- Silence notifications during deep focus',
      '- Review tasks before 4 PM',
    ].join('\n');

    const progressUpdates = [];
    const completedIds = [];

    try {
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-stream-1',
              sender: 'assistant',
              text: longMarkdown,
              timestamp: '02:00 AM',
              isEphemeral: true,
            },
            isStreaming: true,
            onStreamProgress: (id, len) => progressUpdates.push({ id, len }),
            onStreamComplete: (id) => completedIds.push(id),
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
          })
        );
      });

      const initialDomText = collectDomText(dom.rootNode);
      assert.ok(initialDomText.length > 0, 'Initial chunk must appear immediately');
      assert.strictEqual(
        initialDomText.includes('Review tasks before 4 PM'),
        false,
        'Tail of long reply must not appear immediately before progressive ticks'
      );

      // Allow deterministic interval ticks to finish progressive reveal
      await React.act(async () => {
        await intervals.advanceSteps(20);
      });

      assert.deepStrictEqual(completedIds, ['msg-stream-1']);
      assert.ok(progressUpdates.length >= 2);
      const finalText = collectDomText(dom.rootNode);
      assert.ok(finalText.includes('Focus Recommendations'));
      assert.ok(finalText.includes('const focusMinutes = 90;'));
      assert.ok(finalText.includes('Review tasks before 4 PM'));

      // Verify zero duplicate text fragments on completion / re-render when isStreaming=false
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-stream-1',
              sender: 'assistant',
              text: longMarkdown,
              timestamp: '02:00 AM',
              isEphemeral: true,
            },
            isStreaming: false,
            onStreamComplete: (id) => completedIds.push(id),
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
          })
        );
      });
      const occurrences = finalText.split('Review tasks before 4 PM').length - 1;
      assert.strictEqual(occurrences, 1, 'Completed reply text must appear exactly once');
      assert.deepStrictEqual(completedIds, ['msg-stream-1']);

      // Unmount mid-stream on another long message must clean timers without late completions
      completedIds.length = 0;
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-stream-abort',
              sender: 'assistant',
              text: longMarkdown.repeat(3),
              timestamp: '02:01 AM',
              isEphemeral: true,
            },
            isStreaming: true,
            onStreamComplete: (id) => completedIds.push(id),
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
          })
        );
      });
      await React.act(async () => {
        root.unmount();
        unmounted = true;
      });
      assert.strictEqual(intervals.activeCount(), 0, 'Unmount must clear progressive reveal timers');
      await React.act(async () => {
        await intervals.advanceSteps(4);
      });
      assert.deepStrictEqual(completedIds, [], 'Unmounted stream must not fire completion callback');
    } finally {
      if (!unmounted) {
        await React.act(async () => {
          root.unmount();
        });
      }
      intervals.restore();
      dom.restore();
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Truthful Dynamic Activity State & Animated Indicator Cleanup
  // ---------------------------------------------------------------------------
  await suite.test('3. deriveCopilotActivity and CopilotActivityIndicator reflect truthful states without false claims and stop loops cleanly', async () => {
    // Generic thinking while in-flight
    assert.deepStrictEqual(
      deriveCopilotActivity({ isThinking: true }),
      { stage: 'thinking', label: 'Thinking...', isAnimated: true, tone: 'cyan' }
    );

    // Explicit verified operation mappings
    assert.strictEqual(
      deriveCopilotActivity({ isThinking: true, activeOperation: 'tasks_lookup' }).label,
      'Searching your tasks...'
    );
    assert.strictEqual(
      deriveCopilotActivity({ isThinking: true, activeOperation: 'calendar_lookup' }).label,
      'Checking your calendar...'
    );
    assert.strictEqual(
      deriveCopilotActivity({ isThinking: true, activeOperation: 'understanding' }).label,
      'Understanding your request...'
    );

    // Arbitrary reply text mentioning tasks/calendar WITHOUT pendingAction does NOT claim task creation or approval
    const ordinaryReply = {
      id: 'm1',
      sender: 'assistant',
      text: 'Searching your tasks and creating your task next!',
      timestamp: '02:02 AM',
      isEphemeral: true,
    };
    const streamingGeneral = deriveCopilotActivity({
      isThinking: false,
      streamingMessage: ordinaryReply,
    });
    assert.strictEqual(streamingGeneral.stage, 'responding');
    assert.strictEqual(streamingGeneral.label, 'Putting everything together...');

    const finishedOrdinary = deriveCopilotActivity({
      isThinking: false,
      streamingMessage: null,
      latestPendingAction: selectRelevantPendingAction([ordinaryReply]),
    });
    assert.strictEqual(finishedOrdinary.stage, 'idle');

    // Task proposal preparation -> Awaiting approval -> Confirming -> Created -> Cancelled/Error
    const pendingProposalMsg = {
      id: 'm2',
      sender: 'assistant',
      text: 'I drafted this task.',
      timestamp: '02:03 AM',
      isEphemeral: true,
      pendingAction: {
        actionId: 'a1',
        actionType: 'create_task',
        status: 'pending',
        expiresAt: '2099-12-31T23:59:59Z',
        proposedTask: { title: 'Deep focus' },
      },
    };
    assert.strictEqual(
      deriveCopilotActivity({ isThinking: false, streamingMessage: pendingProposalMsg }).label,
      'Preparing your task...'
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        streamingMessage: null,
        latestPendingAction: pendingProposalMsg.pendingAction,
      }).label,
      'Awaiting your approval...'
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...pendingProposalMsg.pendingAction, status: 'confirming' },
      }).label,
      'Creating your task...'
    );
    assert.deepStrictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...pendingProposalMsg.pendingAction, status: 'executed' },
      }),
      { stage: 'completed_task', label: 'Task created', isAnimated: false, tone: 'emerald' }
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...pendingProposalMsg.pendingAction, status: 'cancelled' },
      }).stage,
      'idle'
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...pendingProposalMsg.pendingAction, status: 'error' },
      }).stage,
      'idle'
    );

    // CopilotActivityIndicator starts Animated loops and stops them cleanly on unmount
    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const harness = loadCopilotUxHarness();
    const { CopilotActivityIndicator } = harness;
    let unmounted = false;

    try {
      await React.act(async () => {
        root.render(
          React.createElement(CopilotActivityIndicator, {
            activity: {
              stage: 'thinking',
              label: 'Thinking...',
              isAnimated: true,
              tone: 'cyan',
            },
          })
        );
      });
      assert.ok(collectDomText(dom.rootNode).includes('Thinking...'));
      const startedBefore = harness.getStartedLoopsCount();
      assert.ok(startedBefore >= 2, 'Animated loops should start while active');

      await React.act(async () => {
        root.render(
          React.createElement(CopilotActivityIndicator, {
            activity: {
              stage: 'completed_task',
              label: 'Task created',
              isAnimated: false,
              tone: 'emerald',
            },
          })
        );
      });
      assert.ok(collectDomText(dom.rootNode).includes('Task created'));
      assert.strictEqual(harness.getStoppedLoopsCount(), startedBefore);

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
  // 4. Intelligent Auto-Scroll & User Gesture Yielding
  // ---------------------------------------------------------------------------
  await suite.test('4. Auto-scroll follows near-bottom generation and yields immediately to upward drag gestures without fighting', async () => {
    const dom = installDomStub();
    const raf = installRafStub();
    await saveTokens('tok-ux-scroll', 'ref-ux-scroll');

    let resolveAi = null;
    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'ux@lifeos.dev',
          full_name: 'UX Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return createAbortAwareDeferredResponse(options, (res) => {
          resolveAi = (reply) => res(makeAiPayload(reply));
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
          updated_at: '2026-11-15T01:00:00Z',
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({ timezone: 'UTC', updated_at: '2026-11-15T01:00:00Z' });
      }
      return jsonResponse({});
    };

    const harness = loadCopilotUxHarness();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let unmounted = false;
    let latestCtx = null;
    function ScreenHarness() {
      latestCtx = useLifeOS();
      return React.createElement(harness.CopilotScreen);
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(ScreenHarness)));
        await flushReact(8);
      });

      // Initial empty content size event does not jump
      harness.getVerticalScrollProps().onContentSizeChange(360, 420);
      raf.flushFrames();
      assert.strictEqual(harness.getScrollToEndCalls().length, 0);

      // Start request -> user at bottom follows
      let chatPromise = null;
      await React.act(async () => {
        chatPromise = latestCtx.sendChatMessage('Give me a deep-work plan');
      });
      raf.flushFrames();
      assert.strictEqual(harness.getScrollToEndCalls().length, 1);

      // Resolve long Markdown response
      harness.resetScrollCalls();
      await React.act(async () => {
        resolveAi(
          '# Plan\n\n- Block 9-11 AM for architecture\n- Review design system\n- Complete deliverables before noon'
        );
        await chatPromise;
      });
      raf.flushFrames();
      assert.strictEqual(harness.getScrollToEndCalls().length, 1);

      // Progressive reveal expansion while near bottom continues following
      harness.resetScrollCalls();
      harness.getVerticalScrollProps().onContentSizeChange(360, 900);
      raf.flushFrames();
      assert.strictEqual(harness.getScrollToEndCalls().length, 1);

      // Simulate user beginning upward drag even while STILL within 80px near bottom!
      harness.resetScrollCalls();
      harness.getVerticalScrollProps().onScroll({
        nativeEvent: {
          contentOffset: { y: 300 },
          layoutMeasurement: { height: 600 },
          contentSize: { height: 900 },
        },
      });
      harness.getVerticalScrollProps().onScrollBeginDrag();
      harness.getVerticalScrollProps().onScroll({
        nativeEvent: {
          contentOffset: { y: 270 }, // only 30px upward (< 80px threshold!)
          layoutMeasurement: { height: 600 },
          contentSize: { height: 900 },
        },
      });
      harness.getVerticalScrollProps().onContentSizeChange(360, 1080);
      raf.flushFrames();
      assert.strictEqual(
        harness.getScrollToEndCalls().length,
        0,
        'Upward drag gesture must immediately pause auto-follow without fighting user'
      );

      // Release drag and scroll back to bottom -> resumes auto-follow
      harness.getVerticalScrollProps().onScrollEndDrag();
      harness.getVerticalScrollProps().onScroll({
        nativeEvent: {
          contentOffset: { y: 460 },
          layoutMeasurement: { height: 600 },
          contentSize: { height: 1080 },
        },
      });
      harness.getVerticalScrollProps().onContentSizeChange(360, 1140);
      raf.flushFrames();
      assert.strictEqual(harness.getScrollToEndCalls().length, 1);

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
      raf.restore();
      dom.restore();
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Full Lifecycle: Task Proposal -> Reveal -> Await -> Confirm -> Logout / Switch
  // ---------------------------------------------------------------------------
  await suite.test('5. Task proposal coordinates activity states cleanly and clears stream on logout & account switch', async () => {
    const dom = installDomStub();
    const raf = installRafStub();
    const intervals = installControlledStreamingTimers();
    await saveTokens('tok-ux-life', 'ref-ux-life');

    let userId = 101;
    let resolveChat = null;
    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: userId,
          email: `user${userId}@lifeos.dev`,
          full_name: `User ${userId}`,
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ status: 'ok' });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return createAbortAwareDeferredResponse(options, (res) => {
          resolveChat = res;
        });
      }
      if (url.endsWith('/api/v1/ai/actions/act-ux-1/confirm')) {
        return jsonResponse({
          action_id: 'act-ux-1',
          action_type: 'create_task',
          status: 'executed',
          confirmed_at: '2026-11-15T01:58:00Z',
          executed_entity_client_id: 'task-ux-1',
          task: {
            id: 77,
            client_id: 'task-ux-1',
            title: 'Finalize roadmap',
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
            updated_at: '2026-11-15T01:58:00Z',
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
          updated_at: '2026-11-15T01:00:00Z',
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({ timezone: 'UTC', updated_at: '2026-11-15T01:00:00Z' });
      }
      return jsonResponse({});
    };

    const harness = loadCopilotUxHarness();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let unmounted = false;
    let latestCtx = null;
    function ScreenHarness() {
      latestCtx = useLifeOS();
      return React.createElement(harness.CopilotScreen);
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(ScreenHarness)));
        await flushReact(8);
      });

      // Step 1-2: Submit prompt -> animated Thinking... indicator appears
      let pendingReq = null;
      await React.act(async () => {
        pendingReq = latestCtx.sendChatMessage('Add a task to finalize roadmap');
      });
      const thinkingNode = findNodeByTestId(dom.rootNode, 'copilot-activity-label');
      assert.strictEqual(collectDomText(thinkingNode), 'Thinking...');

      // Step 3-6: Proposal arrives -> reveals text -> transitions to Awaiting your approval...
      await React.act(async () => {
        resolveChat(
          makeAiPayload('I prepared "Finalize roadmap" for your today schedule. Please confirm below.', {
            pending_action: makePendingProposal(),
          })
        );
        await pendingReq;
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-label')),
        'Preparing your task...'
      );

      await React.act(async () => {
        await intervals.advanceSteps(6);
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-label')),
        'Awaiting your approval...'
      );

      // Step 7-11: User confirms -> Creating your task... / Task created + reconciled
      const confirmBtn = harness.getPressHandler('confirm-pending-task-btn');
      assert.ok(confirmBtn && confirmBtn.disabled === false);
      await React.act(async () => {
        await confirmBtn.onPress();
        await flushReact(2);
      });
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-label')),
        'Task created'
      );
      assert.ok(latestCtx.tasks.some((t) => t.id === 'task-ux-1'));

      // App backgrounding settles any active stream safely
      await React.act(async () => {
        pendingReq = latestCtx.sendChatMessage('Draft weekly focus tips');
      });
      await React.act(async () => {
        resolveChat(makeAiPayload('Here is a long multi-step focus routine for tomorrow morning and afternoon.'));
        await pendingReq;
      });
      await React.act(async () => {
        harness.emitAppStateChange('background');
      });
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'copilot-streaming-badge'),
        null,
        'Backgrounding must cleanly settle any active reveal'
      );

      // Logout clears active stream & chat session cleanly
      await React.act(async () => {
        await latestCtx.logout();
        await flushReact(4);
      });
      assert.strictEqual(latestCtx.chatMessages.length, 0);

      await React.act(async () => {
        root.unmount();
        unmounted = true;
      });
      assert.strictEqual(intervals.activeCount(), 0);
    } finally {
      if (!unmounted) {
        await React.act(async () => {
          root.unmount();
        });
      }
      intervals.restore();
      raf.restore();
      dom.restore();
    }
  });

  // ---------------------------------------------------------------------------
  // 6. Lifecycle Edges: Interrupt Mid-Stream, Remount Stability & Account Switch A->B
  // ---------------------------------------------------------------------------
  await suite.test('6. New request interrupts active reveal, remount avoids re-streaming, and A->B account switch isolates state', async () => {
    const dom = installDomStub();
    const raf = installRafStub();
    await saveTokens('tok-user-a', 'ref-user-a');

    let currentUserId = 101;
    let resolveChat = null;
    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
        return jsonResponse({
          access_token: `tok-user-${currentUserId}`,
          refresh_token: `ref-user-${currentUserId}`,
          token_type: 'bearer',
          user: {
            id: currentUserId,
            email: `user${currentUserId}@lifeos.dev`,
            full_name: `User ${currentUserId}`,
            onboarding_completed: true,
          },
        });
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: currentUserId,
          email: `user${currentUserId}@lifeos.dev`,
          full_name: `User ${currentUserId}`,
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ status: 'ok' });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return createAbortAwareDeferredResponse(options, (res) => {
          resolveChat = res;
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
          updated_at: '2026-11-15T01:00:00Z',
        });
      }
      if (url.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
        return jsonResponse({ timezone: 'UTC', updated_at: '2026-11-15T01:00:00Z' });
      }
      return jsonResponse({});
    };

    const harness = loadCopilotUxHarness();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let unmounted = false;
    let latestCtx = null;
    let showCopilot = true;
    function LifecycleHarness() {
      latestCtx = useLifeOS();
      return showCopilot ? React.createElement(harness.CopilotScreen) : null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(LifecycleHarness)));
        await flushReact(8);
      });

      // 6a. Interrupt active stream when a new request starts
      let firstReq = null;
      await React.act(async () => {
        firstReq = latestCtx.sendChatMessage('First long request');
      });
      await React.act(async () => {
        resolveChat(
          makeAiPayload(
            'First very long response designed to stay mid-reveal while user sends a second prompt right away without waiting.'
          )
        );
        await firstReq;
      });
      assert.ok(
        findNodeByTestId(dom.rootNode, 'copilot-streaming-badge'),
        'First long message starts progressive reveal'
      );

      let secondReq = null;
      await React.act(async () => {
        secondReq = latestCtx.sendChatMessage('Second interrupting prompt');
      });
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'copilot-streaming-badge'),
        null,
        'Starting a new request must cancel prior active reveal'
      );
      assert.strictEqual(
        collectDomText(findNodeByTestId(dom.rootNode, 'copilot-activity-label')),
        'Thinking...'
      );

      await React.act(async () => {
        resolveChat(makeAiPayload('Second reply settled.'));
        await secondReq;
        await new Promise((r) => setTimeout(r, PROGRESSIVE_REVEAL_INTERVAL_MS * 4));
      });
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'copilot-streaming-badge'),
        null
      );

      // 6b. Remounting CopilotScreen with existing ephemeral messages must NOT re-animate or jump scroll
      harness.resetScrollCalls();
      await React.act(async () => {
        showCopilot = false;
        root.render(React.createElement(LifeOSProvider, null, React.createElement(LifecycleHarness)));
        await flushReact(2);
      });
      await React.act(async () => {
        showCopilot = true;
        root.render(React.createElement(LifeOSProvider, null, React.createElement(LifecycleHarness)));
        await flushReact(4);
      });
      raf.flushFrames();
      assert.strictEqual(
        findNodeByTestId(dom.rootNode, 'copilot-streaming-badge'),
        null,
        'Existing ephemeral messages must not re-stream on screen remount'
      );
      assert.strictEqual(
        harness.getScrollToEndCalls().length,
        0,
        'Remounting screen with prior messages must not force an unrequested scroll jump'
      );

      // 6c. Account switch User A (101) -> logout -> User B (202) isolates chat & streams
      await React.act(async () => {
        await latestCtx.logout();
        await flushReact(4);
      });
      assert.strictEqual(latestCtx.chatMessages.length, 0);

      currentUserId = 202;
      await React.act(async () => {
        await latestCtx.login({ email: 'user202@lifeos.dev', password: 'secret' });
        await flushReact(6);
      });
      assert.strictEqual(latestCtx.chatMessages.length, 0, 'User B starts with isolated empty Copilot chat');
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'copilot-streaming-badge'), null);
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'copilot-activity-pill'), null);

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
      raf.restore();
      dom.restore();
    }
  });
});
