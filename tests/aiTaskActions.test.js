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
} = require('../build-tests/src/services/persistenceService');
const {
  isPendingActionExpired,
  formatPendingTaskDueSummary,
} = require('../build-tests/src/utils/aiActionUtils');
const {
  reconcileConfirmedRemoteTask,
} = require('../build-tests/src/services/taskSyncEngine');
const {
  sendAiChatMessage,
  parseBackendPendingAction,
  confirmAiAction,
  cancelAiAction,
  classifyAiActionError,
  classifyAiChatError,
  sanitizePublicAiErrorDetail,
} = require('../build-tests/src/services/assistantService');
const { LifeOSProvider, useLifeOS } = require('../build-tests/src/context/LifeOSContext');

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFutureIso(offsetMs = 30 * 60 * 1000) {
  return new Date(Date.now() + offsetMs).toISOString();
}

function makePastIso(offsetMs = 60 * 1000) {
  return new Date(Date.now() - offsetMs).toISOString();
}

function makePendingActionPayload(overrides = {}) {
  return {
    action_id: 'act-task-001',
    action_type: 'create_task',
    status: 'pending',
    expires_at: makeFutureIso(),
    proposed_task: {
      title: 'Prepare board deck',
      description: 'Draft Q4 OKR slides and send pre-reads.',
      priority: 'high',
      category: 'Strategy',
      domain: 'work',
      project_tag: 'Leadership',
      ritual_time: 'morning',
      schedule_bucket: 'today',
      show_on_today_view: true,
      is_daily_goal: true,
      is_routine: false,
      is_priority: true,
      due_date: '2026-11-16',
      time_slot: '9:30 AM',
      checklist: [
        { id: 'c1', title: 'Gather metrics', completed: false },
        { id: 'c2', title: 'Review timeline', completed: false },
      ],
    },
    ...overrides,
  };
}

function makeBackendTaskPayload(overrides = {}) {
  return {
    id: 501,
    user_id: 101,
    client_id: 'ai-550e8400-e29b-41d4-a716-446655440000',
    title: 'Prepare board deck',
    description: 'Draft Q4 OKR slides and send pre-reads.',
    priority: 'high',
    category: 'Strategy',
    domain: 'work',
    project_tag: 'Leadership',
    ritual_time: 'morning',
    schedule_bucket: 'today',
    show_on_today_view: true,
    is_daily_goal: true,
    is_routine: false,
    is_priority: true,
    due_date: '2026-11-16T00:00:00Z',
    time_slot: '9:30 AM',
    is_completed: false,
    completed_at: null,
    checklist: [
      { id: 'c1', title: 'Gather metrics', completed: false },
      { id: 'c2', title: 'Review timeline', completed: false },
    ],
    created_at: '2026-11-15T01:00:00Z',
    updated_at: '2026-11-15T01:00:00Z',
    ...overrides,
  };
}

function makeAiChatSuccess(reply, pendingAction = null, overrides = {}) {
  return {
    request_id: 'req-ai-action-1',
    user_id: 101,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    reply,
    finish_reason: 'stop',
    privacy_level: 1,
    privacy_sanitized: false,
    ephemeral_mode: true,
    persisted: false,
    usage: { prompt_tokens: 60, completion_tokens: 24, total_tokens: 84 },
    latency_ms: 195,
    is_mock: false,
    created_at: '2026-11-15T01:00:00Z',
    pending_action: pendingAction,
    ...overrides,
  };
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
      props: {},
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
  const prevWindow = global.window;
  const prevActEnv = global.IS_REACT_ACT_ENVIRONMENT;
  global.document = doc;
  global.window = global;
  global.IS_REACT_ACT_ENVIRONMENT = true;

  return {
    doc,
    rootNode: doc.createElement('div'),
    restore() {
      global.document = prevDoc;
      global.window = prevWindow;
      global.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    },
  };
}

function collectDomText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if (!Array.isArray(node.childNodes)) return '';
  const separator = node.tagName === 'RN-TEXT' ? '' : ' ';
  return node.childNodes.map(collectDomText).join(separator).replace(/\s+/g, ' ').trim();
}

function findNodeByTestId(node, testId) {
  if (!node) return null;
  if (node.attributes && node.attributes['data-testid'] === testId) {
    return node;
  }
  if (!Array.isArray(node.childNodes)) return null;
  for (const child of node.childNodes) {
    const match = findNodeByTestId(child, testId);
    if (match) return match;
  }
  return null;
}

