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
const {
  parseBackendPendingAction,
  confirmAiAction,
  cancelAiAction,
  classifyAiActionError,
  sendAiChatMessage,
} = require('../build-tests/src/services/assistantService');
const {
  reconcileConfirmedRemoteEvent,
  reconcileConfirmedCalendarDeletion,
} = require('../build-tests/src/services/calendarSyncEngine');
const { ApiError } = require('../build-tests/src/services/apiClient');
const {
  saveTokens,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');
const { LifeOSProvider, useLifeOS } = require('../build-tests/src/context/LifeOSContext');
const { deriveCopilotActivity } = require('../build-tests/src/utils/chatStreaming');

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFutureIso(offsetMs = 5 * 60 * 1000) {
  return new Date(Date.now() + offsetMs).toISOString();
}

function makePastIso(offsetMs = 5 * 60 * 1000) {
  return new Date(Date.now() - offsetMs).toISOString();
}

function makePendingCalendarPayload(overrides = {}) {
  return {
    action_id: 'act-cal-001',
    action_type: 'create_calendar_event',
    status: 'pending',
    expires_at: makeFutureIso(),
    confirmation_summary: 'Schedule Architecture Review on 2026-11-18 from 10:00 AM to 11:00 AM.',
    proposed_calendar_event: {
      title: 'Architecture Review',
      date: '2026-11-18',
      start_time: '10:00 AM',
      end_time: '11:00 AM',
      duration_minutes: 60,
      category: 'engineering',
      location: 'Zoom Link',
      has_video_call: true,
      is_deep_work: true,
      focus_mode_on: false,
      conflicting_events: [],
    },
    ...overrides,
  };
}

function makeBackendCalendarEventPayload(overrides = {}) {
  return {
    id: 901,
    user_id: 101,
    client_id: 'calai-act-cal-001',
    title: 'Architecture Review',
    date: '2026-11-18',
    start_time: '10:00 AM',
    end_time: '11:00 AM',
    duration_minutes: 60,
    category: 'engineering',
    location: 'Zoom Link',
    has_video_call: true,
    is_deep_work: true,
    focus_mode_on: false,
    attendees: [],
    created_at: '2026-11-15T12:00:00Z',
    updated_at: '2026-11-15T12:00:00Z',
    ...overrides,
  };
}

function makeAiChatSuccess(reply, pendingAction = null, overrides = {}) {
  return {
    request_id: 'req-ai-cal-1',
    user_id: 101,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    reply,
    finish_reason: 'stop',
    privacy_level: 2,
    privacy_sanitized: false,
    ephemeral_mode: true,
    persisted: false,
    usage: { prompt_tokens: 70, completion_tokens: 28, total_tokens: 98 },
    latency_ms: 210,
    is_mock: false,
    created_at: '2026-11-15T12:00:00Z',
    pending_action: pendingAction,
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
  if (node.attributes && node.attributes['data-testid'] === testId) {
    return node;
  }
  if (!Array.isArray(node.childNodes)) return null;
  for (const child of node.childNodes) {
    const found = findNodeByTestId(child, testId);
    if (found) return found;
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
      setAttribute(name, value) {
        this.attributes[name] = String(value);
      },
      removeAttribute(name) {
        delete this.attributes[name];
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
  const rootNode = makeNode('div');
  rootNode.ownerDocument = doc;

  const prevDoc = global.document;
  const prevWin = global.window;
  const prevAct = globalThis.IS_REACT_ACT_ENVIRONMENT;

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  global.document = doc;
  global.window = doc.defaultView;

  return {
    doc,
    rootNode,
    restore() {
      global.document = prevDoc;
      global.window = prevWin;
      globalThis.IS_REACT_ACT_ENVIRONMENT = prevAct;
    },
  };
}

function loadCopilotMessageHarness() {
  const prevRequire = Module.prototype.require;
  const prevTsExt = require.extensions['.ts'];
  const prevTsxExt = require.extensions['.tsx'];
  const pressHandlers = new Map();

  const mockIcons = new Proxy(
    {},
    {
      get: (_, name) => (props) =>
        React.createElement('rn-icon', { 'data-icon': String(name), ...props }),
    }
  );

  const mockRn = {
    Platform: { OS: 'ios' },
    StyleSheet: { create: (styles) => styles },
    Linking: { openURL: async () => {} },
    AppState: { addEventListener: () => ({ remove: () => {} }) },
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

  const lifeOsCtxExports = require('../build-tests/src/context/LifeOSContext');
  Module.prototype.require = function (modulePath) {
    if (modulePath === 'react-native') return mockRn;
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
      '../src/components/copilot/PendingTaskActionCard.tsx',
      '../src/components/copilot/CopilotMessageItem.tsx',
      '../src/components/copilot/MarkdownMessageText.tsx',
    ];
    for (const rel of pathsToReset) {
      delete require.cache[require.resolve(rel)];
    }
    const { CopilotMessageItem } = require('../src/components/copilot/CopilotMessageItem.tsx');
    const { PendingTaskActionCard } = require('../src/components/copilot/PendingTaskActionCard.tsx');
    return {
      CopilotMessageItem,
      PendingTaskActionCard,
      getPressHandler: (id) => pressHandlers.get(id),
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

test('Stage 5.0-M5 Frontend AI Calendar Event Creation Tests', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = async () => jsonResponse({});

  global.fetch = async (url, options = {}) => mockFetchHandler(String(url), options);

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

  await suite.test('1. parseBackendPendingAction handles create_calendar_event and rejects malformed calendar proposals', async () => {
    const withConflicts = makePendingCalendarPayload({
      proposed_calendar_event: {
        ...makePendingCalendarPayload().proposed_calendar_event,
        conflicting_events: [
          { title: 'Standup', start_time: '09:45 AM', end_time: '10:15 AM' },
          { title: 'Ignored bad item', start_time: '10:00 AM' },
        ],
      },
    });
    const parsed = parseBackendPendingAction(withConflicts);
    assert.ok(parsed);
    assert.strictEqual(parsed.actionId, 'act-cal-001');
    assert.strictEqual(parsed.actionType, 'create_calendar_event');
    assert.strictEqual(parsed.status, 'pending');
    assert.strictEqual(parsed.proposedCalendarEvent.title, 'Architecture Review');
    assert.strictEqual(parsed.proposedCalendarEvent.date, '2026-11-18');
    assert.strictEqual(parsed.proposedCalendarEvent.start_time, '10:00 AM');
    assert.strictEqual(parsed.proposedCalendarEvent.end_time, '11:00 AM');
    assert.strictEqual(parsed.proposedCalendarEvent.duration_minutes, 60);
    assert.strictEqual(parsed.proposedCalendarEvent.has_video_call, true);
    assert.strictEqual(parsed.proposedCalendarEvent.is_deep_work, true);
    assert.strictEqual(parsed.proposedCalendarEvent.focus_mode_on, false);
    assert.deepStrictEqual(parsed.proposedCalendarEvent.conflicting_events, [
      { title: 'Standup', start_time: '09:45 AM', end_time: '10:15 AM' },
    ]);

    // Rejects invalid date, zero duration, blank title, or missing proposed_calendar_event
    assert.strictEqual(
      parseBackendPendingAction({ ...withConflicts, proposed_calendar_event: null }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...withConflicts,
        proposed_calendar_event: { ...withConflicts.proposed_calendar_event, title: '   ' },
      }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...withConflicts,
        proposed_calendar_event: { ...withConflicts.proposed_calendar_event, date: '18-11-2026' },
      }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...withConflicts,
        proposed_calendar_event: { ...withConflicts.proposed_calendar_event, duration_minutes: 0 },
      }),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction({
        ...withConflicts,
        proposed_calendar_event: { ...withConflicts.proposed_calendar_event, end_time: '' },
      }),
      undefined
    );

    // Expired timestamp transitions to expired
    const expired = parseBackendPendingAction({
      ...withConflicts,
      expires_at: makePastIso(10000),
    });
    assert.ok(expired);
    assert.strictEqual(expired.status, 'expired');

    // sendAiChatMessage drops invalid create_calendar_event payload cleanly without throwing
    await saveTokens('tok-cal-parse', 'ref-cal-parse');
    mockFetchHandler = async () =>
      jsonResponse(
        makeAiChatSuccess('Scheduled check.', {
          ...withConflicts,
          proposed_calendar_event: {
            ...withConflicts.proposed_calendar_event,
            duration_minutes: -5,
          },
        })
      );
    const chatRes = await sendAiChatMessage('Schedule meeting tomorrow');
    assert.strictEqual(chatRes.pending_action, null);
  });

  await suite.test('2. confirmAiAction, cancelAiAction, classifyAiActionError, and deriveCopilotActivity support Calendar actions', async () => {
    await saveTokens('tok-cal-act', 'ref-cal-act');
    const calls = [];
    mockFetchHandler = async (url, options) => {
      calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
      if (url.endsWith('/confirm')) {
        return jsonResponse({
          action_id: 'act-cal-001',
          action_type: 'create_calendar_event',
          status: 'executed',
          confirmed_at: '2026-11-15T12:05:00Z',
          executed_entity_client_id: 'calai-act-cal-001',
          calendar_event: makeBackendCalendarEventPayload(),
        });
      }
      if (url.endsWith('/cancel')) {
        return jsonResponse({
          action_id: 'act-cal-002',
          action_type: 'create_calendar_event',
          status: 'cancelled',
        });
      }
      return jsonResponse({});
    };

    const confirmRes = await confirmAiAction('act-cal-001');
    assert.strictEqual(confirmRes.status, 'executed');
    assert.strictEqual(confirmRes.action_type, 'create_calendar_event');
    assert.strictEqual(confirmRes.calendar_event.client_id, 'calai-act-cal-001');
    assert.deepStrictEqual(calls[0].body, {});

    // Malformed confirm payload without calendar_event rejects safely
    mockFetchHandler = async () =>
      jsonResponse({
        action_id: 'act-cal-bad',
        action_type: 'create_calendar_event',
        status: 'executed',
        calendar_event: { id: 1 },
      });
    await assert.rejects(() => confirmAiAction('act-cal-bad'), /invalid confirmation response/i);

    mockFetchHandler = async () =>
      jsonResponse({
        action_id: 'act-cal-002',
        action_type: 'create_calendar_event',
        status: 'cancelled',
      });
    const cancelRes = await cancelAiAction('act-cal-002');
    assert.strictEqual(cancelRes.status, 'cancelled');

    // Permission error classification
    const calWriteBlocked = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Calendar event creation by AI requires Calendar Write access in Privacy Settings.',
        },
      }),
      { operation: 'confirm', actionType: 'create_calendar_event' }
    );
    assert.strictEqual(calWriteBlocked.category, 'privacy_blocked');
    assert.strictEqual(calWriteBlocked.actionOutcome, 'permission_denied');
    assert.strictEqual(calWriteBlocked.requiredPermission, 'allow_calendar_write');
    assert.strictEqual(calWriteBlocked.canOpenPrivacySettings, true);
    assert.strictEqual(calWriteBlocked.retryable, false);

    const calContextBlocked = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Calendar context access (allow_calendar_context) is disabled in Privacy Settings.',
        },
      }),
      { operation: 'confirm', actionType: 'create_calendar_event' }
    );
    assert.strictEqual(calContextBlocked.requiredPermission, 'allow_calendar_context');
    assert.strictEqual(calContextBlocked.canOpenPrivacySettings, true);

    // 410 / 404 / 409 / 401 classifications avoid task-specific fallback text
    const authErr = classifyAiActionError(
      new ApiError({ message: 'Unauthorized', status: 401 }),
      { operation: 'confirm', actionType: 'create_calendar_event' }
    );
    assert.strictEqual(/task/i.test(authErr.userMessage), false);

    const expiredErr = classifyAiActionError(
      new ApiError({
        message: 'Gone',
        status: 410,
        data: { error_code: 'action_expired', detail: 'Expired.' },
      }),
      { operation: 'confirm', actionType: 'create_calendar_event' }
    );
    assert.strictEqual(expiredErr.actionOutcome, 'expired');

    const conflictErr = classifyAiActionError(
      new ApiError({
        message: 'Conflict',
        status: 409,
        data: { error_code: 'action_conflict', detail: 'Already processed.' },
      }),
      { operation: 'confirm', actionType: 'create_calendar_event' }
    );
    assert.strictEqual(conflictErr.actionOutcome, 'unavailable');

    // Activity indicators
    const baseCalPending = parseBackendPendingAction(makePendingCalendarPayload());
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: true,
        activeOperation: 'calendar_lookup',
      }).label,
      'Checking your calendar...'
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...baseCalPending, status: 'confirming' },
      }).label,
      'Creating your calendar event...'
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...baseCalPending, status: 'cancelling' },
      }).label,
      'Cancelling calendar event proposal...'
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        streamingMessage: {
          id: 'm1-stream',
          sender: 'assistant',
          text: 'Preparing...',
          timestamp: '12:00 PM',
          pendingAction: baseCalPending,
        },
      }).label,
      'Preparing your calendar event...'
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...baseCalPending, status: 'executed' },
      }).label,
      'Calendar event created'
    );
  });

  await suite.test('3. reconcileConfirmedRemoteEvent deduplicates, prunes tombstones, and preserves local pending edits', async () => {
    const existingSynced = {
      id: 'existing-ev-1',
      backendId: 401,
      title: 'Existing Event',
      date: '2026-11-18',
      startTime: '08:00 AM',
      endTime: '09:00 AM',
      durationMinutes: 60,
      category: 'work',
      syncStatus: 'synced',
    };
    const remote = makeBackendCalendarEventPayload({
      id: 901,
      client_id: 'calai-act-cal-001',
    });

    // Fresh insert + matching tombstone removal
    const inserted = reconcileConfirmedRemoteEvent(
      [existingSynced],
      [{ clientId: 'calai-act-cal-001', deletedAt: '2026-11-15T11:00:00Z' }],
      remote
    );
    assert.strictEqual(inserted.events.length, 2);
    assert.strictEqual(inserted.tombstones.length, 0);
    assert.strictEqual(inserted.events[0].id, 'calai-act-cal-001');
    assert.strictEqual(inserted.events[0].backendId, 901);
    assert.strictEqual(inserted.events[0].syncStatus, 'synced');
    assert.strictEqual(inserted.events[0].isDeepWork, true);
    assert.strictEqual(inserted.events[0].focusModeOn, false);
    assert.strictEqual(inserted.preservedPendingLocalChanges, false);
    assert.strictEqual(inserted.eventSyncStatus, 'synced');

    // Replay reconcile does not create duplicate
    const deduped = reconcileConfirmedRemoteEvent(inserted.events, [], remote);
    assert.strictEqual(deduped.events.length, 2);

    // Preserves local pending edits while attaching backendId
    const withPendingEdit = [
      {
        ...inserted.events[0],
        title: 'User Renamed Locally',
        syncStatus: 'pending',
      },
      existingSynced,
    ];
    const preserved = reconcileConfirmedRemoteEvent(withPendingEdit, [], remote);
    assert.strictEqual(preserved.preservedPendingLocalChanges, true);
    assert.strictEqual(preserved.events[0].title, 'User Renamed Locally');
    assert.strictEqual(preserved.events[0].backendId, 901);
    assert.strictEqual(preserved.eventSyncStatus, 'offline');
  });

  await suite.test('4. PendingTaskActionCard renders Calendar details, overlap conflicts, button guards, and all lifecycle states', async () => {
    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const {
      CopilotMessageItem,
      getPressHandler,
      clearPressHandlers,
    } = loadCopilotMessageHarness();

    try {
      const confirmed = [];
      const cancelled = [];
      const pendingWithConflicts = parseBackendPendingAction(
        makePendingCalendarPayload({
          proposed_calendar_event: {
            ...makePendingCalendarPayload().proposed_calendar_event,
            conflicting_events: [
              { title: 'Standup', start_time: '09:45 AM', end_time: '10:15 AM' },
            ],
          },
        })
      );

      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-1',
              sender: 'assistant',
              text: 'I prepared Architecture Review for your confirmation.',
              timestamp: '12:00 PM',
              pendingAction: pendingWithConflicts,
            },
            onConfirmPendingAction: (msgId, actionId) => confirmed.push({ msgId, actionId }),
            onCancelPendingAction: (msgId, actionId) => cancelled.push({ msgId, actionId }),
          })
        );
      });

      const pendingText = collectDomText(dom.rootNode);
      assert.ok(pendingText.includes('PROPOSED CALENDAR EVENT'));
      assert.ok(pendingText.includes('Architecture Review'));
      assert.ok(pendingText.includes('2026-11-18'));
      assert.ok(pendingText.includes('10:00 AM - 11:00 AM'));
      assert.ok(pendingText.includes('Zoom Link'));
      assert.ok(pendingText.includes('Video Call'));
      assert.ok(pendingText.includes('Deep Work'));
      assert.ok(pendingText.includes('Confirm Event'));
      assert.ok(pendingText.includes('Overlaps with existing calendar event'));
      assert.ok(pendingText.includes('Standup'));
      assert.ok(pendingText.includes('09:45 AM'));
      assert.ok(pendingText.includes('10:15 AM'));
      assert.ok(findNodeByTestId(dom.rootNode, 'pending-calendar-conflicts'));

      const confirmBtn = getPressHandler('confirm-pending-task-btn');
      const cancelBtn = getPressHandler('cancel-pending-task-btn');
      assert.ok(confirmBtn && !confirmBtn.disabled);
      assert.ok(cancelBtn && !cancelBtn.disabled);
      confirmBtn.onPress();
      cancelBtn.onPress();
      assert.deepStrictEqual(confirmed, [{ msgId: 'msg-cal-1', actionId: 'act-cal-001' }]);
      assert.deepStrictEqual(cancelled, [{ msgId: 'msg-cal-1', actionId: 'act-cal-001' }]);

      // Confirming disables buttons
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-1',
              sender: 'assistant',
              text: 'Reviewing.',
              timestamp: '12:00 PM',
              pendingAction: { ...pendingWithConflicts, status: 'confirming' },
            },
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });
      assert.strictEqual(getPressHandler('confirm-pending-task-btn').disabled, true);
      assert.strictEqual(getPressHandler('cancel-pending-task-btn').disabled, true);

      // Executed state renders Created badge and removes conflict banner
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-1',
              sender: 'assistant',
              text: 'Scheduled.',
              timestamp: '12:01 PM',
              pendingAction: {
                ...pendingWithConflicts,
                status: 'executed',
                executedEntityClientId: 'calai-act-cal-001',
              },
            },
          })
        );
      });
      const execText = collectDomText(dom.rootNode);
      assert.ok(execText.includes('Created'));
      assert.ok(findNodeByTestId(dom.rootNode, 'pending-task-outcome-executed'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'pending-calendar-conflicts'), null);

      // Cancelled & Expired states render accurate Calendar wording
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-2',
              sender: 'assistant',
              text: 'Cancelled.',
              timestamp: '12:02 PM',
              pendingAction: { ...pendingWithConflicts, status: 'cancelled' },
            },
          })
        );
      });
      assert.ok(collectDomText(dom.rootNode).includes('Cancelled — no Calendar event was created.'));

      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-3',
              sender: 'assistant',
              text: 'Expired.',
              timestamp: '12:03 PM',
              pendingAction: { ...pendingWithConflicts, status: 'expired' },
            },
          })
        );
      });
      assert.ok(
        collectDomText(dom.rootNode).includes(
          'This Calendar event proposal expired before confirmation.'
        )
      );
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('5. LifeOSContext end-to-end Calendar proposal confirm, cancel, mid-sync race protection, and error handling', async () => {
    await saveTokens('tok-cal-ctx', 'ref-cal-ctx');
    let confirmCalls = 0;
    let cancelCalls = 0;
    let eventWrites = 0;
    let mode = 'normal';
    let releaseConfirm = null;
    let resolveDeferredSync = null;

    const existingEvent = {
      id: 'existing-ev-1',
      user_id: 101,
      client_id: 'existing-ev-1',
      title: 'Existing Standup',
      date: '2026-11-18',
      start_time: '09:00 AM',
      end_time: '09:30 AM',
      duration_minutes: 30,
      category: 'meeting',
      location: null,
      has_video_call: false,
      is_deep_work: false,
      focus_mode_on: false,
      attendees: [],
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };
    const confirmedEvent = makeBackendCalendarEventPayload({
      id: 901,
      client_id: 'calai-act-cal-confirm',
      title: 'Architecture Review',
    });

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'm5@lifeos.dev',
          full_name: 'M5 Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS)) {
        if (String(options.method || 'GET').toUpperCase() !== 'GET') eventWrites += 1;
        return jsonResponse([existingEvent]);
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        if (mode === 'defer_sync') {
          return new Promise((resolve) => {
            resolveDeferredSync = () =>
              resolve(jsonResponse({ events: [existingEvent], deleted_client_ids: [] }));
          });
        }
        return jsonResponse({ events: [existingEvent], deleted_client_ids: [] });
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
        const actionId = body.message.includes('cancel')
          ? 'act-cal-cancel'
          : body.message.includes('perm-denied')
            ? 'act-cal-perm'
            : 'act-cal-confirm';
        return jsonResponse(
          makeAiChatSuccess(
            'I drafted this Calendar event. Confirm when ready.',
            makePendingCalendarPayload({ action_id: actionId })
          )
        );
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/confirm')) {
        confirmCalls += 1;
        assert.deepStrictEqual(options.body ? JSON.parse(options.body) : {}, {});
        if (mode === '403_calendar_write') {
          return jsonResponse(
            {
              error_code: 'privacy_policy_blocked',
              detail: 'Calendar event creation by AI requires Calendar Write access in Privacy Settings.',
            },
            403
          );
        }
        if (mode === 'defer_confirm') {
          return new Promise((resolve) => {
            releaseConfirm = () =>
              resolve(
                jsonResponse({
                  action_id: 'act-cal-confirm',
                  action_type: 'create_calendar_event',
                  status: 'executed',
                  confirmed_at: '2026-11-15T12:10:00Z',
                  executed_entity_client_id: confirmedEvent.client_id,
                  calendar_event: confirmedEvent,
                })
              );
          });
        }
        return jsonResponse({
          action_id: 'act-cal-confirm',
          action_type: 'create_calendar_event',
          status: 'executed',
          confirmed_at: '2026-11-15T12:10:00Z',
          executed_entity_client_id: confirmedEvent.client_id,
          calendar_event: confirmedEvent,
        });
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/cancel')) {
        cancelCalls += 1;
        return jsonResponse({
          action_id: 'act-cal-cancel',
          action_type: 'create_calendar_event',
          status: 'cancelled',
        });
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let ctx = null;
    function Probe() {
      ctx = useLifeOS();
      return null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
        await flushReact(8);
      });
      assert.strictEqual(ctx.isAuthenticated, true);
      const initialCount = ctx.events.length;
      assert.ok(ctx.events.some((e) => e.id === 'existing-ev-1'));

      // Proposal alone does NOT create a CalendarEvent or call CALENDAR_EVENTS write endpoints
      eventWrites = 0;
      await React.act(async () => {
        await ctx.sendChatMessage('Schedule Architecture Review tomorrow 10 AM');
      });
      assert.strictEqual(ctx.events.length, initialCount);
      assert.strictEqual(eventWrites, 0);

      const proposalMsg = ctx.chatMessages.find((m) => m.sender === 'assistant');
      assert.ok(proposalMsg && proposalMsg.pendingAction);
      assert.strictEqual(proposalMsg.pendingAction.actionType, 'create_calendar_event');

      // Pending actions are stripped from persisted chat history
      const persistedChat = mockAsyncStorage.getRaw('chat_history');
      if (persistedChat) {
        const parsedChat = JSON.parse(persistedChat);
        for (const item of parsedChat) {
          assert.strictEqual(item.pendingAction, undefined);
        }
      }

      // Start stale background calendar sync + deferred confirm (race protection)
      confirmCalls = 0;
      mode = 'defer_sync';
      let syncPromise = null;
      await React.act(async () => {
        syncPromise = ctx.syncEventsNow();
      });

      mode = 'defer_confirm';
      let p1 = null;
      let p2 = null;
      await React.act(async () => {
        p1 = ctx.confirmPendingAction(proposalMsg.id, 'act-cal-confirm');
        p2 = ctx.confirmPendingAction(proposalMsg.id, 'act-cal-confirm');
      });
      assert.strictEqual(confirmCalls, 1);

      await React.act(async () => {
        releaseConfirm();
        await Promise.all([p1, p2]);
      });

      assert.strictEqual(ctx.events.length, initialCount + 1);
      const confirmedLocal = ctx.events.find((e) => e.id === 'calai-act-cal-confirm');
      assert.ok(confirmedLocal);
      assert.strictEqual(confirmedLocal.backendId, 901);
      assert.strictEqual(confirmedLocal.syncStatus, 'synced');
      assert.strictEqual(eventWrites, 0);

      // Finish stale background full sync -> newly confirmed event MUST remain present!
      await React.act(async () => {
        resolveDeferredSync();
        await syncPromise;
      });
      assert.strictEqual(ctx.events.length, initialCount + 1);
      assert.ok(ctx.events.some((e) => e.id === 'calai-act-cal-confirm'));
      assert.ok(ctx.events.some((e) => e.id === 'existing-ev-1'));

      // Replay confirm on executed card is ignored
      await React.act(async () => {
        await ctx.confirmPendingAction(proposalMsg.id, 'act-cal-confirm');
      });
      assert.strictEqual(confirmCalls, 1);

      // 403 permission denial sets non-retryable permission error state without creating event
      mode = '403_calendar_write';
      await React.act(async () => {
        await ctx.sendChatMessage('perm-denied calendar event');
      });
      const permMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(permMsg.id, 'act-cal-perm');
      });
      assert.strictEqual(ctx.events.length, initialCount + 1);
      const permDeniedMsg = ctx.chatMessages.find((m) => m.id === permMsg.id);
      assert.strictEqual(permDeniedMsg.pendingAction.status, 'error');
      assert.strictEqual(permDeniedMsg.pendingAction.retryable, false);
      assert.ok(permDeniedMsg.pendingAction.errorMessage.includes('Calendar'));

      // Cancel flow leaves events untouched
      mode = 'normal';
      await React.act(async () => {
        await ctx.sendChatMessage('cancel second calendar event');
      });
      const cancelMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.cancelPendingAction(cancelMsg.id, 'act-cal-cancel');
      });
      assert.strictEqual(cancelCalls, 1);
      assert.strictEqual(ctx.events.length, initialCount + 1);
      const afterCancel = ctx.chatMessages.find((m) => m.id === cancelMsg.id);
      assert.strictEqual(afterCancel.pendingAction.status, 'cancelled');
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });
});

