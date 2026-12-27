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
  stripEphemeralChatMessages,
  savePersistedState,
  loadPersistedState,
} = require('../build-tests/src/services/persistenceService');
const {
  sendAiChatMessage,
  proposeTaskFromComposer,
  classifyTaskComposerError,
} = require('../build-tests/src/services/assistantService');
const {
  localTaskToRemotePayload,
  remoteTaskToLocalTask,
} = require('../build-tests/src/services/taskService');
const {
  reconcileConfirmedRemoteTask,
} = require('../build-tests/src/services/taskSyncEngine');
const {
  TASK_COMPOSER_MAX_TITLE_LENGTH,
  TASK_COMPOSER_MAX_DESCRIPTION_LENGTH,
  TASK_COMPOSER_MAX_PAYLOAD_BYTES,
  TASK_COMPOSER_PRIORITIES,
  TASK_COMPOSER_DOMAINS,
  TASK_COMPOSER_RITUAL_TIMES,
  TASK_COMPOSER_SCHEDULE_BUCKETS,
  isValidIsoCalendarDate,
  normalizeTaskComposerTimeSlot,
  parseBackendTaskComposer,
  validateTaskComposerDraft,
  buildTaskComposerProposePayload,
  buildActiveTaskDraftPayload,
  sanitizeRestoredTaskComposer,
} = require('../build-tests/src/utils/aiTaskComposer');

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

