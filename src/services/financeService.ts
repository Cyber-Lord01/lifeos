import { API_ENDPOINTS } from '../constants/api';
import {
  Bill,
  FinanceBudget,
  SubscriptionService,
  Transaction,
} from '../types';
import { apiClient } from './apiClient';
import { classifySyncError, SyncApiTransport } from './syncUtils';

export interface BackendTransactionCreatePayload {
  client_id: string;
  title: string;
  merchant: string | null;
  subtitle: string | null;
  badge_label: string | null;
  amount: number;
  currency: string;
  category: string;
  transaction_type: 'debit' | 'credit';
  date: string;
  month_key: string | null;
  week_bucket: number | null;
  icon_name: Transaction['iconName'] | null;
  is_today: boolean;
  is_cycle_aggregate: boolean;
  linked_bill_id: string | null;
}

export interface BackendTransactionResponse {
  id: number;
  user_id?: number;
  client_id: string;
  title: string;
  merchant?: string | null;
  subtitle?: string | null;
  badge_label?: string | null;
  amount: number;
  currency: string;
  category: string;
  transaction_type: 'debit' | 'credit';
  date: string;
  month_key?: string | null;
  week_bucket?: number | null;
  icon_name?: Transaction['iconName'] | null;
  is_today?: boolean;
  is_cycle_aggregate?: boolean;
  linked_bill_id?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface BackendBillCreatePayload {
  client_id: string;
  merchant: string;
  amount: number;
  currency: string;
  due_date: string;
  due_badge_label: string | null;
  is_due_tomorrow: boolean;
  is_auto_pay: boolean;
  payment_method_label: string | null;
  category: Bill['category'];
  is_paid: boolean;
  paid_at: string | null;
  is_subscription: boolean;
  cycle_interval: 'monthly' | 'yearly' | null;
  icon_name: string | null;
}

export interface BackendBillResponse {
  id: number;
  user_id?: number;
  client_id: string;
  merchant: string;
  amount: number;
  currency: string;
  due_date: string;
  due_badge_label?: string | null;
  is_due_tomorrow?: boolean;
  is_auto_pay?: boolean;
  payment_method_label?: string | null;
  category: string;
  is_paid: boolean;
  paid_at?: string | null;
  is_subscription?: boolean;
  cycle_interval?: 'monthly' | 'yearly' | null;
  icon_name?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface BackendSubscriptionCreatePayload {
  client_id: string;
  name: string;
  price_label: string | null;
  monthly_cost: number;
  currency: string;
  icon_type: SubscriptionService['iconType'];
  tone: SubscriptionService['tone'];
  is_active: boolean;
  cycle_interval: 'monthly' | 'yearly';
  billing_period_cost: number | null;
}

export interface BackendSubscriptionResponse {
  id: number;
  user_id?: number;
  client_id: string;
  name: string;
  price_label?: string | null;
  monthly_cost: number;
  currency: string;
  icon_type: string;
  tone: string;
  is_active: boolean;
  cycle_interval: 'monthly' | 'yearly';
  billing_period_cost?: number | null;
  created_at: string;
  updated_at?: string;
}

export interface BackendBudgetCreatePayload {
  client_id: string;
  name: string;
  limit_amount: number;
  currency: string;
  period: 'monthly' | 'weekly' | 'yearly';
  month_key: string | null;
  category: string | null;
}

export interface BackendBudgetResponse {
  id: number;
  user_id?: number;
  client_id: string;
  name: string;
  limit_amount: number;
  currency: string;
  period: 'monthly' | 'weekly' | 'yearly';
  month_key?: string | null;
  category?: string | null;
  spent_amount?: number;
  remaining_amount?: number;
  utilization_percentage?: number;
  is_over_budget?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface BackendFinanceSyncRequest {
  transactions: BackendTransactionCreatePayload[];
  deleted_transaction_client_ids: string[];
  bills: BackendBillCreatePayload[];
  deleted_bill_client_ids: string[];
  subscriptions: BackendSubscriptionCreatePayload[];
  deleted_subscription_client_ids: string[];
  budgets: BackendBudgetCreatePayload[];
  deleted_budget_client_ids: string[];
}

export interface BackendFinanceSyncResponse {
  transactions: BackendTransactionResponse[];
  deleted_transaction_client_ids: string[];
  bills: BackendBillResponse[];
  deleted_bill_client_ids: string[];
  subscriptions: BackendSubscriptionResponse[];
  deleted_subscription_client_ids: string[];
  budgets: BackendBudgetResponse[];
  deleted_budget_client_ids: string[];
}

const VALID_BILL_CATEGORIES = new Set<Bill['category']>([
  'utilities',
  'software',
  'fitness',
  'lifestyle',
]);
const VALID_SUB_ICONS = new Set<SubscriptionService['iconType']>([
  'audio',
  'movie',
  'bot',
  'cloud',
]);
const VALID_SUB_TONES = new Set<SubscriptionService['tone']>([
  'neutral',
  'coral',
  'lavender',
]);

function normalizeMonthKey(monthKey?: string | null): string | null {
  if (!monthKey) return null;
  const trimmed = monthKey.trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed) ? trimmed : null;
}

function normalizePositiveMoney(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return 0.01;
  }
  return Number(num.toFixed(2));
}

function normalizeNonNegativeMoney(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return 0;
  }
  return Number(num.toFixed(2));
}

