const test = require('node:test');
const assert = require('node:assert');

const mockAsyncStorage = require('./mockAsyncStorage');
require('./mockSecureStore');

const { ApiError } = require('../build-tests/src/services/apiClient');
const {
  transactionToCreatePayload,
  transactionFromBackendResponse,
  billToCreatePayload,
  billFromBackendResponse,
  subscriptionToCreatePayload,
  subscriptionFromBackendResponse,
  budgetToCreatePayload,
  budgetFromBackendResponse,
  FinanceService,
} = require('../build-tests/src/services/financeService');
const {
  DEFAULT_MONTHLY_BUDGET_CLIENT_ID,
  generateStableTransactionId,
  generateStableBillId,
  generateStableSubscriptionId,
  addFinanceTombstone,
  buildDefaultBudgetRecord,
  performFullFinanceSync,
} = require('../build-tests/src/services/financeSyncEngine');
const {
  loadPersistedState,
  savePersistedState,
  CURRENT_SCHEMA_VERSION,
} = require('../build-tests/src/services/persistenceService');
const { getInitialAppState } = require('../build-tests/src/data/seedData');

test('Finance Synchronization Service & Engine Suite', async (t) => {
  await t.test('1. Stable IDs & Bidirectional Adapter Mapping', () => {
    const txId = generateStableTransactionId();
    const billId = generateStableBillId();
    const subId = generateStableSubscriptionId();
    assert.ok(txId.startsWith('tx-'));
    assert.ok(billId.startsWith('bill-'));
    assert.ok(subId.startsWith('sub-'));
    assert.notStrictEqual(generateStableTransactionId(), txId);

    const localTx = {
      id: txId,
      title: 'Whole Foods Market',
      merchant: 'Whole Foods',
      subtitle: 'Groceries · Today',
      amount: 0.1 + 0.2, // 0.30000000000000004 float input
      currency: 'usd',
      category: 'Groceries',
      transactionType: 'debit',
      date: 'Oct 24, 2024',
      monthKey: '2024-10',
      weekBucket: 4,
      iconName: 'cart',
      isToday: true,
      linkedBillId: billId,
    };
    const txPayload = transactionToCreatePayload(localTx);
    assert.strictEqual(txPayload.client_id, txId);
    assert.strictEqual(txPayload.amount, 0.3);
    assert.strictEqual(txPayload.currency, 'USD');
    assert.strictEqual(txPayload.linked_bill_id, billId);

    const roundtripTx = transactionFromBackendResponse({
      id: 42,
      user_id: 1,
      ...txPayload,
      created_at: '2024-10-24T10:00:00Z',
      updated_at: '2024-10-24T10:05:00Z',
    });
    assert.strictEqual(roundtripTx.id, txId);
    assert.strictEqual(roundtripTx.backendId, 42);
    assert.strictEqual(roundtripTx.syncStatus, 'synced');
    assert.strictEqual(roundtripTx.amount, 0.3);
    assert.strictEqual(roundtripTx.linkedBillId, billId);

    const localBill = {
      id: billId,
      merchant: 'Nordic Power',
      amount: 145.5,
      currency: 'USD',
      dueDate: 'Oct 28',
      isDueTomorrow: true,
      isAutoPay: true,
      category: 'utilities',
      isPaid: false,
      iconName: 'bolt',
    };
    const billPayload = billToCreatePayload(localBill);
    assert.strictEqual(billPayload.client_id, billId);
    const roundtripBill = billFromBackendResponse({
      id: 77,
      ...billPayload,
      created_at: '2024-10-20T08:00:00Z',
    });
    assert.strictEqual(roundtripBill.id, billId);
    assert.strictEqual(roundtripBill.backendId, 77);
    assert.strictEqual(roundtripBill.isDueTomorrow, true);

    const localSub = {
      id: subId,
      name: 'Cloud Pro',
      priceLabel: '$9.99/mo',
      monthlyCost: 9.99,
      iconType: 'cloud',
      tone: 'neutral',
      isActive: true,
      cycleInterval: 'yearly',
      billingPeriodCost: 119.88,
    };
    const subPayload = subscriptionToCreatePayload(localSub);
    const roundtripSub = subscriptionFromBackendResponse({
      id: 91,
      ...subPayload,
      created_at: '2024-10-10T08:00:00Z',
    });
    assert.strictEqual(roundtripSub.id, subId);
    assert.strictEqual(roundtripSub.cycleInterval, 'yearly');
    assert.strictEqual(roundtripSub.billingPeriodCost, 119.88);

    const budget = buildDefaultBudgetRecord(3250.5);
    const budgetPayload = budgetToCreatePayload(budget);
    assert.strictEqual(budgetPayload.client_id, DEFAULT_MONTHLY_BUDGET_CLIENT_ID);
    assert.strictEqual(budgetPayload.limit_amount, 3250.5);
    const roundtripBudget = budgetFromBackendResponse({
      id: 12,
      ...budgetPayload,
      created_at: '2024-10-01T00:00:00Z',
    });
    assert.strictEqual(roundtripBudget.backendId, 12);
    assert.strictEqual(roundtripBudget.limitAmount, 3250.5);
  });

  await t.test('2. FinanceService patch 404 fallback promotes safely to upsert', async () => {
    const calls = [];
    const mockTransport = {
      get: async () => [],
      post: async (url, body) => {
        calls.push(['post', url]);
        return { id: 501, ...body, created_at: '2024-10-24T00:00:00Z' };
      },
      patch: async (url) => {
        calls.push(['patch', url]);
        throw new ApiError({
          message: 'Transaction not found',
          status: 404,
          statusText: 'Not Found',
        });
      },
      delete: async () => ({}),
    };
    const svc = new FinanceService(mockTransport);
    const result = await svc.patchTransactionByClientId('tx-missing', {
      id: 'tx-missing',
      title: 'Coffee',
      amount: 5.25,
      currency: 'USD',
      category: 'Dining',
      transactionType: 'debit',
      date: 'Today',
    });
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0][0], 'patch');
    assert.strictEqual(calls[1][0], 'post');
    assert.strictEqual(result.backendId, 501);
  });

  await t.test('3. Fresh Workspace Adopts Remote State Without Uploading Seed Defaults', async () => {
    const seed = getInitialAppState();
    const syncPayloads = [];
    const mockService = {
      fetchTransactions: async () => [],
      fetchBills: async () => [],
      fetchSubscriptions: async () => [],
      fetchBudgets: async () => [],
      syncFinanceBatch: async (req) => {
        syncPayloads.push(req);
        return {
          transactions: [
            {
              id: 'tx-remote-1',
              backendId: 10,
              syncStatus: 'synced',
              title: 'Remote Salary',
              amount: 4500,
              currency: 'USD',
              category: 'Income',
              transactionType: 'credit',
              date: 'Oct 01',
              createdAt: '2024-10-01T00:00:00Z',
            },
          ],
          deletedTransactionClientIds: [],
          bills: [],
          deletedBillClientIds: [],
          subscriptions: [],
          deletedSubscriptionClientIds: [],
          budgets: [
            buildDefaultBudgetRecord(5000, { backendId: 3, syncStatus: 'synced' }),
          ],
          deletedBudgetClientIds: [],
        };
      },
    };

    const result = await performFullFinanceSync({
      localTransactions: seed.transactions,
      transactionTombstones: [],
      localBills: seed.bills,
      billTombstones: [],
      localSubscriptions: seed.subscriptions,
      subscriptionTombstones: [],
      localBudgets: seed.budgets,
      isFreshWorkspace: true,
      service: mockService,
      maxServerRetries: 0,
    });

    assert.strictEqual(result.status, 'synced');
    assert.strictEqual(syncPayloads.length, 1);
    assert.strictEqual(syncPayloads[0].transactions.length, 0);
    assert.strictEqual(syncPayloads[0].bills.length, 0);
    assert.strictEqual(result.transactions.length, 1);
    assert.strictEqual(result.transactions[0].id, 'tx-remote-1');
    assert.strictEqual(result.budgets[0].limitAmount, 5000);
  });

  await t.test('4. Offline Queue Preservation & Reconnect Sync With Tombstones', async () => {
    const offlineService = {
      syncFinanceBatch: async () => {
        throw new ApiError({
          message: 'Network offline',
          status: 0,
          isNetworkError: true,
        });
      },
    };

    const pendingTx = {
      id: 'tx-offline-1',
      title: 'Airport Taxi',
      amount: 48.5,
      currency: 'USD',
      category: 'Transport',
      transactionType: 'debit',
      date: 'Today',
      syncStatus: 'pending',
    };
    const tombstones = addFinanceTombstone([], 'tx-deleted-offline', '2024-10-24T12:00:00Z');

    const offlineRes = await performFullFinanceSync({
      localTransactions: [pendingTx],
      transactionTombstones: tombstones,
      localBills: [],
      billTombstones: [],
      localSubscriptions: [],
      subscriptionTombstones: [],
      localBudgets: [buildDefaultBudgetRecord(3800)],
      isFreshWorkspace: false,
      service: offlineService,
      maxServerRetries: 0,
    });

    assert.strictEqual(offlineRes.status, 'offline');
    assert.strictEqual(offlineRes.transactions.length, 1);
    assert.strictEqual(offlineRes.transactionTombstones.length, 1);

    // Reconnect and sync
    const onlineService = {
      syncFinanceBatch: async (req) => {
        assert.strictEqual(req.transactions.length, 1);
        assert.deepStrictEqual(req.deletedTransactionClientIds, ['tx-deleted-offline']);
        return {
          transactions: [{ ...pendingTx, backendId: 800, syncStatus: 'synced' }],
          deletedTransactionClientIds: ['tx-deleted-offline'],
          bills: [],
          deletedBillClientIds: [],
          subscriptions: [],
          deletedSubscriptionClientIds: [],
          budgets: [buildDefaultBudgetRecord(3800, { backendId: 801, syncStatus: 'synced' })],
          deletedBudgetClientIds: [],
        };
      },
    };

    const onlineRes = await performFullFinanceSync({
      localTransactions: offlineRes.transactions,
      transactionTombstones: offlineRes.transactionTombstones,
      localBills: offlineRes.bills,
      billTombstones: offlineRes.billTombstones,
      localSubscriptions: offlineRes.subscriptions,
      subscriptionTombstones: offlineRes.subscriptionTombstones,
      localBudgets: offlineRes.budgets,
      isFreshWorkspace: false,
      service: onlineService,
      maxServerRetries: 0,
    });

    assert.strictEqual(onlineRes.status, 'synced');
    assert.strictEqual(onlineRes.transactionTombstones.length, 0);
    assert.strictEqual(onlineRes.transactions[0].backendId, 800);
    assert.strictEqual(onlineRes.transactions[0].syncStatus, 'synced');
  });

  await t.test('5. Persistence Preserves Finance Tombstones, $0 Budget, Empty Subscriptions & User Isolation', async () => {
    mockAsyncStorage.clearStorage();
    const seed = getInitialAppState();

    await savePersistedState(
      {
        ...seed,
        version: CURRENT_SCHEMA_VERSION,
        subscriptions: [],
        subscriptionTombstones: [{ clientId: 'sub-1', deletedAt: '2024-10-24T10:00:00Z' }],
        transactionTombstones: [{ clientId: 'tx-1', deletedAt: '2024-10-24T10:00:00Z' }],
        billTombstones: [{ clientId: 'bill-1', deletedAt: '2024-10-24T10:00:00Z' }],
        budgetLimit: 0,
        budgets: [buildDefaultBudgetRecord(0, { backendId: 9, syncStatus: 'synced' })],
      },
      10
    );

    const loadedUser10 = await loadPersistedState(10);
    const loadedUser20 = await loadPersistedState(20);

    assert.strictEqual(loadedUser10.state.subscriptions.length, 0);
    assert.strictEqual(loadedUser10.state.budgetLimit, 0);
    assert.strictEqual(loadedUser10.state.budgets[0].limitAmount, 0);
    assert.strictEqual(loadedUser10.state.transactionTombstones.length, 1);
    assert.strictEqual(loadedUser10.state.billTombstones.length, 1);
    assert.strictEqual(loadedUser10.state.subscriptionTombstones.length, 1);

    // User 20 stays completely isolated with default seed state
    assert.ok(loadedUser20.state.subscriptions.length > 0);
    assert.strictEqual(loadedUser20.state.transactionTombstones.length, 0);
    assert.strictEqual(loadedUser20.state.budgetLimit, 3800);
  });
});