function makePendingCalendarUpdatePayload(overrides = {}) {
  const before = {
    title: 'Architecture Review',
    date: '2026-11-18',
    start_time: '10:00 AM',
    end_time: '11:00 AM',
    duration_minutes: 60,
    category: 'work',
    location: 'Room A',
    description: 'Initial architecture sync',
    has_video_call: false,
    is_deep_work: false,
    focus_mode_on: false,
    ...(overrides.before || {}),
  };
  const after = {
    title: 'Architecture Deep Dive',
    date: '2026-11-19',
    start_time: '02:00 PM',
    end_time: '03:30 PM',
    duration_minutes: 90,
    category: 'deep-work',
    location: 'Zoom Room B',
    description: 'Updated system design review',
    has_video_call: true,
    is_deep_work: true,
    focus_mode_on: true,
    ...(overrides.after || {}),
  };
  const baseUpdate = {
    event_id: 401,
    client_id: 'existing-ev-1',
    before,
    after,
    changed_fields: [
      'title',
      'date',
      'start_time',
      'end_time',
      'category',
      'location',
      'description',
      'has_video_call',
      'is_deep_work',
      'focus_mode_on',
    ],
    conflicting_events: [],
    ...(overrides.proposed_calendar_event_update || {}),
  };
  const base = {
    action_id: 'act-cal-upd-001',
    action_type: 'update_calendar_event',
    status: 'pending',
    expires_at: makeFutureIso(300000),
    created_at: '2026-11-15T12:00:00Z',
    proposed_task: null,
    proposed_completion: null,
    proposed_calendar_event: null,
    proposed_calendar_event_update: baseUpdate,
  };
  return {
    ...base,
    ...overrides,
    proposed_calendar_event_update:
      overrides.proposed_calendar_event_update === null
        ? null
        : { ...baseUpdate, ...(overrides.proposed_calendar_event_update || {}) },
  };
}