export function transactionToCreatePayload(
  tx: Transaction
): BackendTransactionCreatePayload {
  return {
    client_id: tx.id,
    title: (tx.title || tx.merchant || 'Transaction').trim() || 'Transaction',
    merchant: tx.merchant ?? tx.title ?? null,
    subtitle: tx.subtitle ?? null,
    badge_label: tx.badgeLabel ?? null,
    amount: normalizePositiveMoney(tx.amount),
    currency: (tx.currency || 'USD').trim().toUpperCase(),
    category: (tx.category || 'General').trim() || 'General',
    transaction_type: tx.transactionType === 'credit' ? 'credit' : 'debit',
    date: (tx.date || 'Today, Just now').trim() || 'Today, Just now',
    month_key: normalizeMonthKey(tx.monthKey),
    week_bucket:
      tx.weekBucket && [1, 2, 3, 4].includes(tx.weekBucket)
        ? tx.weekBucket
        : null,
    icon_name: tx.iconName ?? null,
    is_today: Boolean(tx.isToday),
    is_cycle_aggregate: Boolean(tx.isCycleAggregate),
    linked_bill_id: tx.linkedBillId ?? null,
  };
}

export function transactionFromBackendResponse(
  remote: BackendTransactionResponse
): Transaction {
  return {
    id: remote.client_id,
    backendId: remote.id,
    syncStatus: 'synced',
    title: remote.title,
    merchant: remote.merchant ?? undefined,
    subtitle: remote.subtitle ?? undefined,
    badgeLabel: remote.badge_label ?? undefined,
    amount: Number(Number(remote.amount).toFixed(2)),
    currency: remote.currency || 'USD',
    category: remote.category || 'General',
    transactionType: remote.transaction_type === 'credit' ? 'credit' : 'debit',
    date: remote.date,
    monthKey: remote.month_key ?? undefined,
    weekBucket:
      remote.week_bucket && [1, 2, 3, 4].includes(remote.week_bucket)
        ? (remote.week_bucket as 1 | 2 | 3 | 4)
        : undefined,
    iconName: remote.icon_name ?? undefined,
    isToday: Boolean(remote.is_today),
    isCycleAggregate: Boolean(remote.is_cycle_aggregate),
    linkedBillId: remote.linked_bill_id ?? undefined,
    createdAt: remote.created_at,
    updatedAt: remote.updated_at || remote.created_at,
  };
}

export function billToCreatePayload(bill: Bill): BackendBillCreatePayload {
  const category = VALID_BILL_CATEGORIES.has(bill.category)
    ? bill.category
    : 'utilities';
  return {
    client_id: bill.id,
    merchant: (bill.merchant || 'Bill').trim() || 'Bill',
    amount: normalizePositiveMoney(bill.amount),
    currency: (bill.currency || 'USD').trim().toUpperCase(),
    due_date: (bill.dueDate || 'Due soon').trim() || 'Due soon',
    due_badge_label: bill.dueBadgeLabel ?? null,
    is_due_tomorrow: Boolean(bill.isDueTomorrow),
    is_auto_pay: Boolean(bill.isAutoPay),
    payment_method_label: bill.paymentMethodLabel ?? null,
    category,
    is_paid: Boolean(bill.isPaid),
    paid_at: bill.paidAt ?? null,
    is_subscription: Boolean(bill.isSubscription),
    cycle_interval: bill.cycleInterval ?? null,
    icon_name: bill.iconName ?? null,
  };
}

