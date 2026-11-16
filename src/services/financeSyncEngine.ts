import {
  Bill,
  FinanceBudget,
  FinanceTombstone,
  SubscriptionService,
  Transaction,
} from '../types';
import { FinanceService, financeService } from './financeService';
import {
  addSyncTombstone,
  classifySyncError,
  generateStableClientId,
  getPendingItemsForPush,
  pruneConfirmedSyncTombstones,
  reconcileSyncEntities,
  runWithServerRetry,
  SyncErrorCategory,
} from './syncUtils';

export const DEFAULT_MONTHLY_BUDGET_CLIENT_ID = 'budget-monthly-default';

export interface FullFinanceSyncInput {
  localTransactions: Transaction[];
  transactionTombstones: FinanceTombstone[];
  localBills: Bill[];
  billTombstones: FinanceTombstone[];
  localSubscriptions: SubscriptionService[];
  subscriptionTombstones: FinanceTombstone[];
  localBudgets: FinanceBudget[];
  budgetTombstones?: FinanceTombstone[];
  isFreshWorkspace?: boolean;
  service?: Pick<
    FinanceService,
    | 'fetchTransactions'
    | 'fetchBills'
    | 'fetchSubscriptions'
    | 'fetchBudgets'
    | 'syncFinanceBatch'
    | 'upsertTransaction'
    | 'patchTransactionByClientId'
    | 'deleteTransactionByClientId'
    | 'upsertBill'
    | 'patchBillByClientId'
    | 'deleteBillByClientId'
    | 'upsertSubscription'
    | 'patchSubscriptionByClientId'
    | 'deleteSubscriptionByClientId'
    | 'upsertBudget'
  >;
  maxServerRetries?: number;
  retryDelayMs?: number;
}

export interface FullFinanceSyncResult {
  status: 'synced' | 'offline' | 'auth_error' | 'validation_error' | 'server_error';
  transactions: Transaction[];
  transactionTombstones: FinanceTombstone[];
  bills: Bill[];
  billTombstones: FinanceTombstone[];
  subscriptions: SubscriptionService[];
  subscriptionTombstones: FinanceTombstone[];
  budgets: FinanceBudget[];
  budgetTombstones: FinanceTombstone[];
  errorCategory?: SyncErrorCategory;
  errorMessage?: string;
}

export function generateStableTransactionId(): string {
  return generateStableClientId('tx');
}

export function generateStableBillId(): string {
  return generateStableClientId('bill');
}

export function generateStableSubscriptionId(): string {
  return generateStableClientId('sub');
}

export function addFinanceTombstone(
  tombstones: FinanceTombstone[],
  clientId: string,
  deletedAt?: string
): FinanceTombstone[] {
  return addSyncTombstone(tombstones, clientId, deletedAt);
}

export function buildDefaultBudgetRecord(
  limitAmount: number,
  options?: Partial<FinanceBudget>
): FinanceBudget {
  const normalizedLimit = Number.isFinite(limitAmount) && limitAmount >= 0 ? Number(limitAmount.toFixed(2)) : 0;
  return {
    id: DEFAULT_MONTHLY_BUDGET_CLIENT_ID,
    name: 'Monthly Spend Target',
    limitAmount: normalizedLimit,
    currency: 'USD',
    period: 'monthly',
    syncStatus: options?.syncStatus ?? 'pending',
    backendId: options?.backendId,
    createdAt: options?.createdAt ?? new Date().toISOString(),
    updatedAt: options?.updatedAt ?? new Date().toISOString(),
  };
}

/**
 * Full bi-directional atomic synchronization between local AsyncStorage finance state
 * and the FastAPI `/api/v1/finance/sync` backend.
 *
 * Safeguards:
 * - Adopts existing server workspace on fresh login so seed defaults never duplicate/overwrite remote data.
 * - Preserves pending local mutations & tombstones cleanly on offline/server failures.
 * - Synchronizes linked bills and transactions inside a single atomic server request.
 */
