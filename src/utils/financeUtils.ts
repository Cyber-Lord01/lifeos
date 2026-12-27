import { Transaction, Bill, SubscriptionService } from '../types';
import { CURRENCY_SYMBOL_MAP, getActiveCurrency } from './currencyUtils';

export interface CurrencyFormatOptions {
  currency?: string;
  locale?: string;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

const DEFAULT_LOCALE = 'en-US';

const CURRENCY_SYMBOLS: Record<string, string> = {
  ...CURRENCY_SYMBOL_MAP,
};

/**
 * Centralised currency formatter supporting configurable currency codes and locales.
 */
export function formatCurrency(
  amount: number,
  options: CurrencyFormatOptions = {}
): string {
  const {
    currency = getActiveCurrency(),
    locale = DEFAULT_LOCALE,
    minimumFractionDigits = 2,
    maximumFractionDigits = 2,
  } = options;

  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const absVal = Math.abs(safeAmount);
  const symbol = CURRENCY_SYMBOLS[currency] || '$';
  const formattedNumber = absVal.toLocaleString(locale, {
    minimumFractionDigits,
    maximumFractionDigits,
  });

  return safeAmount < 0 ? `-${symbol}${formattedNumber}` : `${symbol}${formattedNumber}`;
}

/**
 * Formats integer / whole-dollar cash-flow summary values (e.g. +$5,850, -$2,480, +$3,370).
 */
export function formatSignedWholeCurrency(
  amount: number,
  signMode: 'plus' | 'minus' | 'auto' = 'auto',
  currency: string = getActiveCurrency(),
  locale: string = DEFAULT_LOCALE
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const absRounded = Math.round(Math.abs(safeAmount));
  const symbol = CURRENCY_SYMBOLS[currency] || '$';
  const formattedNumber = absRounded.toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  if (signMode === 'plus') {
    return `+${symbol}${formattedNumber}`;
  }
  if (signMode === 'minus') {
    return `−${symbol}${formattedNumber}`;
  }
  if (safeAmount > 0) {
    return `+${symbol}${formattedNumber}`;
  }
  if (safeAmount < 0) {
    return `−${symbol}${formattedNumber}`;
  }
  return `${symbol}0`;
}

/**
 * Formats individual transaction amounts with explicit sign (e.g. -$64.20, +$2,925.00).
 */
export function formatTransactionAmount(
  amount: number,
  transactionType: 'debit' | 'credit',
  currency: string = getActiveCurrency(),
  locale: string = DEFAULT_LOCALE
): string {
  const safeAmount = Math.abs(Number.isFinite(amount) ? amount : 0);
  const symbol = CURRENCY_SYMBOLS[currency] || '$';
  const formattedNumber = safeAmount.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return transactionType === 'credit'
    ? `+${symbol}${formattedNumber}`
    : `−${symbol}${formattedNumber}`;
}

export interface MonthlyFinancialSummary {
  monthKey: string;
  monthlyBudget: number;
  monthlySpending: number;
  monthlyIncome: number;
  netSavings: number;
  remainingBudget: number;
  isOverBudget: boolean;
  budgetPercentage: number;
  progressBarPercent: number;
  weeklySpending: [number, number, number, number];
  weeklyAverage: number;
  eligibleTransactions: Transaction[];
  recentVisibleTransactions: Transaction[];
}

/**
 * Deterministic monthly financial calculation engine.
 * - Monthly spending = sum of eligible debit transactions in selected month.
 * - Remaining budget = Monthly budget - Monthly spending.
 * - Budget percentage = Monthly spending / Monthly budget * 100 (handles zero budget safely).
 * - Separates seed/underlying records from presentation.
 */
export function calculateMonthlyFinancials(
  transactions: Transaction[],
  monthKey: string,
  monthlyBudget: number
): MonthlyFinancialSummary {
  const safeBudget = Math.max(0, Number.isFinite(monthlyBudget) ? monthlyBudget : 0);

  const eligibleTransactions = transactions.filter(
    (tx) => (tx.monthKey || '2024-10') === monthKey
  );

  const recentVisibleTransactions = eligibleTransactions.filter(
    (tx) => !tx.isCycleAggregate
  );

  const monthlySpending = Number(
    eligibleTransactions
      .filter((tx) => tx.transactionType === 'debit')
      .reduce((sum, tx) => sum + tx.amount, 0)
      .toFixed(2)
  );

  const monthlyIncome = Number(
    eligibleTransactions
      .filter((tx) => tx.transactionType === 'credit')
      .reduce((sum, tx) => sum + tx.amount, 0)
      .toFixed(2)
  );

  const netSavings = Number((monthlyIncome - monthlySpending).toFixed(2));
  const remainingBudget = Number((safeBudget - monthlySpending).toFixed(2));
  const isOverBudget =
    remainingBudget < 0 || (safeBudget === 0 && monthlySpending > 0);

  let budgetPercentage = 0;
  if (safeBudget > 0) {
    budgetPercentage = Math.round((monthlySpending / safeBudget) * 100);
  } else if (monthlySpending > 0) {
    budgetPercentage = 100;
  }

  const progressBarPercent = Math.min(100, Math.max(0, budgetPercentage));

  const w1 = Math.round(
    eligibleTransactions
      .filter((tx) => tx.transactionType === 'debit' && tx.weekBucket === 1)
      .reduce((s, tx) => s + tx.amount, 0)
  );
  const w2 = Math.round(
    eligibleTransactions
      .filter((tx) => tx.transactionType === 'debit' && tx.weekBucket === 2)
      .reduce((s, tx) => s + tx.amount, 0)
  );
  const w3 = Math.round(
    eligibleTransactions
      .filter((tx) => tx.transactionType === 'debit' && tx.weekBucket === 3)
      .reduce((s, tx) => s + tx.amount, 0)
  );
  const w4 = Math.round(
    eligibleTransactions
      .filter(
        (tx) =>
          tx.transactionType === 'debit' &&
          (tx.weekBucket === 4 || tx.weekBucket === undefined)
      )
      .reduce((s, tx) => s + tx.amount, 0)
  );

  const weeklyAverage =
    monthlySpending > 0 ? Math.round(monthlySpending / 4) : 0;

  return {
    monthKey,
    monthlyBudget: safeBudget,
    monthlySpending,
    monthlyIncome,
    netSavings,
    remainingBudget,
    isOverBudget,
    budgetPercentage,
    progressBarPercent,
    weeklySpending: [w1, w2, w3, w4],
    weeklyAverage,
    eligibleTransactions,
    recentVisibleTransactions,
  };
}

/**
 * Calculates unpaid vs paid bill counts without double-counting.
 */
export function calculateBillsSummary(bills: Bill[]) {
  const unpaidBills = bills.filter((b) => !b.isPaid);
  const paidBills = bills.filter((b) => b.isPaid);
  const unpaidTotal = Number(
    unpaidBills.reduce((s, b) => s + b.amount, 0).toFixed(2)
  );

  return {
    unpaidBills,
    paidBills,
    unpaidCount: unpaidBills.length,
    totalCount: bills.length,
    unpaidTotal,
  };
}

export interface SubscriptionsSummary {
  activeCount: number;
  totalCount: number;
  monthlyRecurringCost: number;
  formattedMonthlyCost: string;
}

/**
 * Derives active subscription count and normalized recurring monthly cost
 * strictly from actual subscription records, handling inactive services and billing cycles.
 */
export function calculateSubscriptionsSummary(
  subscriptions: SubscriptionService[]
): SubscriptionsSummary {
  if (!Array.isArray(subscriptions)) {
    return {
      activeCount: 0,
      totalCount: 0,
      monthlyRecurringCost: 0,
      formattedMonthlyCost: '$0.00',
    };
  }

  const activeSubs = subscriptions.filter((s) => s.isActive !== false);
  const monthlyRecurringCost = Number(
    activeSubs
      .reduce((sum, sub) => {
        const cost = Number(sub.monthlyCost);
        const validCost = Number.isFinite(cost) && cost > 0 ? cost : 0;
        if (sub.cycleInterval === 'yearly') {
          const periodCost = Number(sub.billingPeriodCost);
          const normalized =
            Number.isFinite(periodCost) && periodCost > 0 ? periodCost / 12 : validCost;
          return sum + normalized;
        }
        return sum + validCost;
      }, 0)
      .toFixed(2)
  );

  return {
    activeCount: activeSubs.length,
    totalCount: subscriptions.length,
    monthlyRecurringCost,
    formattedMonthlyCost: formatCurrency(monthlyRecurringCost, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  };
}

/**
 * 1. Pay Bill: Creates exactly one linked debit transaction and marks bill as paid.
 * Idempotent: If bill is already paid or a linked transaction already exists, does not duplicate.
 */
export function executePayBill(
  bills: Bill[],
  transactions: Transaction[],
  billId: string
): {
  bills: Bill[];
  transactions: Transaction[];
  createdTransaction: Transaction | null;
} {
  const targetBill = bills.find((b) => b.id === billId);
  if (!targetBill) {
    return { bills, transactions, createdTransaction: null };
  }

  const existingTx = transactions.find(
    (tx) => tx.linkedBillId === billId || tx.id === `tx-bill-${billId}`
  );

  // If already paid and transaction exists, do nothing (prevent duplicate payments)
  if (targetBill.isPaid && existingTx) {
    return { bills, transactions, createdTransaction: null };
  }

  const updatedBills = bills.map((b) =>
    b.id === billId
      ? {
          ...b,
          isPaid: true,
          paidAt: b.paidAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
      : b
  );

  if (existingTx) {
    return { bills: updatedBills, transactions, createdTransaction: null };
  }

  const newTx: Transaction = {
    id: `tx-bill-${billId}`,
    title: targetBill.merchant,
    merchant: targetBill.merchant,
    subtitle: `${targetBill.category.toUpperCase()} · Paid Bill`,
    amount: targetBill.amount,
    currency: targetBill.currency || 'USD',
    category: targetBill.category === 'utilities' ? 'Utilities' : 'Bills & Subscriptions',
    transactionType: 'debit',
    date: 'Today, Paid Bill',
    monthKey: '2024-10',
    weekBucket: 4,
    iconName: targetBill.iconName === 'bolt' ? 'bolt' : 'cart',
    isToday: true,
    linkedBillId: billId,
  };

  return {
    bills: updatedBills,
    transactions: [newTx, ...transactions],
    createdTransaction: newTx,
  };
}

/**
 * 2. Update Bill: Synchronizes linked payment transactions when a bill is modified.
 * - If amount/merchant/category changes, updates the linked transaction.
 * - If isPaid becomes false, removes the linked payment transaction.
 * - If isPaid becomes true, ensures the linked transaction exists.
 */
export function executeUpdateBill(
  bills: Bill[],
  transactions: Transaction[],
  billId: string,
  updates: Partial<Bill>
): { bills: Bill[]; transactions: Transaction[] } {
  const targetBill = bills.find((b) => b.id === billId);
  if (!targetBill) {
    return { bills, transactions };
  }

  const updatedBill: Bill = {
    ...targetBill,
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  const updatedBills = bills.map((b) => (b.id === billId ? updatedBill : b));

  const existingTx = transactions.find(
    (tx) => tx.linkedBillId === billId || tx.id === `tx-bill-${billId}`
  );

  // Case A: Bill payment unmarked (isPaid turned to false)
  if (updates.isPaid === false) {
    const remainingTransactions = transactions.filter(
      (tx) => tx.linkedBillId !== billId && tx.id !== `tx-bill-${billId}`
    );
    return { bills: updatedBills, transactions: remainingTransactions };
  }

  // Case B: Bill was paid, and properties (amount, merchant, category) changed
  if (updatedBill.isPaid && existingTx) {
    const updatedTransactions = transactions.map((tx) => {
      if (tx.linkedBillId === billId || tx.id === `tx-bill-${billId}`) {
        return {
          ...tx,
          title: updates.merchant !== undefined ? updates.merchant : tx.title,
          merchant: updates.merchant !== undefined ? updates.merchant : tx.merchant,
          amount: updates.amount !== undefined ? updates.amount : tx.amount,
          category:
            updates.category !== undefined
              ? updates.category === 'utilities'
                ? 'Utilities'
                : 'Bills & Subscriptions'
              : tx.category,
        };
      }
      return tx;
    });
    return { bills: updatedBills, transactions: updatedTransactions };
  }

  // Case C: Bill marked paid via updates, but no transaction exists yet
  if (updates.isPaid === true && !existingTx) {
    const newTx: Transaction = {
      id: `tx-bill-${billId}`,
      title: updatedBill.merchant,
      merchant: updatedBill.merchant,
      subtitle: `${updatedBill.category.toUpperCase()} · Paid Bill`,
      amount: updatedBill.amount,
      currency: updatedBill.currency || 'USD',
      category: updatedBill.category === 'utilities' ? 'Utilities' : 'Bills & Subscriptions',
      transactionType: 'debit',
      date: 'Today, Paid Bill',
      monthKey: '2024-10',
      weekBucket: 4,
      iconName: updatedBill.iconName === 'bolt' ? 'bolt' : 'cart',
      isToday: true,
      linkedBillId: billId,
    };
    return { bills: updatedBills, transactions: [newTx, ...transactions] };
  }

  return { bills: updatedBills, transactions };
}

/**
 * 3. Delete Bill: Removes the bill AND removes any orphaned linked transaction.
 */
export function executeDeleteBill(
  bills: Bill[],
  transactions: Transaction[],
  billId: string
): { bills: Bill[]; transactions: Transaction[] } {
  const remainingBills = bills.filter((b) => b.id !== billId);
  const remainingTransactions = transactions.filter(
    (tx) => tx.linkedBillId !== billId && tx.id !== `tx-bill-${billId}`
  );
  return { bills: remainingBills, transactions: remainingTransactions };
}

/**
 * 4. Delete Transaction: If the deleted transaction was linked to a paid bill,
 * automatically reverts that bill's isPaid status to false.
 */
export function executeDeleteTransaction(
  bills: Bill[],
  transactions: Transaction[],
  transactionId: string
): { bills: Bill[]; transactions: Transaction[] } {
  const targetTx = transactions.find((tx) => tx.id === transactionId);
  const remainingTransactions = transactions.filter((tx) => tx.id !== transactionId);

  if (!targetTx) {
    return { bills, transactions: remainingTransactions };
  }

  const linkedBillId =
    targetTx.linkedBillId ||
    (targetTx.id.startsWith('tx-bill-') ? targetTx.id.replace('tx-bill-', '') : null);

  if (linkedBillId) {
    const updatedBills = bills.map((b) =>
      b.id === linkedBillId
        ? {
            ...b,
            isPaid: false,
            paidAt: undefined,
            updatedAt: new Date().toISOString(),
          }
        : b
    );
    return { bills: updatedBills, transactions: remainingTransactions };
  }

  return { bills, transactions: remainingTransactions };
}

/**
 * 5. Update Transaction: If linked transaction amount or merchant changes, synchronizes the linked bill.
 */
export function executeUpdateTransaction(
  bills: Bill[],
  transactions: Transaction[],
  transactionId: string,
  updates: Partial<Transaction>
): { bills: Bill[]; transactions: Transaction[] } {
  const updatedTransactions = transactions.map((tx) =>
    tx.id === transactionId ? { ...tx, ...updates } : tx
  );

  const targetTx = transactions.find((tx) => tx.id === transactionId);
  if (!targetTx) {
    return { bills, transactions: updatedTransactions };
  }

  const linkedBillId =
    targetTx.linkedBillId ||
    (targetTx.id.startsWith('tx-bill-') ? targetTx.id.replace('tx-bill-', '') : null);

  if (linkedBillId && (updates.amount !== undefined || updates.merchant !== undefined)) {
    const updatedBills = bills.map((b) => {
      if (b.id === linkedBillId) {
        return {
          ...b,
          amount: updates.amount !== undefined ? updates.amount : b.amount,
          merchant: updates.merchant !== undefined ? updates.merchant : b.merchant,
          updatedAt: new Date().toISOString(),
        };
      }
      return b;
    });
    return { bills: updatedBills, transactions: updatedTransactions };
  }

  return { bills, transactions: updatedTransactions };
}