export function billFromBackendResponse(remote: BackendBillResponse): Bill {
  const category = VALID_BILL_CATEGORIES.has(remote.category as Bill['category'])
    ? (remote.category as Bill['category'])
    : 'utilities';
  return {
    id: remote.client_id,
    backendId: remote.id,
    syncStatus: 'synced',
    merchant: remote.merchant,
    amount: Number(Number(remote.amount).toFixed(2)),
    currency: remote.currency || 'USD',
    dueDate: remote.due_date,
    dueBadgeLabel: remote.due_badge_label ?? undefined,
    isDueTomorrow: Boolean(remote.is_due_tomorrow),
    isAutoPay: Boolean(remote.is_auto_pay),
    paymentMethodLabel: remote.payment_method_label ?? undefined,
    category,
    isPaid: Boolean(remote.is_paid),
    paidAt: remote.paid_at ?? undefined,
    isSubscription: Boolean(remote.is_subscription),
    cycleInterval: remote.cycle_interval ?? undefined,
    iconName: remote.icon_name ?? undefined,
    createdAt: remote.created_at,
    updatedAt: remote.updated_at || remote.created_at,
  };
}

export function subscriptionToCreatePayload(
  sub: SubscriptionService
): BackendSubscriptionCreatePayload {
  const iconType = VALID_SUB_ICONS.has(sub.iconType) ? sub.iconType : 'cloud';
  const tone = VALID_SUB_TONES.has(sub.tone) ? sub.tone : 'neutral';
  return {
    client_id: sub.id,
    name: (sub.name || 'Subscription').trim() || 'Subscription',
    price_label: sub.priceLabel ?? null,
    monthly_cost: normalizeNonNegativeMoney(sub.monthlyCost),
    currency: (sub.currency || 'USD').trim().toUpperCase(),
    icon_type: iconType,
    tone,
    is_active: sub.isActive !== false,
    cycle_interval: sub.cycleInterval === 'yearly' ? 'yearly' : 'monthly',
    billing_period_cost:
      sub.billingPeriodCost !== undefined && sub.billingPeriodCost !== null
        ? normalizeNonNegativeMoney(sub.billingPeriodCost)
        : null,
  };
}

export function subscriptionFromBackendResponse(
  remote: BackendSubscriptionResponse
): SubscriptionService {
  const iconType = VALID_SUB_ICONS.has(
    remote.icon_type as SubscriptionService['iconType']
  )
    ? (remote.icon_type as SubscriptionService['iconType'])
    : 'cloud';
  const tone = VALID_SUB_TONES.has(
    remote.tone as SubscriptionService['tone']
  )
    ? (remote.tone as SubscriptionService['tone'])
    : 'neutral';
  const cost = Number(Number(remote.monthly_cost).toFixed(2));
  return {
    id: remote.client_id,
    backendId: remote.id,
    syncStatus: 'synced',
    name: remote.name,
    priceLabel: remote.price_label || `$${cost.toFixed(2)}/mo`,
    monthlyCost: cost,
    currency: remote.currency || 'USD',
    iconType,
    tone,
    isActive: Boolean(remote.is_active),
    cycleInterval: remote.cycle_interval === 'yearly' ? 'yearly' : 'monthly',
    billingPeriodCost:
      remote.billing_period_cost !== undefined &&
      remote.billing_period_cost !== null
        ? Number(Number(remote.billing_period_cost).toFixed(2))
        : undefined,
    createdAt: remote.created_at,
    updatedAt: remote.updated_at || remote.created_at,
  };
}

