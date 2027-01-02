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
const { stripEphemeralChatMessages } = require(
  '../build-tests/src/services/persistenceService'
);
const { sendAiChatMessage } = require(
  '../build-tests/src/services/assistantService'
);
const {
  MAX_APPROVAL_TEXT_LENGTH,
  normalizeConfidenceScore,
  parseBackendRecommendation,
  parseBackendApprovalPrompt,
  sanitizeRestoredRecommendation,
  sanitizeRestoredApprovalPrompt,
  sanitizeSafeHttpUrl,
  validateApprovalQuestionAnswer,
  validateAllApprovalAnswers,
  buildRecommendationAcceptPrompt,
  buildApprovalAnswersPrompt,
} = require('../build-tests/src/utils/aiCards');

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
          child.parentNode = null;
        }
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
      dispatchEvent() {
        return true;
      },
      focus() {},
      blur() {},
    };
  }

  const rootNode = makeNode('div');
  const bodyNode = makeNode('body');
  const document = {
    nodeType: 9,
    documentElement: makeNode('html'),
    head: makeNode('head'),
    body: bodyNode,
    defaultView: null,
    activeElement: null,
    createElement(tag) {
      const el = makeNode(tag);
      el.ownerDocument = document;
      return el;
    },
    createElementNS(_ns, tag) {
      return document.createElement(tag);
    },
    createTextNode(text) {
      return {
        nodeType: 3,
        nodeValue: String(text),
        textContent: String(text),
        parentNode: null,
        ownerDocument: document,
      };
    },
    createComment(text) {
      return {
        nodeType: 8,
        nodeValue: String(text),
        parentNode: null,
        ownerDocument: document,
      };
    },
    addEventListener() {},
    removeEventListener() {},
  };

  bodyNode.ownerDocument = document;
  rootNode.ownerDocument = document;
  bodyNode.appendChild(rootNode);

  const windowObj = {
    document,
    navigator: { userAgent: 'node-test' },
    HTMLElement: noopClass,
    Element: noopClass,
    Node: noopClass,
    SVGElement: noopClass,
    HTMLIFrameElement: noopClass,
    addEventListener() {},
    removeEventListener() {},
  };
  document.defaultView = windowObj;

  const prevWindow = global.window;
  const prevDocument = global.document;
  const prevActEnv = global.IS_REACT_ACT_ENVIRONMENT;

  global.window = windowObj;
  global.document = document;
  global.IS_REACT_ACT_ENVIRONMENT = true;

  return {
    rootNode,
    cleanup() {
      global.window = prevWindow;
      global.document = prevDocument;
      global.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    },
  };
}

function loadCardModulesHarness() {
  const pressHandlers = new Map();
  const textChangeHandlers = new Map();
  const openedUrls = [];
  let reduceMotionEnabled = false;

  function toDomProps(props) {
    const out = {};
    if (props && props.testID) out['data-testid'] = props.testID;
    if (props && props.style) out['data-style'] = JSON.stringify(props.style);
    if (props && typeof props.disabled === 'boolean') {
      out['aria-disabled'] = props.disabled ? 'true' : 'false';
    }
    if (props && props.value !== undefined) {
      out['data-value'] = String(props.value);
    }
    return out;
  }

  class FakeAnimatedValue {
    constructor(val) {
      this._value = val;
    }
    setValue(v) {
      this._value = v;
    }
  }

  const mockAnimated = {
    Value: FakeAnimatedValue,
    View: (props) =>
      React.createElement('rn-animated-view', toDomProps(props), props.children || null),
    timing: (val, config) => ({
      start(cb) {
        if (val && typeof val.setValue === 'function' && config && config.toValue !== undefined) {
          val.setValue(config.toValue);
        }
        if (typeof cb === 'function') cb({ finished: true });
      },
      stop() {},
    }),
    delay: (ms) => ({ ms, type: 'delay' }),
    sequence: (items) => ({ items, type: 'sequence' }),
    loop: () => ({ start() {}, stop() {} }),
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
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => reduceMotionEnabled,
      addEventListener: () => ({ remove: () => {} }),
    },
    Easing: {
      sin: (t) => t,
      inOut: (fn) => fn,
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
    TextInput: (props) => {
      if (props.testID) {
        textChangeHandlers.set(props.testID, {
          onChangeText: props.onChangeText,
          value: props.value,
          editable: props.editable !== false,
          maxLength: props.maxLength,
        });
      }
      return React.createElement('rn-textinput', toDomProps(props));
    },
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
  const aiCardsExports = require('../build-tests/src/utils/aiCards');
  const aiActionUtilsExports = require('../build-tests/src/utils/aiActionUtils');
  const lifeOsContextExports = require('../build-tests/src/context/LifeOSContext');
  const themeExports = require('../build-tests/src/constants/theme');
  const assistantServiceExports = require('../build-tests/src/services/assistantService');

  const prevRequire = Module.prototype.require;
  const origTsExt = require.extensions['.ts'];
  const origTsxExt = require.extensions['.tsx'];

  const compileHook = (module, filename) => {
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
    return module._compile(transpiled.outputText, filename);
  };

  Module.prototype.require = function patchedRequire(request) {
    if (request === 'react-native') return mockRn;
    if (request === 'lucide-react-native') return mockIcons;
    if (request === 'react-native-safe-area-context') return mockSafeArea;
    if (request === 'expo-router') return mockExpoRouter;
    if (request === '../context/LifeOSContext' || request === '../../context/LifeOSContext') {
      return lifeOsContextExports;
    }
    if (request === '../utils/chatStreaming' || request === '../../utils/chatStreaming') {
      return chatStreamingExports;
    }
    if (request === '../utils/aiActivityTrace' || request === '../../utils/aiActivityTrace') {
      return aiActivityTraceExports;
    }
    if (request === '../utils/aiCards' || request === '../../utils/aiCards') {
      return aiCardsExports;
    }
    if (request === '../utils/aiActionUtils' || request === '../../utils/aiActionUtils') {
      return aiActionUtilsExports;
    }
    if (request === '../constants/theme' || request === '../../constants/theme') {
      return themeExports;
    }
    if (
      request === '../services/assistantService' ||
      request === '../../services/assistantService'
    ) {
      return assistantServiceExports;
    }
    return prevRequire.apply(this, arguments);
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
        // Ignore
      }
    }

    const copilotScreenMod = require('../src/app/copilot.tsx');
    const messageItemMod = require('../src/components/copilot/CopilotMessageItem.tsx');
    const recCardMod = require('../src/components/copilot/AIRecommendationCard.tsx');
    const approvalCardMod = require('../src/components/copilot/AIApprovalCard.tsx');

    return {
      CopilotScreen: copilotScreenMod.default,
      CopilotMessageItem: messageItemMod.CopilotMessageItem,
      AIRecommendationCard: recCardMod.AIRecommendationCard,
      AIApprovalCard: approvalCardMod.AIApprovalCard,
      getPressHandler: (id) => pressHandlers.get(id),
      getTextHandler: (id) => textChangeHandlers.get(id),
      clearHandlers: () => {
        pressHandlers.clear();
        textChangeHandlers.clear();
      },
      getOpenedUrls: () => [...openedUrls],
      setReduceMotion: (val) => {
        reduceMotionEnabled = Boolean(val);
      },
    };
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = origTsExt;
    require.extensions['.tsx'] = origTsxExt;
  }
}