function loadCopilotUiHarness() {
  const prevRequire = Module.prototype.require;
  const prevTsExt = require.extensions['.ts'];
  const prevTsxExt = require.extensions['.tsx'];

  const pressHandlers = new Map();
  const textInputs = new Map();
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
    ScrollView: React.forwardRef((props, ref) => {
      const handle = { scrollToEnd: () => {} };
      if (typeof ref === 'function') ref(handle);
      else if (ref && typeof ref === 'object') ref.current = handle;
      return React.createElement('rn-scrollview', null, props.children || null);
    }),
    KeyboardAvoidingView: (props) =>
      React.createElement('rn-kav', null, props.children || null),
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
    TextInput: (props) => {
      if (props.testID) {
        textInputs.set(props.testID, {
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
    ActivityIndicator: (props) =>
      React.createElement('rn-activity', props.testID ? { 'data-testid': props.testID } : null),
    Pressable: (props) => {
      if (props.testID && props.onPress) {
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
        {
          ...(props.testID ? { 'data-testid': props.testID } : {}),
          'data-disabled': props.disabled ? 'true' : 'false',
        },
        content || null
      );
    },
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

  const lifeOsCtxExports = require('../build-tests/src/context/LifeOSContext');

  Module.prototype.require = function (modulePath) {
    if (modulePath === 'react-native') return mockRn;
    if (modulePath === 'react-native-safe-area-context') return mockSafeArea;
    if (modulePath === 'expo-router') return mockExpoRouter;
    if (modulePath === 'lucide-react-native') return mockIcons;
    if (
      modulePath === '../context/LifeOSContext' ||
      modulePath === '../../context/LifeOSContext'
    ) {
      return lifeOsCtxExports;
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
    const pathsToReset = [
      '../src/app/copilot.tsx',
      '../src/components/live/LiveActionCard.tsx',
      '../src/components/live/LiveVoiceOrb.tsx',
      '../src/components/copilot/CopilotHeroSection.tsx',
      '../src/components/copilot/CopilotTopBar.tsx',
      '../src/components/copilot/ProactiveInsightBanner.tsx',
      '../src/components/copilot/CopilotInputDock.tsx',
      '../src/components/copilot/PendingTaskActionCard.tsx',
      '../src/components/copilot/CopilotMessageItem.tsx',
      '../src/components/copilot/MarkdownMessageText.tsx',
    ];
    for (const rel of pathsToReset) {
      const resolved = require.resolve(rel);
      delete require.cache[resolved];
    }

    const copilotMod = require('../src/app/copilot.tsx');
    const { CopilotMessageItem } = require('../src/components/copilot/CopilotMessageItem.tsx');
    const { PendingTaskActionCard } = require('../src/components/copilot/PendingTaskActionCard.tsx');
    return {
      CopilotScreen: copilotMod.default,
      CopilotMessageItem,
      PendingTaskActionCard,
      getPressHandler: (testId) => pressHandlers.get(testId),
      getTextInput: (testId) => textInputs.get(testId),
      clearPressHandlers: () => pressHandlers.clear(),
    };
  } finally {
    Module.prototype.require = prevRequire;
    if (prevTsExt) require.extensions['.ts'] = prevTsExt;
    else delete require.extensions['.ts'];
    if (prevTsxExt) require.extensions['.tsx'] = prevTsxExt;
    else delete require.extensions['.tsx'];
  }
}

async function flushReact(ticks = 6) {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

test('Stage 5.0-M3 Frontend AI Task Action Confirmation Tests', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = async () => jsonResponse({});

  global.fetch = async (url, options = {}) => {
    return mockFetchHandler(String(url), options);
  };

  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    setStorageDriver(new NativeSecureStoreDriver());
    mockFetchHandler = async () => jsonResponse({});
  });

  suite.afterEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
  });

  suite.after(() => {
    global.fetch = originalFetch;
  });

  await suite.test('1. Endpoints, response parsing, malformed/unsupported rejection, and non-UTC due formatting', async () => {
    assert.strictEqual(
      API_ENDPOINTS.AI_ACTION_CONFIRM('act/123?x=1'),
      '/api/v1/ai/actions/act%2F123%3Fx%3D1/confirm'
    );
    assert.strictEqual(
      API_ENDPOINTS.AI_ACTION_CANCEL('act 456'),
      '/api/v1/ai/actions/act%20456/cancel'
    );

    const validRaw = makePendingActionPayload();
    const parsed = parseBackendPendingAction(validRaw);
    assert.ok(parsed);
    assert.strictEqual(parsed.actionId, 'act-task-001');
    assert.strictEqual(parsed.actionType, 'create_task');
    assert.strictEqual(parsed.status, 'pending');
    assert.strictEqual(parsed.proposedTask.title, 'Prepare board deck');
    assert.strictEqual(parsed.proposedTask.priority, 'high');
    assert.strictEqual(parsed.proposedTask.checklist.length, 2);

    // Absent, null, unsupported, malformed, or blank-title actions are rejected safely
    assert.strictEqual(parseBackendPendingAction(null), undefined);
    assert.strictEqual(parseBackendPendingAction(undefined), undefined);
    assert.strictEqual(parseBackendPendingAction('not-an-object'), undefined);
    assert.strictEqual(
      parseBackendPendingAction({ ...validRaw, action_type: 'delete_task' }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({ ...validRaw, status: 'executed' }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...validRaw,
        proposed_task: { ...validRaw.proposed_task, title: '   ' },
      }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({ ...validRaw, expires_at: 'invalid-date' }),
      undefined
    );

    // Expired timestamp at parse time transitions safely to expired
    const alreadyExpired = parseBackendPendingAction({
      ...validRaw,
      expires_at: makePastIso(10000),
    });
    assert.ok(alreadyExpired);
    assert.strictEqual(alreadyExpired.status, 'expired');
    assert.strictEqual(isPendingActionExpired('invalid'), true);

    // Due date formatting preserves calendar day Nov 16 without UTC shift
    const dueSummary = formatPendingTaskDueSummary({
      title: 'T',
      due_date: '2026-11-16T00:00:00Z',
      time_slot: '9:30 AM',
    });
    assert.ok(dueSummary);
    assert.ok(dueSummary.includes('16'), `Expected day 16 in "${dueSummary}"`);
    assert.ok(dueSummary.includes('9:30 AM'));

    // sendAiChatMessage drops malformed pending_action without crashing
    mockFetchHandler = async () =>
      jsonResponse(
        makeAiChatSuccess('I can help with that.', {
          action_id: 'bad-1',
          action_type: 'unsupported_op',
          status: 'pending',
          expires_at: makeFutureIso(),
          proposed_task: { title: 'Nope' },
        })
      );
    await saveTokens('tok-parse', 'ref-parse');
    const chatRes = await sendAiChatMessage('Create a task please');
    assert.strictEqual(chatRes.reply, 'I can help with that.');
    assert.strictEqual(chatRes.pending_action, null);
  });

  await suite.test('2. confirmAiAction & cancelAiAction send empty decision bodies and classify errors cleanly', async () => {
    await saveTokens('tok-actions', 'ref-actions');
    const capturedCalls = [];

    mockFetchHandler = async (url, options) => {
      capturedCalls.push({
        url,
        method: options.method,
        body: options.body ? JSON.parse(options.body) : null,
      });
      if (url.endsWith('/confirm')) {
        return jsonResponse({
          action_id: 'act-101',
          action_type: 'create_task',
          status: 'executed',
          confirmed_at: '2026-11-15T01:05:00Z',
          executed_entity_client_id: 'ai-client-101',
          task: makeBackendTaskPayload({ client_id: 'ai-client-101' }),
        });
      }
      if (url.endsWith('/cancel')) {
        return jsonResponse({
          action_id: 'act-102',
          action_type: 'create_task',
          status: 'cancelled',
        });
      }
      return jsonResponse({});
    };

    const confirmRes = await confirmAiAction('act-101');
    assert.strictEqual(confirmRes.status, 'executed');
    assert.strictEqual(confirmRes.task.client_id, 'ai-client-101');

    const cancelRes = await cancelAiAction('act-102');
    assert.strictEqual(cancelRes.status, 'cancelled');

    assert.deepStrictEqual(capturedCalls[0].body, {});
    assert.deepStrictEqual(capturedCalls[1].body, {});

    // Error classifications
    const privacyBlocked = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Task creation by AI is disabled in Privacy Settings.',
        },
      }),
      { operation: 'confirm' }
    );
    assert.strictEqual(privacyBlocked.category, 'privacy_blocked');
    assert.strictEqual(privacyBlocked.actionOutcome, 'permission_denied');
    assert.strictEqual(privacyBlocked.requiredPermission, 'allow_tasks_write');
    assert.strictEqual(privacyBlocked.canOpenPrivacySettings, true);
    assert.strictEqual(privacyBlocked.retryable, false);

    const tasksContextBlocked = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Task completion by AI requires Tasks context access in Privacy Settings.',
        },
      }),
      { operation: 'confirm' }
    );
    assert.strictEqual(tasksContextBlocked.requiredPermission, 'allow_tasks_context');
    assert.strictEqual(tasksContextBlocked.canOpenPrivacySettings, true);

    const completeWriteBlocked = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Task completion by AI requires AI task write permission in Privacy Settings.',
        },
      }),
      { operation: 'confirm' }
    );
    assert.strictEqual(completeWriteBlocked.requiredPermission, 'allow_tasks_write');
    assert.strictEqual(completeWriteBlocked.canOpenPrivacySettings, true);

    const completeDisabledAction = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Task completion by AI is disabled in Privacy Settings.',
        },
      }),
      { operation: 'confirm', actionType: 'complete_task' }
    );
    assert.strictEqual(completeDisabledAction.requiredPermission, 'allow_tasks_write');
    assert.strictEqual(completeDisabledAction.canOpenPrivacySettings, true);

    const completeDisabledChat = classifyAiChatError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Task completion by AI is disabled in Privacy Settings.',
        },
      })
    );
    assert.strictEqual(completeDisabledChat.requiredPermission, 'allow_tasks_write');
    assert.strictEqual(completeDisabledChat.canOpenPrivacySettings, true);

    const completeToolNameBlocked = classifyAiChatError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: "Permission denied: cannot execute 'propose_complete_task'.",
        },
      })
    );
    assert.strictEqual(completeToolNameBlocked.requiredPermission, 'allow_tasks_write');
    assert.strictEqual(completeToolNameBlocked.canOpenPrivacySettings, true);

    const dualConsentBlocked = classifyAiChatError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail:
            "Explicit user consent for both 'tasks' context and 'tasks_write' is required to execute 'propose_complete_task'.",
        },
      })
    );
    assert.strictEqual(dualConsentBlocked.category, 'privacy_blocked');
    assert.strictEqual(dualConsentBlocked.requiredPermission, undefined);
    assert.strictEqual(dualConsentBlocked.canOpenPrivacySettings, true);

    // Generic AI chat classification also accurately maps write denial to allow_tasks_write
    const chatErr = classifyAiChatError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Task creation by AI is disabled in Privacy Settings.',
        },
      })
    );
    assert.strictEqual(chatErr.requiredPermission, 'allow_tasks_write');
    assert.strictEqual(chatErr.canOpenPrivacySettings, true);

    const expiredCreateErr = classifyAiActionError(
      new ApiError({
        message: 'Gone',
        status: 410,
        data: {
          error_code: 'action_expired',
          detail: 'Confirmation expired.',
        },
      }),
      { operation: 'confirm', actionType: 'create_task' }
    );
    assert.strictEqual(expiredCreateErr.actionOutcome, 'expired');
    assert.strictEqual(expiredCreateErr.retryable, false);
    assert.ok(expiredCreateErr.message.includes('prepare a new Task'));

    const expiredCompleteErr = classifyAiActionError(
      new ApiError({
        message: 'Gone',
        status: 410,
        data: {
          error_code: 'action_expired',
          detail: 'Confirmation expired.',
        },
      }),
      { operation: 'confirm', actionType: 'complete_task' }
    );
    assert.strictEqual(expiredCompleteErr.actionOutcome, 'expired');
    assert.strictEqual(expiredCompleteErr.retryable, false);
    assert.ok(expiredCompleteErr.message.includes('Task completion proposal has expired'));
    assert.strictEqual(expiredCompleteErr.message.includes('prepare a new Task'), false);

    const expiredNeutralErr = classifyAiActionError(
      new ApiError({
        message: 'Gone',
        status: 410,
        data: {
          error_code: 'action_expired',
          detail: 'Confirmation expired.',
        },
      })
    );
    assert.strictEqual(expiredNeutralErr.actionOutcome, 'expired');
    assert.strictEqual(expiredNeutralErr.retryable, false);
    assert.strictEqual(expiredNeutralErr.message.includes('prepare a new Task'), false);

    const authCreateErr = classifyAiActionError(
      new ApiError({ message: 'Unauthorized', status: 401 }),
      { operation: 'confirm', actionType: 'create_task' }
    );
    assert.strictEqual(authCreateErr.actionOutcome, 'auth_required');
    assert.ok(authCreateErr.message.includes('before this Task could be created'));

    const authCompleteErr = classifyAiActionError(
      new ApiError({ message: 'Unauthorized', status: 401 }),
      { operation: 'confirm', actionType: 'complete_task' }
    );
    assert.strictEqual(authCompleteErr.actionOutcome, 'auth_required');
    assert.ok(authCompleteErr.message.includes('marked completed'));
    assert.strictEqual(authCompleteErr.message.includes('could be created'), false);

    const authNeutralErr = classifyAiActionError(
      new ApiError({ message: 'Unauthorized', status: 401 }),
      { operation: 'confirm' }
    );
    assert.strictEqual(authNeutralErr.actionOutcome, 'auth_required');
    assert.strictEqual(authNeutralErr.message.includes('could be created'), false);

    const notFoundErr = classifyAiActionError(
      new ApiError({
        message: 'Not Found',
        status: 404,
        data: {
          error_code: 'action_not_found',
          detail: 'Pending action not found.',
        },
      })
    );
    assert.strictEqual(notFoundErr.actionOutcome, 'unavailable');
    assert.strictEqual(notFoundErr.retryable, false);

    const conflictErr = classifyAiActionError(
      new ApiError({
        message: 'Conflict',
        status: 409,
        data: {
          error_code: 'action_conflict',
          detail: 'Action already executed.',
        },
      })
    );
    assert.strictEqual(conflictErr.actionOutcome, 'unavailable');
    assert.strictEqual(conflictErr.retryable, false);

    const networkErr = classifyAiActionError(
      new ApiError({
        message: 'Network failure',
        status: 0,
        isNetworkError: true,
      })
    );
    assert.strictEqual(networkErr.actionOutcome, 'pending_retryable');
    assert.strictEqual(networkErr.retryable, true);

    // Sanitizer blocks traces & secret tokens
    assert.strictEqual(
      sanitizePublicAiErrorDetail('Traceback (most recent call last): secret'),
      undefined
    );
    assert.ok(
      sanitizePublicAiErrorDetail('Bearer eyJhbGciOi.payload.sig failed').includes(
        '[redacted]'
      )
    );
  });

  await suite.test('3. UI component renders preview fields, confirmation notice, states, and prevents invalid buttons', async () => {
    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const {
      CopilotMessageItem,
      getPressHandler,
      clearPressHandlers,
    } = loadCopilotUiHarness();

    try {
      const confirmedCalls = [];
      const cancelledCalls = [];
      const basePending = parseBackendPendingAction(makePendingActionPayload());

      // Pending state
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-ai-ui-1',
              sender: 'assistant',
              text: 'I prepared that task for your review.',
              timestamp: '10:00 AM',
              pendingAction: basePending,
            },
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
            onConfirmPendingAction: (mid, aid) => confirmedCalls.push({ mid, aid }),
            onCancelPendingAction: (mid, aid) => cancelledCalls.push({ mid, aid }),
          })
        );
      });

      const pendingText = collectDomText(dom.rootNode);
      assert.ok(pendingText.includes('This Task will only be created after you confirm.'));
      assert.ok(pendingText.includes('Prepare board deck'));
      assert.ok(pendingText.includes('Draft Q4 OKR slides and send pre-reads.'));
      assert.ok(pendingText.includes('Priority: High'));
      assert.ok(pendingText.includes('9:30 AM'));
      assert.ok(pendingText.includes('Checklist (2)'));
      assert.ok(pendingText.includes('Gather metrics'));
      assert.ok(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'));
      assert.ok(findNodeByTestId(dom.rootNode, 'cancel-pending-task-btn'));

      getPressHandler('confirm-pending-task-btn').onPress();
      getPressHandler('cancel-pending-task-btn').onPress();
      assert.deepStrictEqual(confirmedCalls, [{ mid: 'msg-ai-ui-1', aid: 'act-task-001' }]);
      assert.deepStrictEqual(cancelledCalls, [{ mid: 'msg-ai-ui-1', aid: 'act-task-001' }]);

      // Confirming in-flight state disables buttons
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-ai-ui-1',
              sender: 'assistant',
              text: 'I prepared that task for your review.',
              timestamp: '10:00 AM',
              pendingAction: { ...basePending, status: 'confirming' },
            },
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });
      assert.ok(collectDomText(dom.rootNode).includes('Confirming...'));
      assert.strictEqual(getPressHandler('confirm-pending-task-btn').disabled, true);
      assert.strictEqual(getPressHandler('cancel-pending-task-btn').disabled, true);

      // Executed terminal state hides action buttons and shows Created
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-ai-ui-1',
              sender: 'assistant',
              text: 'I prepared that task for your review.',
              timestamp: '10:00 AM',
              pendingAction: {
                ...basePending,
                status: 'executed',
                createdTaskTitle: 'Prepare board deck',
                statusMessage: 'Created "Prepare board deck" and synced it with your Tasks.',
              },
            },
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });
      const executedText = collectDomText(dom.rootNode);
      const createExecutedBadge = findNodeByTestId(dom.rootNode, 'pending-task-status-act-task-001');
      assert.ok(createExecutedBadge, 'Expected status badge element for create_task');
      assert.strictEqual(collectDomText(createExecutedBadge).trim(), 'Created');
      assert.ok(executedText.includes('Created "Prepare board deck"'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'), null);
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'cancel-pending-task-btn'), null);

      // Cancelled terminal state hides buttons
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-ai-ui-1',
              sender: 'assistant',
              text: 'I prepared that task for your review.',
              timestamp: '10:00 AM',
              pendingAction: {
                ...basePending,
                status: 'cancelled',
                statusMessage: 'Cancelled — no Task was created.',
              },
            },
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
          })
        );
      });
      const cancelledText = collectDomText(dom.rootNode);
      assert.ok(cancelledText.includes('Cancelled — no Task was created.'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'), null);

      // Locally elapsed expiry disables actions even if message still had pending status
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-ai-ui-1',
              sender: 'assistant',
              text: 'I prepared that task for your review.',
              timestamp: '10:00 AM',
              pendingAction: {
                ...basePending,
                status: 'pending',
                expiresAt: makePastIso(5000),
              },
            },
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
          })
        );
      });
      assert.ok(collectDomText(dom.rootNode).includes('Expired'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'), null);

      // Non-retryable permission error shows clear error + Cancel only (no Retry Confirm)
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-ai-ui-1',
              sender: 'assistant',
              text: 'I prepared that task for your review.',
              timestamp: '10:00 AM',
              pendingAction: {
                ...basePending,
                status: 'error',
                retryable: false,
                errorMessage: 'Task creation by AI is disabled in Privacy Settings.',
              },
            },
            onApplyBentoAction: () => {},
            onCancelBentoAction: () => {},
          })
        );
      });
      const permErrText = collectDomText(dom.rootNode);
      assert.ok(permErrText.includes('Task creation by AI is disabled in Privacy Settings.'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'), null);
      assert.ok(findNodeByTestId(dom.rootNode, 'cancel-pending-task-btn'));
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('4. LifeOSContext full confirm & cancel flows: no pre-creation, authoritative reconcile, replay protection, and sync race guard', async () => {
    await saveTokens('tok-flow', 'ref-flow');
    let confirmCalls = 0;
    let cancelCalls = 0;
    let tasksSyncWrites = 0;
    let confirmMode = 'success';
    let releaseConfirm = null;

    const existingRemoteTask = makeBackendTaskPayload({
      id: 100,
      client_id: 'existing-task-1',
      title: 'Existing synced task',
      due_date: null,
      time_slot: null,
      checklist: [],
    });

    const createdAiTask = makeBackendTaskPayload({
      id: 777,
      client_id: 'ai-confirmed-uuid-777',
      title: 'Prepare board deck',
    });

    let deferredSyncResolve = null;

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'm3@lifeos.dev',
          full_name: 'M3 Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS)) {
        const method = String(options.method || 'GET').toUpperCase();
        if (method !== 'GET') {
          tasksSyncWrites += 1;
        }
        return jsonResponse(method === 'GET' ? [existingRemoteTask] : existingRemoteTask);
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        if (confirmMode === 'defer_full_sync') {
          return new Promise((resolve) => {
            deferredSyncResolve = () =>
              resolve(jsonResponse({ tasks: [existingRemoteTask], deleted_client_ids: [] }));
          });
        }
        return jsonResponse({ tasks: [existingRemoteTask], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        return jsonResponse({ events: [], deleted_client_ids: [] });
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
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        const body = JSON.parse(options.body);
        const actionId = body.message.includes('second') ? 'act-cancel-2' : 'act-confirm-1';
        return jsonResponse(
          makeAiChatSuccess(
            'I drafted this task. Review and confirm when ready.',
            makePendingActionPayload({
              action_id: actionId,
              proposed_task: {
                ...makePendingActionPayload().proposed_task,
                title: actionId === 'act-cancel-2' ? 'Draft memo' : 'Prepare board deck',
              },
            })
          )
        );
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/confirm')) {
        confirmCalls += 1;
        const parsedBody = options.body ? JSON.parse(options.body) : {};
        assert.deepStrictEqual(parsedBody, {});
        if (confirmMode === 'defer_confirm') {
          return new Promise((resolve) => {
            releaseConfirm = () =>
              resolve(
                jsonResponse({
                  action_id: 'act-confirm-1',
                  action_type: 'create_task',
                  status: 'executed',
                  confirmed_at: '2026-11-15T01:10:00Z',
                  executed_entity_client_id: createdAiTask.client_id,
                  task: createdAiTask,
                })
              );
          });
        }
        return jsonResponse({
          action_id: 'act-confirm-1',
          action_type: 'create_task',
          status: 'executed',
          confirmed_at: '2026-11-15T01:10:00Z',
          executed_entity_client_id: createdAiTask.client_id,
          task: createdAiTask,
        });
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/cancel')) {
        cancelCalls += 1;
        return jsonResponse({
          action_id: 'act-cancel-2',
          action_type: 'create_task',
          status: 'cancelled',
        });
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let latestCtx = null;

    function Probe() {
      latestCtx = useLifeOS();
      return null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
        await flushReact(8);
      });
      assert.strictEqual(latestCtx.isAuthenticated, true);
      const initialCount = latestCtx.tasks.length;
      assert.ok(
        latestCtx.tasks.some((t) => t.id === 'existing-task-1'),
        'Pre-existing synced task should be present'
      );

      // Step A: Ask Copilot to propose a task -> NO Task created locally yet and no task writes!
      tasksSyncWrites = 0;
      await React.act(async () => {
        await latestCtx.sendChatMessage('Create a task to prepare board deck');
      });
      assert.strictEqual(latestCtx.tasks.length, initialCount);
      assert.strictEqual(tasksSyncWrites, 0);

      const firstAiMsg = latestCtx.chatMessages.find((m) => m.sender === 'assistant');
      assert.ok(firstAiMsg && firstAiMsg.pendingAction);
      assert.strictEqual(firstAiMsg.pendingAction.actionId, 'act-confirm-1');
      assert.strictEqual(firstAiMsg.pendingAction.status, 'pending');

      // Step B: Double-trigger confirm while confirming + mid-sync race check!
      confirmMode = 'defer_full_sync';
      let syncPromise = null;
      await React.act(async () => {
        syncPromise = latestCtx.syncTasksNow();
      });

      confirmMode = 'defer_confirm';
      let p1 = null;
      let p2 = null;
      await React.act(async () => {
        p1 = latestCtx.confirmPendingAction(firstAiMsg.id, 'act-confirm-1');
        p2 = latestCtx.confirmPendingAction(firstAiMsg.id, 'act-confirm-1');
      });
      assert.strictEqual(confirmCalls, 1);
      const midMsg = latestCtx.chatMessages.find((m) => m.id === firstAiMsg.id);
      assert.strictEqual(midMsg.pendingAction.status, 'confirming');
      assert.strictEqual(latestCtx.tasks.length, initialCount);

      await React.act(async () => {
        releaseConfirm();
        await Promise.all([p1, p2]);
      });

      // Even before older in-flight sync finishes, confirmed task is reconciled once cleanly
      assert.strictEqual(latestCtx.tasks.length, initialCount + 1);
      const syncedTask = latestCtx.tasks.find((t) => t.id === 'ai-confirmed-uuid-777');
      assert.ok(syncedTask);
      assert.strictEqual(syncedTask.backendId, 777);
      assert.strictEqual(syncedTask.syncStatus, 'synced');
      assert.strictEqual(tasksSyncWrites, 0);

      // Finish stale background full sync -> newly confirmed task must NOT be dropped!
      await React.act(async () => {
        deferredSyncResolve();
        await syncPromise;
      });
      assert.strictEqual(latestCtx.tasks.length, initialCount + 1);
      assert.ok(latestCtx.tasks.some((t) => t.id === 'ai-confirmed-uuid-777'));
      assert.ok(latestCtx.tasks.some((t) => t.id === 'existing-task-1'));

      const doneMsg = latestCtx.chatMessages.find((m) => m.id === firstAiMsg.id);
      assert.strictEqual(doneMsg.pendingAction.status, 'executed');

      // Re-confirming an executed action is ignored (replay blocked in context)
      await React.act(async () => {
        await latestCtx.confirmPendingAction(firstAiMsg.id, 'act-confirm-1');
      });
      assert.strictEqual(confirmCalls, 1);

      // Step C: Cancel flow leaves tasks untouched
      await React.act(async () => {
        await latestCtx.sendChatMessage('Create a second task draft memo');
      });
      const cancelMsg = latestCtx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      assert.ok(cancelMsg && cancelMsg.pendingAction);
      await React.act(async () => {
        await latestCtx.cancelPendingAction(cancelMsg.id, 'act-cancel-2');
      });
      assert.strictEqual(cancelCalls, 1);
      assert.strictEqual(latestCtx.tasks.length, initialCount + 1);
      const afterCancel = latestCtx.chatMessages.find((m) => m.id === cancelMsg.id);
      assert.strictEqual(afterCancel.pendingAction.status, 'cancelled');
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('5. LifeOSContext handles 403 privacy denied, 410/local expiry, transient retry recovery, logout isolation, and persistence stripping', async () => {
    await saveTokens('tok-err', 'ref-err');
    let actionBehavior = '403_privacy';
    let releaseStaleLogoutConfirm = null;

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'err@lifeos.dev',
          full_name: 'Error Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        return jsonResponse({ events: [], deleted_client_ids: [] });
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
      if (url.endsWith(API_ENDPOINTS.AUTH_LOGOUT)) {
        return jsonResponse({ detail: 'Logged out' });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        const body = JSON.parse(options.body);
        const isExpiredCase = body.message.includes('expired-soon');
        return jsonResponse(
          makeAiChatSuccess(
            'Prepared proposal.',
            makePendingActionPayload({
              action_id: isExpiredCase ? 'act-exp-1' : 'act-err-1',
              expires_at: makeFutureIso(300000),
            })
          )
        );
      }
      if (url.endsWith('/confirm')) {
        if (actionBehavior === '403_privacy') {
          return jsonResponse(
            {
              error_code: 'privacy_policy_blocked',
              detail: 'Task creation by AI is disabled in Privacy Settings.',
            },
            403
          );
        }
        if (actionBehavior === 'network_once') {
          actionBehavior = 'succeed';
          throw new TypeError('Network request failed');
        }
        if (actionBehavior === '410') {
          return jsonResponse(
            { error_code: 'action_expired', detail: 'Action expired' },
            410
          );
        }
        if (actionBehavior === 'defer_until_logout') {
          return new Promise((resolve) => {
            releaseStaleLogoutConfirm = () =>
              resolve(
                jsonResponse({
                  action_id: 'act-err-1',
                  action_type: 'create_task',
                  status: 'executed',
                  confirmed_at: '2026-11-15T01:15:00Z',
                  executed_entity_client_id: 'ai-stale-should-ignore',
                  task: makeBackendTaskPayload({ client_id: 'ai-stale-should-ignore' }),
                })
              );
          });
        }
        return jsonResponse({
          action_id: 'act-err-1',
          action_type: 'create_task',
          status: 'executed',
          confirmed_at: '2026-11-15T01:12:00Z',
          executed_entity_client_id: 'ai-retry-created',
          task: makeBackendTaskPayload({ client_id: 'ai-retry-created', id: 888 }),
        });
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let latestCtx = null;

    function Probe() {
      latestCtx = useLifeOS();
      return null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
        await flushReact(8);
      });
      const initialCount = latestCtx.tasks.length;

      // 1. Privacy denied on confirm creates ZERO tasks and blocks retry
      await React.act(async () => {
        await latestCtx.sendChatMessage('Task please');
      });
      const aiMsg = latestCtx.chatMessages.find((m) => m.sender === 'assistant');
      await React.act(async () => {
        await latestCtx.confirmPendingAction(aiMsg.id, 'act-err-1');
      });
      assert.strictEqual(latestCtx.tasks.length, initialCount);
      const after403 = latestCtx.chatMessages.find((m) => m.id === aiMsg.id);
      assert.strictEqual(after403.pendingAction.status, 'error');
      assert.strictEqual(after403.pendingAction.retryable, false);
      assert.ok(after403.pendingAction.errorMessage.includes('Privacy Settings'));

      // 2. Retryable network failure -> retry succeeds once -> reconciled!
      actionBehavior = 'network_once';
      await React.act(async () => {
        await latestCtx.sendChatMessage('Task retry please');
      });
      const retryMsg = latestCtx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await latestCtx.confirmPendingAction(retryMsg.id, 'act-err-1');
      });
      assert.strictEqual(latestCtx.tasks.length, initialCount);
      const afterNet = latestCtx.chatMessages.find((m) => m.id === retryMsg.id);
      assert.strictEqual(afterNet.pendingAction.status, 'error');
      assert.strictEqual(afterNet.pendingAction.retryable, true);

      await React.act(async () => {
        await latestCtx.confirmPendingAction(retryMsg.id, 'act-err-1');
      });
      assert.strictEqual(latestCtx.tasks.length, initialCount + 1);
      assert.ok(latestCtx.tasks.some((t) => t.id === 'ai-retry-created'));

      // 3. Backend 410 expiry
      actionBehavior = '410';
      await React.act(async () => {
        await latestCtx.sendChatMessage('expired-soon task');
      });
      const expMsg = latestCtx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await latestCtx.confirmPendingAction(expMsg.id, 'act-exp-1');
      });
      const afterExp = latestCtx.chatMessages.find((m) => m.id === expMsg.id);
      assert.strictEqual(afterExp.pendingAction.status, 'expired');
      assert.strictEqual(latestCtx.tasks.length, initialCount + 1);

      // 4. Logout invalidates in-flight confirm so late response never leaks into guest state
      actionBehavior = 'defer_until_logout';
      await React.act(async () => {
        await latestCtx.sendChatMessage('Task before logout');
      });
      const staleMsg = latestCtx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      let staleConfirm = null;
      await React.act(async () => {
        staleConfirm = latestCtx.confirmPendingAction(staleMsg.id, 'act-err-1');
      });
      await React.act(async () => {
        await latestCtx.logout();
        if (releaseStaleLogoutConfirm) {
          releaseStaleLogoutConfirm();
        }
        await staleConfirm;
      });
      assert.strictEqual(latestCtx.isAuthenticated, false);
      assert.strictEqual(latestCtx.chatMessages.length, 0);
      assert.ok(!latestCtx.tasks.some((t) => t.id === 'ai-stale-should-ignore'));

      // 5. Persistence stripping ensures no message with pendingAction survives save/load
      const dirtyChat = [
        {
          id: 'custom-synthetic-1',
          sender: 'assistant',
          text: 'Should not persist action cards',
          timestamp: '10:00 AM',
          pendingAction: parseBackendPendingAction(makePendingActionPayload()),
        },
        {
          id: 'msg-ai-1234',
          sender: 'assistant',
          text: 'Ephemeral AI chat',
          timestamp: '10:01 AM',
          isEphemeral: true,
        },
      ];
      assert.strictEqual(stripEphemeralChatMessages(dirtyChat).length, 0);
      const sanitized = validateAndSanitizeAppState({ chatMessages: dirtyChat });
      assert.strictEqual(sanitized.chatMessages.length, 0);

      await savePersistedState({
        ...sanitized,
        chatMessages: dirtyChat,
      }, 999);
      const reloaded = await loadPersistedState(999);
      assert.strictEqual(reloaded.state.chatMessages.length, 0);

      // 6. Direct reconciliation helper deduplicates if client_id already exists and preserves urgent/someday enums
      const dupeReconcile = reconcileConfirmedRemoteTask(
        [{ id: 'ai-dup', backendId: 12, title: 'Old', domain: 'work', priority: 'medium', ritualTime: 'afternoon', completed: false, syncStatus: 'synced' }],
        [{ clientId: 'ai-dup', deletedAt: '2026-11-15T00:00:00Z' }],
        makeBackendTaskPayload({
          client_id: 'ai-dup',
          id: 12,
          title: 'Updated',
          priority: 'urgent',
          schedule_bucket: 'someday',
        })
      );
      assert.strictEqual(dupeReconcile.tasks.length, 1);
      assert.strictEqual(dupeReconcile.tasks[0].title, 'Updated');
      assert.strictEqual(dupeReconcile.tasks[0].priority, 'urgent');
      assert.strictEqual(dupeReconcile.tasks[0].scheduleBucket, 'someday');
      assert.strictEqual(dupeReconcile.tombstones.length, 0);
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('6. CopilotScreen renders pending action card inside live session and clicking Confirm Task reconciles Task', async () => {
    await saveTokens('tok-screen', 'ref-screen');
    let confirmPosted = 0;

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'screen@lifeos.dev',
          full_name: 'Screen Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        return jsonResponse({ events: [], deleted_client_ids: [] });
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
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(
          makeAiChatSuccess(
            'Ready to add "Renew passport" once you confirm.',
            makePendingActionPayload({
              action_id: 'act-screen-1',
              proposed_task: {
                title: 'Renew passport',
                priority: 'urgent',
                schedule_bucket: 'upcoming',
                due_date: '2026-12-01',
              },
            })
          )
        );
      }
      if (url.endsWith('/api/v1/ai/actions/act-screen-1/confirm')) {
        confirmPosted += 1;
        assert.deepStrictEqual(JSON.parse(options.body), {});
        return jsonResponse({
          action_id: 'act-screen-1',
          action_type: 'create_task',
          status: 'executed',
          confirmed_at: '2026-11-15T01:20:00Z',
          executed_entity_client_id: 'ai-passport-uuid',
          task: makeBackendTaskPayload({
            id: 901,
            client_id: 'ai-passport-uuid',
            title: 'Renew passport',
            priority: 'urgent',
            schedule_bucket: 'upcoming',
            due_date: '2026-12-01T00:00:00Z',
            checklist: [],
          }),
        });
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const { CopilotScreen, getPressHandler, getTextInput, clearPressHandlers } = loadCopilotUiHarness();
    let latestCtx = null;

    function ScreenHarness() {
      latestCtx = useLifeOS();
      return React.createElement(CopilotScreen);
    }

    try {
      await React.act(async () => {
        root.render(
          React.createElement(LifeOSProvider, null, React.createElement(ScreenHarness))
        );
        await flushReact(8);
      });

      const initialCount = latestCtx.tasks.length;
      clearPressHandlers();

      await React.act(async () => {
        getTextInput('copilot-live-text-input').onChangeText('Remind me to renew my passport');
        await flushReact(2);
      });
      await React.act(async () => {
        await getPressHandler('copilot-live-send-btn').onPress();
        await flushReact(4);
      });

      const renderedBeforeConfirm = collectDomText(dom.rootNode);
      assert.ok(findNodeByTestId(dom.rootNode, 'live-action-card-act-screen-1'));
      assert.ok(renderedBeforeConfirm.includes('Renew passport'));
      assert.strictEqual(latestCtx.tasks.length, initialCount);

      const confirmHandler = getPressHandler('live-action-confirm-act-screen-1');
      assert.ok(confirmHandler && confirmHandler.disabled === false);

      await React.act(async () => {
        await confirmHandler.onPress();
        await flushReact(4);
      });

      assert.strictEqual(confirmPosted, 1);
      assert.strictEqual(latestCtx.tasks.length, initialCount + 1);
      const createdTask = latestCtx.tasks.find((t) => t.id === 'ai-passport-uuid');
      assert.ok(createdTask);
      assert.strictEqual(createdTask.priority, 'urgent');
      assert.strictEqual(createdTask.syncStatus, 'synced');

      const renderedAfterConfirm = collectDomText(dom.rootNode);
      assert.ok(renderedAfterConfirm.includes('Done') || renderedAfterConfirm.includes('Created'));
      assert.ok(renderedAfterConfirm.includes('Created "Renew passport"'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'live-action-confirm-act-screen-1'), null);
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('7. Stage 5.0-M4: complete_task parsing, validation, and PendingTaskActionCard UI rendering', async () => {
    const validCompleteRaw = {
      action_id: 'act-comp-001',
      action_type: 'complete_task',
      status: 'pending',
      expires_at: makeFutureIso(600000),
      proposed_completion: {
        task_id: 42,
        client_id: 'task-client-42',
        title: 'Submit quarterly taxes',
        due_date: '2026-11-20',
        priority: 'high',
        schedule_bucket: 'today',
        is_completed: false,
      },
    };

    const parsed = parseBackendPendingAction(validCompleteRaw);
    assert.ok(parsed);
    assert.strictEqual(parsed.actionId, 'act-comp-001');
    assert.strictEqual(parsed.actionType, 'complete_task');
    assert.strictEqual(parsed.status, 'pending');
    assert.ok(parsed.proposedCompletion);
    assert.strictEqual(parsed.proposedCompletion.task_id, 42);
    assert.strictEqual(parsed.proposedCompletion.client_id, 'task-client-42');
    assert.strictEqual(parsed.proposedCompletion.title, 'Submit quarterly taxes');
    assert.strictEqual(parsed.proposedCompletion.due_date, '2026-11-20');
    assert.strictEqual(parsed.proposedCompletion.priority, 'high');
    assert.strictEqual(parsed.proposedCompletion.schedule_bucket, 'today');
    assert.strictEqual(parsed.proposedCompletion.is_completed, false);
    assert.strictEqual(parsed.proposedTask, undefined);

    // Reject malformed complete_task proposals safely
    assert.strictEqual(
      parseBackendPendingAction({ ...validCompleteRaw, proposed_completion: null }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...validCompleteRaw,
        proposed_completion: { ...validCompleteRaw.proposed_completion, task_id: 0 },
      }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...validCompleteRaw,
        proposed_completion: { ...validCompleteRaw.proposed_completion, client_id: '   ' },
      }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...validCompleteRaw,
        proposed_completion: { ...validCompleteRaw.proposed_completion, title: '' },
      }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...validCompleteRaw,
        proposed_completion: { ...validCompleteRaw.proposed_completion, is_completed: true },
      }),
      undefined
    );

    // Expired timestamp at parse time transitions complete_task safely to expired
    const expiredComplete = parseBackendPendingAction({
      ...validCompleteRaw,
      expires_at: makePastIso(5000),
    });
    assert.ok(expiredComplete);
    assert.strictEqual(expiredComplete.status, 'expired');

    // UI component renders PROPOSED TASK COMPLETION, Confirm Completion, executed & cancelled copy
    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const {
      CopilotMessageItem,
      getPressHandler,
      clearPressHandlers,
    } = loadCopilotUiHarness();

    try {
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-comp-ui-1',
              sender: 'assistant',
              text: 'Do you want me to mark "Submit quarterly taxes" as completed?',
              timestamp: '10:15 AM',
              pendingAction: parsed,
            },
            onApplyBentoAction: () => {},
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });

      const pendingText = collectDomText(dom.rootNode);
      assert.ok(pendingText.includes('PROPOSED TASK COMPLETION'));
      assert.ok(pendingText.includes('Submit quarterly taxes'));
      assert.ok(pendingText.includes('Action: Mark as completed'));
      assert.ok(pendingText.includes('Confirm Completion'));
      assert.ok(pendingText.includes('Cancel'));
      assert.ok(pendingText.includes('This existing Task will only be marked completed after you confirm.'));
      assert.ok(getPressHandler('confirm-pending-task-btn'));

      // Executed state
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-comp-ui-1',
              sender: 'assistant',
              text: 'Do you want me to mark "Submit quarterly taxes" as completed?',
              timestamp: '10:15 AM',
              pendingAction: {
                ...parsed,
                status: 'executed',
                completedTaskTitle: 'Submit quarterly taxes',
                statusMessage: 'Completed "Submit quarterly taxes".',
              },
            },
            onApplyBentoAction: () => {},
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });
      const executedText = collectDomText(dom.rootNode);
      const completeExecutedBadge = findNodeByTestId(dom.rootNode, 'pending-task-status-act-comp-001');
      assert.ok(completeExecutedBadge, 'Expected status badge element for complete_task');
      assert.strictEqual(collectDomText(completeExecutedBadge).trim(), 'Completed');
      assert.ok(executedText.includes('Completed "Submit quarterly taxes"'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'confirm-pending-task-btn'), null);

      // Cancelled state
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-comp-ui-1',
              sender: 'assistant',
              text: 'Do you want me to mark "Submit quarterly taxes" as completed?',
              timestamp: '10:15 AM',
              pendingAction: {
                ...parsed,
                status: 'cancelled',
              },
            },
            onApplyBentoAction: () => {},
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });
      const cancelledText = collectDomText(dom.rootNode);
      const completeCancelledBadge = findNodeByTestId(dom.rootNode, 'pending-task-status-act-comp-001');
      assert.ok(completeCancelledBadge);
      assert.strictEqual(collectDomText(completeCancelledBadge).trim(), 'Cancelled');
      assert.ok(cancelledText.includes('Cancelled — task was not marked completed.'));
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('8. Stage 5.0-M4: End-to-end complete_task confirm, cancel, conflict, permission error, and duplicate-click guards', async () => {
    await saveTokens('tok-m4', 'ref-m4');
    const targetClientId = 'task-m4-target-uuid';
    const otherClientId = 'task-m4-other-uuid';
    let confirmCalls = 0;
    let cancelCalls = 0;
    let confirmMode = 'succeed';
    let holdConfirm = null;

    const initialRemoteTasks = [
      makeBackendTaskPayload({
        id: 501,
        client_id: targetClientId,
        title: 'File expense report',
        priority: 'high',
        schedule_bucket: 'today',
        is_completed: false,
        completed_at: null,
      }),
      makeBackendTaskPayload({
        id: 502,
        client_id: otherClientId,
        title: 'Buy groceries',
        priority: 'low',
        schedule_bucket: 'upcoming',
        is_completed: false,
        completed_at: null,
      }),
    ];

    let chatRound = 0;
    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 202,
          email: 'm4@lifeos.dev',
          full_name: 'M4 Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: initialRemoteTasks, deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        return jsonResponse({ events: [], deleted_client_ids: [] });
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
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        chatRound += 1;
        return jsonResponse(
          makeAiChatSuccess(
            `Ready to complete "File expense report" (#${chatRound}).`,
            {
              action_id: `act-m4-${chatRound}`,
              action_type: 'complete_task',
              status: 'pending',
              expires_at: makeFutureIso(600000),
              proposed_completion: {
                task_id: 501,
                client_id: targetClientId,
                title: 'File expense report',
                due_date: null,
                priority: 'high',
                schedule_bucket: 'today',
                is_completed: false,
              },
            }
          )
        );
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/confirm')) {
        confirmCalls += 1;
        assert.strictEqual(options.body, '{}', 'Confirm endpoint body must remain empty JSON {}');
        if (holdConfirm) {
          await holdConfirm;
        }
        if (confirmMode === 'conflict') {
          return jsonResponse(
            {
              error_code: 'action_conflict',
              detail: 'Task was modified after this completion was proposed.',
            },
            409
          );
        }
        if (confirmMode === 'forbidden_context') {
          return jsonResponse(
            {
              error_code: 'privacy_policy_blocked',
              detail: 'Task completion by AI requires Tasks context access in Privacy Settings.',
            },
            403
          );
        }
        if (confirmMode === 'bad_completed_flag') {
          return jsonResponse({
            action_id: `act-m4-${chatRound}`,
            action_type: 'complete_task',
            status: 'executed',
            confirmed_at: '2026-11-15T06:00:00Z',
            executed_entity_client_id: targetClientId,
            task: makeBackendTaskPayload({
              id: 501,
              client_id: targetClientId,
              title: 'File expense report',
              is_completed: false,
            }),
          });
        }
        return jsonResponse({
          action_id: `act-m4-${chatRound}`,
          action_type: 'complete_task',
          status: 'executed',
          confirmed_at: '2026-11-15T06:00:00Z',
          executed_entity_client_id: targetClientId,
          task: makeBackendTaskPayload({
            id: 501,
            client_id: targetClientId,
            title: 'File expense report',
            priority: 'high',
            schedule_bucket: 'today',
            is_completed: true,
            completed_at: '2026-11-15T06:00:00Z',
          }),
        });
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/cancel')) {
        cancelCalls += 1;
        return jsonResponse({
          action_id: `act-m4-${chatRound}`,
          action_type: 'complete_task',
          status: 'cancelled',
        });
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const { CopilotScreen, getPressHandler, getTextInput, clearPressHandlers } = loadCopilotUiHarness();
    let latestCtx = null;

    function M4Harness() {
      latestCtx = useLifeOS();
      return React.createElement(CopilotScreen);
    }

    const sendLivePrompt = async (prompt) => {
      await React.act(async () => {
        getTextInput('copilot-live-text-input').onChangeText(prompt);
        await flushReact(2);
      });
      await React.act(async () => {
        await getPressHandler('copilot-live-send-btn').onPress();
        await flushReact(4);
      });
    };

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(M4Harness)));
        await flushReact(8);
      });

      const targetBefore = latestCtx.tasks.find((t) => t.id === targetClientId);
      const otherBefore = latestCtx.tasks.find((t) => t.id === otherClientId);
      assert.ok(targetBefore && targetBefore.completed === false);
      assert.ok(otherBefore && otherBefore.completed === false);

      // Scenario A: Proposal 1 -> cancel -> task stays incomplete
      clearPressHandlers();
      await sendLivePrompt('Mark File expense report done');
      assert.strictEqual(
        latestCtx.tasks.find((t) => t.id === targetClientId).completed,
        false,
        'Preview must NOT complete the task before confirmation'
      );
      const cancelBtn = getPressHandler('live-action-cancel-act-m4-1');
      assert.ok(cancelBtn);
      await React.act(async () => {
        await cancelBtn.onPress();
        await flushReact(3);
      });
      assert.strictEqual(cancelCalls, 1);
      assert.strictEqual(confirmCalls, 0);
      assert.strictEqual(latestCtx.tasks.find((t) => t.id === targetClientId).completed, false);
      assert.ok(
        collectDomText(dom.rootNode).includes('Cancelled — task was not marked completed.')
      );

      // Scenario B: Proposal 2 -> 409 stale conflict -> marks unavailable and preserves incomplete state
      confirmMode = 'conflict';
      clearPressHandlers();
      await React.act(async () => {
        await latestCtx.sendChatMessage('Try completing File expense report');
      });
      const conflictMsg = latestCtx.chatMessages[latestCtx.chatMessages.length - 1];
      await React.act(async () => {
        await latestCtx.confirmPendingAction(conflictMsg.id, conflictMsg.pendingAction.actionId);
      });
      assert.strictEqual(confirmCalls, 1);
      const conflictUpdated = latestCtx.chatMessages.find((m) => m.id === conflictMsg.id);
      assert.strictEqual(conflictUpdated.pendingAction.status, 'unavailable');
      assert.ok(conflictUpdated.pendingAction.statusMessage.includes('modified'));
      assert.strictEqual(latestCtx.tasks.find((t) => t.id === targetClientId).completed, false);

      // Scenario C: Proposal 3 -> 403 allow_tasks_context denial maps to allow_tasks_context
      confirmMode = 'forbidden_context';
      await React.act(async () => {
        await latestCtx.sendChatMessage('Complete expense report');
      });
      const permMsg = latestCtx.chatMessages[latestCtx.chatMessages.length - 1];
      await React.act(async () => {
        await latestCtx.confirmPendingAction(permMsg.id, permMsg.pendingAction.actionId);
      });
      const permUpdated = latestCtx.chatMessages.find((m) => m.id === permMsg.id);
      assert.strictEqual(permUpdated.pendingAction.status, 'error');
      assert.strictEqual(permUpdated.pendingAction.requiredPermission, 'allow_tasks_context');

      // Scenario D: Proposal 4 -> duplicate concurrent clicks send ONLY 1 request & reconcile Task completed
      confirmMode = 'succeed';
      let releaseConfirm;
      holdConfirm = new Promise((resolve) => {
        releaseConfirm = resolve;
      });
      clearPressHandlers();
      await sendLivePrompt('Complete File expense report now');
      const confirmBtn = getPressHandler('live-action-confirm-act-m4-4');
      assert.ok(confirmBtn);
      const callsBeforeClick = confirmCalls;

      let p1;
      let p2;
      await React.act(async () => {
        p1 = confirmBtn.onPress();
        p2 = confirmBtn.onPress();
        await flushReact(1);
      });
      assert.strictEqual(confirmCalls, callsBeforeClick + 1, 'Duplicate confirm clicks must be deduplicated');

      await React.act(async () => {
        releaseConfirm();
        holdConfirm = null;
        await Promise.all([p1, p2]);
        await flushReact(3);
      });

      const targetAfter = latestCtx.tasks.find((t) => t.id === targetClientId);
      const otherAfter = latestCtx.tasks.find((t) => t.id === otherClientId);
      assert.strictEqual(targetAfter.completed, true);
      assert.strictEqual(targetAfter.syncStatus, 'synced');
      assert.ok(targetAfter.completedAt);
      assert.strictEqual(otherAfter.completed, false, 'Unrelated task must remain unchanged');
      assert.ok(collectDomText(dom.rootNode).includes('Completed "File expense report"'));
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('9. Stage 5.0-M4: Local pending sync conflict guard blocks unsafe complete_task confirmation', async () => {
    await saveTokens('tok-conflict', 'ref-conflict');
    const localPendingTaskId = 'task-local-pending-uuid';
    let confirmCalls = 0;
    let releaseTaskWrite = null;
    const holdTaskWrite = new Promise((resolve) => {
      releaseTaskWrite = resolve;
    });

    mockFetchHandler = async (url, options = {}) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 303,
          email: 'sync@lifeos.dev',
          full_name: 'Sync Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({
          tasks: [
            makeBackendTaskPayload({
              id: 777,
              client_id: localPendingTaskId,
              title: 'Local unsynced task',
              is_completed: false,
            }),
          ],
          deleted_client_ids: [],
        });
      }
      if (url.includes('/tasks') && options.method && options.method !== 'GET') {
        await holdTaskWrite;
        return jsonResponse(
          makeBackendTaskPayload({
            id: 777,
            client_id: localPendingTaskId,
            title: 'Local unsynced task updated',
            is_completed: false,
          })
        );
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        return jsonResponse({ events: [], deleted_client_ids: [] });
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
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(
          makeAiChatSuccess('Confirm completing "Local unsynced task"?', {
            action_id: 'act-sync-guard-1',
            action_type: 'complete_task',
            status: 'pending',
            expires_at: makeFutureIso(600000),
            proposed_completion: {
              task_id: 777,
              client_id: localPendingTaskId,
              title: 'Local unsynced task',
              is_completed: false,
            },
          })
        );
      }
      if (url.includes('/confirm')) {
        confirmCalls += 1;
        return jsonResponse({});
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let latestCtx = null;

    function SyncHarness() {
      latestCtx = useLifeOS();
      return null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(SyncHarness)));
        await flushReact(6);
      });

      // Verify reconcileConfirmedRemoteTask preserves pending local edits and signals preservedPendingLocalChanges
      const directPendingResult = reconcileConfirmedRemoteTask(
        [
          {
            id: localPendingTaskId,
            backendId: 777,
            title: 'Local renamed unsynced task',
            domain: 'work',
            priority: 'medium',
            ritualTime: 'afternoon',
            completed: false,
            syncStatus: 'pending',
          },
        ],
        [],
        makeBackendTaskPayload({
          id: 777,
          client_id: localPendingTaskId,
          title: 'Local unsynced task',
          is_completed: true,
          completed_at: '2026-11-15T06:00:00Z',
        })
      );
      assert.strictEqual(directPendingResult.preservedPendingLocalChanges, true);
      assert.strictEqual(
        directPendingResult.tasks[0].completed,
        false,
        'reconcileConfirmedRemoteTask must not blindly overwrite pending local task edits'
      );

      // Make the hydrated task locally pending via updateTask while its sync request is held in flight
      await React.act(async () => {
        latestCtx.updateTask(localPendingTaskId, { title: 'Local unsynced task updated' });
        await latestCtx.sendChatMessage('Complete Local unsynced task');
      });

      const pendingTaskInState = latestCtx.tasks.find((t) => t.id === localPendingTaskId);
      assert.ok(pendingTaskInState && pendingTaskInState.syncStatus === 'pending');

      const pendingMsg = latestCtx.chatMessages[latestCtx.chatMessages.length - 1];
      await React.act(async () => {
        await latestCtx.confirmPendingAction(pendingMsg.id, pendingMsg.pendingAction.actionId);
      });

      assert.strictEqual(
        confirmCalls,
        0,
        'Pre-confirm sync guard must block POST /confirm when target Task has unsynced local changes'
      );
      const updatedMsg = latestCtx.chatMessages.find((m) => m.id === pendingMsg.id);
      assert.strictEqual(updatedMsg.pendingAction.status, 'error');
      assert.strictEqual(updatedMsg.pendingAction.errorCode, 'sync_conflict');
      assert.strictEqual(updatedMsg.pendingAction.retryable, true);
    } finally {
      if (releaseTaskWrite) {
        releaseTaskWrite();
      }
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });
});