export function budgetToCreatePayload(
  budget: FinanceBudget
): BackendBudgetCreatePayload {
  return {
    client_id: budget.id,
    name: (budget.name || 'Monthly Spend Target').trim() || 'Monthly Spend Target',
    limit_amount: normalizeNonNegativeMoney(budget.limitAmount),
    currency: (budget.currency || 'USD').trim().toUpperCase(),
    period:
      budget.period === 'weekly' || budget.period === 'yearly'
        ? budget.period
        : 'monthly',
    month_key: normalizeMonthKey(budget.monthKey),
    category: budget.category ?? null,
  };
}

export function budgetFromBackendResponse(
  remote: BackendBudgetResponse
): FinanceBudget {
  return {
    id: remote.client_id,
    backendId: remote.id,
    syncStatus: 'synced',
    name: remote.name,
    limitAmount: Number(Number(remote.limit_amount).toFixed(2)),
    currency: remote.currency || 'USD',
    period:
      remote.period === 'weekly' || remote.period === 'yearly'
        ? remote.period
        : 'monthly',
    monthKey: remote.month_key ?? undefined,
    category: remote.category ?? undefined,
    createdAt: remote.created_at,
    updatedAt: remote.updated_at || remote.created_at,
  };
}

export function classifyFinanceSyncError(error: unknown) {
  return classifySyncError(error, 'finance item');
}

export interface FinanceSyncBatchInput {
  transactions: Transaction[];
  deletedTransactionClientIds: string[];
  bills: Bill[];
  deletedBillClientIds: string[];
  subscriptions: SubscriptionService[];
  deletedSubscriptionClientIds: string[];
  budgets: FinanceBudget[];
  deletedBudgetClientIds: string[];
}

export interface FinanceSyncBatchResult {
  transactions: Transaction[];
  deletedTransactionClientIds: string[];
  bills: Bill[];
  deletedBillClientIds: string[];
  subscriptions: SubscriptionService[];
  deletedSubscriptionClientIds: string[];
  budgets: FinanceBudget[];
  deletedBudgetClientIds: string[];
}

export class FinanceService {
  constructor(private readonly transport: SyncApiTransport = apiClient) {}

  async fetchTransactions(): Promise<Transaction[]> {
    const res = await this.transport.get<BackendTransactionResponse[]>(
      API_ENDPOINTS.FINANCE_TRANSACTIONS
    );
    return (Array.isArray(res) ? res : []).map(transactionFromBackendResponse);
  }

  async upsertTransaction(tx: Transaction): Promise<Transaction> {
    const res = await this.transport.post<BackendTransactionResponse>(
      API_ENDPOINTS.FINANCE_TRANSACTIONS,
      transactionToCreatePayload(tx)
    );
    return transactionFromBackendResponse(res);
  }

  async patchTransactionByClientId(
    clientId: string,
    tx: Transaction
  ): Promise<Transaction> {
    const payload = transactionToCreatePayload(tx);
    try {
      const res = await this.transport.patch<BackendTransactionResponse>(
        API_ENDPOINTS.FINANCE_TRANSACTION_BY_CLIENT_ID(clientId),
        payload
      );
      return transactionFromBackendResponse(res);
    } catch (err) {
      if (classifyFinanceSyncError(err).category === 'not_found') {
        return this.upsertTransaction(tx);
      }
      throw err;
    }
  }

  async deleteTransactionByClientId(clientId: string): Promise<void> {
    await this.transport.delete(
      API_ENDPOINTS.FINANCE_TRANSACTION_BY_CLIENT_ID(clientId)
    );
  }

  async fetchBills(): Promise<Bill[]> {
    const res = await this.transport.get<BackendBillResponse[]>(
      API_ENDPOINTS.FINANCE_BILLS
    );
    return (Array.isArray(res) ? res : []).map(billFromBackendResponse);
  }

  async upsertBill(bill: Bill): Promise<Bill> {
    const res = await this.transport.post<BackendBillResponse>(
      API_ENDPOINTS.FINANCE_BILLS,
      billToCreatePayload(bill)
    );
    return billFromBackendResponse(res);
  }