export async function performFullFinanceSync(
  input: FullFinanceSyncInput
): Promise<FullFinanceSyncResult> {
  const {
    localTransactions,
    transactionTombstones,
    localBills,
    billTombstones,
    localSubscriptions,
    subscriptionTombstones,
    localBudgets,
    budgetTombstones = [],
    isFreshWorkspace = false,
    service = financeService,
    maxServerRetries = 2,
    retryDelayMs = 500,
  } = input;

  try {
    const hasAnyTombstone =
      transactionTombstones.length > 0 ||
      billTombstones.length > 0 ||
      subscriptionTombstones.length > 0 ||
      budgetTombstones.length > 0;

    if (isFreshWorkspace && !hasAnyTombstone) {
      // Pull existing remote state without uploading seed defaults first
      const remotePull = await runWithServerRetry(
        () =>
          service.syncFinanceBatch({
            transactions: [],
            deletedTransactionClientIds: [],
            bills: [],
            deletedBillClientIds: [],
            subscriptions: [],
            deletedSubscriptionClientIds: [],
            budgets: [],
            deletedBudgetClientIds: [],
          }),
        maxServerRetries,
        retryDelayMs,
        'finance workspace'
      );

      const hasRemoteData =
        remotePull.transactions.length > 0 ||
        remotePull.bills.length > 0 ||
        remotePull.subscriptions.length > 0 ||
        remotePull.budgets.length > 0;

      if (hasRemoteData) {
        return {
          status: 'synced',
          transactions: remotePull.transactions,
          transactionTombstones: [],
          bills: remotePull.bills,
          billTombstones: [],
          subscriptions: remotePull.subscriptions,
          subscriptionTombstones: [],
          budgets: remotePull.budgets,
          budgetTombstones: [],
        };
      }
    }

    const pendingTransactions = getPendingItemsForPush(localTransactions);
    const pendingBills = getPendingItemsForPush(localBills);
    const pendingSubscriptions = getPendingItemsForPush(localSubscriptions);
    const pendingBudgets = getPendingItemsForPush(localBudgets);

    const syncResponse = await runWithServerRetry(
      () =>
        service.syncFinanceBatch({
          transactions: pendingTransactions,
          deletedTransactionClientIds: transactionTombstones.map((t) => t.clientId),
          bills: pendingBills,
          deletedBillClientIds: billTombstones.map((t) => t.clientId),
          subscriptions: pendingSubscriptions,
          deletedSubscriptionClientIds: subscriptionTombstones.map((t) => t.clientId),
          budgets: pendingBudgets,
          deletedBudgetClientIds: budgetTombstones.map((t) => t.clientId),
        }),
      maxServerRetries,
      retryDelayMs,
      'finance workspace'
    );

    const remainingTxTombstones = pruneConfirmedSyncTombstones(
      transactionTombstones,
      syncResponse.deletedTransactionClientIds
    );
    const remainingBillTombstones = pruneConfirmedSyncTombstones(
      billTombstones,
      syncResponse.deletedBillClientIds
    );
    const remainingSubTombstones = pruneConfirmedSyncTombstones(
      subscriptionTombstones,
      syncResponse.deletedSubscriptionClientIds
    );
    const remainingBudgetTombstones = pruneConfirmedSyncTombstones(
      budgetTombstones,
      syncResponse.deletedBudgetClientIds
    );

    const pushedTxIds = new Set(pendingTransactions.map((t) => t.id));
    const pushedBillIds = new Set(pendingBills.map((b) => b.id));
    const pushedSubIds = new Set(pendingSubscriptions.map((s) => s.id));
    const pushedBudgetIds = new Set(pendingBudgets.map((b) => b.id));

    return {
      status: 'synced',
      transactions: reconcileSyncEntities(
        localTransactions.map((t) =>
          pushedTxIds.has(t.id) ? { ...t, syncStatus: 'synced' as const } : t
        ),
        syncResponse.transactions,
        remainingTxTombstones
      ),
      transactionTombstones: remainingTxTombstones,
      bills: reconcileSyncEntities(
        localBills.map((b) =>
          pushedBillIds.has(b.id) ? { ...b, syncStatus: 'synced' as const } : b
        ),
        syncResponse.bills,
        remainingBillTombstones
      ),
      billTombstones: remainingBillTombstones,
      subscriptions: reconcileSyncEntities(
        localSubscriptions.map((s) =>
          pushedSubIds.has(s.id) ? { ...s, syncStatus: 'synced' as const } : s
        ),
        syncResponse.subscriptions,
        remainingSubTombstones
      ),
      subscriptionTombstones: remainingSubTombstones,
      budgets: reconcileSyncEntities(
        localBudgets.map((b) =>
          pushedBudgetIds.has(b.id) ? { ...b, syncStatus: 'synced' as const } : b
        ),
        syncResponse.budgets,
        remainingBudgetTombstones
      ),
      budgetTombstones: remainingBudgetTombstones,
    };
  } catch (err) {
    const classified = classifySyncError(err, 'finance workspace');

    const failStatus: FullFinanceSyncResult['status'] =
      classified.category === 'auth'
        ? 'auth_error'
        : classified.category === 'validation'
        ? 'validation_error'
        : classified.category === 'server'
        ? 'server_error'
        : 'offline';

    return {
      status: failStatus,
      transactions: localTransactions,
      transactionTombstones,
      bills: localBills,
      billTombstones,
      subscriptions: localSubscriptions,
      subscriptionTombstones,
      budgets: localBudgets,
      budgetTombstones,
      errorCategory: classified.category,
      errorMessage: classified.message,
    };
  }
}