async function flushReact(ticks = 6) {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

async function setupAuthenticatedUser() {
  mockSecureStore.clearStorage();
  mockAsyncStorage.clearStorage();
  setStorageDriver(new NativeSecureStoreDriver());
  await saveTokens('stage52d-access-token', 'stage52d-refresh-token');
}

test('Stage 5.2D parser & validator integrity: no fabricated metrics, unsafe URLs rejected, safe restoration', async () => {
  assert.strictEqual(sanitizeSafeHttpUrl('javascript:alert(1)'), undefined);
  assert.strictEqual(sanitizeSafeHttpUrl('data:text/html,hi'), undefined);
  assert.strictEqual(sanitizeSafeHttpUrl('https://lifeos.example/docs'), 'https://lifeos.example/docs');

  // Empty/malformed payloads return null cleanly
  assert.strictEqual(parseBackendRecommendation(null), null);
  assert.strictEqual(parseBackendRecommendation({ category: 'finance' }), null);
  assert.strictEqual(parseBackendApprovalPrompt({ title: 'Empty', questions: [] }), null);
  assert.strictEqual(
    parseBackendApprovalPrompt({
      questions: [{ id: 'bad-q', prompt: 'Pick one', type: 'single_choice', options: [] }],
    }),
    null
  );

  // Absent confidence stays undefined (never fabricated); out-of-range rejected
  const parsedNoConf = parseBackendRecommendation(
    {
      title: 'Move sprint planning to Thursday morning',
      recommendation: 'Move sprint planning to Thursday 09:00 AM',
      confidence: 180,
      reference_url: 'javascript:alert(1)',
    },
    'req-rec-1'
  );
  assert.ok(parsedNoConf);
  assert.strictEqual(parsedNoConf.confidence, undefined);
  assert.strictEqual(parsedNoConf.referenceUrl, undefined);
  assert.deepStrictEqual(parsedNoConf.signals, []);

  // Scope B: confidence contract is strictly integer 0..100 percentage (no ratio scaling)
  assert.strictEqual(normalizeConfidenceScore(0), 0);
  assert.strictEqual(normalizeConfidenceScore(1), 1);
  assert.strictEqual(normalizeConfidenceScore(50), 50);
  assert.strictEqual(normalizeConfidenceScore(99), 99);
  assert.strictEqual(normalizeConfidenceScore(100), 100);
  assert.strictEqual(normalizeConfidenceScore(0.5), undefined);
  assert.strictEqual(normalizeConfidenceScore(0.86), undefined);
  assert.strictEqual(normalizeConfidenceScore(50.5), undefined);
  assert.strictEqual(normalizeConfidenceScore(-1), undefined);
  assert.strictEqual(normalizeConfidenceScore(101), undefined);
  assert.strictEqual(normalizeConfidenceScore('85'), undefined);
  assert.strictEqual(normalizeConfidenceScore(Number.NaN), undefined);
  assert.strictEqual(normalizeConfidenceScore(Number.POSITIVE_INFINITY), undefined);
  assert.strictEqual(normalizeConfidenceScore(Number.NEGATIVE_INFINITY), undefined);

  // Scope A: fresh network ingestion always initializes to safe 'idle' / 'collecting'
  for (const unsafeStatus of ['submitting', 'proposed', 'accepted', 'dismissed', 'error', 'weird']) {
    const netRec = parseBackendRecommendation({
      id: `rec-net-${unsafeStatus}`,
      title: 'Protect focus time',
      recommendation: 'Keep morning clear',
      status: unsafeStatus,
      error_message: 'Spoofed error',
      confidence: 86,
    });
    assert.strictEqual(netRec.status, 'idle');
    assert.strictEqual(netRec.errorMessage, undefined);
    assert.strictEqual(netRec.confidence, 86);

    const netApproval = parseBackendApprovalPrompt({
      id: `app-net-${unsafeStatus}`,
      title: 'Confirm time window',
      status: unsafeStatus,
      error_message: 'Spoofed error',
      questions: [
        {
          id: 'q1',
          prompt: 'When?',
          type: 'single_choice',
          options: [{ id: 'am', label: 'Morning' }],
        },
      ],
    });
    assert.strictEqual(netApproval.status, 'collecting');
    assert.strictEqual(netApproval.errorMessage, undefined);
  }

  // Interrupted submitting status sanitizes back to idle/collecting on local restore
  const sanitizedRec = sanitizeRestoredRecommendation({
    id: 'rec-restored',
    title: 'Pause unused streaming',
    recommendation: 'Review subscription renewal before Friday',
    status: 'submitting',
    confidence: 86,
  });
  assert.strictEqual(sanitizedRec.confidence, 86);
  assert.strictEqual(sanitizedRec.status, 'idle');

  const ratioRejectedRec = sanitizeRestoredRecommendation({
    id: 'rec-ratio',
    title: 'Review ratio rejection',
    recommendation: 'Do not scale 0.86 to 86%',
    confidence: 0.86,
  });
  assert.strictEqual(ratioRejectedRec.confidence, undefined);

  const restoredProposedRec = sanitizeRestoredRecommendation({
    id: 'rec-proposed',
    title: 'Saved proposed card',
    recommendation: 'Already forwarded to Copilot',
    status: 'proposed',
  });
  assert.strictEqual(restoredProposedRec.status, 'proposed');

  const sanitizedApproval = sanitizeRestoredApprovalPrompt({
    id: 'app-restored',
    title: 'Focus block preferences',
    status: 'submitting',
    answers: { q1: { selectedOptionIds: ['morn'] } },
    questions: [
      {
        id: 'q1',
        prompt: 'Preferred time window?',
        type: 'single_choice',
        options: [{ id: 'morn', label: 'Morning' }],
      },
    ],
  });
  assert.strictEqual(sanitizedApproval.status, 'collecting');
  assert.deepStrictEqual(sanitizedApproval.answers, {
    q1: { selectedOptionIds: ['morn'] },
  });

  // Ephemeral messages stripped while non-ephemeral messages with cards sanitize safely
  const filtered = stripEphemeralChatMessages([
    {
      id: 'msg-ai-1',
      sender: 'assistant',
      text: 'Ephemeral session message',
      timestamp: '09:00',
      isEphemeral: true,
    },
    {
      id: 'custom-static-card',
      sender: 'assistant',
      text: 'Saved guidance',
      timestamp: '09:01',
      recommendation: {
        id: 'rec-1',
        title: 'Review budget',
        recommendation: 'Review dining category this week',
        status: 'submitting',
      },
    },
  ]);
  assert.strictEqual(filtered.length, 1);
  assert.strictEqual(filtered[0].recommendation.status, 'idle');

  // Validation checks
  const qReq = {
    id: 'q1',
    prompt: 'Select priority',
    type: 'single_choice',
    required: true,
    options: [{ id: 'high', label: 'High' }],
  };
  assert.ok(validateApprovalQuestionAnswer(qReq, undefined));
  assert.strictEqual(
    validateApprovalQuestionAnswer(qReq, { selectedOptionIds: ['high'] }),
    null
  );
  const allValid = validateAllApprovalAnswers([qReq], {});
  assert.strictEqual(allValid.valid, false);
  assert.strictEqual(allValid.firstInvalidIndex, 0);

  // Scope C: Option membership, duplicates, single-choice cardinality & 500-char limits
  assert.ok(
    validateApprovalQuestionAnswer(qReq, { selectedOptionIds: ['forged-id'] }),
    'Unknown option ID must be rejected'
  );
  assert.ok(
    validateApprovalQuestionAnswer(
      { ...qReq, required: false },
      { selectedOptionIds: ['forged-id'] }
    ),
    'Unknown option ID must be rejected even on optional question'
  );
  const qMulti = {
    id: 'q-multi',
    prompt: 'Select tags',
    type: 'multiple_choice',
    required: true,
    options: [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ],
  };
  assert.ok(
    validateApprovalQuestionAnswer(qMulti, { selectedOptionIds: ['a', 'a'] }),
    'Duplicate multiple-choice selections must be rejected'
  );
  assert.strictEqual(
    validateApprovalQuestionAnswer(qMulti, { selectedOptionIds: ['a', 'b'] }),
    null
  );
  assert.ok(
    validateApprovalQuestionAnswer(
      { ...qReq, options: [{ id: 'high', label: 'High' }, { id: 'low', label: 'Low' }] },
      { selectedOptionIds: ['high', 'low'] }
    ),
    'Single-choice question must reject multiple selected options'
  );
  const qText = {
    id: 'q-txt',
    prompt: 'Details?',
    type: 'text',
    required: true,
  };
  assert.strictEqual(
    validateApprovalQuestionAnswer(qText, { text: 'x'.repeat(MAX_APPROVAL_TEXT_LENGTH) }),
    null
  );
  assert.ok(
    validateApprovalQuestionAnswer(qText, { text: 'x'.repeat(MAX_APPROVAL_TEXT_LENGTH + 1) }),
    'Text over 500 characters must be rejected'
  );
  assert.ok(
    validateApprovalQuestionAnswer(
      { ...qText, required: false },
      { text: 'y'.repeat(MAX_APPROVAL_TEXT_LENGTH + 1) }
    ),
    'Optional text over 500 characters must be rejected'
  );
  assert.throws(() =>
    buildApprovalAnswersPrompt(sanitizedApproval, {
      q1: { selectedOptionIds: ['forged-opt'] },
    })
  );
  assert.throws(() =>
    buildApprovalAnswersPrompt(
      {
        id: 'app-txt',
        title: 'Text cap',
        questions: [qText],
        answers: {},
        currentStepIndex: 0,
        status: 'collecting',
      },
      { 'q-txt': { text: 'z'.repeat(MAX_APPROVAL_TEXT_LENGTH + 1) } }
    )
  );

  // Scope D: Deterministic collision-safe ID generation for questions and options
  const collisionApproval = parseBackendApprovalPrompt({
    id: 'app-collisions',
    title: 'Collision check',
    questions: [
      {
        id: 'q-2',
        prompt: 'First',
        type: 'single_choice',
        options: [
          { id: 'opt-1', label: 'Explicit opt-1' },
          { label: 'Missing id idx 1' },
          { id: 'dup', label: 'Dup 1' },
          { id: 'dup', label: 'Dup 2' },
          { id: 'dup-2', label: 'Collide with suffixed dup' },
          { id: 'dup', label: 'Dup 3' },
        ],
      },
      {
        id: 'q',
        prompt: 'Second',
        type: 'text',
      },
      {
        id: 'q',
        prompt: 'Third (collides with q)',
        type: 'text',
      },
      {
        prompt: 'Fourth (missing id at idx 3 -> q-3)',
        type: 'text',
      },
      {
        id: 'q-3',
        prompt: 'Fifth (collides with fallback q-3)',
        type: 'text',
      },
    ],
  });
  const qIds = collisionApproval.questions.map((q) => q.id);
  assert.strictEqual(new Set(qIds).size, qIds.length, 'Question IDs must be strictly unique');
  assert.deepStrictEqual(qIds, ['q-2', 'q', 'q-1', 'q-3', 'q-3-1']);
  const oIds = collisionApproval.questions[0].options.map((o) => o.id);
  assert.strictEqual(new Set(oIds).size, oIds.length, 'Option IDs must be strictly unique');
  assert.deepStrictEqual(oIds, ['opt-1', 'opt-1-1', 'dup', 'dup-1', 'dup-2', 'dup-3']);

  // Stage 5.2D-C Scope A: single-choice with multiple selected option IDs is cleared (never picks [0])
  const multiSingleFresh = parseBackendApprovalPrompt({
    id: 'app-single-multi-fresh',
    title: 'Single choice conflict',
    questions: [
      {
        id: 'q1',
        prompt: 'Pick one day',
        type: 'single_choice',
        required: true,
        options: [
          { id: 'mon', label: 'Monday' },
          { id: 'tue', label: 'Tuesday' },
        ],
      },
    ],
    answers: {
      q1: { selectedOptionIds: ['mon', 'tue'] },
    },
  });
  assert.deepStrictEqual(multiSingleFresh.answers, { q1: {} });
  assert.strictEqual(validateAllApprovalAnswers(multiSingleFresh.questions, multiSingleFresh.answers).valid, false);

  const multiSingleRestored = sanitizeRestoredApprovalPrompt({
    id: 'app-single-multi-restored',
    title: 'Restored conflict',
    status: 'submitted',
    questions: [
      {
        id: 'q1',
        prompt: 'Pick one day',
        type: 'single_choice',
        required: true,
        options: [
          { id: 'mon', label: 'Monday' },
          { id: 'tue', label: 'Tuesday' },
        ],
      },
      {
        id: 'q2',
        prompt: 'Pick tags',
        type: 'multiple_choice',
        required: false,
        options: [
          { id: 'x', label: 'X' },
          { id: 'y', label: 'Y' },
        ],
      },
    ],
    answers: {
      q1: { selectedOptionIds: ['mon', 'tue'] },
      q2: { selectedOptionIds: ['x', 'y'] },
    },
  });
  assert.strictEqual(multiSingleRestored.status, 'collecting');
  assert.deepStrictEqual(multiSingleRestored.answers.q1, {});
  assert.deepStrictEqual(multiSingleRestored.answers.q2, { selectedOptionIds: ['x', 'y'] });
  assert.strictEqual(
    validateApprovalQuestionAnswer(multiSingleRestored.questions[0], multiSingleRestored.answers.q1) !== null,
    true
  );

  // Mixed valid + unknown option ID clears rather than silently rewriting selection
  const mixedInvalidOption = sanitizeRestoredApprovalPrompt({
    id: 'app-mixed-invalid-opt',
    title: 'Changed option list',
    questions: [
      {
        id: 'q2',
        prompt: 'Pick tags',
        type: 'multiple_choice',
        required: true,
        options: [{ id: 'x', label: 'X' }],
      },
    ],
    answers: {
      q2: { selectedOptionIds: ['x', 'removed-opt'] },
    },
  });
  assert.deepStrictEqual(mixedInvalidOption.answers.q2, {});

  // Stage 5.2D-C Scope B: 499 / 500 / 501-char boundaries & never silently truncating restored >500-char text
  const text499 = 'a'.repeat(499);
  const text500 = 'b'.repeat(500);
  const text501 = 'c'.repeat(501);
  assert.strictEqual(validateApprovalQuestionAnswer(qText, { text: text499 }), null);
  assert.strictEqual(validateApprovalQuestionAnswer(qText, { text: text500 }), null);
  assert.ok(validateApprovalQuestionAnswer(qText, { text: text501 }));
  assert.ok(validateApprovalQuestionAnswer({ ...qText, required: false }, { text: text501 }));

  const restoredTextLimits = sanitizeRestoredApprovalPrompt({
    id: 'app-text-bounds',
    title: 'Text bounds check',
    status: 'submitted',
    questions: [
      { id: 'q499', prompt: 'Note 499', type: 'text', required: true },
      { id: 'q500', prompt: 'Note 500', type: 'text', required: true },
      { id: 'q501_req', prompt: 'Required >500', type: 'text', required: true },
      { id: 'q501_opt', prompt: 'Optional >500', type: 'text', required: false },
    ],
    answers: {
      q499: { text: text499 },
      q500: { text: text500 },
      q501_req: { text: text501 },
      q501_opt: { text: text501 },
    },
  });
  assert.strictEqual(restoredTextLimits.status, 'collecting', 'Oversized restored answer must prevent terminal submitted lock');
  assert.strictEqual(restoredTextLimits.answers.q499.text.length, 499);
  assert.strictEqual(restoredTextLimits.answers.q500.text.length, 500);
  assert.strictEqual(restoredTextLimits.answers.q501_req.text.length, 501, 'Oversized restored text must NOT be silently truncated to 500');
  assert.strictEqual(restoredTextLimits.answers.q501_opt.text.length, 501);
  assert.strictEqual(validateAllApprovalAnswers(restoredTextLimits.questions, restoredTextLimits.answers).valid, false);
  assert.throws(() => buildApprovalAnswersPrompt(restoredTextLimits, restoredTextLimits.answers));

  // Correcting invalid restored >500-char answers allows submission cleanly
  const correctedTextAnswers = {
    ...restoredTextLimits.answers,
    q501_req: { text: text500 },
    q501_opt: { text: 'Shortened optional note' },
  };
  assert.strictEqual(validateAllApprovalAnswers(restoredTextLimits.questions, correctedTextAnswers).valid, true);
  assert.ok(buildApprovalAnswersPrompt(restoredTextLimits, correctedTextAnswers).includes('Shortened optional note'));

  // Stage 5.2D-C Scope C: Collision-safe signal and alternative IDs with adversarial sequences
  const rawCollisionRec = {
    id: 'rec-id-collisions',
    title: 'Schedule optimization',
    recommendation: 'Protect deep work blocks',
    signals: [
      { id: 'signal-1', label: 'Explicit signal-1' },
      'String fallback at idx 1',
      { id: 'sig-dup', label: 'Sig dup 1' },
      { id: 'sig-dup', label: 'Sig dup 2' },
    ],
    alternatives: [
      { id: 'alt-1', title: 'Explicit alt-1' },
      'String fallback at idx 1',
      { id: 'dup', title: 'Dup 1' },
      { id: 'dup', title: 'Dup 2' },
      { id: 'dup-2', title: 'Collide dup-2' },
      { id: 'dup', title: 'Dup 3' },
    ],
  };
  const recCol1 = parseBackendRecommendation(rawCollisionRec);
  const recCol2 = parseBackendRecommendation(rawCollisionRec);
  const sigIds = recCol1.signals.map((s) => s.id);
  const altIds = recCol1.alternatives.map((a) => a.id);
  assert.deepStrictEqual(sigIds, ['signal-1', 'signal-1-1', 'sig-dup', 'sig-dup-1']);
  assert.strictEqual(new Set(sigIds).size, sigIds.length);
  assert.deepStrictEqual(altIds, ['alt-1', 'alt-1-1', 'dup', 'dup-1', 'dup-2', 'dup-3']);
  assert.strictEqual(new Set(altIds).size, altIds.length);
  assert.deepStrictEqual(recCol1.alternatives, recCol2.alternatives, 'Repeated parsing must produce identical deterministic IDs');

  // Prompt builders clearly keep final approval authoritative
  const prompt = buildRecommendationAcceptPrompt({
    id: 'rec-2',
    category: 'tasks',
    title: 'Split design spec into 2 tasks',
    recommendation: 'Create outline and draft tasks',
    signals: [],
    alternatives: [{ id: 'alt-1', title: 'Single deep-work block' }],
    actionMode: 'configure',
    status: 'idle',
  }, 'alt-1');
  assert.ok(prompt.includes('Single deep-work block'));
  assert.ok(prompt.includes('confirmation'));

  const builtApprovalSummary = buildApprovalAnswersPrompt(sanitizedApproval, {
    q1: { selectedOptionIds: ['morn'], text: 'Avoid calls before 11am' },
  });
  assert.ok(builtApprovalSummary.includes('Preferred time window?: Morning — Note: Avoid calls before 11am'));
  assert.ok(builtApprovalSummary.includes('final confirmation'));
});

test('Stage 5.2D AIRecommendationCard: confidence omission, signals fallback, alternatives selection, dismiss & unsafe links', async () => {
  const dom = installDomStub();
  const harness = loadCardModulesHarness();
  const root = ReactDOMClient.createRoot(dom.rootNode);

  const selectedCalls = [];
  const acceptCalls = [];
  const dismissCalls = [];

  try {
    const recWithoutConf = parseBackendRecommendation({
      id: 'rec-ui-1',
      category: 'calendar',
      title: 'Protect tomorrow 09:00–11:00 for deep work',
      recommendation: 'Keep morning open for architecture review',
      rationale: 'You have 2 overlapping meetings in the afternoon.',
      alternatives: [
        { id: 'alt-noon', title: 'Move focus block to 13:00–15:00', summary: 'Lower impact' },
      ],
      reference_url: 'javascript:alert(1)',
    });

    await React.act(async () => {
      root.render(
        React.createElement(harness.AIRecommendationCard, {
          messageId: 'msg-1',
          recommendation: recWithoutConf,
          onAccept: (...args) => acceptCalls.push(args),
          onSelectAlternative: (...args) => selectedCalls.push(args),
          onDismiss: (...args) => dismissCalls.push(args),
        })
      );
    });

    assert.ok(findNodeByTestId(dom.rootNode, 'ai-recommendation-card-rec-ui-1'));
    assert.strictEqual(
      findNodeByTestId(dom.rootNode, 'ai-recommendation-confidence-rec-ui-1'),
      null,
      'Confidence meter must not render when confidence is omitted'
    );
    assert.strictEqual(
      findNodeByTestId(dom.rootNode, 'ai-recommendation-signals-rec-ui-1'),
      null,
      'Signals section must not render fabricated signals when signals array is empty'
    );
    assert.strictEqual(
      findNodeByTestId(dom.rootNode, 'ai-recommendation-ref-rec-ui-1'),
      null,
      'Unsafe javascript: URL must not render clickable link'
    );

    // Expand alternatives & select alternative -> only triggers onSelectAlternative, NOT onAccept
    await React.act(async () => {
      harness.getPressHandler('ai-recommendation-toggle-alts-rec-ui-1').onPress();
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-recommendation-alternatives-drawer-rec-ui-1'));
    await React.act(async () => {
      harness.getPressHandler('ai-recommendation-alt-alt-noon').onPress();
    });
    assert.deepStrictEqual(selectedCalls, [['msg-1', 'rec-ui-1', 'alt-noon']]);
    assert.strictEqual(acceptCalls.length, 0);

    // Render with valid confidence (including literal 1 => 1%) + signals + safe https link
    const recOnePercent = parseBackendRecommendation({
      id: 'rec-ui-1pct',
      category: 'general',
      title: 'Low confidence test',
      recommendation: 'Verify confidence 1 renders 1%, never 100%',
      confidence: 1,
      status: 'proposed',
    });
    assert.strictEqual(recOnePercent.status, 'idle', 'Network parse must reset proposed status to idle');
    await React.act(async () => {
      root.render(
        React.createElement(harness.AIRecommendationCard, {
          messageId: 'msg-1pct',
          recommendation: recOnePercent,
        })
      );
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-recommendation-confidence-rec-ui-1pct')),
      '1%'
    );
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-recommendation-accept-rec-ui-1pct'));

    const recRich = parseBackendRecommendation({
      id: 'rec-ui-2',
      category: 'finance',
      category_label: 'Cash Flow',
      title: 'Delay discretionary purchase until Friday payday',
      recommendation: 'Keep checking buffer above $500 this week',
      confidence: 88,
      signals: [{ id: 'sig-1', label: 'Upcoming rent', value: '$1,450 due Thu' }],
      reference_url: 'https://docs.lifeos.example/budget-rules',
      status: 'proposed',
    });
    assert.strictEqual(recRich.status, 'idle');

    await React.act(async () => {
      root.render(
        React.createElement(harness.AIRecommendationCard, {
          messageId: 'msg-2',
          recommendation: { ...recRich, status: 'proposed' },
          onAccept: (...args) => acceptCalls.push(args),
          onDismiss: (...args) => dismissCalls.push(args),
        })
      );
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-recommendation-confidence-rec-ui-2'));
    assert.ok(collectDomText(findNodeByTestId(dom.rootNode, 'ai-recommendation-confidence-rec-ui-2')).includes('88%'));
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-recommendation-signals-rec-ui-2'));
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-recommendation-proposed-rec-ui-2'));
    const proposedText = collectDomText(findNodeByTestId(dom.rootNode, 'ai-recommendation-proposed-rec-ui-2'));
    assert.ok(proposedText.includes('confirmation'), 'Must clearly state confirmation is still required');

    await React.act(async () => {
      harness.getPressHandler('ai-recommendation-ref-rec-ui-2').onPress();
    });
    assert.deepStrictEqual(harness.getOpenedUrls(), ['https://docs.lifeos.example/budget-rules']);

    // Dismissed status collapses cleanly
    await React.act(async () => {
      root.render(
        React.createElement(harness.AIRecommendationCard, {
          messageId: 'msg-2',
          recommendation: { ...recRich, status: 'dismissed' },
        })
      );
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-recommendation-dismissed-rec-ui-2'));
    assert.strictEqual(findNodeByTestId(dom.rootNode, 'ai-recommendation-card-rec-ui-2'), null);

    // Scope C UI verification: duplicate/colliding alternative IDs select strictly ONE alternative
    const recDupAlts = parseBackendRecommendation({
      id: 'rec-dup-ui',
      title: 'Pick alternative window',
      recommendation: 'Move focus session',
      alternatives: [
        { id: 'dup', title: 'Option A' },
        { id: 'dup', title: 'Option B' },
      ],
    });
    const dupSelectCalls = [];
    await React.act(async () => {
      root.render(
        React.createElement(harness.AIRecommendationCard, {
          messageId: 'msg-dup',
          recommendation: { ...recDupAlts, selectedAlternativeId: recDupAlts.alternatives[0].id },
          onSelectAlternative: (...args) => dupSelectCalls.push(args),
        })
      );
    });
    assert.ok(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-recommendation-selected-alt-rec-dup-ui')).includes('Option A')
    );
    await React.act(async () => {
      harness.getPressHandler('ai-recommendation-toggle-alts-rec-dup-ui').onPress();
    });
    await React.act(async () => {
      harness.getPressHandler(`ai-recommendation-alt-${recDupAlts.alternatives[1].id}`).onPress();
    });
    assert.deepStrictEqual(dupSelectCalls, [['msg-dup', 'rec-dup-ui', 'dup-1']]);
  } finally {
    await React.act(async () => {
      root.unmount();
    });
    dom.cleanup();
  }
});

test('Stage 5.2D AIApprovalCard: multi-step single/multi/text progression, validation, Skip, Back preservation, duplicate submit guard', async () => {
  const dom = installDomStub();
  const harness = loadCardModulesHarness();
  const root = ReactDOMClient.createRoot(dom.rootNode);

  const submittedPayloads = [];

  try {
    const promptState = parseBackendApprovalPrompt({
      id: 'app-ui-1',
      title: 'Configure weekly schedule block',
      subtitle: 'Step through options before Copilot drafts the action',
      questions: [
        {
          id: 'q-day',
          prompt: 'Which day works best?',
          type: 'single_choice',
          required: true,
          options: [
            { id: 'thu', label: 'Thursday' },
            { id: 'fri', label: 'Friday' },
          ],
        },
        {
          id: 'q-tags',
          prompt: 'Include optional reminders?',
          type: 'multiple_choice',
          required: false,
          options: [
            { id: 'email', label: 'Email digest' },
            { id: 'push', label: 'Push alert' },
          ],
        },
        {
          id: 'q-note',
          prompt: 'Any focus goal note?',
          type: 'text',
          required: true,
          placeholder: 'e.g. Finish Stage 5.2D specs',
        },
      ],
    });

    await React.act(async () => {
      root.render(
        React.createElement(harness.AIApprovalCard, {
          messageId: 'msg-app-1',
          approvalPrompt: promptState,
          onSubmit: (mId, aId, ans) => submittedPayloads.push({ mId, aId, ans }),
        })
      );
    });

    // Step 1: cannot continue without required answer
    assert.strictEqual(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-approval-step-counter-app-ui-1')),
      'Step 1 of 3'
    );
    await React.act(async () => {
      harness.getPressHandler('ai-approval-continue').onPress();
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-approval-validation-error-app-ui-1'));
    assert.strictEqual(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-approval-step-counter-app-ui-1')),
      'Step 1 of 3'
    );

    // Select Thursday & advance to Step 2
    await React.act(async () => {
      harness.getPressHandler('ai-approval-option-thu').onPress();
    });
    await React.act(async () => {
      harness.getPressHandler('ai-approval-continue').onPress();
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-approval-step-counter-app-ui-1')),
      'Step 2 of 3'
    );

    // Optional step 2 -> Skip advances cleanly to Step 3
    await React.act(async () => {
      harness.getPressHandler('ai-approval-skip').onPress();
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-approval-step-counter-app-ui-1')),
      'Step 3 of 3'
    );

    // Enter text > 500 chars on Step 3 -> UI clamps at 500 characters; click Back twice to verify Step 1 answer is still preserved
    await React.act(async () => {
      assert.strictEqual(
        harness.getTextHandler('ai-approval-text-input').maxLength,
        MAX_APPROVAL_TEXT_LENGTH
      );
      harness.getTextHandler('ai-approval-text-input').onChangeText('a'.repeat(550));
    });
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').value.length, 500);
    await React.act(async () => {
      harness.getTextHandler('ai-approval-text-input').onChangeText('Ship verification checklist');
    });
    await React.act(async () => {
      harness.getPressHandler('ai-approval-back').onPress();
    });
    await React.act(async () => {
      harness.getPressHandler('ai-approval-back').onPress();
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-approval-step-counter-app-ui-1')),
      'Step 1 of 3'
    );
    await React.act(async () => {
      harness.getPressHandler('ai-approval-continue').onPress();
    });
    await React.act(async () => {
      harness.getPressHandler('ai-approval-continue').onPress();
    });
    assert.strictEqual(
      collectDomText(findNodeByTestId(dom.rootNode, 'ai-approval-step-counter-app-ui-1')),
      'Step 3 of 3'
    );

    // Preserved text value triggers submit cleanly
    assert.strictEqual(
      harness.getTextHandler('ai-approval-text-input').value,
      'Ship verification checklist'
    );
    await React.act(async () => {
      harness.getPressHandler('ai-approval-submit').onPress();
    });
    assert.strictEqual(submittedPayloads.length, 1);
    assert.deepStrictEqual(submittedPayloads[0].ans['q-day'].selectedOptionIds, ['thu']);
    assert.strictEqual(submittedPayloads[0].ans['q-tags'].skipped, true);
    assert.strictEqual(submittedPayloads[0].ans['q-note'].text, 'Ship verification checklist');

    // Error state keeps answers intact for retry; submitted state locks duplicate submissions
    await React.act(async () => {
      root.render(
        React.createElement(harness.AIApprovalCard, {
          messageId: 'msg-app-1',
          approvalPrompt: {
            ...promptState,
            status: 'error',
            errorMessage: 'Temporary network timeout',
          },
          onSubmit: (mId, aId, ans) => submittedPayloads.push({ mId, aId, ans }),
        })
      );
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-approval-error-app-ui-1'));
    assert.strictEqual(
      harness.getTextHandler('ai-approval-text-input').value,
      'Ship verification checklist',
      'Local answers must remain intact after submission error'
    );

    await React.act(async () => {
      root.render(
        React.createElement(harness.AIApprovalCard, {
          messageId: 'msg-app-1',
          approvalPrompt: {
            ...promptState,
            status: 'submitting',
          },
          onSubmit: (mId, aId, ans) => submittedPayloads.push({ mId, aId, ans }),
        })
      );
    });
    assert.strictEqual(
      harness.getPressHandler('ai-approval-submit').disabled,
      true,
      'Submit button must be disabled while submitting'
    );

    await React.act(async () => {
      root.render(
        React.createElement(harness.AIApprovalCard, {
          messageId: 'msg-app-1',
          approvalPrompt: {
            ...promptState,
            status: 'submitted',
          },
          onSubmit: (mId, aId, ans) => submittedPayloads.push({ mId, aId, ans }),
        })
      );
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-approval-submitted-app-ui-1'));
    assert.strictEqual(
      findNodeByTestId(dom.rootNode, 'ai-approval-submit'),
      null,
      'Submit controls must be replaced by non-authoritative confirmation banner after submit'
    );

    // Stage 5.2D-D UI verification: restored 505-char answer stays intact across deletion until <= 500
    const restoredOversizedPrompt = sanitizeRestoredApprovalPrompt({
      id: 'app-oversized-ui',
      title: 'Review restored long note',
      status: 'submitted',
      questions: [{ id: 'q-note', prompt: 'Goal note?', type: 'text', required: true }],
      answers: { 'q-note': { text: 'x'.repeat(505) } },
    });
    const retriedPayloads = [];
    await React.act(async () => {
      root.render(
        React.createElement(harness.AIApprovalCard, {
          messageId: 'msg-oversized',
          approvalPrompt: restoredOversizedPrompt,
          onSubmit: (mId, aId, ans) => retriedPayloads.push({ mId, aId, ans }),
        })
      );
    });
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').value.length, 505);
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-approval-validation-error-app-oversized-ui'));
    await React.act(async () => {
      harness.getPressHandler('ai-approval-submit').onPress();
    });
    assert.strictEqual(retriedPayloads.length, 0, 'Must block submitting 505-char restored answer');

    // Deleting 1 character (505 -> 504) must NOT silently truncate to 500
    await React.act(async () => {
      harness.getTextHandler('ai-approval-text-input').onChangeText('x'.repeat(504));
    });
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').value.length, 504);
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-approval-validation-error-app-oversized-ui'));

    // Growth beyond current oversized length (504 -> 510) is blocked
    await React.act(async () => {
      harness.getTextHandler('ai-approval-text-input').onChangeText('x'.repeat(510));
    });
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').value.length, 504);

    // Further deliberate deletion to 501 remains invalid & blocks submission
    await React.act(async () => {
      harness.getTextHandler('ai-approval-text-input').onChangeText('x'.repeat(501));
    });
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').value.length, 501);
    assert.ok(findNodeByTestId(dom.rootNode, 'ai-approval-validation-error-app-oversized-ui'));
    await React.act(async () => {
      harness.getPressHandler('ai-approval-submit').onPress();
    });
    assert.strictEqual(retriedPayloads.length, 0, 'Must still block submitting 501-char answer');

    // Deleting to exactly 500 characters clears validation error & restores 500-char limit
    await React.act(async () => {
      harness.getTextHandler('ai-approval-text-input').onChangeText('y'.repeat(500));
    });
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').value.length, 500);
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').maxLength, MAX_APPROVAL_TEXT_LENGTH);
    assert.strictEqual(findNodeByTestId(dom.rootNode, 'ai-approval-validation-error-app-oversized-ui'), null);

    // Normal typing past 500 chars (500 -> 505) remains bounded to 500 chars
    await React.act(async () => {
      harness.getTextHandler('ai-approval-text-input').onChangeText(`${'y'.repeat(500)}zzzzz`);
    });
    assert.strictEqual(harness.getTextHandler('ai-approval-text-input').value.length, 500);

    await React.act(async () => {
      harness.getPressHandler('ai-approval-submit').onPress();
    });
    assert.strictEqual(retriedPayloads.length, 1);
    assert.strictEqual(retriedPayloads[0].ans['q-note'].text.length, 500);
  } finally {
    await React.act(async () => {
      root.unmount();
    });
    dom.cleanup();
  }
});

test('Stage 5.2D end-to-end Copilot workflow: backend recommendation -> accept -> approval -> pending_action confirm', async () => {
  await setupAuthenticatedUser();
  const dom = installDomStub();
  const harness = loadCardModulesHarness();
  const root = ReactDOMClient.createRoot(dom.rootNode);

  const originalFetch = global.fetch;
  let chatCallIndex = 0;
  const chatPromptsSent = [];
  let confirmedActionId = null;

  const backendRecommendationPayload = {
    id: 'rec-backend-1',
    category: 'tasks',
    title: 'Prioritize API contract audit today',
    recommendation: 'Create a high-priority task for the API contract audit',
    confidence: 91,
    signals: [{ id: 's1', label: 'Deadline', value: 'Tomorrow 10:00' }],
    alternatives: [{ id: 'alt-tom', title: 'Schedule for tomorrow morning instead' }],
    action_mode: 'accept',
    status: 'proposed', // Spoofed network status must be sanitized to 'idle'
  };

  const backendApprovalPayload = {
    id: 'app-backend-1',
    title: 'Task priority details',
    status: 'submitted', // Spoofed network status must be sanitized to 'collecting'
    questions: [
      {
        id: 'q-bucket',
        prompt: 'Place in Today or Upcoming?',
        type: 'single_choice',
        required: true,
        options: [
          { id: 'today', label: 'Today' },
          { id: 'upcoming', label: 'Upcoming' },
        ],
      },
    ],
  };

  const backendPendingAction = {
    action_id: 'act-stage52d-1',
    action_type: 'create_task',
    status: 'pending',
    expires_at: '2099-12-31T23:59:59Z',
    proposed_task: {
      title: 'API contract audit',
      priority: 'high',
      domain: 'work',
      schedule_bucket: 'today',
      due_date: '2026-11-20',
    },
  };

  global.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    const makeRes = (status, bodyObj) => ({
      ok: status >= 200 && status < 300,
      status,
      statusText: status >= 200 && status < 300 ? 'OK' : 'Error',
      headers: { get: () => 'application/json' },
      json: async () => bodyObj,
      text: async () => JSON.stringify(bodyObj),
    });

    if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
      return makeRes(200, {
        id: 7,
        email: 'stage52d@lifeos.app',
        full_name: 'Stage 5.2D Reviewer',
        timezone: 'UTC',
        onboarding_completed: true,
      });
    }
    if (urlStr.endsWith(API_ENDPOINTS.TASKS) || urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
      return makeRes(200, urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC) ? { tasks: [], deleted_client_ids: [] } : []);
    }
    if (
      urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS) ||
      urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
    ) {
      return makeRes(
        200,
        urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
          ? { events: [], deleted_client_ids: [] }
          : []
      );
    }
    if (urlStr.endsWith(API_ENDPOINTS.FINANCE_OVERVIEW) || urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
      return makeRes(200, {
        bills: [],
        transactions: [],
        subscriptions: [],
        budgets: [],
        budget_limit: 2000,
        deleted_transaction_client_ids: [],
        deleted_bill_client_ids: [],
        deleted_subscription_client_ids: [],
        deleted_budget_client_ids: [],
      });
    }
    if (urlStr.endsWith(API_ENDPOINTS.AI_PERMISSIONS)) {
      return makeRes(200, {
        allow_tasks_context: true,
        allow_calendar_context: true,
        allow_finance_context: false,
        allow_private_notes: false,
        allow_personal_context: false,
        updated_at: new Date().toISOString(),
      });
    }
    if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
      return makeRes(200, { timezone: 'UTC' });
    }
    if (urlStr.endsWith(API_ENDPOINTS.AI_CHAT)) {
      const parsedBody = init.body ? JSON.parse(init.body) : {};
      chatPromptsSent.push(parsedBody.message);
      chatCallIndex += 1;

      if (chatCallIndex === 1) {
        return makeRes(200, {
          request_id: 'req-stage52d-1',
          user_id: 7,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          reply: 'Here is a suggested priority focus.',
          finish_reason: 'stop',
          privacy_level: 1,
          privacy_sanitized: true,
          ephemeral_mode: true,
          persisted: false,
          latency_ms: 120,
          is_mock: false,
          created_at: new Date().toISOString(),
          recommendation: backendRecommendationPayload,
        });
      }
      if (chatCallIndex === 2) {
        return makeRes(200, {
          request_id: 'req-stage52d-2',
          user_id: 7,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          reply: 'Please confirm one quick detail first.',
          finish_reason: 'stop',
          privacy_level: 1,
          privacy_sanitized: true,
          ephemeral_mode: true,
          persisted: false,
          latency_ms: 110,
          is_mock: false,
          created_at: new Date().toISOString(),
          approval_prompt: backendApprovalPayload,
        });
      }
      if (chatCallIndex === 3) {
        return makeRes(503, { detail: 'Transient upstream error' });
      }
      return makeRes(200, {
        request_id: 'req-stage52d-4',
        user_id: 7,
        provider: 'groq',
        model: 'openai/gpt-oss-20b',
        reply: 'Ready for your final confirmation.',
        finish_reason: 'stop',
        privacy_level: 1,
        privacy_sanitized: true,
        ephemeral_mode: true,
        persisted: false,
        latency_ms: 105,
        is_mock: false,
        created_at: new Date().toISOString(),
        pending_action: backendPendingAction,
      });
    }
    if (urlStr.includes('/api/v1/ai/actions/') && urlStr.endsWith('/confirm')) {
      confirmedActionId = urlStr;
      return makeRes(200, {
        action_id: 'act-stage52d-1',
        action_type: 'create_task',
        status: 'executed',
        confirmed_at: new Date().toISOString(),
        executed_entity_client_id: 'task-server-1',
        task: {
          id: 99,
          client_id: 'task-server-1',
          title: 'API contract audit',
          domain: 'work',
          priority: 'high',
          schedule_bucket: 'today',
          completed: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      });
    }
    return makeRes(404, { detail: `Unhandled ${urlStr}` });
  };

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

    const baselineTaskCount = latestCtx.tasks.length;

    await React.act(async () => {
      await latestCtx.sendChatMessage('What should I prioritize first today?');
      await new Promise((r) => setTimeout(r, 220));
    });

    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 450));
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'persistent-copilot-orb-container'));
    assert.strictEqual(
      latestCtx.tasks.length,
      baselineTaskCount,
      'Rendering recommendation must NOT mutate tasks'
    );
    const recMsg = latestCtx.chatMessages.find((m) => m.recommendation?.id === 'rec-backend-1');
    assert.ok(recMsg, 'Backend recommendation must be parsed onto context message');

    // 1. Accept recommendation -> routes through Copilot chat -> backend sends Approval Card
    await React.act(async () => {
      await latestCtx.acceptRecommendation(recMsg.id, 'rec-backend-1');
      await flushReact(4);
    });

    assert.strictEqual(chatPromptsSent.length, 2);
    assert.ok(chatPromptsSent[1].includes('Prioritize API contract audit today'));
    assert.strictEqual(
      latestCtx.tasks.length,
      baselineTaskCount,
      'Accepting recommendation must NOT mutate tasks directly'
    );
    const approvalMsg = latestCtx.chatMessages.find((m) => m.approvalPrompt?.id === 'app-backend-1');
    assert.ok(approvalMsg, 'Backend approval card must be parsed onto context message');

    // 2. Answer Approval Card -> simulate transient 503 failure -> preserves answer -> retry succeeds -> pendingAction
    await React.act(async () => {
      await latestCtx.submitApprovalAnswers(approvalMsg.id, 'app-backend-1', {
        'q-bucket': { selectedOptionIds: ['today'] },
      });
      await flushReact(4);
    });

    const failedApprovalMsg = latestCtx.chatMessages.find((m) => m.id === approvalMsg.id);
    assert.ok(failedApprovalMsg.approvalPrompt.errorMessage);
    assert.strictEqual(latestCtx.tasks.length, baselineTaskCount);

    // Retry submit -> succeeds -> pendingAction appears!
    await React.act(async () => {
      await latestCtx.submitApprovalAnswers(approvalMsg.id, 'app-backend-1', {
        'q-bucket': { selectedOptionIds: ['today'] },
      });
      await flushReact(4);
    });

    const pendingActionMsg = latestCtx.chatMessages.find(
      (m) => m.pendingAction?.actionId === 'act-stage52d-1'
    );
    assert.ok(
      pendingActionMsg,
      'Authoritative pendingAction must appear before any task is created'
    );
    assert.strictEqual(
      latestCtx.tasks.length,
      baselineTaskCount,
      'Submitting approval answers must NOT bypass confirmation'
    );

    // 3. Confirm pending action -> executes server action & syncs task!
    await React.act(async () => {
      await latestCtx.confirmPendingAction(pendingActionMsg.id, 'act-stage52d-1');
      await flushReact(4);
    });

    assert.ok(confirmedActionId && confirmedActionId.includes('act-stage52d-1'));
    assert.strictEqual(latestCtx.tasks.length, baselineTaskCount + 1);
    assert.ok(latestCtx.tasks.some((t) => t.title === 'API contract audit'));
  } finally {
    global.fetch = originalFetch;
    await React.act(async () => {
      root.unmount();
    });
    dom.cleanup();
  }
});