test('Stage 5.0-M6 Frontend AI Calendar Event Update Tests', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = async () => jsonResponse({});

  global.fetch = async (url, options = {}) => mockFetchHandler(String(url), options);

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

  await suite.test('1 & 2. parseBackendPendingAction parses valid update_calendar_event and rejects malformed payloads', async () => {
    const validPayload = makePendingCalendarUpdatePayload({
      proposed_calendar_event_update: {
        conflicting_events: [
          { title: 'Overlap Meeting', start_time: '02:30 PM', end_time: '03:00 PM' },
          { title: 'Invalid conflict', start_time: '01:00 PM' },
        ],
      },
    });
    const parsed = parseBackendPendingAction(validPayload);
    assert.ok(parsed);
    assert.strictEqual(parsed.actionId, 'act-cal-upd-001');
    assert.strictEqual(parsed.actionType, 'update_calendar_event');
    assert.strictEqual(parsed.status, 'pending');
    assert.ok(parsed.proposedCalendarEventUpdate);
    assert.strictEqual(parsed.proposedCalendarEventUpdate.event_id, 401);
    assert.strictEqual(parsed.proposedCalendarEventUpdate.client_id, 'existing-ev-1');
    assert.strictEqual(parsed.proposedCalendarEventUpdate.before.title, 'Architecture Review');
    assert.strictEqual(parsed.proposedCalendarEventUpdate.after.title, 'Architecture Deep Dive');
    assert.strictEqual(parsed.proposedCalendarEventUpdate.after.duration_minutes, 90);
    assert.deepStrictEqual(parsed.proposedCalendarEventUpdate.conflicting_events, [
      { title: 'Overlap Meeting', start_time: '02:30 PM', end_time: '03:00 PM' },
    ]);

    // Expired timestamp transitions to expired
    const expired = parseBackendPendingAction(
      makePendingCalendarUpdatePayload({ expires_at: makePastIso(10000) })
    );
    assert.ok(expired);
    assert.strictEqual(expired.status, 'expired');

    // Malformed payloads rejected
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({ proposed_calendar_event_update: null })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event_update: { event_id: 0 },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event_update: { client_id: '   ' },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          before: { title: '   ' },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          after: { duration_minutes: 0 },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event_update: { changed_fields: [] },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event_update: { changed_fields: ['title', 'title'] },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event_update: { changed_fields: ['unknown_field'] },
        })
      ),
      undefined
    );
    // Reject co-occurring proposed_* fields
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_task: {
            title: 'Task',
            category: 'work',
            priority: 'medium',
          },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event: makePendingCalendarPayload().proposed_calendar_event,
        })
      ),
      undefined
    );

    // sendAiChatMessage drops malformed update_calendar_event cleanly without throwing
    await saveTokens('tok-upd-parse', 'ref-upd-parse');
    mockFetchHandler = async () =>
      jsonResponse(
        makeAiChatSuccess('Could not prepare update.', {
          ...validPayload,
          proposed_calendar_event_update: {
            ...validPayload.proposed_calendar_event_update,
            changed_fields: [],
          },
        })
      );
    const chatRes = await sendAiChatMessage('Move Architecture Review to tomorrow');
    assert.strictEqual(chatRes.pending_action, null);
  });

  await suite.test('3 & 4. PendingTaskActionCard renders before/after update diff, overlap conflicts, and lifecycle states', async () => {
    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const {
      CopilotMessageItem,
      getPressHandler,
      clearPressHandlers,
    } = loadCopilotMessageHarness();

    try {
      const confirmed = [];
      const cancelled = [];
      const pendingUpdate = parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event_update: {
            conflicting_events: [
              { title: 'Sprint Retro', start_time: '02:15 PM', end_time: '02:45 PM' },
            ],
          },
        })
      );

      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-upd-1',
              sender: 'assistant',
              text: 'Review this Calendar update.',
              timestamp: '12:00 PM',
              pendingAction: pendingUpdate,
            },
            onConfirmPendingAction: (msgId, actionId) => confirmed.push({ msgId, actionId }),
            onCancelPendingAction: (msgId, actionId) => cancelled.push({ msgId, actionId }),
          })
        );
      });

      const pendingText = collectDomText(dom.rootNode);
      assert.ok(pendingText.includes('PROPOSED CALENDAR UPDATE'));
      assert.ok(pendingText.includes('Architecture Deep Dive'));
      assert.ok(pendingText.includes('Confirm Update'));
      const prevTitleNode = findNodeByTestId(dom.rootNode, 'calendar-update-previous-title');
      assert.ok(prevTitleNode);
      assert.ok(collectDomText(prevTitleNode).includes('Previously: Architecture Review'));

      const diffListNode = findNodeByTestId(dom.rootNode, 'calendar-update-diff-list');
      assert.ok(diffListNode);
      const dateDiffNode = findNodeByTestId(dom.rootNode, 'calendar-diff-date');
      const timeDiffNode = findNodeByTestId(dom.rootNode, 'calendar-diff-time');
      const locationDiffNode = findNodeByTestId(dom.rootNode, 'calendar-diff-location');
      assert.ok(dateDiffNode && collectDomText(dateDiffNode).includes('2026-11-18 → 2026-11-19'));
      assert.ok(
        timeDiffNode &&
          collectDomText(timeDiffNode).includes('10:00 AM - 11:00 AM → 02:00 PM - 03:30 PM')
      );
      assert.ok(
        locationDiffNode && collectDomText(locationDiffNode).includes('Room A → Zoom Room B')
      );

      // Overlap conflict warning present
      const conflictBanner = findNodeByTestId(dom.rootNode, 'pending-calendar-conflicts');
      assert.ok(conflictBanner);
      assert.ok(collectDomText(conflictBanner).includes('Sprint Retro'));

      const confirmBtn = getPressHandler('confirm-pending-task-btn');
      const cancelBtn = getPressHandler('cancel-pending-task-btn');
      assert.ok(confirmBtn && !confirmBtn.disabled);
      assert.ok(cancelBtn && !cancelBtn.disabled);
      confirmBtn.onPress();
      cancelBtn.onPress();
      assert.deepStrictEqual(confirmed, [{ msgId: 'msg-cal-upd-1', actionId: 'act-cal-upd-001' }]);
      assert.deepStrictEqual(cancelled, [{ msgId: 'msg-cal-upd-1', actionId: 'act-cal-upd-001' }]);

      // Confirming disables buttons
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-upd-1',
              sender: 'assistant',
              text: 'Applying update...',
              timestamp: '12:00 PM',
              pendingAction: { ...pendingUpdate, status: 'confirming' },
            },
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });
      assert.strictEqual(getPressHandler('confirm-pending-task-btn').disabled, true);
      assert.strictEqual(getPressHandler('cancel-pending-task-btn').disabled, true);

      // Executed state shows 'Updated' badge and clears overlap banner
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-upd-1',
              sender: 'assistant',
              text: 'Updated.',
              timestamp: '12:01 PM',
              pendingAction: {
                ...pendingUpdate,
                status: 'executed',
                executedEntityClientId: 'existing-ev-1',
                updatedEventTitle: 'Architecture Deep Dive',
              },
            },
          })
        );
      });
      const execText = collectDomText(dom.rootNode);
      assert.ok(execText.includes('Updated'));
      assert.ok(findNodeByTestId(dom.rootNode, 'pending-task-outcome-executed'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'pending-calendar-conflicts'), null);

      // Cancelled & Expired states
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-upd-2',
              sender: 'assistant',
              text: 'Cancelled.',
              timestamp: '12:02 PM',
              pendingAction: { ...pendingUpdate, status: 'cancelled' },
            },
          })
        );
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'pending-task-outcome-cancelled'));

      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-upd-3',
              sender: 'assistant',
              text: 'Expired.',
              timestamp: '12:03 PM',
              pendingAction: { ...pendingUpdate, status: 'expired' },
            },
          })
        );
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'pending-task-outcome-expired'));
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('5-11. LifeOSContext update_calendar_event confirm, cancel, 403/409/410/404 errors, local pending/tombstone guards, and in-flight sync protection', async () => {
    // 7 & 8 (service classification checks)
    const writeDenied = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Calendar event updates by AI require Calendar Write access in Privacy Settings.',
        },
      }),
      { operation: 'confirm', actionType: 'update_calendar_event' }
    );
    assert.strictEqual(writeDenied.actionOutcome, 'permission_denied');
    assert.strictEqual(writeDenied.requiredPermission, 'allow_calendar_write');
    assert.strictEqual(writeDenied.canOpenPrivacySettings, true);
    assert.strictEqual(writeDenied.retryable, false);

    const conflictErr = classifyAiActionError(
      new ApiError({
        message: 'Conflict',
        status: 409,
        data: { error_code: 'action_conflict', detail: 'Event changed since proposal.' },
      }),
      { operation: 'confirm', actionType: 'update_calendar_event' }
    );
    assert.strictEqual(conflictErr.actionOutcome, 'unavailable');

    const expiredErr = classifyAiActionError(
      new ApiError({
        message: 'Gone',
        status: 410,
        data: { error_code: 'action_expired', detail: 'Expired.' },
      }),
      { operation: 'confirm', actionType: 'update_calendar_event' }
    );
    assert.strictEqual(expiredErr.actionOutcome, 'expired');

    const notFoundErr = classifyAiActionError(
      new ApiError({
        message: 'Not Found',
        status: 404,
        data: { detail: 'Action not found.' },
      }),
      { operation: 'confirm', actionType: 'update_calendar_event' }
    );
    assert.strictEqual(notFoundErr.actionOutcome, 'unavailable');

    const updAct = deriveCopilotActivity({
      isThinking: false,
      latestPendingAction: {
        ...parseBackendPendingAction(makePendingCalendarUpdatePayload()),
        status: 'confirming',
      },
    });
    assert.ok(/updating/i.test(updAct.label));

    await saveTokens('tok-cal-upd-ctx', 'ref-cal-upd-ctx');
    let confirmCalls = 0;
    let cancelCalls = 0;
    let eventWrites = 0;
    let mode = 'normal';
    let releaseConfirm = null;
    let resolveDeferredSync = null;
    const deferredLocalWriteResolvers = [];

    const existingEvent = {
      id: 401,
      user_id: 101,
      client_id: 'existing-ev-1',
      title: 'Architecture Review',
      date: '2026-11-18',
      start_time: '10:00 AM',
      end_time: '11:00 AM',
      duration_minutes: 60,
      category: 'work',
      location: 'Room A',
      description: 'Initial architecture sync',
      has_video_call: false,
      video_provider: null,
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: ['Alex Rivera'],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };
    const otherEvent = {
      id: 402,
      user_id: 101,
      client_id: 'other-ev-2',
      title: 'Team Lunch',
      date: '2026-11-18',
      start_time: '12:00 PM',
      end_time: '01:00 PM',
      duration_minutes: 60,
      category: 'personal',
      location: 'Cafe',
      description: null,
      has_video_call: false,
      video_provider: null,
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: [],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };
    const updatedRemoteEvent = {
      ...existingEvent,
      title: 'Architecture Deep Dive',
      date: '2026-11-19',
      start_time: '02:00 PM',
      end_time: '03:30 PM',
      duration_minutes: 90,
      category: 'deep-work',
      location: 'Zoom Room B',
      description: 'Updated system design review',
      has_video_call: true,
      is_deep_work: true,
      focus_mode_on: true,
      updated_at: '2026-11-15T12:10:00Z',
    };

    mockFetchHandler = async (url, options) => {
      const method = String(options.method || 'GET').toUpperCase();
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'm6@lifeos.dev',
          full_name: 'M6 Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        if (mode === 'defer_sync') {
          return new Promise((resolve) => {
            resolveDeferredSync = () =>
              resolve(jsonResponse({ events: [existingEvent, otherEvent], deleted_client_ids: [] }));
          });
        }
        return jsonResponse({ events: [existingEvent, otherEvent], deleted_client_ids: [] });
      }
      if (url.includes('/api/v1/calendar/events')) {
        if (method !== 'GET') {
          eventWrites += 1;
          const okPayload =
            method === 'DELETE'
              ? { deleted: true }
              : {
                  ...existingEvent,
                  title: 'Locally Edited In Progress',
                  updated_at: '2026-11-15T12:15:00Z',
                };
          if (mode === 'defer_local_writes') {
            return new Promise((resolve) => {
              deferredLocalWriteResolvers.push(() => resolve(jsonResponse(okPayload)));
            });
          }
          return jsonResponse(okPayload);
        }
        return jsonResponse([existingEvent, otherEvent]);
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
        let actionId = 'act-cal-upd-confirm';
        let clientId = 'existing-ev-1';
        let eventId = 401;
        if (body.message.includes('cancel')) actionId = 'act-cal-upd-cancel';
        else if (body.message.includes('perm-denied')) actionId = 'act-cal-upd-perm';
        else if (body.message.includes('conflict-409')) actionId = 'act-cal-upd-409';
        else if (body.message.includes('expired-410')) actionId = 'act-cal-upd-410';
        else if (body.message.includes('tombstone-case')) {
          actionId = 'act-cal-upd-tombstone';
          clientId = 'other-ev-2';
          eventId = 402;
        }
        return jsonResponse(
          makeAiChatSuccess(
            'I prepared an update proposal for your review.',
            makePendingCalendarUpdatePayload({
              action_id: actionId,
              proposed_calendar_event_update: {
                event_id: eventId,
                client_id: clientId,
              },
            })
          )
        );
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/confirm')) {
        confirmCalls += 1;
        if (mode === '403_calendar_write') {
          return jsonResponse(
            {
              error_code: 'privacy_policy_blocked',
              detail: 'Calendar event updates by AI require Calendar Write access in Privacy Settings.',
            },
            403
          );
        }
        if (mode === '409_conflict') {
          return jsonResponse(
            {
              error_code: 'action_conflict',
              detail: 'This Calendar event changed after the update proposal was created.',
            },
            409
          );
        }
        if (mode === '410_expired') {
          return jsonResponse(
            {
              error_code: 'action_expired',
              detail: 'This update proposal has expired.',
            },
            410
          );
        }
        if (mode === 'defer_confirm') {
          return new Promise((resolve) => {
            releaseConfirm = () =>
              resolve(
                jsonResponse({
                  action_id: 'act-cal-upd-confirm',
                  action_type: 'update_calendar_event',
                  status: 'executed',
                  confirmed_at: '2026-11-15T12:10:00Z',
                  executed_entity_client_id: updatedRemoteEvent.client_id,
                  calendar_event: updatedRemoteEvent,
                })
              );
          });
        }
        return jsonResponse({
          action_id: 'act-cal-upd-confirm',
          action_type: 'update_calendar_event',
          status: 'executed',
          confirmed_at: '2026-11-15T12:10:00Z',
          executed_entity_client_id: updatedRemoteEvent.client_id,
          calendar_event: updatedRemoteEvent,
        });
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/cancel')) {
        cancelCalls += 1;
        return jsonResponse({
          action_id: 'act-cal-upd-cancel',
          action_type: 'update_calendar_event',
          status: 'cancelled',
        });
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let ctx = null;
    function Probe() {
      ctx = useLifeOS();
      return null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
        await flushReact(8);
      });
      assert.strictEqual(ctx.isAuthenticated, true);
      assert.strictEqual(ctx.events.length, 2);

      // (5) & (11) Confirm with in-flight stale sync protection
      await React.act(async () => {
        await ctx.sendChatMessage('Reschedule Architecture Review');
      });
      const updMsg = ctx.chatMessages.find((m) => m.sender === 'assistant');
      assert.strictEqual(updMsg.pendingAction.actionType, 'update_calendar_event');
      assert.strictEqual(eventWrites, 0);

      mode = 'defer_sync';
      let syncPromise = null;
      await React.act(async () => {
        syncPromise = ctx.syncEventsNow();
      });

      mode = 'defer_confirm';
      let p1 = null;
      let p2 = null;
      await React.act(async () => {
        p1 = ctx.confirmPendingAction(updMsg.id, 'act-cal-upd-confirm');
        p2 = ctx.confirmPendingAction(updMsg.id, 'act-cal-upd-confirm');
      });
      assert.strictEqual(confirmCalls, 1);

      await React.act(async () => {
        releaseConfirm();
        await Promise.all([p1, p2]);
      });
      assert.strictEqual(confirmCalls, 1);
      assert.strictEqual(eventWrites, 0);
      assert.strictEqual(ctx.events.length, 2);
      const afterConfirmEv = ctx.events.find((e) => e.id === 'existing-ev-1');
      assert.strictEqual(afterConfirmEv.title, 'Architecture Deep Dive');
      assert.strictEqual(afterConfirmEv.date, '2026-11-19');
      assert.strictEqual(afterConfirmEv.startTime, '02:00 PM');
      assert.strictEqual(afterConfirmEv.syncStatus, 'synced');

      // Stale background sync resolves with old title/date -> MUST NOT overwrite newly confirmed update
      await React.act(async () => {
        resolveDeferredSync();
        await syncPromise;
      });
      const afterStaleSyncEv = ctx.events.find((e) => e.id === 'existing-ev-1');
      assert.strictEqual(afterStaleSyncEv.title, 'Architecture Deep Dive');
      assert.strictEqual(afterStaleSyncEv.date, '2026-11-19');
      assert.strictEqual(afterStaleSyncEv.syncStatus, 'synced');

      // (6) Cancel leaves events unchanged
      mode = 'normal';
      await React.act(async () => {
        await ctx.sendChatMessage('cancel update');
      });
      const cancelMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.cancelPendingAction(cancelMsg.id, 'act-cal-upd-cancel');
      });
      assert.strictEqual(cancelCalls, 1);
      assert.strictEqual(ctx.chatMessages.find((m) => m.id === cancelMsg.id).pendingAction.status, 'cancelled');

      // (7) 403 permission revoked
      mode = '403_calendar_write';
      await React.act(async () => {
        await ctx.sendChatMessage('perm-denied update');
      });
      const permMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(permMsg.id, 'act-cal-upd-perm');
      });
      const permState = ctx.chatMessages.find((m) => m.id === permMsg.id).pendingAction;
      assert.strictEqual(permState.status, 'error');
      assert.strictEqual(permState.retryable, false);
      assert.strictEqual(permState.requiredPermission, 'allow_calendar_write');

      // (8a) 409 stale conflict
      mode = '409_conflict';
      await React.act(async () => {
        await ctx.sendChatMessage('conflict-409 update');
      });
      const conflictMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(conflictMsg.id, 'act-cal-upd-409');
      });
      assert.strictEqual(
        ctx.chatMessages.find((m) => m.id === conflictMsg.id).pendingAction.status,
        'unavailable'
      );

      // (8b) 410 expired
      mode = '410_expired';
      await React.act(async () => {
        await ctx.sendChatMessage('expired-410 update');
      });
      const expiredMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(expiredMsg.id, 'act-cal-upd-410');
      });
      assert.strictEqual(
        ctx.chatMessages.find((m) => m.id === expiredMsg.id).pendingAction.status,
        'expired'
      );

      // (9) Local pending edit blocks confirmation BEFORE API call
      mode = 'defer_local_writes';
      await React.act(async () => {
        await ctx.sendChatMessage('pending edit guard check');
      });
      const pendingGuardMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      const confirmCountBeforeGuard = confirmCalls;
      await React.act(async () => {
        ctx.updateEvent('existing-ev-1', { title: 'Locally Edited In Progress' });
      });
      await React.act(async () => {
        await ctx.confirmPendingAction(pendingGuardMsg.id, 'act-cal-upd-confirm');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuard);
      const blockedPendingAction = ctx.chatMessages.find((m) => m.id === pendingGuardMsg.id).pendingAction;
      assert.strictEqual(blockedPendingAction.status, 'error');
      assert.strictEqual(blockedPendingAction.errorCode, 'sync_conflict');
      assert.strictEqual(blockedPendingAction.retryable, true);
      assert.strictEqual(
        ctx.events.find((e) => e.id === 'existing-ev-1').title,
        'Locally Edited In Progress'
      );

      // (10) Local tombstone blocks confirmation BEFORE API call
      await React.act(async () => {
        await ctx.sendChatMessage('tombstone-case update');
      });
      const tombstoneMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        ctx.deleteEvent('other-ev-2');
      });
      await React.act(async () => {
        await ctx.confirmPendingAction(tombstoneMsg.id, 'act-cal-upd-tombstone');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuard);
      const tombstoneAction = ctx.chatMessages.find((m) => m.id === tombstoneMsg.id).pendingAction;
      assert.strictEqual(tombstoneAction.status, 'error');
      assert.strictEqual(tombstoneAction.errorCode, 'sync_conflict');
      assert.strictEqual(tombstoneAction.retryable, true);
      assert.strictEqual(ctx.events.some((e) => e.id === 'other-ev-2'), false);
    } finally {
      mode = 'normal';
      if (releaseConfirm) releaseConfirm();
      if (resolveDeferredSync) resolveDeferredSync();
      while (deferredLocalWriteResolvers.length > 0) {
        const resolveWrite = deferredLocalWriteResolvers.pop();
        resolveWrite();
      }
      await React.act(async () => {
        await flushReact(6);
        root.unmount();
      });
      dom.restore();
    }
  });
});