  async patchBillByClientId(clientId: string, bill: Bill): Promise<Bill> {
    const payload = billToCreatePayload(bill);
    try {
      const res = await this.transport.patch<BackendBillResponse>(
        API_ENDPOINTS.FINANCE_BILL_BY_CLIENT_ID(clientId),
        payload
      );
      return billFromBackendResponse(res);
    } catch (err) {
      if (classifyFinanceSyncError(err).category === 'not_found') {
        return this.upsertBill(bill);
      }
      throw err;
    }
  }

  async deleteBillByClientId(clientId: string): Promise<void> {
    await this.transport.delete(
      API_ENDPOINTS.FINANCE_BILL_BY_CLIENT_ID(clientId)
    );
  }

  async fetchSubscriptions(): Promise<SubscriptionService[]> {
    const res = await this.transport.get<BackendSubscriptionResponse[]>(
      API_ENDPOINTS.FINANCE_SUBSCRIPTIONS
    );
    return (Array.isArray(res) ? res : []).map(subscriptionFromBackendResponse);
  }

  async upsertSubscription(
    sub: SubscriptionService
  ): Promise<SubscriptionService> {
    const res = await this.transport.post<BackendSubscriptionResponse>(
      API_ENDPOINTS.FINANCE_SUBSCRIPTIONS,
      subscriptionToCreatePayload(sub)
    );
    return subscriptionFromBackendResponse(res);
  }

  async patchSubscriptionByClientId(
    clientId: string,
    sub: SubscriptionService
  ): Promise<SubscriptionService> {
    const payload = subscriptionToCreatePayload(sub);
    try {
      const res = await this.transport.patch<BackendSubscriptionResponse>(
        API_ENDPOINTS.FINANCE_SUBSCRIPTION_BY_CLIENT_ID(clientId),
        payload
      );
      return subscriptionFromBackendResponse(res);
    } catch (err) {
      if (classifyFinanceSyncError(err).category === 'not_found') {
        return this.upsertSubscription(sub);
      }
      throw err;
    }
  }

  async deleteSubscriptionByClientId(clientId: string): Promise<void> {
    await this.transport.delete(
      API_ENDPOINTS.FINANCE_SUBSCRIPTION_BY_CLIENT_ID(clientId)
    );
  }

  async fetchBudgets(): Promise<FinanceBudget[]> {
    const res = await this.transport.get<BackendBudgetResponse[]>(
      API_ENDPOINTS.FINANCE_BUDGETS
    );
    return (Array.isArray(res) ? res : []).map(budgetFromBackendResponse);
  }

  async upsertBudget(budget: FinanceBudget): Promise<FinanceBudget> {
    const res = await this.transport.post<BackendBudgetResponse>(
      API_ENDPOINTS.FINANCE_BUDGETS,
      budgetToCreatePayload(budget)
    );
    return budgetFromBackendResponse(res);
  }

  async syncFinanceBatch(
    input: FinanceSyncBatchInput
  ): Promise<FinanceSyncBatchResult> {
    const request: BackendFinanceSyncRequest = {
      transactions: input.transactions.map(transactionToCreatePayload),
      deleted_transaction_client_ids: input.deletedTransactionClientIds,
      bills: input.bills.map(billToCreatePayload),
      deleted_bill_client_ids: input.deletedBillClientIds,
      subscriptions: input.subscriptions.map(subscriptionToCreatePayload),
      deleted_subscription_client_ids: input.deletedSubscriptionClientIds,
      budgets: input.budgets.map(budgetToCreatePayload),
      deleted_budget_client_ids: input.deletedBudgetClientIds,
    };

    const res = await this.transport.post<BackendFinanceSyncResponse>(
      API_ENDPOINTS.FINANCE_SYNC,
      request
    );

    return {
      transactions: (res.transactions || []).map(transactionFromBackendResponse),
      deletedTransactionClientIds: res.deleted_transaction_client_ids || [],
      bills: (res.bills || []).map(billFromBackendResponse),
      deletedBillClientIds: res.deleted_bill_client_ids || [],
      subscriptions: (res.subscriptions || []).map(
        subscriptionFromBackendResponse
      ),
      deletedSubscriptionClientIds: res.deleted_subscription_client_ids || [],
      budgets: (res.budgets || []).map(budgetFromBackendResponse),
      deletedBudgetClientIds: res.deleted_budget_client_ids || [],
    };
  }
}

export const financeService = new FinanceService();
