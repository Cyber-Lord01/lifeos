const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// Initialize native storage mocks before loading compiled TS modules
const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const React = require('react');
const ReactDOMClient = require('react-dom/client');

const {
  API_ENDPOINTS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  AI_CHAT_REQUEST_TIMEOUT_MS,
} = require('../build-tests/src/constants/api');

const {
  SUGGESTED_COMPANION_PROMPTS,
  AI_MAX_MESSAGE_LENGTH,
  PINNED_AI_PROVIDER,
  PINNED_AI_MODEL,
  PINNED_AI_CONTEXT_SCOPES,
  AiChatValidationError,
  sendAiChatMessage,
  classifyAiChatError,
} = require('../build-tests/src/services/assistantService');

const { apiClient, ApiError } = require('../build-tests/src/services/apiClient');
const {
  saveTokens,
  NativeSecureStoreDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');
const {
  loadPersistedState,
  savePersistedState,
  getAppStateStorageKey,
} = require('../build-tests/src/services/persistenceService');
const { getInitialAppState } = require('../build-tests/src/data/seedData');
const { LifeOSProvider, useLifeOS } = require('../build-tests/src/context/LifeOSContext');

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAiSuccessPayload(reply = 'Here is a practical plan for your day.', overrides = {}) {
  return {
    request_id: 'req-stage3-123',
    user_id: 101,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    reply,
    finish_reason: 'stop',
    privacy_level: 1,
    privacy_sanitized: false,
    ephemeral_mode: true,
    persisted: false,
    usage: {
      prompt_tokens: 42,
      completion_tokens: 18,
      total_tokens: 60,
    },
    latency_ms: 210,
    is_mock: false,
    created_at: '2026-11-13T16:00:00Z',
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
  doc.createTextNode = (t) => ({ nodeType: 3, nodeValue: t, ownerDocument: doc });
  doc.createComment = (t) => ({ nodeType: 8, nodeValue: t, ownerDocument: doc });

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

test('Stage 3 Copilot Frontend Integration Suite', async (suite) => {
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
      requestsMade.push({
        url: urlStr,
        method: options.method || 'GET',
        headers: { ...(options.headers || {}) },
        body: options.body ? JSON.parse(options.body) : undefined,
        signal: options.signal,
      });
      if (mockFetchHandler) {
        return mockFetchHandler(urlStr, options);
      }
      if (urlStr.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'copilot-user@lifeos.dev',
          full_name: 'Copilot Tester',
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

  await suite.test('1. API constants, timeouts, and Decision 2 / Decision 3 UI settings match Stage 3 decisions', () => {
    assert.strictEqual(API_ENDPOINTS.AI_CHAT, '/api/v1/ai/chat');
    assert.strictEqual(DEFAULT_REQUEST_TIMEOUT_MS, 10000);
    assert.strictEqual(AI_CHAT_REQUEST_TIMEOUT_MS, 45000);
    assert.strictEqual(PINNED_AI_PROVIDER, 'groq');
    assert.strictEqual(PINNED_AI_MODEL, 'openai/gpt-oss-20b');
    assert.deepStrictEqual(PINNED_AI_CONTEXT_SCOPES, ['general']);

    const qp3 = SUGGESTED_COMPANION_PROMPTS.find((p) => p.id === 'qp-3');
    assert.ok(qp3, 'qp-3 quick prompt should exist');
    assert.strictEqual(qp3.query, 'Help me plan my priorities for this week.');
    assert.strictEqual(qp3.label, 'Help me plan my priorities for this week');
    assert.notStrictEqual(qp3.iconName, 'card');
    assert.strictEqual(
      SUGGESTED_COMPANION_PROMPTS.some((p) => /subscription/i.test(p.query) || /subscription/i.test(p.label)),
      false,
      'Must not suggest finance/subscription prompt in general AI stage'
    );

    const copilotSrc = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'app', 'copilot.tsx'),
      'utf8'
    );
    assert.ok(copilotSrc.includes('Thinking...'));
    assert.strictEqual(
      copilotSrc.includes('Synthesizing your schedule & priorities...'),
      false,
      'Legacy Stage 1 thinking indicator text must be replaced with Thinking...'
    );
    assert.ok(copilotSrc.includes('liveError'));
    assert.ok(copilotSrc.includes('classifyAiChatError'));
    assert.ok(copilotSrc.includes('LiveVoiceOrb'));
    assert.ok(copilotSrc.includes('LiveActionCard'));

    const dockSrc = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'components', 'copilot', 'CopilotInputDock.tsx'),
      'utf8'
    );
    assert.ok(dockSrc.includes('if (isThinking) return;'));
    assert.ok(dockSrc.includes('disabled={isThinking}'));
  });

  await suite.test('2. sendAiChatMessage sends pinned Groq payload with Bearer JWT and enforces client validation', async () => {
    await saveTokens('stage3-access-token', 'stage3-refresh-token');

    await assert.rejects(
      () => sendAiChatMessage('   '),
      (err) => err instanceof AiChatValidationError
    );
    await assert.rejects(
      () => sendAiChatMessage('a'.repeat(AI_MAX_MESSAGE_LENGTH + 1)),
      (err) => err instanceof AiChatValidationError
    );
    assert.strictEqual(requestsMade.length, 0, 'Client validation failures must not make HTTP calls');

    mockFetchHandler = async (url) => {
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(makeAiSuccessPayload('Focus on one high-impact task first.'));
      }
      return jsonResponse({});
    };

    const res = await sendAiChatMessage('   What should I prioritize first?   ');
    assert.strictEqual(res.reply, 'Focus on one high-impact task first.');
    assert.strictEqual(res.persisted, false);

    assert.strictEqual(requestsMade.length, 1);
    const req = requestsMade[0];
    assert.ok(req.url.endsWith('/api/v1/ai/chat'));
    assert.strictEqual(req.method, 'POST');
    assert.strictEqual(req.headers['Authorization'], 'Bearer stage3-access-token');
    assert.deepStrictEqual(req.body, {
      message: 'What should I prioritize first?',
      provider: 'groq',
      model: 'openai/gpt-oss-20b',
      context_scopes: ['general'],
    });
  });

  await suite.test('3. Automatic 401 refresh and retry on POST /api/v1/ai/chat', async () => {
    await saveTokens('expired-jwt', 'valid-refresh-jwt');
    let chatAttempts = 0;

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        chatAttempts++;
        if (chatAttempts === 1) {
          assert.strictEqual(options.headers['Authorization'], 'Bearer expired-jwt');
          return jsonResponse({ detail: 'Token expired' }, 401);
        }
        assert.strictEqual(options.headers['Authorization'], 'Bearer fresh-jwt');
        return jsonResponse(makeAiSuccessPayload('Refreshed token succeeded.'));
      }
      if (url.endsWith(API_ENDPOINTS.AUTH_REFRESH)) {
        return jsonResponse({
          access_token: 'fresh-jwt',
          refresh_token: 'fresh-refresh-jwt',
          token_type: 'bearer',
        });
      }
      return jsonResponse({});
    };

    const res = await sendAiChatMessage('Test refresh retry');
    assert.strictEqual(chatAttempts, 2);
    assert.strictEqual(res.reply, 'Refreshed token succeeded.');
    assert.ok(requestsMade.some((r) => r.url.endsWith(API_ENDPOINTS.AUTH_REFRESH)));
  });

  await suite.test('4. Error classification handles 403 privacy, 400/422 validation, 429 rate limit, 502/503 provider, 504/client timeout, network & abort', async () => {
    const privacy = classifyAiChatError(
      new ApiError({
        status: 403,
        data: {
          error_code: 'privacy_policy_blocked',
          detail: 'Personal context requires explicit server-verified user permission.',
        },
        message: 'Forbidden',
      })
    );
    assert.strictEqual(privacy.category, 'privacy_blocked');
    assert.strictEqual(privacy.retryable, false);
    assert.ok(/privacy policy/i.test(privacy.message));

    const val422 = classifyAiChatError(
      new ApiError({
        status: 422,
        data: {
          error_code: 'invalid_ai_request',
          detail: [{ msg: 'String should have at most 4000 characters' }],
        },
        message: 'Unprocessable Entity',
      })
    );
    assert.strictEqual(val422.category, 'validation');
    assert.strictEqual(val422.retryable, false);
    assert.ok(val422.message.includes('4000'));

    const rate429 = classifyAiChatError(
      new ApiError({
        status: 429,
        data: { error_code: 'rate_limit_exceeded', detail: 'Too many requests' },
        message: 'Too Many Requests',
      })
    );
    assert.strictEqual(rate429.category, 'rate_limited');
    assert.strictEqual(rate429.retryable, true);

    const auth502 = classifyAiChatError(
      new ApiError({
        status: 502,
        data: { error_code: 'provider_auth_error', detail: 'Bad upstream key' },
        message: 'Bad Gateway',
      })
    );
    assert.strictEqual(auth502.category, 'provider_error');
    assert.strictEqual(auth502.retryable, false);

    const disabled503 = classifyAiChatError(
      new ApiError({
        status: 503,
        data: { error_code: 'ai_disabled', detail: 'AI disabled' },
        message: 'Service Unavailable',
      })
    );
    assert.strictEqual(disabled503.category, 'provider_error');
    assert.strictEqual(disabled503.retryable, false);

    const unavailable503 = classifyAiChatError(
      new ApiError({
        status: 503,
        data: { error_code: 'provider_unavailable', detail: 'Upstream overloaded' },
        message: 'Service Unavailable',
      })
    );
    assert.strictEqual(unavailable503.category, 'provider_error');
    assert.strictEqual(unavailable503.retryable, true);

    const timeout504 = classifyAiChatError(
      new ApiError({
        status: 504,
        data: { error_code: 'provider_timeout', detail: 'Timed out' },
        message: 'Gateway Timeout',
      })
    );
    assert.strictEqual(timeout504.category, 'timeout');
    assert.strictEqual(timeout504.retryable, true);

    const netErr = classifyAiChatError(
      new ApiError({
        status: 0,
        isNetworkError: true,
        message: 'Network request failed',
      })
    );
    assert.strictEqual(netErr.category, 'network');
    assert.strictEqual(netErr.retryable, true);

    // Verify real AbortController cancellation through apiClient is classified as aborted (NOT timeout)
    await saveTokens('valid-token', 'valid-refresh');
    const controller = new AbortController();
    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }
      return jsonResponse({});
    };

    const pending = sendAiChatMessage('Cancel me mid-flight', { signal: controller.signal });
    setTimeout(() => controller.abort(), 15);
    let caught = null;
    try {
      await pending;
    } catch (err) {
      caught = classifyAiChatError(err, { signal: controller.signal });
    }
    assert.ok(caught);
    assert.strictEqual(caught.category, 'aborted');
    assert.strictEqual(caught.isAborted, true);
  });

  await suite.test('5. LifeOSProvider live exchange succeeds, guards duplicate submits, handles 403 without fallback, and cancels on logout/clear', async () => {
    await saveTokens('ctx-access-token', 'ctx-refresh-token');

    let resolvePendingAi = null;
    let capturedAbortSignal = null;
    let aiMode = 'success';

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'copilot-user@lifeos.dev',
          full_name: 'Copilot Tester',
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
        return jsonResponse({ detail: 'Successfully logged out' });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        capturedAbortSignal = options.signal;
        if (aiMode === 'defer') {
          return new Promise((resolve, reject) => {
            resolvePendingAi = (replyText) =>
              resolve(jsonResponse(makeAiSuccessPayload(replyText)));
            options.signal?.addEventListener('abort', () => {
              const e = new Error('Aborted');
              e.name = 'AbortError';
              reject(e);
            });
          });
        }
        if (aiMode === '403') {
          return jsonResponse(
            {
              error_code: 'privacy_policy_blocked',
              detail: 'Personal context requires explicit server-verified user permission.',
            },
            403
          );
        }
        return jsonResponse(makeAiSuccessPayload('Prioritize one milestone today.'));
      }
      return jsonResponse({});
    };

    const mounted = await mountProvider(domEnv.doc);
    assert.strictEqual(mounted.getCtx().isAuthenticated, true);
    const initialCount = mounted.getCtx().chatMessages.length;
    assert.strictEqual(initialCount, 0);

    // 5a. Defer request to test isAssistantThinking + duplicate-submit guard
    aiMode = 'defer';
    let firstSendPromise = null;
    await React.act(async () => {
      firstSendPromise = mounted.getCtx().sendChatMessage('How should I start my morning?');
    });

    assert.strictEqual(mounted.getCtx().isAssistantThinking, true);
    assert.strictEqual(mounted.getCtx().chatMessages.length, initialCount + 1);
    assert.strictEqual(mounted.getCtx().chatMessages.at(-1).sender, 'user');
    assert.strictEqual(mounted.getCtx().chatMessages.at(-1).isEphemeral, true);

    // Attempt duplicate submission while thinking -> must be ignored
    const aiCallsBeforeDup = requestsMade.filter((r) => r.url.endsWith(API_ENDPOINTS.AI_CHAT)).length;
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('Duplicate prompt must be ignored');
    });
    const aiCallsAfterDup = requestsMade.filter((r) => r.url.endsWith(API_ENDPOINTS.AI_CHAT)).length;
    assert.strictEqual(aiCallsAfterDup, aiCallsBeforeDup, 'Duplicate submission must not send HTTP request');
    assert.strictEqual(
      mounted.getCtx().chatMessages.some((m) => m.text.includes('Duplicate prompt')),
      false
    );

    // Resolve first AI call
    await React.act(async () => {
      resolvePendingAi('Start with 45 minutes of focused work.');
      await firstSendPromise;
    });
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(mounted.getCtx().chatMessages.length, initialCount + 2);
    const aiReplyMsg = mounted.getCtx().chatMessages.at(-1);
    assert.strictEqual(aiReplyMsg.sender, 'assistant');
    assert.strictEqual(aiReplyMsg.text, 'Start with 45 minutes of focused work.');
    assert.strictEqual(aiReplyMsg.isEphemeral, true);

    // 5b. 403 privacy rejection must surface error & NOT emit deterministic fallback reply
    aiMode = '403';
    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('Check my personal bank balance');
    });
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);
    assert.ok(mounted.getCtx().assistantError);
    assert.ok(/privacy policy/i.test(mounted.getCtx().assistantError));
    assert.strictEqual(
      mounted.getCtx().chatMessages.at(-1).sender,
      'user',
      'Must NOT fall back to a synthetic assistant reply on backend failure'
    );

    await React.act(async () => {
      mounted.getCtx().clearAssistantError();
    });
    assert.strictEqual(mounted.getCtx().assistantError, null);

    // 5c. clearCompanionHistory cancels in-flight AI request cleanly
    aiMode = 'defer';
    let clearAbortSignal = null;
    let pendingBeforeClear = null;
    await React.act(async () => {
      pendingBeforeClear = mounted.getCtx().sendChatMessage('Pending before clear');
    });
    clearAbortSignal = capturedAbortSignal;
    assert.strictEqual(clearAbortSignal.aborted, false);

    await React.act(async () => {
      mounted.getCtx().clearCompanionHistory();
      await pendingBeforeClear;
    });
    assert.strictEqual(clearAbortSignal.aborted, true);
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);
    assert.strictEqual(mounted.getCtx().chatMessages.length, 1);
    assert.ok(mounted.getCtx().chatMessages[0].id.startsWith('msg-reset-'));
    assert.strictEqual(mounted.getCtx().chatMessages[0].isEphemeral, true);

    // 5d. logout aborts in-flight AI request and prevents stale reply from leaking across sessions
    let logoutPending = null;
    await React.act(async () => {
      logoutPending = mounted.getCtx().sendChatMessage('Pending before logout');
    });
    const logoutAbortSignal = capturedAbortSignal;
    assert.strictEqual(logoutAbortSignal.aborted, false);

    await React.act(async () => {
      await mounted.getCtx().logout();
      await logoutPending;
    });
    assert.strictEqual(logoutAbortSignal.aborted, true);
    assert.strictEqual(mounted.getCtx().isAuthenticated, false);
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.deepStrictEqual(mounted.getCtx().chatMessages, []);
    assert.strictEqual(
      mounted.getCtx().chatMessages.some((m) => m.text === 'Pending before logout'),
      false
    );

    await mounted.unmount();
  });

  await suite.test('5e. onAuthExpired aborts in-flight AI request and resets auth + chat state cleanly', async () => {
    await saveTokens('ctx-access-token', 'ctx-refresh-token');

    let capturedAbortSignal = null;
    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'copilot-user@lifeos.dev',
          full_name: 'Copilot Tester',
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
        capturedAbortSignal = options.signal;
        return new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => {
            const e = new Error('Aborted');
            e.name = 'AbortError';
            reject(e);
          });
        });
      }
      return jsonResponse({});
    };

    const mounted = await mountProvider(domEnv.doc);
    let pendingAuthExp = null;
    await React.act(async () => {
      pendingAuthExp = mounted.getCtx().sendChatMessage('Pending when session expires');
    });
    assert.ok(capturedAbortSignal);
    assert.strictEqual(capturedAbortSignal.aborted, false);
    assert.strictEqual(mounted.getCtx().isAssistantThinking, true);

    await React.act(async () => {
      apiClient.notifyAuthExpired();
      await pendingAuthExp;
    });

    assert.strictEqual(capturedAbortSignal.aborted, true);
    assert.strictEqual(mounted.getCtx().isAuthenticated, false);
    assert.strictEqual(mounted.getCtx().isAssistantThinking, false);
    assert.strictEqual(mounted.getCtx().assistantError, null);
    assert.strictEqual(
      mounted.getCtx().chatMessages.some((m) => m.text === 'Pending when session expires'),
      false
    );

    await mounted.unmount();
  });

  await suite.test('6. Decision 1 Non-Persistence: live user and assistant messages never persist or restore while unrelated state persists', async () => {
    await saveTokens('persist-access', 'persist-refresh');

    mockFetchHandler = async (url, options) => {
      if (url.endsWith(API_ENDPOINTS.AUTH_ME)) {
        return jsonResponse({
          id: 101,
          email: 'persist@lifeos.dev',
          full_name: 'Persist User',
          onboarding_completed: true,
        });
      }
      if (url.endsWith(API_ENDPOINTS.TASKS)) {
        const body = options?.body ? JSON.parse(options.body) : {};
        return jsonResponse(
          {
            id: 9001,
            client_id: body.client_id || 'task-local-9001',
            title: body.title || 'PERSISTED_TASK_FROM_STAGE3',
            description: body.description || null,
            domain: body.domain || 'work',
            project_tag: body.project_tag || 'General',
            priority: body.priority || 'high',
            ritual_time: body.ritual_time || 'afternoon',
            schedule_bucket: body.schedule_bucket || 'today',
            show_on_today_view: true,
            is_daily_goal: true,
            completed: false,
            completed_at: null,
            is_priority: true,
            is_routine: false,
            time_slot: null,
            due_label: 'Today',
            subtasks: [],
            updated_at: '2026-11-13T16:00:00Z',
          },
          201
        );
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
        return jsonResponse({ detail: 'Successfully logged out' });
      }
      if (url.endsWith(API_ENDPOINTS.AI_CHAT)) {
        return jsonResponse(makeAiSuccessPayload('LIVE_EPHEMERAL_AI_REPLY_SECRET_TEXT'));
      }
      return jsonResponse({});
    };

    const mounted = await mountProvider(domEnv.doc);

    // Mutate unrelated app state (add a task + update budgetLimit) AND conduct a live Copilot exchange
    await React.act(async () => {
      mounted.getCtx().addTask({
        title: 'PERSISTED_TASK_FROM_STAGE3',
        domain: 'work',
        priority: 'high',
        ritualTime: 'afternoon',
        isPriority: true,
      });
      mounted.getCtx().setBudgetLimit(3750);
    });

    await React.act(async () => {
      await mounted.getCtx().sendChatMessage('LIVE_EPHEMERAL_USER_PROMPT_SECRET_TEXT');
    });

    assert.ok(
      mounted.getCtx().chatMessages.some((m) => m.text === 'LIVE_EPHEMERAL_USER_PROMPT_SECRET_TEXT')
    );
    assert.ok(
      mounted.getCtx().chatMessages.some((m) => m.text === 'LIVE_EPHEMERAL_AI_REPLY_SECRET_TEXT')
    );

    // Wait past debounced save interval (300ms) AND flush via logout
    await new Promise((r) => setTimeout(r, 360));
    await React.act(async () => {
      await mounted.getCtx().logout();
    });
    await mounted.unmount();

    const userStorageKey = getAppStateStorageKey(101);
    const rawSaved = mockAsyncStorage.getRaw(userStorageKey);
    assert.ok(rawSaved, 'User 101 persisted app state should exist in AsyncStorage');
    assert.ok(
      rawSaved.includes('PERSISTED_TASK_FROM_STAGE3'),
      'Unrelated app state (tasks) must continue persisting normally'
    );
    assert.strictEqual(
      rawSaved.includes('LIVE_EPHEMERAL_USER_PROMPT_SECRET_TEXT'),
      false,
      'Live user prompt must never be written to AsyncStorage'
    );
    assert.strictEqual(
      rawSaved.includes('LIVE_EPHEMERAL_AI_REPLY_SECRET_TEXT'),
      false,
      'Live AI response must never be written to AsyncStorage'
    );

    // Also verify persistenceService strips any pre-existing live exchanges on both save & load (restart)
    const seed = getInitialAppState();
    const contaminatedSnapshot = {
      ...seed,
      user: { ...seed.user, name: 'Preserved Name' },
      budgetLimit: 4200,
      chatMessages: [
        ...seed.chatMessages,
        {
          id: 'msg-user-999',
          sender: 'user',
          text: 'OLD_LIVE_USER_MSG',
          timestamp: '11:00 AM',
          isEphemeral: true,
        },
        {
          id: 'msg-ai-999',
          sender: 'assistant',
          text: 'OLD_LIVE_AI_MSG',
          timestamp: '11:00 AM',
          isEphemeral: true,
        },
      ],
    };

    await savePersistedState(contaminatedSnapshot, 202);
    const stored202 = mockAsyncStorage.getRaw(getAppStateStorageKey(202));
    assert.strictEqual(stored202.includes('OLD_LIVE_USER_MSG'), false);
    assert.strictEqual(stored202.includes('OLD_LIVE_AI_MSG'), false);

    // Simulate legacy pre-Stage-3 disk JSON that still held unflagged msg-user-/msg-ai-/msg-<ts> entries
    const parsed202 = JSON.parse(stored202);
    parsed202.chatMessages.push(
      { id: 'msg-user-1700000000000', sender: 'user', text: 'LEGACY_USER_LEAK', timestamp: '09:00 AM' },
      { id: 'msg-1700000000001', sender: 'assistant', text: 'LEGACY_AI_LEAK', timestamp: '09:00 AM' }
    );
    mockAsyncStorage.setRaw(getAppStateStorageKey(202), JSON.stringify(parsed202));

    const restarted = await loadPersistedState(202);
    assert.strictEqual(restarted.state.user.name, 'Preserved Name');
    assert.strictEqual(restarted.state.budgetLimit, 4200);
    assert.strictEqual(
      restarted.state.chatMessages.some((m) => m.text.includes('LEGACY_') || m.text.includes('OLD_LIVE_')),
      false,
      'Live conversations must never be restored after application restart'
    );
  });
});