function makePendingCalendarDeletePayload(overrides = {}) {
  const snapshot = {
    title: 'Architecture Review',
    date: '2026-11-18',
    start_time: '10:00 AM',
    end_time: '11:00 AM',
    duration_minutes: 60,
    category: 'work',
    location: 'Room A',
    description: 'Initial architecture sync',
    has_video_call: false,
    is_deep_work: false,
    focus_mode_on: false,
    ...(overrides.event || {}),
  };
  const baseDelete = {
    event_id: 401,
    client_id: 'existing-ev-1',
    event: snapshot,
    ...(overrides.proposed_calendar_event_delete || {}),
  };
  if (overrides.event && !overrides.proposed_calendar_event_delete?.event) {
    baseDelete.event = snapshot;
  }
  const base = {
    action_id: 'act-cal-del-001',
    action_type: 'delete_calendar_event',
    status: 'pending',
    expires_at: makeFutureIso(300000),
    created_at: '2026-11-15T12:00:00Z',
    proposed_task: null,
    proposed_completion: null,
    proposed_calendar_event: null,
    proposed_calendar_event_update: null,
    proposed_calendar_event_delete: baseDelete,
  };
  return {
    ...base,
    ...overrides,
    proposed_calendar_event_delete:
      overrides.proposed_calendar_event_delete === null
        ? null
        : { ...baseDelete, ...(overrides.proposed_calendar_event_delete || {}) },
  };
}