function loadComposerModulesHarness() {
  const pressHandlers = new Map();
  const textChangeHandlers = new Map();

  function toDomProps(props) {
    const out = {};
    if (props && props.testID) out['data-testid'] = props.testID;
    if (props && props.accessibilityLabel) {
      out['aria-label'] = String(props.accessibilityLabel);
    }
    if (props && props.accessibilityState) {
      out['data-a11y-state'] = JSON.stringify(props.accessibilityState);
    }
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
      openURL: async () => {},
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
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
      return React.createElement(
        'rn-pressable',
        toDomProps(props),
        typeof props.children === 'function'
          ? props.children({ pressed: false })
          : props.children || null
      );
    },
    TextInput: (props) => {
      if (props.testID) {
        textChangeHandlers.set(props.testID, {
          onChangeText: props.onChangeText,
          onBlur: props.onBlur,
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
  const aiTaskComposerExports = require('../build-tests/src/utils/aiTaskComposer');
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
    if (request === '../utils/aiTaskComposer' || request === '../../utils/aiTaskComposer') {
      return aiTaskComposerExports;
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
      '../src/components/copilot/AITaskComposerCard.tsx',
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
    const composerCardMod = require('../src/components/copilot/AITaskComposerCard.tsx');

    return {
      CopilotScreen: copilotScreenMod.default,
      CopilotMessageItem: messageItemMod.CopilotMessageItem,
      AITaskComposerCard: composerCardMod.AITaskComposerCard,
      getPressHandler: (id) => pressHandlers.get(id),
      getTextHandler: (id) => textChangeHandlers.get(id),
      clearHandlers: () => {
        pressHandlers.clear();
        textChangeHandlers.clear();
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

function makeJsonResponse(status, bodyObj) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status >= 200 && status < 300 ? 'OK' : 'Error',
    headers: { get: () => 'application/json' },
    json: async () => bodyObj,
    text: async () => JSON.stringify(bodyObj),
  };
}

function makeAbortError() {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function makeBaseBootstrapFetch(customHandler, options = {}) {
  const userId = options.userId ?? 7;
  const email = options.email ?? 'stage52e@lifeos.app';
  const tasksList = options.tasksList ?? [];

  return async (url, init = {}) => {
    const urlStr = String(url);
    if (init.signal && init.signal.aborted) {
      throw makeAbortError();
    }

    if (customHandler) {
      const customResult = await customHandler(urlStr, init);
      if (customResult !== undefined) {
        return customResult;
      }
    }

    if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
      return makeJsonResponse(200, {
        id: userId,
        email,
        full_name: 'Stage 5.2E Engineer',
        timezone: 'UTC',
        onboarding_completed: true,
      });
    }
    if (urlStr.endsWith(API_ENDPOINTS.TASKS) || urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
      return makeJsonResponse(
        200,
        urlStr.endsWith(API_ENDPOINTS.TASKS_SYNC)
          ? { tasks: tasksList, deleted_client_ids: [] }
          : tasksList
      );
    }
    if (
      urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS) ||
      urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
    ) {
      return makeJsonResponse(
        200,
        urlStr.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)
          ? { events: [], deleted_client_ids: [] }
          : []
      );
    }
    if (urlStr.endsWith(API_ENDPOINTS.FINANCE_OVERVIEW) || urlStr.endsWith(API_ENDPOINTS.FINANCE_SYNC)) {
      return makeJsonResponse(200, {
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
      return makeJsonResponse(200, {
        allow_tasks_context: true,
        allow_calendar_context: true,
        allow_finance_context: false,
        allow_private_notes: false,
        allow_personal_context: false,
        updated_at: new Date().toISOString(),
      });
    }
    if (urlStr.endsWith(API_ENDPOINTS.AI_PREFERENCES)) {
      return makeJsonResponse(200, { timezone: 'UTC' });
    }
    if (urlStr.endsWith(API_ENDPOINTS.AI_INSIGHTS)) {
      return makeJsonResponse(200, { insights: [] });
    }
    return makeJsonResponse(200, {});
  };
}

async function setupAuthenticatedUser(tokenPrefix = 'stage52e') {
  mockSecureStore.clearStorage();
  mockAsyncStorage.clearStorage();
  setStorageDriver(new NativeSecureStoreDriver());
  await saveTokens(`${tokenPrefix}-access-token`, `${tokenPrefix}-refresh-token`);
}

function makeBackendTaskFixture(overrides = {}) {
  return {
    id: 501,
    client_id: 'composer-task-501',
    title: 'Prepare distributed systems notes',
    description: 'Review Paxos and Raft proofs',
    category: 'Study',
    domain: 'growth',
    priority: 'urgent',
    ritual_time: 'anytime',
    schedule_bucket: 'someday',
    due_date: '2026-12-05T00:00:00Z',
    time_slot: '14:30',
    project_tag: 'CS-501',
    completed: false,
    is_priority: true,
    created_at: '2026-11-16T10:00:00Z',
    updated_at: '2026-11-16T10:00:00Z',
    ...overrides,
  };
}

test('Stage 5.2E-1: Parser, date/time helpers, validation, strict propose & active_task_draft payloads, and restoration sanitization', () => {
  // Validations of calendar date & time helpers
  assert.strictEqual(isValidIsoCalendarDate('2024-02-29'), true);
  assert.strictEqual(isValidIsoCalendarDate('2025-02-29'), false);
  assert.strictEqual(isValidIsoCalendarDate('2026-13-01'), false);
  assert.strictEqual(isValidIsoCalendarDate('2026-11-31'), false);

  assert.strictEqual(normalizeTaskComposerTimeSlot(''), '');
  assert.strictEqual(normalizeTaskComposerTimeSlot('10:00 AM'), '10:00');
  assert.strictEqual(normalizeTaskComposerTimeSlot('2:30 pm'), '14:30');
  assert.strictEqual(normalizeTaskComposerTimeSlot('12:15 am'), '00:15');
  assert.strictEqual(normalizeTaskComposerTimeSlot('12:00 PM'), '12:00');
  assert.strictEqual(normalizeTaskComposerTimeSlot('19:45'), '19:45');
  assert.strictEqual(normalizeTaskComposerTimeSlot('25:00'), null);
  assert.strictEqual(normalizeTaskComposerTimeSlot('not-a-time'), null);

  // Reject malformed draft containers and bad draft_ids
  assert.strictEqual(parseBackendTaskComposer(null), undefined);
  assert.strictEqual(parseBackendTaskComposer({ title: 'No draft id' }), undefined);
  assert.strictEqual(
    parseBackendTaskComposer({ draft_id: 'bad\nid', title: 'Bad control id' }),
    undefined
  );

  // Parses all 10 supported fields while preserving urgent / growth / anytime / someday and stripping unknown extras
  const parsed = parseBackendTaskComposer(
    {
      draft_id: 'draft-101',
      title: '  Write audit tests  ',
      description: '  Verify all fields  ',
      due_date: '2026-12-01',
      time_slot: '3:05 pm',
      priority: 'urgent',
      category: 'Engineering',
      domain: 'growth',
      project_tag: 'LifeOS-52E',
      ritual_time: 'anytime',
      schedule_bucket: 'someday',
      missing_required_fields: ['title'],
      reminders: ['ignored'],
      recurrence: 'daily',
      checklist: [{ text: 'ignored' }],
    },
    'req-chat-1'
  );
  assert.ok(parsed);
  assert.strictEqual(parsed.draftId, 'draft-101');
  assert.strictEqual(parsed.title, 'Write audit tests');
  assert.strictEqual(parsed.description, 'Verify all fields');
  assert.strictEqual(parsed.dueDate, '2026-12-01');
  assert.strictEqual(parsed.timeSlot, '15:05');
  assert.strictEqual(parsed.priority, 'urgent');
  assert.strictEqual(parsed.category, 'Engineering');
  assert.strictEqual(parsed.domain, 'growth');
  assert.strictEqual(parsed.projectTag, 'LifeOS-52E');
  assert.strictEqual(parsed.ritualTime, 'anytime');
  assert.strictEqual(parsed.scheduleBucket, 'someday');
  assert.deepStrictEqual(parsed.missingRequiredFields, []);
  assert.strictEqual('reminders' in parsed, false);
  assert.strictEqual('recurrence' in parsed, false);
  assert.strictEqual('checklist' in parsed, false);

  // Missing title flags missingRequiredFields and fails validation
  const missingTitleDraft = parseBackendTaskComposer({
    draft_id: 'draft-missing-title',
    title: null,
    priority: 'medium',
  });
  assert.ok(missingTitleDraft);
  assert.deepStrictEqual(missingTitleDraft.missingRequiredFields, ['title']);
  const missingVal = validateTaskComposerDraft(missingTitleDraft);
  assert.strictEqual(missingVal.valid, false);
  assert.ok(missingVal.errors.title);

  // Length limits: title <= 120, description <= 500
  const overLimitVal = validateTaskComposerDraft({
    ...parsed,
    title: 'T'.repeat(TASK_COMPOSER_MAX_TITLE_LENGTH + 1),
    description: 'D'.repeat(TASK_COMPOSER_MAX_DESCRIPTION_LENGTH + 1),
  });
  assert.strictEqual(overLimitVal.valid, false);
  assert.ok(overLimitVal.errors.title);
  assert.ok(overLimitVal.errors.description);

  // Independent date-only (dueDate present, timeSlot blank) and time-only (timeSlot present, dueDate blank)
  const dateOnlyPayload = buildTaskComposerProposePayload({
    ...parsed,
    dueDate: '2026-12-10',
    timeSlot: '',
  });
  assert.strictEqual(dateOnlyPayload.due_date, '2026-12-10');
  assert.strictEqual(dateOnlyPayload.time_slot, null);

  const timeOnlyPayload = buildTaskComposerProposePayload({
    ...parsed,
    dueDate: '',
    timeSlot: '9:15 am',
  });
  assert.strictEqual(timeOnlyPayload.due_date, null);
  assert.strictEqual(timeOnlyPayload.time_slot, '09:15');

  // Strict propose payload omits ALL forbidden fields
  const allowedProposeKeys = new Set([
    'title',
    'description',
    'due_date',
    'time_slot',
    'priority',
    'category',
    'domain',
    'project_tag',
    'ritual_time',
    'schedule_bucket',
  ]);
  assert.deepStrictEqual(
    new Set(Object.keys(dateOnlyPayload)),
    allowedProposeKeys,
    'propose-task request must send strictly the 10 allowed task draft fields'
  );

  // active_task_draft payload respects <= 4096 UTF-8 byte ceiling & strips control chars
  const activeDraftPayload = buildActiveTaskDraftPayload({
    ...parsed,
    title: 'Study\nAlgorithms',
    description: 'X'.repeat(5000),
    timeSlot: '5:45 pm',
  });
  assert.strictEqual(activeDraftPayload.title, 'Study Algorithms');
  assert.strictEqual(activeDraftPayload.time_slot, '17:45');
  assert.strictEqual('draft_id' in activeDraftPayload, false);
  assert.ok(
    Buffer.byteLength(JSON.stringify(activeDraftPayload), 'utf8') <=
      TASK_COMPOSER_MAX_PAYLOAD_BYTES
  );

  // Restored composer sanitization clears submittedActionId & re-normalizes non-terminal/unsafe states
  const restoredFromSubmitting = sanitizeRestoredTaskComposer({
    draftId: 'draft-restored',
    title: 'Restored',
    priority: 'urgent',
    domain: 'growth',
    ritualTime: 'anytime',
    scheduleBucket: 'someday',
    status: 'submitting',
    submittedActionId: 'act-spoofed',
    errorMessage: 'Old error',
  });
  assert.ok(restoredFromSubmitting);
  assert.strictEqual(restoredFromSubmitting.status, 'editing');
  assert.strictEqual(restoredFromSubmitting.submittedActionId, undefined);
  assert.strictEqual(restoredFromSubmitting.errorMessage, undefined);
  assert.strictEqual(restoredFromSubmitting.priority, 'urgent');

  const restoredSubmitted = sanitizeRestoredTaskComposer({
    draftId: 'draft-done',
    title: 'Done',
    status: 'submitted',
    submittedActionId: 'act-123',
  });
  assert.ok(restoredSubmitted);
  assert.strictEqual(restoredSubmitted.status, 'editing');
  assert.strictEqual(restoredSubmitted.submittedActionId, undefined);

  assert.deepStrictEqual(TASK_COMPOSER_PRIORITIES, ['low', 'medium', 'high', 'urgent']);
  assert.deepStrictEqual(TASK_COMPOSER_DOMAINS, [
    'work',
    'personal',
    'health',
    'finance',
    'growth',
  ]);
  assert.deepStrictEqual(TASK_COMPOSER_RITUAL_TIMES, [
    'morning',
    'afternoon',
    'evening',
    'anytime',
  ]);
  assert.deepStrictEqual(TASK_COMPOSER_SCHEDULE_BUCKETS, ['today', 'upcoming', 'someday']);
});

test('Stage 5.2E-2: Assistant service active_task_draft forwarding, proposeTaskFromComposer, and error classification', async () => {
  await setupAuthenticatedUser('stage52e-svc');
  const prevFetch = global.fetch;

  try {
    let seenChatBody = null;
    let seenProposeBody = null;
    let seenProposeUrl = '';

    global.fetch = makeBaseBootstrapFetch(async (urlStr, init) => {
      if (urlStr.endsWith(API_ENDPOINTS.AI_CHAT)) {
        seenChatBody = JSON.parse(init.body);
        return makeJsonResponse(200, {
          request_id: 'req-svc-chat',
          user_id: 7,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          reply: '',
          finish_reason: 'stop',
          privacy_level: 1,
          privacy_sanitized: true,
          ephemeral_mode: true,
          persisted: false,
          latency_ms: 88,
          is_mock: false,
          created_at: new Date().toISOString(),
          task_composer: {
            draft_id: 'draft-svc-1',
            title: 'Finish OS assignment',
            description: 'Chapters 3 to 5',
            due_date: '2026-12-02',
            time_slot: '10:00',
            priority: 'urgent',
            category: 'Study',
            domain: 'growth',
            project_tag: 'OS',
            ritual_time: 'morning',
            schedule_bucket: 'upcoming',
            missing_required_fields: [],
          },
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_ACTION_PROPOSE_TASK)) {
        seenProposeUrl = urlStr;
        seenProposeBody = JSON.parse(init.body);
        return makeJsonResponse(200, {
          action_id: 'act-prop-901',
          action_type: 'create_task',
          status: 'pending',
          expires_at: new Date(Date.now() + 600000).toISOString(),
          proposed_task: {
            title: 'Finish OS assignment',
            description: 'Chapters 3 to 5',
            due_date: '2026-12-02',
            time_slot: '10:00',
            priority: 'urgent',
            category: 'Study',
            domain: 'growth',
            project_tag: 'OS',
            ritual_time: 'morning',
            schedule_bucket: 'upcoming',
          },
        });
      }
      return undefined;
    });

    const chatResp = await sendAiChatMessage('Make it due Dec 2 at 10 AM', {
      activeTaskDraft: {
        title: 'Finish assignment',
        description: null,
        due_date: null,
        time_slot: null,
        priority: 'medium',
        category: 'General',
        domain: 'work',
        project_tag: 'General',
        ritual_time: 'anytime',
        schedule_bucket: 'today',
      },
    });
    assert.ok(seenChatBody.active_task_draft);
    assert.strictEqual(seenChatBody.active_task_draft.title, 'Finish assignment');
    assert.ok(chatResp.task_composer);
    const parsedComposerFromChat = parseBackendTaskComposer(
      chatResp.task_composer,
      chatResp.request_id
    );
    assert.ok(parsedComposerFromChat);
    assert.strictEqual(parsedComposerFromChat.draftId, 'draft-svc-1');
    assert.strictEqual(parsedComposerFromChat.priority, 'urgent');
    assert.strictEqual(parsedComposerFromChat.domain, 'growth');

    const proposePayload = buildTaskComposerProposePayload(parsedComposerFromChat);
    const pendingAction = await proposeTaskFromComposer(proposePayload);
    assert.ok(seenProposeUrl.endsWith(API_ENDPOINTS.AI_ACTION_PROPOSE_TASK));
    assert.strictEqual(seenProposeBody.priority, 'urgent');
    assert.strictEqual(seenProposeBody.domain, 'growth');
    assert.strictEqual(pendingAction.actionId, 'act-prop-901');
    assert.strictEqual(pendingAction.status, 'pending');
    assert.strictEqual(pendingAction.proposedTask.time_slot, '10:00');

    assert.match(classifyTaskComposerError({ status: 422, data: { detail: 'Bad date' } }).message, /Bad date/);
    assert.match(classifyTaskComposerError({ status: 403 }).message, /permission/i);
    assert.match(classifyTaskComposerError({ status: 410 }).message, /expired/i);
    assert.match(classifyTaskComposerError({ status: 429 }).message, /too many/i);
    assert.match(classifyTaskComposerError({ status: 503 }).message, /unavailable/i);
    assert.match(classifyTaskComposerError({ isNetworkError: true }).message, /connect/i);
  } finally {
    global.fetch = prevFetch;
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
  }
});

test('Stage 5.2E-3: Enum preservation (urgent, growth, anytime, someday + high/medium/low) & persistence round-trip', async () => {
  await setupAuthenticatedUser('stage52e-enums');

  const enumMatrix = [
    {
      id: 'task-enum-1',
      title: 'Urgent Growth Anytime Someday',
      priority: 'urgent',
      domain: 'growth',
      ritualTime: 'anytime',
      scheduleBucket: 'someday',
    },
    {
      id: 'task-enum-2',
      title: 'High Work Morning Today',
      priority: 'high',
      domain: 'work',
      ritualTime: 'morning',
      scheduleBucket: 'today',
    },
    {
      id: 'task-enum-3',
      title: 'Medium Health Afternoon Upcoming',
      priority: 'medium',
      domain: 'health',
      ritualTime: 'afternoon',
      scheduleBucket: 'upcoming',
    },
    {
      id: 'task-enum-4',
      title: 'Low Finance Evening Today',
      priority: 'low',
      domain: 'finance',
      ritualTime: 'evening',
      scheduleBucket: 'today',
    },
  ];

  for (const item of enumMatrix) {
    const payload = localTaskToRemotePayload({
      id: item.id,
      title: item.title,
      domain: item.domain,
      priority: item.priority,
      ritualTime: item.ritualTime,
      scheduleBucket: item.scheduleBucket,
      dueDate: '2026-12-08',
      timeSlot: '16:20',
      category: 'Deep Work',
      projectTag: 'Research',
      completed: false,
      syncStatus: 'synced',
    });
    assert.strictEqual(payload.priority, item.priority);
    assert.strictEqual(payload.domain, item.domain);
    assert.strictEqual(payload.ritual_time, item.ritualTime);
    assert.strictEqual(payload.schedule_bucket, item.scheduleBucket);

    const decoded = remoteTaskToLocalTask(
      makeBackendTaskFixture({
        client_id: item.id,
        title: item.title,
        priority: item.priority,
        domain: item.domain,
        ritual_time: item.ritualTime,
        schedule_bucket: item.scheduleBucket,
      })
    );
    assert.strictEqual(decoded.priority, item.priority);
    assert.strictEqual(decoded.domain, item.domain);
    assert.strictEqual(decoded.ritualTime, item.ritualTime);
    assert.strictEqual(decoded.scheduleBucket, item.scheduleBucket);
  }

  // Confirmed reconciliation also preserves urgent / growth / anytime / someday
  const reconciled = reconcileConfirmedRemoteTask(
    [],
    [],
    makeBackendTaskFixture({
      client_id: 'task-reconcile-enum',
      priority: 'urgent',
      domain: 'growth',
      ritual_time: 'anytime',
      schedule_bucket: 'someday',
    })
  );
  assert.strictEqual(reconciled.tasks[0].priority, 'urgent');
  assert.strictEqual(reconciled.tasks[0].domain, 'growth');
  assert.strictEqual(reconciled.tasks[0].ritualTime, 'anytime');
  assert.strictEqual(reconciled.tasks[0].scheduleBucket, 'someday');

  // Persistence round-trip preserves task enums and strips ephemeral TaskComposer messages
  const stripped = stripEphemeralChatMessages([
    {
      id: 'msg-eph-composer',
      sender: 'assistant',
      text: 'Draft ready',
      timestamp: '10:00',
      isEphemeral: true,
      taskComposer: parseBackendTaskComposer({
        draft_id: 'draft-eph',
        title: 'Secret draft',
      }),
    },
    {
      id: 'msg-persistent-composer',
      sender: 'assistant',
      text: 'Non-ephemeral draft',
      timestamp: '10:01',
      isEphemeral: false,
      taskComposer: {
        ...parseBackendTaskComposer({
          draft_id: 'draft-pers',
          title: 'Sanitized task',
          priority: 'urgent',
          domain: 'growth',
          ritual_time: 'anytime',
          schedule_bucket: 'someday',
        }),
        status: 'submitted',
        submittedActionId: 'act-must-strip',
      },
    },
  ]);
  assert.strictEqual(stripped.length, 1);
  assert.strictEqual(stripped[0].id, 'msg-persistent-composer');
  assert.strictEqual(stripped[0].taskComposer.submittedActionId, undefined);
  assert.strictEqual(stripped[0].taskComposer.status, 'editing');
  assert.strictEqual(stripped[0].taskComposer.priority, 'urgent');

  await savePersistedState(
    {
      tasks: reconciled.tasks,
      events: [],
      transactions: [],
      bills: [],
      subscriptions: [],
      budgets: [],
      budgetLimit: 2000,
      chatMessages: [
        {
          id: 'msg-eph-save',
          sender: 'assistant',
          text: 'Should not persist',
          timestamp: '10:02',
          isEphemeral: true,
          taskComposer: parseBackendTaskComposer({
            draft_id: 'draft-save',
            title: 'Should drop',
          }),
        },
      ],
    },
    7
  );
  const loaded = await loadPersistedState(7);
  assert.strictEqual(loaded.state.tasks[0].priority, 'urgent');
  assert.strictEqual(loaded.state.tasks[0].domain, 'growth');
  assert.strictEqual(loaded.state.tasks[0].ritualTime, 'anytime');
  assert.strictEqual(loaded.state.tasks[0].scheduleBucket, 'someday');
  assert.strictEqual(loaded.state.chatMessages.length, 0);

  mockSecureStore.clearStorage();
  mockAsyncStorage.clearStorage();
});

test('Stage 5.2E-4: AITaskComposerCard UI interactions, validation, enum chips, duplicate-tap/busy lock, and CopilotMessageItem wiring', async () => {
  const dom = installDomStub();
  const root = ReactDOMClient.createRoot(dom.rootNode);
  const harness = loadComposerModulesHarness();

  try {
    const draft = parseBackendTaskComposer({
      draft_id: 'draft-ui-1',
      title: '',
      description: '',
      due_date: '',
      time_slot: '',
      priority: 'medium',
      category: 'General',
      domain: 'work',
      project_tag: 'General',
      ritual_time: 'anytime',
      schedule_bucket: 'today',
      missing_required_fields: ['title'],
    });

    const updates = [];
    const submissions = [];
    const cancellations = [];

    const renderComposer = async (nextComposer, extraProps = {}) => {
      harness.clearHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(harness.AITaskComposerCard, {
            messageId: 'msg-ui-1',
            composer: nextComposer,
            onUpdateDraft: (mId, dId, patch) => updates.push({ mId, dId, patch }),
            onSubmitDraft: (mId, dId) => submissions.push({ mId, dId }),
            onCancelDraft: (mId, dId) => cancellations.push({ mId, dId }),
            ...extraProps,
          })
        );
      });
    };

    await renderComposer(draft);
    assert.ok(findNodeByTestId(dom.rootNode, 'task-composer-card-draft-ui-1'));
    const cardTextMissingTitle = collectDomText(dom.rootNode);
    assert.ok(cardTextMissingTitle.includes('Task title is required.'));
    assert.strictEqual(cardTextMissingTitle.toLowerCase().includes('reminders'), false);
    assert.strictEqual(cardTextMissingTitle.toLowerCase().includes('recurrence'), false);
    assert.strictEqual(cardTextMissingTitle.toLowerCase().includes('duration'), false);

    // Review Task blocked while title missing, yet other fields remain editable
    const submitMissing = harness.getPressHandler('task-composer-submit-draft-ui-1');
    assert.strictEqual(submitMissing.disabled, true);

    await React.act(async () => {
      harness.getPressHandler('task-composer-priority-urgent-draft-ui-1').onPress();
      harness.getPressHandler('task-composer-domain-growth-draft-ui-1').onPress();
      harness.getPressHandler('task-composer-ritual-anytime-draft-ui-1').onPress();
      harness.getPressHandler('task-composer-bucket-someday-draft-ui-1').onPress();
      harness.getTextHandler('task-composer-date-draft-ui-1').onChangeText('2026-12-09');
      harness.getTextHandler('task-composer-time-draft-ui-1').onChangeText('2:45 pm');
    });
    assert.strictEqual(updates.some((u) => u.patch.priority === 'urgent'), true);
    assert.strictEqual(updates.some((u) => u.patch.domain === 'growth'), true);
    assert.strictEqual(updates.some((u) => u.patch.scheduleBucket === 'someday'), true);

    // Blur time normalizes '2:45 pm' -> '14:45'
    await renderComposer({ ...draft, timeSlot: '2:45 pm' });
    updates.length = 0;
    await React.act(async () => {
      harness.getTextHandler('task-composer-time-draft-ui-1').onBlur();
    });
    assert.deepStrictEqual(updates[0].patch, { timeSlot: '14:45' });

    // Oversized title/description block submission and show validation message
    await renderComposer({
      ...draft,
      title: 'A'.repeat(121),
      description: 'B'.repeat(501),
    });
    assert.strictEqual(harness.getPressHandler('task-composer-submit-draft-ui-1').disabled, true);
    assert.ok(findNodeByTestId(dom.rootNode, 'task-composer-title-error-draft-ui-1'));

    // Valid title enables Review Task & calls onSubmitDraft
    await renderComposer({
      ...draft,
      title: 'Review lecture notes',
      priority: 'urgent',
      domain: 'growth',
      ritualTime: 'anytime',
      scheduleBucket: 'someday',
      dueDate: '2026-12-09',
      timeSlot: '14:45',
    });
    assert.strictEqual(harness.getPressHandler('task-composer-submit-draft-ui-1').disabled, false);
    await React.act(async () => {
      harness.getPressHandler('task-composer-submit-draft-ui-1').onPress();
    });
    assert.deepStrictEqual(submissions, [{ mId: 'msg-ui-1', dId: 'draft-ui-1' }]);

    // Submitting or busy locks inputs and buttons
    await renderComposer(
      { ...draft, title: 'Review lecture notes', status: 'submitting' },
      { isBusy: true }
    );
    assert.strictEqual(harness.getPressHandler('task-composer-submit-draft-ui-1').disabled, true);
    assert.strictEqual(harness.getPressHandler('task-composer-cancel-draft-ui-1').disabled, true);
    assert.strictEqual(harness.getTextHandler('task-composer-title-draft-ui-1').editable, false);

    // Submitted and cancelled compact summary states render cleanly
    await renderComposer({ ...draft, title: 'Review lecture notes', status: 'submitted' });
    assert.ok(findNodeByTestId(dom.rootNode, 'task-composer-submitted-draft-ui-1'));
    await renderComposer({ ...draft, title: 'Review lecture notes', status: 'cancelled' });
    assert.ok(findNodeByTestId(dom.rootNode, 'task-composer-cancelled-draft-ui-1'));

    // CopilotMessageItem integrates AITaskComposerCard + PendingTaskActionCard together cleanly
    harness.clearHandlers();
    await React.act(async () => {
      root.render(
        React.createElement(harness.CopilotMessageItem, {
          message: {
            id: 'msg-item-composer',
            sender: 'assistant',
            text: 'Here is an editable task draft.',
            timestamp: '10:05',
            taskComposer: { ...draft, title: 'Prepare sprint demo' },
            pendingAction: {
              actionId: 'act-msg-item-1',
              actionType: 'create_task',
              status: 'pending',
              expiresAt: new Date(Date.now() + 600000).toISOString(),
              proposedTask: {
                title: 'Prepare sprint demo',
                priority: 'urgent',
                schedule_bucket: 'someday',
              },
            },
          },
          isActionSubmitting: false,
          onConfirmAction: () => {},
          onCancelAction: () => {},
        })
      );
    });
    assert.ok(findNodeByTestId(dom.rootNode, 'task-composer-card-draft-ui-1'));
    assert.ok(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'));
  } finally {
    await React.act(async () => {
      root.unmount();
    });
    dom.cleanup();
  }
});

test('Stage 5.2E-5: End-to-end Copilot Task Composer -> edit -> Review Task -> Confirm Task creates task only on confirm', async () => {
  await setupAuthenticatedUser('stage52e-e2e');
  const prevFetch = global.fetch;
  const dom = installDomStub();
  const root = ReactDOMClient.createRoot(dom.rootNode);
  const harness = loadComposerModulesHarness();

  try {
    let directTaskPostCount = 0;
    let proposeCalls = 0;
    let lastProposeBody = null;
    let confirmCalls = 0;

    global.fetch = makeBaseBootstrapFetch(async (urlStr, init) => {
      if (urlStr.endsWith(API_ENDPOINTS.TASKS) && String(init.method || 'GET').toUpperCase() === 'POST') {
        directTaskPostCount += 1;
        return makeJsonResponse(201, {});
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return makeJsonResponse(200, {
          request_id: 'req-e2e-chat-1',
          user_id: 7,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          reply: 'I drafted a task for your study session. Review and edit before confirming.',
          finish_reason: 'stop',
          privacy_level: 1,
          privacy_sanitized: true,
          ephemeral_mode: true,
          persisted: false,
          latency_ms: 95,
          is_mock: false,
          created_at: new Date().toISOString(),
          task_composer: {
            draft_id: 'draft-e2e-1',
            title: 'Study tomorrow',
            description: '',
            due_date: '2026-12-04',
            time_slot: '10:00',
            priority: 'medium',
            category: 'General',
            domain: 'work',
            project_tag: 'General',
            ritual_time: 'morning',
            schedule_bucket: 'today',
            missing_required_fields: [],
          },
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_ACTION_PROPOSE_TASK)) {
        proposeCalls += 1;
        lastProposeBody = JSON.parse(init.body);
        return makeJsonResponse(200, {
          action_id: 'act-e2e-99',
          action_type: 'create_task',
          status: 'pending',
          expires_at: new Date(Date.now() + 600000).toISOString(),
          proposed_task: {
            title: lastProposeBody.title,
            description: lastProposeBody.description,
            due_date: lastProposeBody.due_date,
            time_slot: lastProposeBody.time_slot,
            priority: lastProposeBody.priority,
            category: lastProposeBody.category,
            domain: lastProposeBody.domain,
            project_tag: lastProposeBody.project_tag,
            ritual_time: lastProposeBody.ritual_time,
            schedule_bucket: lastProposeBody.schedule_bucket,
          },
        });
      }
      if (urlStr.endsWith('/api/v1/ai/actions/act-e2e-99/confirm')) {
        confirmCalls += 1;
        return makeJsonResponse(200, {
          action_id: 'act-e2e-99',
          action_type: 'create_task',
          status: 'executed',
          confirmed_at: new Date().toISOString(),
          executed_entity_client_id: 'task-e2e-created-99',
          task: makeBackendTaskFixture({
            id: 999,
            client_id: 'task-e2e-created-99',
            title: lastProposeBody.title,
            description: lastProposeBody.description,
            due_date: `${lastProposeBody.due_date}T00:00:00Z`,
            time_slot: lastProposeBody.time_slot,
            priority: lastProposeBody.priority,
            category: lastProposeBody.category,
            domain: lastProposeBody.domain,
            project_tag: lastProposeBody.project_tag,
            ritual_time: lastProposeBody.ritual_time,
            schedule_bucket: lastProposeBody.schedule_bucket,
          }),
        });
      }
      return undefined;
    });

    let ctxRef = null;
    function E2EHarness() {
      ctxRef = useLifeOS();
      return React.createElement(harness.CopilotScreen);
    }

    await React.act(async () => {
      root.render(React.createElement(LifeOSProvider, null, React.createElement(E2EHarness)));
      await flushReact(8);
    });

    const initialTasksCount = ctxRef.tasks.length;
    await React.act(async () => {
      await ctxRef.sendChatMessage('I need to study tomorrow at 10 AM');
      await flushReact(4);
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 450));
    });

    // Draft displayed, activity trace awaits confirmation, NO task created yet
    assert.strictEqual(ctxRef.tasks.length, initialTasksCount);
    assert.strictEqual(directTaskPostCount, 0);
    assert.ok(findNodeByTestId(dom.rootNode, 'task-composer-card-draft-e2e-1'));

    const composerMsg = ctxRef.chatMessages.find((m) => m.taskComposer?.draftId === 'draft-e2e-1');
    assert.ok(composerMsg);
    const traceAfterChat = ctxRef.chatOperationTraces.find(
      (t) => t.operationId === composerMsg.operationId
    );
    assert.strictEqual(traceAfterChat.status, 'awaiting_confirmation');
    assert.strictEqual(traceAfterChat.statusLabel, 'Draft ready for review');

    // User edits multiple fields natively on the composer card before clicking Review Task
    await React.act(async () => {
      harness
        .getTextHandler('task-composer-title-draft-e2e-1')
        .onChangeText('Study Distributed Systems');
      harness
        .getTextHandler('task-composer-description-draft-e2e-1')
        .onChangeText('Cover Chandy-Lamport snapshots');
      harness.getTextHandler('task-composer-date-draft-e2e-1').onChangeText('2026-12-05');
      harness.getTextHandler('task-composer-time-draft-e2e-1').onChangeText('2:30 pm');
      harness.getPressHandler('task-composer-priority-urgent-draft-e2e-1').onPress();
      await flushReact(2);
    });

    await React.act(async () => {
      const moreBtn = harness.getPressHandler('task-composer-more-draft-e2e-1');
      if (moreBtn) {
        moreBtn.onPress();
      }
      await flushReact(4);
    });

    await React.act(async () => {
      harness.getPressHandler('task-composer-domain-growth-draft-e2e-1').onPress();
      harness.getPressHandler('task-composer-ritual-anytime-draft-e2e-1').onPress();
      harness.getPressHandler('task-composer-bucket-someday-draft-e2e-1').onPress();
      await flushReact(4);
    });

    // Click Review Task -> calls propose-task ONLY, NOT addTask/confirm
    await React.act(async () => {
      await harness.getPressHandler('task-composer-submit-draft-e2e-1').onPress();
      await flushReact(4);
    });

    assert.strictEqual(proposeCalls, 1);
    assert.strictEqual(confirmCalls, 0);
    assert.strictEqual(directTaskPostCount, 0);
    assert.strictEqual(ctxRef.tasks.length, initialTasksCount);
    assert.deepStrictEqual(lastProposeBody, {
      title: 'Study Distributed Systems',
      description: 'Cover Chandy-Lamport snapshots',
      due_date: '2026-12-05',
      time_slot: '14:30',
      priority: 'urgent',
      category: 'General',
      domain: 'growth',
      project_tag: 'General',
      ritual_time: 'anytime',
      schedule_bucket: 'someday',
    });

    const msgAfterPropose = ctxRef.chatMessages.find((m) => m.id === composerMsg.id);
    assert.strictEqual(msgAfterPropose.taskComposer.status, 'submitted');
    assert.strictEqual(msgAfterPropose.taskComposer.submittedActionId, 'act-e2e-99');
    assert.ok(msgAfterPropose.pendingAction);
    assert.strictEqual(msgAfterPropose.pendingAction.actionId, 'act-e2e-99');
    assert.ok(findNodeByTestId(dom.rootNode, 'task-composer-submitted-draft-e2e-1'));
    assert.ok(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'));

    const traceAfterPropose = ctxRef.chatOperationTraces.find(
      (t) => t.operationId === composerMsg.operationId
    );
    assert.strictEqual(traceAfterPropose.status, 'awaiting_confirmation');
    assert.strictEqual(traceAfterPropose.statusLabel, 'Waiting for your confirmation');

    // Now click Confirm Task -> reconciles authoritative created task preserving all enums
    await React.act(async () => {
      await harness.getPressHandler('confirm-pending-task-btn').onPress();
      await flushReact(4);
    });

    assert.strictEqual(confirmCalls, 1);
    assert.strictEqual(directTaskPostCount, 0);
    assert.strictEqual(ctxRef.tasks.length, initialTasksCount + 1);
    const created = ctxRef.tasks.find((t) => t.id === 'task-e2e-created-99');
    assert.ok(created);
    assert.strictEqual(created.title, 'Study Distributed Systems');
    assert.strictEqual(created.priority, 'urgent');
    assert.strictEqual(created.domain, 'growth');
    assert.strictEqual(created.ritualTime, 'anytime');
    assert.strictEqual(created.scheduleBucket, 'someday');
    assert.strictEqual(created.timeSlot, '14:30');
    assert.strictEqual(created.dueDate, '2026-12-05');

    const traceAfterConfirm = ctxRef.chatOperationTraces.find(
      (t) => t.operationId === composerMsg.operationId
    );
    assert.strictEqual(traceAfterConfirm.status, 'completed');
  } finally {
    await React.act(async () => {
      root.unmount();
    });
    dom.cleanup();
    global.fetch = prevFetch;
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
  }
});

test('Stage 5.2E-6: Conversational refinement, stale response guard, 422/410/403 recovery, duplicate-submit guard, and post-submission isolation', async () => {
  await setupAuthenticatedUser('stage52e-refine');
  const prevFetch = global.fetch;
  const dom = installDomStub();
  const root = ReactDOMClient.createRoot(dom.rootNode);

  try {
    let chatTurn = 0;
    const chatBodies = [];
    let releaseSlowRefinement = null;
    let proposeAttempt = 0;

    global.fetch = makeBaseBootstrapFetch(async (urlStr, init) => {
      if (urlStr.endsWith(API_ENDPOINTS.AI_CHAT)) {
        chatTurn += 1;
        const body = JSON.parse(init.body);
        chatBodies.push(body);

        if (chatTurn === 1) {
          return makeJsonResponse(200, {
            request_id: 'req-ref-1',
            user_id: 7,
            provider: 'groq',
            model: 'openai/gpt-oss-20b',
            reply: 'Started draft.',
            finish_reason: 'stop',
            privacy_level: 1,
            privacy_sanitized: true,
            ephemeral_mode: true,
            persisted: false,
            latency_ms: 50,
            is_mock: false,
            created_at: new Date().toISOString(),
            task_composer: {
              draft_id: 'draft-ref-1',
              title: 'Buy milk',
              priority: 'low',
              schedule_bucket: 'today',
            },
          });
        }
        if (chatTurn === 2) {
          return makeJsonResponse(200, {
            request_id: 'req-ref-2',
            user_id: 7,
            provider: 'groq',
            model: 'openai/gpt-oss-20b',
            reply: 'Updated priority and bucket.',
            finish_reason: 'stop',
            privacy_level: 1,
            privacy_sanitized: true,
            ephemeral_mode: true,
            persisted: false,
            latency_ms: 50,
            is_mock: false,
            created_at: new Date().toISOString(),
            task_composer: {
              draft_id: 'draft-ref-2',
              title: 'Buy organic milk',
              priority: 'urgent',
              schedule_bucket: 'someday',
              time_slot: '17:15',
            },
          });
        }
        if (chatTurn === 3) {
          return makeJsonResponse(503, { detail: 'Temporary model outage' });
        }
        if (chatTurn === 4) {
          return await new Promise((resolve, reject) => {
            if (init.signal) {
              init.signal.addEventListener('abort', () => reject(makeAbortError()), { once: true });
            }
            releaseSlowRefinement = () =>
              resolve(
                makeJsonResponse(200, {
                  request_id: 'req-ref-4-stale',
                  user_id: 7,
                  provider: 'groq',
                  model: 'openai/gpt-oss-20b',
                  reply: 'Stale overwrite attempt.',
                  finish_reason: 'stop',
                  privacy_level: 1,
                  privacy_sanitized: true,
                  ephemeral_mode: true,
                  persisted: false,
                  latency_ms: 50,
                  is_mock: false,
                  created_at: new Date().toISOString(),
                  task_composer: {
                    draft_id: 'draft-ref-stale',
                    title: 'STALE OVERWRITE SHOULD NOT APPLY',
                  },
                })
              );
          });
        }
        return makeJsonResponse(200, {
          request_id: 'req-after-submit',
          user_id: 7,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          reply: 'General answer with no active draft.',
          finish_reason: 'stop',
          privacy_level: 1,
          privacy_sanitized: true,
          ephemeral_mode: true,
          persisted: false,
          latency_ms: 40,
          is_mock: false,
          created_at: new Date().toISOString(),
        });
      }

      if (urlStr.endsWith(API_ENDPOINTS.AI_ACTION_PROPOSE_TASK)) {
        proposeAttempt += 1;
        if (proposeAttempt === 1) {
          return makeJsonResponse(422, { detail: 'Validation error on backend' });
        }
        if (proposeAttempt === 2) {
          return makeJsonResponse(410, { detail: 'Session expired' });
        }
        if (proposeAttempt === 3) {
          return makeJsonResponse(403, { detail: 'Permission denied' });
        }
        // 4th attempt holds briefly to verify duplicate-submit guard
        return await new Promise((resolve, reject) => {
          if (init.signal) {
            init.signal.addEventListener('abort', () => reject(makeAbortError()), { once: true });
          }
          setTimeout(() => {
            resolve(
              makeJsonResponse(200, {
                action_id: 'act-retry-ok',
                action_type: 'create_task',
                status: 'pending',
                expires_at: new Date(Date.now() + 600000).toISOString(),
                proposed_task: {
                  title: 'Locally edited surviving title',
                  priority: 'urgent',
                  schedule_bucket: 'someday',
                  time_slot: '17:15',
                },
              })
            );
          }, 20);
        });
      }
      return undefined;
    });

    let ctxRef = null;
    function RefineHarness() {
      ctxRef = useLifeOS();
      return null;
    }

    await React.act(async () => {
      root.render(React.createElement(LifeOSProvider, null, React.createElement(RefineHarness)));
      await flushReact(8);
    });

    // Turn 1: initial draft
    await React.act(async () => {
      await ctxRef.sendChatMessage('Help me create a task to buy milk');
    });
    assert.strictEqual(chatBodies[0].active_task_draft, undefined);

    // Turn 2: follow-up sends active_task_draft and supersedes draft-ref-1
    await React.act(async () => {
      await ctxRef.sendChatMessage('Make it urgent and move to someday at 5:15 pm');
    });
    assert.strictEqual(chatBodies[1].active_task_draft.title, 'Buy milk');
    const firstMsg = ctxRef.chatMessages.find((m) => m.taskComposer?.draftId === 'draft-ref-1');
    const secondMsg = ctxRef.chatMessages.find((m) => m.taskComposer?.draftId === 'draft-ref-2');
    assert.strictEqual(firstMsg.taskComposer.status, 'cancelled');
    assert.strictEqual(secondMsg.taskComposer.status, 'editing');
    assert.strictEqual(secondMsg.taskComposer.priority, 'urgent');

    // Local edit + failed chat refinement preserves local edits
    await React.act(async () => {
      ctxRef.updateTaskComposerDraft(secondMsg.id, 'draft-ref-2', {
        title: 'Local unsaved groceries',
      });
    });
    await React.act(async () => {
      await ctxRef.sendChatMessage('Refine again');
    });
    const afterChatErr = ctxRef.chatMessages.find((m) => m.id === secondMsg.id);
    assert.strictEqual(afterChatErr.taskComposer.title, 'Local unsaved groceries');

    // In-flight refinement + concurrent local edit -> stale refinement response does NOT apply draft-ref-stale
    let slowPromise = null;
    await React.act(async () => {
      slowPromise = ctxRef.sendChatMessage('Wait and refine');
      await flushReact(4);
    });
    await React.act(async () => {
      ctxRef.updateTaskComposerDraft(secondMsg.id, 'draft-ref-2', {
        title: 'Locally edited surviving title',
      });
      if (releaseSlowRefinement) releaseSlowRefinement();
      await slowPromise;
      await flushReact(4);
    });
    assert.strictEqual(
      ctxRef.chatMessages.some((m) => m.taskComposer?.draftId === 'draft-ref-stale'),
      false,
      'Stale refinement composer must not overwrite newer local draft mutation'
    );
    assert.strictEqual(
      ctxRef.chatMessages.find((m) => m.id === secondMsg.id).taskComposer.title,
      'Locally edited surviving title'
    );

    // Propose errors (422, 410, 403) keep edits intact & stay editable
    for (let i = 0; i < 3; i += 1) {
      await React.act(async () => {
        await ctxRef.submitTaskComposerDraft(secondMsg.id, 'draft-ref-2');
      });
      const current = ctxRef.chatMessages.find((m) => m.id === secondMsg.id);
      assert.strictEqual(current.taskComposer.status, 'error');
      assert.strictEqual(current.taskComposer.title, 'Locally edited surviving title');
      assert.ok(current.taskComposer.errorMessage);
    }

    // Duplicate concurrent submission guard -> only ONE network request fires (proposeAttempt becomes 4, not 5)
    await React.act(async () => {
      const p1 = ctxRef.submitTaskComposerDraft(secondMsg.id, 'draft-ref-2');
      const p2 = ctxRef.submitTaskComposerDraft(secondMsg.id, 'draft-ref-2');
      await Promise.all([p1, p2]);
      await flushReact(4);
    });
    assert.strictEqual(proposeAttempt, 4);
    assert.strictEqual(
      ctxRef.chatMessages.find((m) => m.id === secondMsg.id).taskComposer.status,
      'submitted'
    );

    // Post-submission follow-up chat does NOT forward submitted composer as active_task_draft
    await React.act(async () => {
      await ctxRef.sendChatMessage('What else should I do today?');
    });
    assert.strictEqual(chatBodies[chatBodies.length - 1].active_task_draft, undefined);
  } finally {
    await React.act(async () => {
      root.unmount();
    });
    dom.cleanup();
    global.fetch = prevFetch;
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
  }
});

test('Stage 5.2E-7: Logout abort, clearCompanionHistory invalidation, cancel draft, and account switch isolation', async () => {
  await setupAuthenticatedUser('stage52e-userA');
  const prevFetch = global.fetch;
  const dom = installDomStub();
  const root = ReactDOMClient.createRoot(dom.rootNode);

  try {
    let activeUserId = 7;
    let proposeSignalAborted = false;
    let releaseHangingPropose = null;

    global.fetch = makeBaseBootstrapFetch(async (urlStr, init) => {
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return makeJsonResponse(200, {
          id: activeUserId,
          email: activeUserId === 7 ? 'userA@lifeos.app' : 'userB@lifeos.app',
          full_name: activeUserId === 7 ? 'User A' : 'User B',
          timezone: 'UTC',
          onboarding_completed: true,
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_LOGIN)) {
        activeUserId = 99;
        return makeJsonResponse(200, {
          access_token: 'userB-access-token',
          refresh_token: 'userB-refresh-token',
          token_type: 'bearer',
          user: {
            id: 99,
            email: 'userB@lifeos.app',
            full_name: 'User B',
            timezone: 'UTC',
            onboarding_completed: true,
          },
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return makeJsonResponse(200, {
          request_id: `req-iso-${Date.now()}`,
          user_id: activeUserId,
          provider: 'groq',
          model: 'openai/gpt-oss-20b',
          reply: 'Draft ready.',
          finish_reason: 'stop',
          privacy_level: 1,
          privacy_sanitized: true,
          ephemeral_mode: true,
          persisted: false,
          latency_ms: 40,
          is_mock: false,
          created_at: new Date().toISOString(),
          task_composer: {
            draft_id: 'draft-iso-1',
            title: 'User A private draft',
            priority: 'high',
          },
        });
      }
      if (urlStr.endsWith(API_ENDPOINTS.AI_ACTION_PROPOSE_TASK)) {
        return await new Promise((resolve, reject) => {
          if (init.signal) {
            init.signal.addEventListener(
              'abort',
              () => {
                proposeSignalAborted = true;
                reject(makeAbortError());
              },
              { once: true }
            );
          }
          releaseHangingPropose = () =>
            resolve(
              makeJsonResponse(200, {
                action_id: 'act-late-bleed',
                action_type: 'create_task',
                status: 'pending',
                expires_at: new Date(Date.now() + 600000).toISOString(),
                proposed_task: { title: 'Should never bleed into logout/User B' },
              })
            );
        });
      }
      return undefined;
    });

    let ctxRef = null;
    function IsolationHarness() {
      ctxRef = useLifeOS();
      return null;
    }

    await React.act(async () => {
      root.render(React.createElement(LifeOSProvider, null, React.createElement(IsolationHarness)));
      await flushReact(8);
    });

    // Cancel draft cleanly & clear history test
    await React.act(async () => {
      await ctxRef.sendChatMessage('Draft to cancel');
    });
    const cancelMsg = ctxRef.chatMessages.find((m) => m.taskComposer?.draftId === 'draft-iso-1');
    assert.ok(cancelMsg);
    await React.act(async () => {
      ctxRef.cancelTaskComposerDraft(cancelMsg.id, 'draft-iso-1');
    });
    assert.strictEqual(
      ctxRef.chatMessages.find((m) => m.id === cancelMsg.id).taskComposer.status,
      'cancelled'
    );
    await React.act(async () => {
      ctxRef.clearCompanionHistory();
    });
    assert.strictEqual(
      ctxRef.chatMessages.some((m) => Boolean(m.taskComposer)),
      false
    );

    // Create fresh draft and start in-flight propose, then immediately logout
    await React.act(async () => {
      await ctxRef.sendChatMessage('Draft before logout');
    });
    const logoutMsg = ctxRef.chatMessages.find((m) => m.taskComposer?.draftId === 'draft-iso-1');
    assert.ok(logoutMsg);

    let inflightSubmit = null;
    await React.act(async () => {
      inflightSubmit = ctxRef.submitTaskComposerDraft(logoutMsg.id, 'draft-iso-1');
      await flushReact(4);
    });

    await React.act(async () => {
      await ctxRef.logout();
      if (releaseHangingPropose) releaseHangingPropose();
      await inflightSubmit;
      await flushReact(4);
    });

    assert.strictEqual(proposeSignalAborted, true, 'Logout must abort in-flight propose-task request');
    assert.strictEqual(
      ctxRef.chatMessages.some((m) => Boolean(m.taskComposer) || Boolean(m.pendingAction)),
      false,
      'Logout must clear companion drafts and pending actions'
    );

    // Login as User B and verify User A drafts/pending actions do not exist
    await React.act(async () => {
      await ctxRef.login('userB@lifeos.app', 'secret-pass');
      await flushReact(8);
    });
    assert.strictEqual(ctxRef.currentUser?.id, 99);
    assert.strictEqual(
      ctxRef.chatMessages.some((m) => m.taskComposer?.draftId === 'draft-iso-1'),
      false
    );
    assert.strictEqual(
      ctxRef.chatMessages.some((m) => m.pendingAction?.actionId === 'act-late-bleed'),
      false
    );
  } finally {
    await React.act(async () => {
      root.unmount();
    });
    dom.cleanup();
    global.fetch = prevFetch;
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
  }
});
