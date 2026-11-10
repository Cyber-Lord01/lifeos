import { Transaction, Bill } from '../types';

export interface CurrencyFormatOptions {
  currency?: string;
  locale?: string;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

const DEFAULT_CURRENCY = 'USD';
const DEFAULT_LOCALE = 'en-US';

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
};

/**
 * Centralised currency formatter supporting configurable currency codes and locales.
 */
export function formatCurrency(
  amount: number,
  options: CurrencyFormatOptions = {}
): string {
  const {
    currency = DEFAULT_CURRENCY,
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
  currency: string = DEFAULT_CURRENCY,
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
  currency: string = DEFAULT_CURRENCY,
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