test('Stage 5.0-M7 Frontend AI Calendar Event Deletion Tests', async (suite) => {
  const originalFetch = global.fetch;
  let mockFetchHandler = async () => jsonResponse({});

  global.fetch = async (url, options = {}) => mockFetchHandler(String(url), options);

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

  await suite.test('1 & 2. parseBackendPendingAction, confirmAiAction, deriveCopilotActivity & reconcileConfirmedCalendarDeletion handle delete_calendar_event', async () => {
    const validPayload = makePendingCalendarDeletePayload();
    const parsed = parseBackendPendingAction(validPayload);
    assert.ok(parsed);
    assert.strictEqual(parsed.actionId, 'act-cal-del-001');
    assert.strictEqual(parsed.actionType, 'delete_calendar_event');
    assert.strictEqual(parsed.status, 'pending');
    assert.ok(parsed.proposedCalendarEventDelete);
    assert.strictEqual(parsed.proposedCalendarEventDelete.event_id, 401);
    assert.strictEqual(parsed.proposedCalendarEventDelete.client_id, 'existing-ev-1');
    assert.strictEqual(parsed.proposedCalendarEventDelete.event.title, 'Architecture Review');
    assert.strictEqual(parsed.proposedCalendarEventDelete.event.location, 'Room A');

    // Expired timestamp transitions to expired
    const expired = parseBackendPendingAction(
      makePendingCalendarDeletePayload({ expires_at: makePastIso(10000) })
    );
    assert.ok(expired);
    assert.strictEqual(expired.status, 'expired');

    // Malformed & mixed payloads rejected
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarDeletePayload({ proposed_calendar_event_delete: null })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarDeletePayload({
          proposed_calendar_event_delete: { event_id: 0 },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarDeletePayload({
          proposed_calendar_event_delete: { client_id: '   ' },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarDeletePayload({
          event: { title: '   ' },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarDeletePayload({
          proposed_calendar_event_update: { event_id: 401 },
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseBackendPendingAction(
        makePendingCalendarUpdatePayload({
          proposed_calendar_event_delete: { event_id: 401 },
        })
      ),
      undefined
    );

    // confirmAiAction validates delete_calendar_event response contract (calendar_event: null)
    const validConfirmResp = await confirmAiAction('act-cal-del-ok', {
      transport: {
        post: async () => ({
          action_id: 'act-cal-del-ok',
          action_type: 'delete_calendar_event',
          status: 'executed',
          confirmed_at: '2026-11-15T12:10:00Z',
          executed_entity_client_id: 'existing-ev-1',
          task: null,
          calendar_event: null,
        }),
      },
    });
    assert.strictEqual(validConfirmResp.status, 'executed');
    assert.strictEqual(validConfirmResp.executed_entity_client_id, 'existing-ev-1');
    assert.strictEqual(validConfirmResp.calendar_event, null);

    await assert.rejects(
      () =>
        confirmAiAction('act-cal-del-bad', {
          transport: {
            post: async () => ({
              action_id: 'act-cal-del-bad',
              action_type: 'delete_calendar_event',
              status: 'executed',
              confirmed_at: '2026-11-15T12:10:00Z',
              executed_entity_client_id: '   ',
              calendar_event: null,
            }),
          },
        }),
      /invalid confirmation response/i
    );

    // Streaming activity labels
    assert.ok(
      /deleting/i.test(
        deriveCopilotActivity({
          isThinking: false,
          latestPendingAction: { ...parsed, status: 'confirming' },
        }).label
      )
    );
    assert.ok(
      /cancelling calendar deletion/i.test(
        deriveCopilotActivity({
          isThinking: false,
          latestPendingAction: { ...parsed, status: 'cancelling' },
        }).label
      )
    );
    assert.strictEqual(
      deriveCopilotActivity({
        isThinking: false,
        latestPendingAction: { ...parsed, status: 'executed' },
      }).label,
      'Calendar event deleted'
    );

    // Sync engine unit check: confirmed deletion removes pending local edit & prunes tombstone
    const syncRes = reconcileConfirmedCalendarDeletion({
      targetClientId: 'ev-1',
      targetBackendId: 401,
      currentEvents: [
        {
          id: 'ev-1',
          backendId: 401,
          title: 'Locally Modified Title',
          date: '2026-11-18',
          startTime: '10:00 AM',
          endTime: '11:00 AM',
          category: 'work',
          syncStatus: 'pending',
          updatedAt: '2026-11-15T12:05:00Z',
        },
        {
          id: 'ev-2',
          backendId: 402,
          title: 'Keep Me',
          date: '2026-11-18',
          startTime: '12:00 PM',
          endTime: '01:00 PM',
          category: 'personal',
          syncStatus: 'synced',
        },
      ],
      tombstones: [{ clientId: 'ev-1', deletedAt: '2026-11-15T12:00:00Z' }],
      snapshotAtDispatch: {
        id: 'ev-1',
        backendId: 401,
        title: 'Original Title',
        date: '2026-11-18',
        startTime: '10:00 AM',
        endTime: '11:00 AM',
        category: 'work',
        syncStatus: 'synced',
        updatedAt: '2026-11-15T11:00:00Z',
      },
    });
    assert.strictEqual(syncRes.events.length, 1);
    assert.strictEqual(syncRes.events[0].id, 'ev-2');
    assert.strictEqual(syncRes.tombstones.length, 0);
    assert.strictEqual(syncRes.discardedConcurrentLocalEdit, true);
    assert.strictEqual(syncRes.eventSyncStatus, 'synced');
  });

  await suite.test('3 & 4. PendingTaskActionCard renders deletion proposal preview, permanent warning, Deleting..., Deleted, cancelled & expired', async () => {
    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    const {
      CopilotMessageItem,
      getPressHandler,
      clearPressHandlers,
    } = loadCopilotMessageHarness();
    const pendingDelete = parseBackendPendingAction(makePendingCalendarDeletePayload());

    const confirmed = [];
    const cancelled = [];

    try {
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-del-1',
              sender: 'assistant',
              text: 'Review this Calendar deletion.',
              timestamp: '12:00 PM',
              pendingAction: pendingDelete,
            },
            onConfirmPendingAction: (msgId, actionId) => confirmed.push({ msgId, actionId }),
            onCancelPendingAction: (msgId, actionId) => cancelled.push({ msgId, actionId }),
          })
        );
      });

      const pendingText = collectDomText(dom.rootNode);
      assert.ok(pendingText.includes('PROPOSED CALENDAR DELETION'));
      assert.ok(pendingText.includes('Architecture Review'));
      assert.ok(pendingText.includes('2026-11-18'));
      assert.ok(pendingText.includes('10:00 AM - 11:00 AM'));
      assert.ok(pendingText.includes('Room A'));
      assert.ok(pendingText.includes('Initial architecture sync'));
      assert.ok(pendingText.includes('Confirm Delete'));

      const warnNode = findNodeByTestId(dom.rootNode, 'pending-calendar-delete-warning');
      assert.ok(warnNode);
      assert.ok(/permanently delete/i.test(collectDomText(warnNode)));

      const confirmBtn = getPressHandler('confirm-pending-task-btn');
      const cancelBtn = getPressHandler('cancel-pending-task-btn');
      assert.ok(confirmBtn && !confirmBtn.disabled);
      assert.ok(cancelBtn && !cancelBtn.disabled);
      confirmBtn.onPress();
      cancelBtn.onPress();
      assert.deepStrictEqual(confirmed, [{ msgId: 'msg-cal-del-1', actionId: 'act-cal-del-001' }]);
      assert.deepStrictEqual(cancelled, [{ msgId: 'msg-cal-del-1', actionId: 'act-cal-del-001' }]);

      // Confirming disables buttons and shows Deleting...
      clearPressHandlers();
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-del-1',
              sender: 'assistant',
              text: 'Deleting...',
              timestamp: '12:00 PM',
              pendingAction: { ...pendingDelete, status: 'confirming' },
            },
            onConfirmPendingAction: () => {},
            onCancelPendingAction: () => {},
          })
        );
      });
      assert.strictEqual(getPressHandler('confirm-pending-task-btn').disabled, true);
      assert.strictEqual(getPressHandler('cancel-pending-task-btn').disabled, true);
      assert.ok(collectDomText(dom.rootNode).includes('Deleting...'));

      // Executed state shows 'Deleted' badge
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-del-1',
              sender: 'assistant',
              text: 'Deleted.',
              timestamp: '12:01 PM',
              pendingAction: {
                ...pendingDelete,
                status: 'executed',
                executedEntityClientId: 'existing-ev-1',
                deletedEventTitle: 'Architecture Review',
              },
            },
          })
        );
      });
      const execText = collectDomText(dom.rootNode);
      assert.ok(execText.includes('Deleted'));
      assert.ok(findNodeByTestId(dom.rootNode, 'pending-task-outcome-executed'));
      assert.strictEqual(findNodeByTestId(dom.rootNode, 'pending-calendar-delete-warning'), null);

      // Cancelled & Expired states
      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-del-2',
              sender: 'assistant',
              text: 'Cancelled.',
              timestamp: '12:02 PM',
              pendingAction: { ...pendingDelete, status: 'cancelled' },
            },
          })
        );
      });
      const cancelledNode = findNodeByTestId(dom.rootNode, 'pending-task-outcome-cancelled');
      assert.ok(cancelledNode);
      assert.ok(collectDomText(cancelledNode).includes('Calendar event was not deleted'));

      await React.act(async () => {
        root.render(
          React.createElement(CopilotMessageItem, {
            message: {
              id: 'msg-cal-del-3',
              sender: 'assistant',
              text: 'Expired.',
              timestamp: '12:03 PM',
              pendingAction: { ...pendingDelete, status: 'expired' },
            },
          })
        );
      });
      assert.ok(findNodeByTestId(dom.rootNode, 'pending-task-outcome-expired'));
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('5-12. LifeOSContext delete_calendar_event confirm, cancel, 403/404/409/410 errors, sync guards, concurrent edit loss, and stale/subsequent sync protection', async () => {
    // Error classification checks
    const writeDenied = classifyAiActionError(
      new ApiError({
        message: 'Forbidden',
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Calendar event deletion by AI requires AI Calendar Proposals permission in Privacy Settings.',
        },
      }),
      { operation: 'confirm', actionType: 'delete_calendar_event' }
    );
    assert.strictEqual(writeDenied.actionOutcome, 'permission_denied');
    assert.strictEqual(writeDenied.requiredPermission, 'allow_calendar_write');
    assert.strictEqual(writeDenied.canOpenPrivacySettings, true);
    assert.strictEqual(writeDenied.retryable, false);

    const conflictErr = classifyAiActionError(
      new ApiError({
        message: 'Conflict',
        status: 409,
        data: { error_code: 'action_conflict', detail: 'Event changed since deletion proposal.' },
      }),
      { operation: 'confirm', actionType: 'delete_calendar_event' }
    );
    assert.strictEqual(conflictErr.actionOutcome, 'unavailable');

    const expiredErr = classifyAiActionError(
      new ApiError({
        message: 'Gone',
        status: 410,
        data: { error_code: 'action_expired', detail: 'Expired.' },
      }),
      { operation: 'confirm', actionType: 'delete_calendar_event' }
    );
    assert.strictEqual(expiredErr.actionOutcome, 'expired');

    const notFoundErr = classifyAiActionError(
      new ApiError({
        message: 'Not Found',
        status: 404,
        data: { detail: 'Action not found.' },
      }),
      { operation: 'confirm', actionType: 'delete_calendar_event' }
    );
    assert.strictEqual(notFoundErr.actionOutcome, 'unavailable');

    await saveTokens('tok-cal-del-ctx', 'ref-cal-del-ctx');
    let confirmCalls = 0;
    let cancelCalls = 0;
    let eventWrites = 0;
    let mode = 'normal';
    let releaseConfirm = null;
    let resolveDeferredSync = null;
    const deferredLocalWriteResolvers = [];

    const existingEvent = {
      id: 401,
      user_id: 101,
      client_id: 'existing-ev-1',
      title: 'Architecture Review',
      date: '2026-11-18',
      start_time: '10:00 AM',
      end_time: '11:00 AM',
      duration_minutes: 60,
      category: 'work',
      location: 'Room A',
      description: 'Initial architecture sync',
      has_video_call: false,
      video_provider: null,
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: ['Alex Rivera'],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };
    const otherEvent = {
      id: 402,
      user_id: 101,
      client_id: 'other-ev-2',
      title: 'Team Lunch',
      date: '2026-11-18',
      start_time: '12:00 PM',
      end_time: '01:00 PM',
      duration_minutes: 60,
      category: 'personal',
      location: 'Cafe',
      description: null,
      has_video_call: false,
      video_provider: null,
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: [],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };
    const thirdEvent = {
      id: 403,
      user_id: 101,
      client_id: 'third-ev-3',
      title: 'Design Critique',
      date: '2026-11-19',
      start_time: '03:00 PM',
      end_time: '04:00 PM',
      duration_minutes: 60,
      category: 'product',
      location: 'Studio',
      description: 'Weekly review',
      has_video_call: false,
      video_provider: null,
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: [],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };

    let serverEvents = [existingEvent, otherEvent, thirdEvent];

    mockFetchHandler = async (url, options) => {
      const method = String(options.method || 'GET').toUpperCase();
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'm7@lifeos.dev',
          full_name: 'M7 Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        if (mode === 'defer_sync') {
          const snapshotBeforeDelete = [...serverEvents];
          return new Promise((resolve) => {
            resolveDeferredSync = () =>
              resolve(jsonResponse({ events: snapshotBeforeDelete, deleted_client_ids: [] }));
          });
        }
        return jsonResponse({ events: serverEvents, deleted_client_ids: [] });
      }
      if (url.includes('/api/v1/calendar/events')) {
        if (method !== 'GET') {
          eventWrites += 1;
          const okPayload =
            method === 'DELETE'
              ? { deleted: true }
              : {
                  ...otherEvent,
                  title: 'Locally Edited In Progress',
                  updated_at: '2026-11-15T12:15:00Z',
                };
          if (mode === 'defer_local_writes') {
            return new Promise((resolve) => {
              deferredLocalWriteResolvers.push(() => resolve(jsonResponse(okPayload)));
            });
          }
          return jsonResponse(okPayload);
        }
        return jsonResponse(serverEvents);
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
        let actionId = 'act-cal-del-confirm';
        let targetEv = existingEvent;
        if (body.message.includes('cancel')) {
          actionId = 'act-cal-del-cancel';
          targetEv = otherEvent;
        } else if (body.message.includes('perm-denied')) {
          actionId = 'act-cal-del-perm';
          targetEv = otherEvent;
        } else if (body.message.includes('notfound-404')) {
          actionId = 'act-cal-del-404';
          targetEv = otherEvent;
        } else if (body.message.includes('conflict-409')) {
          actionId = 'act-cal-del-409';
          targetEv = otherEvent;
        } else if (body.message.includes('expired-410')) {
          actionId = 'act-cal-del-410';
          targetEv = otherEvent;
        } else if (body.message.includes('race-third')) {
          actionId = 'act-cal-del-race-third';
          targetEv = thirdEvent;
        } else if (body.message.includes('pending-guard')) {
          actionId = 'act-cal-del-pending';
          targetEv = otherEvent;
        } else if (body.message.includes('tombstone-case')) {
          actionId = 'act-cal-del-tombstone';
          targetEv = otherEvent;
        }
        return jsonResponse(
          makeAiChatSuccess(
            'I prepared a deletion proposal for your review.',
            makePendingCalendarDeletePayload({
              action_id: actionId,
              proposed_calendar_event_delete: {
                event_id: targetEv.id,
                client_id: targetEv.client_id,
                event: {
                  title: targetEv.title,
                  date: targetEv.date,
                  start_time: targetEv.start_time,
                  end_time: targetEv.end_time,
                  duration_minutes: targetEv.duration_minutes,
                  category: targetEv.category,
                  location: targetEv.location,
                  description: targetEv.description,
                  has_video_call: targetEv.has_video_call,
                  is_deep_work: targetEv.is_deep_work,
                  focus_mode_on: targetEv.focus_mode_on,
                },
              },
            })
          )
        );
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/confirm')) {
        confirmCalls += 1;
        const actionId = url.split('/api/v1/ai/actions/')[1].replace('/confirm', '');
        if (mode === '403_calendar_write') {
          return jsonResponse(
            {
              error_code: 'privacy_policy_blocked',
              detail: 'Calendar event deletion by AI require AI Calendar Proposals permission in Privacy Settings.',
            },
            403
          );
        }
        if (mode === '404_not_found') {
          return jsonResponse({ error_code: 'action_not_found', detail: 'Not found' }, 404);
        }
        if (mode === '409_conflict') {
          return jsonResponse(
            {
              error_code: 'action_conflict',
              detail: 'This Calendar event changed after the deletion proposal was created.',
            },
            409
          );
        }
        if (mode === '410_expired') {
          return jsonResponse({ error_code: 'action_expired', detail: 'Expired' }, 410);
        }
        const targetClientId =
          actionId === 'act-cal-del-race-third' ? thirdEvent.client_id : existingEvent.client_id;
        const successBody = {
          action_id: actionId,
          action_type: 'delete_calendar_event',
          status: 'executed',
          confirmed_at: '2026-11-15T12:10:00Z',
          executed_entity_client_id: targetClientId,
          task: null,
          calendar_event: null,
        };
        if (mode === 'defer_confirm') {
          return new Promise((resolve) => {
            releaseConfirm = () => {
              serverEvents = serverEvents.filter((ev) => ev.client_id !== targetClientId);
              resolve(jsonResponse(successBody));
            };
          });
        }
        serverEvents = serverEvents.filter((ev) => ev.client_id !== targetClientId);
        return jsonResponse(successBody);
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/cancel')) {
        cancelCalls += 1;
        return jsonResponse({
          action_id: 'act-cal-del-cancel',
          action_type: 'delete_calendar_event',
          status: 'cancelled',
        });
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    const root = ReactDOMClient.createRoot(dom.rootNode);
    let ctx = null;
    function Probe() {
      ctx = useLifeOS();
      return null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
        await flushReact(8);
      });
      assert.strictEqual(ctx.isAuthenticated, true);
      assert.strictEqual(ctx.events.length, 3);

      // (5) & (8) Confirm with in-flight stale full sync protection
      await React.act(async () => {
        await ctx.sendChatMessage('Delete Architecture Review');
      });
      const delMsg = ctx.chatMessages.find((m) => m.sender === 'assistant');
      assert.strictEqual(delMsg.pendingAction.actionType, 'delete_calendar_event');
      assert.strictEqual(eventWrites, 0);

      mode = 'defer_sync';
      let syncPromise = null;
      await React.act(async () => {
        syncPromise = ctx.syncEventsNow();
      });

      mode = 'defer_confirm';
      let p1 = null;
      let p2 = null;
      await React.act(async () => {
        p1 = ctx.confirmPendingAction(delMsg.id, 'act-cal-del-confirm');
        p2 = ctx.confirmPendingAction(delMsg.id, 'act-cal-del-confirm');
      });
      assert.strictEqual(confirmCalls, 1);

      await React.act(async () => {
        releaseConfirm();
        await Promise.all([p1, p2]);
      });
      assert.strictEqual(confirmCalls, 1);
      assert.strictEqual(eventWrites, 0);
      assert.strictEqual(ctx.events.some((e) => e.id === 'existing-ev-1'), false);
      assert.strictEqual(ctx.events.length, 2);
      const execAction = ctx.chatMessages.find((m) => m.id === delMsg.id).pendingAction;
      assert.strictEqual(execAction.status, 'executed');
      assert.strictEqual(execAction.executedEntityClientId, 'existing-ev-1');
      assert.strictEqual(execAction.deletedEventTitle, 'Architecture Review');
      assert.strictEqual(ctx.eventTombstones.length, 0);

      // Stale background sync resolves with old [existingEvent, otherEvent, thirdEvent] -> MUST NOT resurrect!
      await React.act(async () => {
        resolveDeferredSync();
        await syncPromise;
      });
      assert.strictEqual(ctx.events.some((e) => e.id === 'existing-ev-1'), false);
      assert.strictEqual(ctx.events.length, 2);
      assert.strictEqual(ctx.eventTombstones.length, 0);

      // (9) Subsequent full sync does not recreate or re-upload the deleted event
      mode = 'normal';
      await React.act(async () => {
        await ctx.syncEventsNow();
      });
      assert.strictEqual(eventWrites, 0);
      assert.strictEqual(ctx.events.some((e) => e.id === 'existing-ev-1'), false);
      assert.strictEqual(ctx.events.length, 2);

      // (6) Cancel preserves remaining events
      await React.act(async () => {
        await ctx.sendChatMessage('cancel delete');
      });
      const cancelMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.cancelPendingAction(cancelMsg.id, 'act-cal-del-cancel');
      });
      assert.strictEqual(cancelCalls, 1);
      assert.strictEqual(ctx.chatMessages.find((m) => m.id === cancelMsg.id).pendingAction.status, 'cancelled');
      assert.strictEqual(ctx.events.some((e) => e.id === 'other-ev-2'), true);

      // (10) 403 / 404 / 409 / 410 preserve local event
      mode = '403_calendar_write';
      await React.act(async () => {
        await ctx.sendChatMessage('perm-denied delete');
      });
      const permMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(permMsg.id, 'act-cal-del-perm');
      });
      const permState = ctx.chatMessages.find((m) => m.id === permMsg.id).pendingAction;
      assert.strictEqual(permState.status, 'error');
      assert.strictEqual(permState.retryable, false);
      assert.strictEqual(permState.canOpenPrivacySettings, true);
      assert.strictEqual(ctx.events.some((e) => e.id === 'other-ev-2'), true);

      mode = '404_not_found';
      await React.act(async () => {
        await ctx.sendChatMessage('notfound-404 delete');
      });
      const notFoundMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(notFoundMsg.id, 'act-cal-del-404');
      });
      assert.strictEqual(
        ctx.chatMessages.find((m) => m.id === notFoundMsg.id).pendingAction.status,
        'unavailable'
      );
      assert.strictEqual(ctx.events.some((e) => e.id === 'other-ev-2'), true);

      mode = '409_conflict';
      await React.act(async () => {
        await ctx.sendChatMessage('conflict-409 delete');
      });
      const conflictMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(conflictMsg.id, 'act-cal-del-409');
      });
      assert.strictEqual(
        ctx.chatMessages.find((m) => m.id === conflictMsg.id).pendingAction.status,
        'unavailable'
      );
      assert.strictEqual(ctx.events.some((e) => e.id === 'other-ev-2'), true);

      mode = '410_expired';
      await React.act(async () => {
        await ctx.sendChatMessage('expired-410 delete');
      });
      const expiredMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(expiredMsg.id, 'act-cal-del-410');
      });
      assert.strictEqual(
        ctx.chatMessages.find((m) => m.id === expiredMsg.id).pendingAction.status,
        'expired'
      );
      assert.strictEqual(ctx.events.some((e) => e.id === 'other-ev-2'), true);

      // (7) Concurrent local edit during in-flight /confirm: blocked cleanly (NO mutation, NO pending, NO PUT)
      mode = 'defer_confirm';
      await React.act(async () => {
        await ctx.sendChatMessage('race-third delete');
      });
      const raceMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      const writesBeforeRace = eventWrites;
      let raceConfirmPromise = null;
      await React.act(async () => {
        raceConfirmPromise = ctx.confirmPendingAction(raceMsg.id, 'act-cal-del-race-third');
      });
      // Attempt concurrent local mutation while /confirm is still in flight -> must be blocked!
      await React.act(async () => {
        ctx.updateEvent('third-ev-3', { title: 'Race Edit Mid Delete' });
      });
      const lockedThird = ctx.events.find((e) => e.id === 'third-ev-3');
      assert.ok(lockedThird);
      assert.strictEqual(lockedThird.title, 'Design Critique');
      assert.notStrictEqual(lockedThird.syncStatus, 'pending');
      assert.strictEqual(eventWrites, writesBeforeRace);

      await React.act(async () => {
        releaseConfirm();
        await raceConfirmPromise;
      });
      assert.strictEqual(eventWrites, writesBeforeRace);
      assert.strictEqual(ctx.events.some((e) => e.id === 'third-ev-3'), false);
      const raceAction = ctx.chatMessages.find((m) => m.id === raceMsg.id).pendingAction;
      assert.strictEqual(raceAction.status, 'executed');
      assert.strictEqual(ctx.eventTombstones.length, 0);

      // (5 pre-guard) Local pending edit BEFORE confirmation blocks API call
      mode = 'defer_local_writes';
      await React.act(async () => {
        await ctx.sendChatMessage('pending-guard delete');
      });
      const pendingGuardMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      const confirmCountBeforeGuard = confirmCalls;
      await React.act(async () => {
        ctx.updateEvent('other-ev-2', { title: 'Pending Local Edit' });
      });
      await React.act(async () => {
        await ctx.confirmPendingAction(pendingGuardMsg.id, 'act-cal-del-pending');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuard);
      const blockedPendingAction = ctx.chatMessages.find((m) => m.id === pendingGuardMsg.id).pendingAction;
      assert.strictEqual(blockedPendingAction.status, 'error');
      assert.strictEqual(blockedPendingAction.errorCode, 'sync_conflict');
      assert.strictEqual(blockedPendingAction.retryable, true);

      // (6 pre-guard) Local deletion tombstone BEFORE confirmation blocks API call
      await React.act(async () => {
        await ctx.sendChatMessage('tombstone-case delete');
      });
      const tombstoneMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        ctx.deleteEvent('other-ev-2');
      });
      await React.act(async () => {
        await ctx.confirmPendingAction(tombstoneMsg.id, 'act-cal-del-tombstone');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuard);
      const tombstoneAction = ctx.chatMessages.find((m) => m.id === tombstoneMsg.id).pendingAction;
      assert.strictEqual(tombstoneAction.status, 'error');
      assert.strictEqual(tombstoneAction.errorCode, 'sync_conflict');
      assert.strictEqual(tombstoneAction.retryable, true);
      assert.strictEqual(ctx.events.some((e) => e.id === 'other-ev-2'), false);
    } finally {
      mode = 'normal';
      if (releaseConfirm) releaseConfirm();
      if (resolveDeferredSync) resolveDeferredSync();
      while (deferredLocalWriteResolvers.length > 0) {
        const resolveWrite = deferredLocalWriteResolvers.pop();
        resolveWrite();
      }
      await React.act(async () => {
        await flushReact(6);
        root.unmount();
      });
      dom.restore();
    }
  });

  await suite.test('3. Stage 5.0-M7 audit remediation: barrier coordination, mutation locks, persistence protection & local absence guards', async () => {
    mockAsyncStorage.clearStorage();
    await saveTokens('tok-cal-del-rem', 'ref-cal-del-rem');

    let confirmCalls = 0;
    let syncBatchCalls = 0;
    let lastSyncBatchPendingIds = [];
    let eventWrites = 0;
    let confirmMode = 'defer';
    let deferSingleWrite = false;
    const singleWriteResolvers = [];
    let releaseConfirm = null;

    const evPrimary = {
      id: 601,
      user_id: 202,
      client_id: 'rem-ev-1',
      title: 'Quarterly Planning',
      date: '2026-11-22',
      start_time: '09:00 AM',
      end_time: '10:00 AM',
      duration_minutes: 60,
      category: 'work',
      location: 'Room 101',
      description: 'Planning review',
      has_video_call: false,
      video_provider: null,
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: [],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };
    const evSecondary = {
      id: 602,
      user_id: 202,
      client_id: 'rem-ev-2',
      title: 'Sprint Retro',
      date: '2026-11-22',
      start_time: '01:00 PM',
      end_time: '02:00 PM',
      duration_minutes: 60,
      category: 'product',
      location: 'Room 202',
      description: 'Team retro',
      has_video_call: false,
      video_provider: null,
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: [],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };
    const evRecoverable = {
      id: 603,
      user_id: 202,
      client_id: 'rem-ev-3',
      title: 'Architecture Q&A',
      date: '2026-11-23',
      start_time: '11:00 AM',
      end_time: '12:00 PM',
      duration_minutes: 60,
      category: 'work',
      location: 'Online',
      description: null,
      has_video_call: true,
      video_provider: 'Zoom',
      is_deep_work: false,
      focus_mode_on: false,
      is_tennis_habit: false,
      attendees: [],
      attendee_avatars: [],
      extra_attendees_count: 0,
      created_at: '2026-11-15T08:00:00Z',
      updated_at: '2026-11-15T08:00:00Z',
    };

    let serverEvents = [evPrimary, evSecondary, evRecoverable];

    mockFetchHandler = async (url, options) => {
      const method = String(options.method || 'GET').toUpperCase();
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 202,
          email: 'm7rem@lifeos.dev',
          full_name: 'M7 Remediation Tester',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS_SYNC)) {
        return jsonResponse({ tasks: [], deleted_client_ids: [] });
      }
      if (url.endsWith(API_ENDPOINTS.CALENDAR_EVENTS_SYNC)) {
        syncBatchCalls += 1;
        const body = JSON.parse(options.body || '{}');
        lastSyncBatchPendingIds = Array.isArray(body.events)
          ? body.events.map((item) => item.client_id)
          : [];
        return jsonResponse({ events: serverEvents, deleted_client_ids: [] });
      }
      if (url.includes('/api/v1/calendar/events')) {
        if (method !== 'GET') {
          eventWrites += 1;
          const body = JSON.parse(options.body || '{}');
          const okPayload =
            method === 'DELETE'
              ? { deleted: true }
              : {
                  ...evRecoverable,
                  title: body.title || evRecoverable.title,
                  updated_at: '2026-11-15T13:00:00Z',
                };
          if (deferSingleWrite) {
            return new Promise((resolve) => {
              singleWriteResolvers.push(() => resolve(jsonResponse(okPayload)));
            });
          }
          return jsonResponse(okPayload);
        }
        return jsonResponse(serverEvents);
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
        let actionId = 'act-rem-primary';
        let targetEv = evPrimary;
        let overrideClientId = targetEv.client_id;
        if (body.message.includes('recoverable')) {
          actionId = 'act-rem-recoverable';
          targetEv = evRecoverable;
          overrideClientId = targetEv.client_id;
        } else if (body.message.includes('missing-absent')) {
          actionId = 'act-rem-missing';
          targetEv = {
            ...evSecondary,
            id: 699,
            client_id: 'never-existed-local',
            title: 'Phantom Event',
          };
          overrideClientId = 'never-existed-local';
        } else if (body.message.includes('mismatched-cid')) {
          actionId = 'act-rem-mismatched';
          targetEv = evSecondary;
          overrideClientId = 'stale-alias-cid-for-602';
        } else if (body.message.includes('tombstone-absent-cid')) {
          actionId = 'act-rem-tomb-absent';
          targetEv = evSecondary;
          overrideClientId = evSecondary.client_id;
        }
        return jsonResponse(
          makeAiChatSuccess(
            'Prepared deletion proposal.',
            makePendingCalendarDeletePayload({
              action_id: actionId,
              proposed_calendar_event_delete: {
                event_id: targetEv.id,
                client_id: overrideClientId,
                event: {
                  title: targetEv.title,
                  date: targetEv.date,
                  start_time: targetEv.start_time,
                  end_time: targetEv.end_time,
                  duration_minutes: targetEv.duration_minutes,
                  category: targetEv.category,
                  location: targetEv.location,
                  description: targetEv.description,
                  has_video_call: targetEv.has_video_call,
                  is_deep_work: targetEv.is_deep_work,
                  focus_mode_on: targetEv.focus_mode_on,
                },
              },
            })
          )
        );
      }
      if (url.includes('/api/v1/ai/actions/') && url.endsWith('/confirm')) {
        confirmCalls += 1;
        const actionId = url.split('/api/v1/ai/actions/')[1].replace('/confirm', '');
        if (confirmMode === 'fail_500') {
          return jsonResponse({ detail: 'Simulated transient failure' }, 500);
        }
        const targetCid =
          actionId === 'act-rem-recoverable' ? evRecoverable.client_id : evPrimary.client_id;
        const body = {
          action_id: actionId,
          action_type: 'delete_calendar_event',
          status: 'executed',
          confirmed_at: '2026-11-15T12:20:00Z',
          executed_entity_client_id: targetCid,
          task: null,
          calendar_event: null,
        };
        if (confirmMode === 'defer') {
          return new Promise((resolve) => {
            releaseConfirm = () => {
              serverEvents = serverEvents.filter((ev) => ev.client_id !== targetCid);
              resolve(jsonResponse(body));
            };
          });
        }
        serverEvents = serverEvents.filter((ev) => ev.client_id !== targetCid);
        return jsonResponse(body);
      }
      return jsonResponse({});
    };

    const dom = installDomStub();
    let root = ReactDOMClient.createRoot(dom.rootNode);
    let ctx = null;
    function Probe() {
      ctx = useLifeOS();
      return null;
    }

    try {
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
        await flushReact(8);
      });
      assert.strictEqual(ctx.events.length, 3);

      // (A) Start AI deletion confirm in flight -> verify updateEvent, deleteEvent, and syncEventsNow coordination!
      await React.act(async () => {
        await ctx.sendChatMessage('delete primary');
      });
      const primaryMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();

      confirmMode = 'defer';
      let confirmPromise = null;
      await React.act(async () => {
        confirmPromise = ctx.confirmPendingAction(primaryMsg.id, 'act-rem-primary');
      });
      assert.strictEqual(confirmCalls, 1);

      const syncCallsBeforeBarrier = syncBatchCalls;
      let syncDuringDeletePromise = null;
      await React.act(async () => {
        // Attempted local edit and delete during in-flight AI confirmation must be blocked cleanly
        ctx.updateEvent('rem-ev-1', { title: 'Blocked Mid-Delete Edit' });
        ctx.deleteEvent('rem-ev-1');
        // syncEventsNow() during in-flight AI delete must wait on the deletion barrier before syncing!
        syncDuringDeletePromise = ctx.syncEventsNow();
      });

      const untouchedLocked = ctx.events.find((e) => e.id === 'rem-ev-1');
      assert.ok(untouchedLocked);
      assert.strictEqual(untouchedLocked.title, 'Quarterly Planning');
      assert.notStrictEqual(untouchedLocked.syncStatus, 'pending');
      assert.strictEqual(ctx.eventTombstones.length, 0);
      assert.strictEqual(eventWrites, 0);
      assert.strictEqual(syncBatchCalls, syncCallsBeforeBarrier);

      // Verify persisted AsyncStorage snapshot has NEVER marked rem-ev-1 pending while locked
      await React.act(async () => {
        await new Promise((r) => setTimeout(r, 350));
      });
      const inFlightStorageEntries = Array.from(mockAsyncStorage.getStorage().entries()).filter(
        ([k]) => k.startsWith('lifeos_state') || k.includes('202')
      );
      inFlightStorageEntries.forEach(([, rawVal]) => {
        const parsed = JSON.parse(rawVal);
        if (Array.isArray(parsed.events)) {
          const savedEv = parsed.events.find((e) => e.id === 'rem-ev-1');
          if (savedEv) {
            assert.notStrictEqual(savedEv.syncStatus, 'pending');
          }
        }
      });

      // Release confirmation -> confirm finishes, immediately persists post-deletion state, and barrier lets sync run
      await React.act(async () => {
        releaseConfirm();
        await Promise.all([confirmPromise, syncDuringDeletePromise]);
      });

      assert.strictEqual(syncBatchCalls, syncCallsBeforeBarrier + 1);
      assert.strictEqual(lastSyncBatchPendingIds.includes('rem-ev-1'), false);
      assert.strictEqual(ctx.events.some((e) => e.id === 'rem-ev-1'), false);
      assert.strictEqual(ctx.eventTombstones.length, 0);

      // (B) Immediate unmount + fresh remount (app restart simulation) -> deleted event is absent in AsyncStorage & not re-uploaded!
      await React.act(async () => {
        await flushReact(4);
        root.unmount();
      });
      const storageAfterDelete = Array.from(mockAsyncStorage.getStorage().entries()).filter(
        ([k]) => k.startsWith('lifeos_state') || k.includes('202')
      );
      storageAfterDelete.forEach(([, rawVal]) => {
        const parsed = JSON.parse(rawVal);
        if (Array.isArray(parsed.events)) {
          assert.strictEqual(
            parsed.events.some((e) => e.id === 'rem-ev-1'),
            false
          );
        }
      });

      root = ReactDOMClient.createRoot(dom.rootNode);
      await React.act(async () => {
        root.render(React.createElement(LifeOSProvider, null, React.createElement(Probe)));
        await flushReact(8);
      });
      assert.strictEqual(ctx.events.some((e) => e.id === 'rem-ev-1'), false);
      assert.strictEqual(lastSyncBatchPendingIds.includes('rem-ev-1'), false);

      // (C) Failed confirmation (500) releases in-flight lock so subsequent local edit + sync work normally
      await React.act(async () => {
        await ctx.sendChatMessage('delete recoverable');
      });
      const recMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      confirmMode = 'fail_500';
      await React.act(async () => {
        await ctx.confirmPendingAction(recMsg.id, 'act-rem-recoverable');
      });
      const failedAction = ctx.chatMessages.find((m) => m.id === recMsg.id).pendingAction;
      assert.strictEqual(failedAction.status, 'error');
      assert.strictEqual(ctx.events.some((e) => e.id === 'rem-ev-3'), true);

      const writesBeforeRecovery = eventWrites;
      await React.act(async () => {
        ctx.updateEvent('rem-ev-3', { title: 'Edited After Failed Confirm' });
        await flushReact(4);
      });
      assert.strictEqual(
        ctx.events.find((e) => e.id === 'rem-ev-3').title,
        'Edited After Failed Confirm'
      );
      assert.ok(eventWrites > writesBeforeRecovery);
      await React.act(async () => {
        await ctx.syncEventsNow();
      });
      assert.ok(ctx.events.some((e) => e.id === 'rem-ev-3'));

      // (D) Absent target without matching local event is blocked before calling backend
      const confirmCountBeforeGuards = confirmCalls;
      await React.act(async () => {
        await ctx.sendChatMessage('delete missing-absent');
      });
      const missingMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(missingMsg.id, 'act-rem-missing');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuards);
      const missingAction = ctx.chatMessages.find((m) => m.id === missingMsg.id).pendingAction;
      assert.strictEqual(missingAction.status, 'error');
      assert.strictEqual(missingAction.errorCode, 'sync_conflict');
      assert.strictEqual(missingAction.retryable, true);

      // (E) Mismatched targetDelete.client_id matched via backendId still detects BOTH pending edit & tombstone and blocks backend call!
      await React.act(async () => {
        await ctx.sendChatMessage('delete mismatched-cid');
      });
      const mismatchMsg1 = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      deferSingleWrite = true;
      await React.act(async () => {
        ctx.updateEvent('rem-ev-2', { title: 'Pending Offline Edit On 602' });
      });
      assert.strictEqual(ctx.events.find((e) => e.id === 'rem-ev-2').syncStatus, 'pending');
      await React.act(async () => {
        await ctx.confirmPendingAction(mismatchMsg1.id, 'act-rem-mismatched');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuards);
      const mismatchPendingAction = ctx.chatMessages.find((m) => m.id === mismatchMsg1.id).pendingAction;
      assert.strictEqual(mismatchPendingAction.status, 'error');
      assert.strictEqual(mismatchPendingAction.errorCode, 'sync_conflict');
      assert.strictEqual(mismatchPendingAction.retryable, true);

      // Now locally delete rem-ev-2 -> creates local tombstone & removes event from ctx.events -> mismatched client_id still blocks!
      await React.act(async () => {
        ctx.deleteEvent('rem-ev-2');
      });
      assert.strictEqual(ctx.events.some((e) => e.id === 'rem-ev-2'), false);
      assert.strictEqual(ctx.eventTombstones.some((t) => t.clientId === 'rem-ev-2'), true);
      await React.act(async () => {
        await ctx.confirmPendingAction(mismatchMsg1.id, 'act-rem-mismatched');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuards);
      const mismatchTombAction = ctx.chatMessages.find((m) => m.id === mismatchMsg1.id).pendingAction;
      assert.strictEqual(mismatchTombAction.status, 'error');
      assert.strictEqual(mismatchTombAction.errorCode, 'sync_conflict');
      assert.strictEqual(mismatchTombAction.retryable, true);

      // (F) Target absent from local state with matching client_id tombstone is blocked before calling backend
      await React.act(async () => {
        await ctx.sendChatMessage('delete tombstone-absent-cid');
      });
      const tombAbsentMsg = ctx.chatMessages.filter((m) => m.sender === 'assistant').pop();
      await React.act(async () => {
        await ctx.confirmPendingAction(tombAbsentMsg.id, 'act-rem-tomb-absent');
      });
      assert.strictEqual(confirmCalls, confirmCountBeforeGuards);
      const tombAbsentAction = ctx.chatMessages.find((m) => m.id === tombAbsentMsg.id).pendingAction;
      assert.strictEqual(tombAbsentAction.status, 'error');
      assert.strictEqual(tombAbsentAction.errorCode, 'sync_conflict');
      assert.strictEqual(tombAbsentAction.retryable, true);
    } finally {
      confirmMode = 'normal';
      deferSingleWrite = false;
      while (singleWriteResolvers.length > 0) {
        const resolveWrite = singleWriteResolvers.pop();
        resolveWrite();
      }
      if (releaseConfirm) releaseConfirm();
      await React.act(async () => {
        await flushReact(6);
        root.unmount();
      });
      dom.restore();
    }
  });
});

