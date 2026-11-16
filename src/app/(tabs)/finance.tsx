import React, { useState, useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors, Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { Transaction, Bill, SubscriptionService } from '../../types';
import { calculateMonthlyFinancials } from '../../utils/financeUtils';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { FinanceTopBar } from '../../components/finance/FinanceTopBar';
import {
  FinancePeriodHeader,
  FinanceMonthKey,
  FINANCE_MONTH_OPTIONS,
} from '../../components/finance/FinancePeriodHeader';
import { SpendingOverviewCard } from '../../components/finance/SpendingOverviewCard';
import { WeeklyDistributionCard } from '../../components/finance/WeeklyDistributionCard';
import { UpcomingBillsSection } from '../../components/finance/UpcomingBillsSection';
import { SubscriptionsRibbonSection } from '../../components/finance/SubscriptionsRibbonSection';
import { RecentTransactionsSection } from '../../components/finance/RecentTransactionsSection';
import { MindfulSpendingNoteCard } from '../../components/finance/MindfulSpendingNoteCard';
import {
  FinanceCategoryTabs,
  FinanceCategoryTab,
} from '../../components/finance/FinanceCategoryTabs';
import { FinanceBudgetSection } from '../../components/finance/FinanceBudgetSection';
import {
  TransactionEditorModal,
  BillEditorModal,
  BudgetTargetModal,
  SubscriptionEditorModal,
} from '../../components/finance/FinanceActionModals';

export default function FinanceScreen() {
  const router = useRouter();
  const {
    bills,
    transactions,
    subscriptions,
    budgetLimit,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    addBill,
    updateBill,
    deleteBill,
    payBill,
    addSubscription,
    updateSubscription,
    deleteSubscription,
    toggleSubscriptionStatus,
    setBudgetLimit,
  } = useLifeOS();

  const [selectedMonth, setSelectedMonth] =
    useState<FinanceMonthKey>('2024-10');
  const [activeCategory, setActiveCategory] =
    useState<FinanceCategoryTab>('overview');

  const [txModalVisible, setTxModalVisible] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [billModalVisible, setBillModalVisible] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);

  const [subModalVisible, setSubModalVisible] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionService | null>(null);

  const [budgetModalVisible, setBudgetModalVisible] = useState(false);

  const monthSummary = useMemo(
    () =>
      calculateMonthlyFinancials(transactions, selectedMonth, budgetLimit),
    [transactions, selectedMonth, budgetLimit]
  );

  const selectedMonthMeta =
    FINANCE_MONTH_OPTIONS.find((m) => m.key === selectedMonth) ||
    FINANCE_MONTH_OPTIONS[0];

  const handleOpenAddTx = () => {
    setEditingTx(null);
    setTxModalVisible(true);
  };

  const handleOpenEditTx = (tx: Transaction) => {
    setEditingTx(tx);
    setTxModalVisible(true);
  };

  const handleOpenAddBill = () => {
    setEditingBill(null);
    setBillModalVisible(true);
  };

  const handleOpenEditBill = (bill: Bill) => {
    setEditingBill(bill);
    setBillModalVisible(true);
  };

  const handleOpenAddSub = () => {
    setEditingSub(null);
    setSubModalVisible(true);
  };

  const handleOpenEditSub = (sub: SubscriptionService) => {
    setEditingSub(sub);
    setSubModalVisible(true);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.rootContainer}>
        {/* 1. Sticky Top App Bar */}
        <FinanceTopBar
          onProfilePress={() => router.push('/(tabs)/profile' as any)}
        />

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* 2. Period Selector & Calm Heading */}
          <FinancePeriodHeader
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
          />

          {/* 2b. Category Switcher Pills */}
          <FinanceCategoryTabs
            activeTab={activeCategory}
            onSelectTab={setActiveCategory}
            counts={{
              bills: bills.length,
              transactions: monthSummary.eligibleTransactions.length,
              subscriptions: subscriptions.length,
            }}
          />

          {activeCategory === 'overview' && (
            <>
              {/* 3. Monthly Spending Overview & Cash Flow Metrics Card */}
              <SpendingOverviewCard
                summary={monthSummary}
                daysLeftLabel={selectedMonthMeta.daysLeftLabel}
                onEditBudgetPress={() => setBudgetModalVisible(true)}
              />

              {/* 4. Weekly Distribution Velocity Chart Card */}
              <WeeklyDistributionCard
                weeklySpending={monthSummary.weeklySpending}
                weeklyAverage={monthSummary.weeklyAverage}
                cycleRangeLabel={selectedMonthMeta.cycleRangeLabel}
              />

              {/* 5. Upcoming Bills & Fixed Commitments */}
              <UpcomingBillsSection
                bills={bills}
                onSelectBill={handleOpenEditBill}
                onAddBillPress={handleOpenAddBill}
              />

              {/* 6. Active Subscriptions Horizontal Ribbon */}
              <SubscriptionsRibbonSection
                subscriptions={subscriptions}
                onSelectSubscription={handleOpenEditSub}
                onAddSubscriptionPress={handleOpenAddSub}
              />

              {/* 7. Recent Transactions Feed */}
              <RecentTransactionsSection
                recentTransactions={monthSummary.recentVisibleTransactions}
                allMonthTransactions={monthSummary.eligibleTransactions}
                onSelectTransaction={handleOpenEditTx}
                onAddTransactionPress={handleOpenAddTx}
              />

              {/* 8. Reflective Mindful Spending AI Note */}
              <MindfulSpendingNoteCard />
            </>
          )}

          {activeCategory === 'bills' && (
            <UpcomingBillsSection
              bills={bills}
              onSelectBill={handleOpenEditBill}
              onAddBillPress={handleOpenAddBill}
              isFocusedView
            />
          )}

          {activeCategory === 'transactions' && (
            <RecentTransactionsSection
              recentTransactions={monthSummary.recentVisibleTransactions}
              allMonthTransactions={monthSummary.eligibleTransactions}
              onSelectTransaction={handleOpenEditTx}
              onAddTransactionPress={handleOpenAddTx}
              isFocusedView
            />
          )}

          {activeCategory === 'subscriptions' && (
            <SubscriptionsRibbonSection
              subscriptions={subscriptions}
              onSelectSubscription={handleOpenEditSub}
              onAddSubscriptionPress={handleOpenAddSub}
              isFocusedView
            />
          )}

          {activeCategory === 'budgets' && (
            <FinanceBudgetSection
              summary={monthSummary}
              daysLeftLabel={selectedMonthMeta.daysLeftLabel}
              bills={bills}
              subscriptions={subscriptions}
              onEditBudgetPress={() => setBudgetModalVisible(true)}
            />
          )}
        </ScrollView>

        {/* Floating Copilot Trigger Pill */}
        <FloatingCopilotPill />

        {/* Modals for Transactions, Bills & Budget Target */}
        <TransactionEditorModal
          visible={txModalVisible}
          editingTx={editingTx}
          selectedMonthKey={selectedMonth}
          onClose={() => setTxModalVisible(false)}
          onSaveNew={addTransaction}
          onSaveEdit={updateTransaction}
          onDelete={deleteTransaction}
        />

        <BillEditorModal
          visible={billModalVisible}
          editingBill={editingBill}
          onClose={() => setBillModalVisible(false)}
          onSaveNew={addBill}
          onSaveEdit={updateBill}
          onDelete={deleteBill}
          onPayBill={payBill}
        />

        <BudgetTargetModal
          visible={budgetModalVisible}
          currentBudget={budgetLimit}
          onClose={() => setBudgetModalVisible(false)}
          onSaveBudget={setBudgetLimit}
        />

        <SubscriptionEditorModal
          visible={subModalVisible}
          editingSub={editingSub}
          onClose={() => setSubModalVisible(false)}
          onSaveNew={addSubscription}
          onSaveEdit={updateSubscription}
          onDelete={deleteSubscription}
          onToggleStatus={toggleSubscriptionStatus}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background, // #F9F9FF
  },
  rootContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 76,
  },
});
