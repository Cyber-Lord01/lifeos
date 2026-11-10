const test = require('node:test');
const assert = require('node:assert');

const {
  formatCurrency,
  formatSignedWholeCurrency,
  calculateMonthlyFinancials,
  calculateSubscriptionsSummary,
  executePayBill,
  executeUpdateBill,
  executeDeleteBill,
  executeDeleteTransaction,
  executeUpdateTransaction,
} = require('../build-tests/src/utils/financeUtils');

test('Financial Integrity & Subscriptions Suite', async (t) => {
  const sampleBill = {
    id: 'bill-nordic-1',
    merchant: 'Nordic Clean Energy',
    amount: 145.50,
    currency: 'USD',
    dueDate: 'Oct 28',
    category: 'utilities',
    isPaid: false,
    iconName: 'bolt',
  };

  const sampleTx = {
    id: 'tx-groceries-1',
    title: 'Whole Foods Market',
    merchant: 'Whole Foods Market',
    amount: 86.40,
    currency: 'USD',
    category: 'Groceries',
    transactionType: 'debit',
    date: 'Oct 24, 2024',
    monthKey: '2024-10',
    weekBucket: 4,
    iconName: 'cart',
    isToday: true,
  };

  await t.test('executePayBill: marks bill as paid and creates linked debit transaction', () => {
    const bills = [sampleBill];
    const transactions = [sampleTx];

    const result = executePayBill(bills, transactions, 'bill-nordic-1');

    // 1. Bill should be marked paid
    const updatedBill = result.bills.find((b) => b.id === 'bill-nordic-1');
    assert.ok(updatedBill);
    assert.strictEqual(updatedBill.isPaid, true);

    // 2. Exactly one linked transaction created
    assert.strictEqual(result.transactions.length, 2);
    const createdTx = result.transactions.find((tx) => tx.linkedBillId === 'bill-nordic-1');
    assert.ok(createdTx);
    assert.strictEqual(createdTx.amount, 145.50);
    assert.strictEqual(createdTx.merchant, 'Nordic Clean Energy');
    assert.strictEqual(createdTx.transactionType, 'debit');
    assert.strictEqual(createdTx.linkedBillId, 'bill-nordic-1');
  });

  await t.test('executePayBill is idempotent: duplicate payments do not create duplicate transactions', () => {
    const bills = [sampleBill];
    const transactions = [sampleTx];

    // First payment
    const step1 = executePayBill(bills, transactions, 'bill-nordic-1');
    assert.strictEqual(step1.transactions.length, 2);

    // Repeated payment attempt on the now-paid bill
    const step2 = executePayBill(step1.bills, step1.transactions, 'bill-nordic-1');
    assert.strictEqual(step2.transactions.length, 2, 'Should not add a second payment transaction');
    assert.strictEqual(step2.createdTransaction, null);
  });

  await t.test('executeUpdateBill: modifying paid bill amount syncs linked transaction', () => {
    // Start with paid bill and linked transaction
    const initial = executePayBill([sampleBill], [sampleTx], 'bill-nordic-1');

    // Edit bill amount from 145.50 to 160.00
    const updated = executeUpdateBill(initial.bills, initial.transactions, 'bill-nordic-1', {
      amount: 160.00,
      merchant: 'Nordic Clean Energy Plus',
    });

    const bill = updated.bills.find((b) => b.id === 'bill-nordic-1');
    const tx = updated.transactions.find((t) => t.linkedBillId === 'bill-nordic-1');

    assert.strictEqual(bill.amount, 160.00);
    assert.strictEqual(tx.amount, 160.00);
    assert.strictEqual(tx.merchant, 'Nordic Clean Energy Plus');
  });

  await t.test('executeUpdateBill: unmarking isPaid removes linked payment transaction', () => {
    const initial = executePayBill([sampleBill], [sampleTx], 'bill-nordic-1');
    assert.strictEqual(initial.transactions.length, 2);

    const reverted = executeUpdateBill(initial.bills, initial.transactions, 'bill-nordic-1', {
      isPaid: false,
    });

    assert.strictEqual(reverted.bills[0].isPaid, false);
    assert.strictEqual(reverted.transactions.length, 1);
    assert.strictEqual(reverted.transactions[0].id, 'tx-groceries-1');
  });

  await t.test('executeDeleteBill: deleting a bill cleans up its linked transaction without orphaned records', () => {
    const initial = executePayBill([sampleBill], [sampleTx], 'bill-nordic-1');
    assert.strictEqual(initial.bills.length, 1);
    assert.strictEqual(initial.transactions.length, 2);

    const afterDelete = executeDeleteBill(initial.bills, initial.transactions, 'bill-nordic-1');
    assert.strictEqual(afterDelete.bills.length, 0);
    assert.strictEqual(afterDelete.transactions.length, 1);
    assert.strictEqual(afterDelete.transactions[0].id, 'tx-groceries-1');
  });

  await t.test('executeDeleteTransaction: deleting linked transaction reverts bill isPaid status to false', () => {
    const initial = executePayBill([sampleBill], [sampleTx], 'bill-nordic-1');
    const linkedTx = initial.transactions.find((tx) => tx.linkedBillId === 'bill-nordic-1');

    const afterTxDelete = executeDeleteTransaction(initial.bills, initial.transactions, linkedTx.id);

    const bill = afterTxDelete.bills.find((b) => b.id === 'bill-nordic-1');
    assert.ok(bill);
    assert.strictEqual(bill.isPaid, false, 'Bill isPaid must revert to false when linked transaction is deleted');
  });

  await t.test('calculateSubscriptionsSummary: accurately counts active subscriptions and calculates normalized monthly cost', () => {
    const subs = [
      { id: 's1', name: 'Spotify HiFi', monthlyCost: 11.99, isActive: true, cycleInterval: 'monthly' },
      { id: 's2', name: 'Claude Pro', monthlyCost: 20.00, isActive: true, cycleInterval: 'monthly' },
      { id: 's3', name: 'Gym Annual', monthlyCost: 30.00, billingPeriodCost: 360.00, isActive: true, cycleInterval: 'yearly' },
      { id: 's4', name: 'Netflix 4K', monthlyCost: 22.99, isActive: false, cycleInterval: 'monthly' }, // Paused
    ];

    const summary = calculateSubscriptionsSummary(subs);
    assert.strictEqual(summary.totalCount, 4);
    assert.strictEqual(summary.activeCount, 3);
    // 11.99 + 20.00 + (360 / 12 = 30) = 61.99
    assert.strictEqual(summary.monthlyRecurringCost, 61.99);
    assert.strictEqual(summary.formattedMonthlyCost, '$61.99');
  });

  await t.test('calculateMonthlyFinancials: computes correct monthly spending, income, and net savings', () => {
    const transactions = [
      { id: 't1', amount: 5850.00, transactionType: 'credit', monthKey: '2024-10' },
      { id: 't2', amount: 1200.00, transactionType: 'debit', monthKey: '2024-10' },
      { id: 't3', amount: 800.00, transactionType: 'debit', monthKey: '2024-10' },
      { id: 't4', amount: 500.00, transactionType: 'debit', monthKey: '2024-09' }, // Previous month
    ];

    const financials = calculateMonthlyFinancials(transactions, '2024-10', 3800);
    assert.strictEqual(financials.monthlyIncome, 5850.00);
    assert.strictEqual(financials.monthlySpending, 2000.00);
    assert.strictEqual(financials.netSavings, 3850.00);
    assert.strictEqual(financials.remainingBudget, 1800.00);
    assert.strictEqual(financials.budgetPercentage, 53);
    assert.strictEqual(financials.isOverBudget, false);
  });
});
