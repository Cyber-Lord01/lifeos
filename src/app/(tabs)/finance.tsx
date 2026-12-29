import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { SpotlightAnchor } from '../../components/learning/SpotlightAnchor';
import { PaginatedInsightCard, InsightSlide } from '../../components/common/PaginatedInsightCard';
import { FinanceTopBar } from '../../components/finance/FinanceTopBar';
import {
  FINANCE_MONTH_OPTIONS,
  FinanceMonthKey,
} from '../../components/finance/FinancePeriodHeader';
import {
  FinanceCategoryTab,
  FinanceCategoryTabs,
} from '../../components/finance/FinanceCategoryTabs';
import { SpendingOverviewCard } from '../../components/finance/SpendingOverviewCard';
import { WeeklyDistributionCard } from '../../components/finance/WeeklyDistributionCard';
import { UpcomingBillsSection } from '../../components/finance/UpcomingBillsSection';
import { SubscriptionsRibbonSection } from '../../components/finance/SubscriptionsRibbonSection';
import { RecentTransactionsSection } from '../../components/finance/RecentTransactionsSection';
import {
  BillEditorModal,
  BudgetTargetModal,
  SubscriptionEditorModal,
  TransactionEditorModal,
} from '../../components/finance/FinanceActionModals';
import {
  FloatingUndoToast,
  SpringEntrance,
} from '../../components/ui/MotionPrimitives';
import { Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { getFloatingControlBottom } from '../../components/navigation/navConfig';
import { Bill, SubscriptionService, Transaction } from '../../types';
import { calculateMonthlyFinancials, formatCurrency } from '../../utils/financeUtils';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TAB_ORDER: readonly FinanceCategoryTab[] = [
  'overview',
  'bills',
  'transactions',
  'subscriptions',
];

export default function FinanceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark, isDesktop, prefersReducedMotion } = useTheme();
  const toastBottom = getFloatingControlBottom(insets.bottom, isDesktop) + 56;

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

  const [selectedMonth, setSelectedMonth] = useState<FinanceMonthKey>('2024-10');
  const [activeCategory, setActiveCategory] = useState<FinanceCategoryTab>('overview');

  const [txModalVisible, setTxModalVisible] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const [billModalVisible, setBillModalVisible] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);

  const [subModalVisible, setSubModalVisible] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionService | null>(null);

  const [budgetModalVisible, setBudgetModalVisible] = useState(false);

  // Floating Undo toast for marking bills paid
  const [paidToast, setPaidToast] = useState<{ id: string; merchant: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Directional tab slide animation
  const tabSlideX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const tabOpacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleSelectTab = (nextTab: FinanceCategoryTab) => {
    if (nextTab === activeCategory) return;
    const prevIdx = TAB_ORDER.indexOf(activeCategory);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    setActiveCategory(nextTab);

    if (HAS_ANIMATED && tabSlideX.current && tabOpacity.current && !prefersReducedMotion) {
      const direction = nextIdx >= prevIdx ? 1 : -1;
      tabSlideX.current.setValue(direction * 18);
      tabOpacity.current.setValue(0.35);
      Animated.parallel([
        Animated.spring(tabSlideX.current, {
          toValue: 0,
          stiffness: 280,
          damping: 26,
          mass: 0.85,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(tabOpacity.current, {
          toValue: 1,
          duration: 180,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    }
  };

  const monthSummary = useMemo(
    () => calculateMonthlyFinancials(transactions, selectedMonth, budgetLimit),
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

  const handlePayBillWithToast = (billId: string) => {
    const target = bills.find((b) => b.id === billId);
    payBill(billId);
    if (target) {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setPaidToast({ id: target.id, merchant: target.merchant });
      toastTimerRef.current = setTimeout(() => setPaidToast(null), 3600);
    }
  };

  const handleUndoPaidBill = () => {
    if (!paidToast) return;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    updateBill(paidToast.id, { isPaid: false });
    setPaidToast(null);
  };

  // Contextual + button in header pill
  const handleContextualAdd = () => {
    if (activeCategory === 'bills') return handleOpenAddBill();
    if (activeCategory === 'subscriptions') return handleOpenAddSub();
    return handleOpenAddTx();
  };

  const addAccessibilityLabel =
    activeCategory === 'bills'
      ? 'Add bill'
      : activeCategory === 'subscriptions'
        ? 'Add subscription'
        : 'Add transaction';

  const financeInsightSlides = useMemo<InsightSlide[]>(() => {
    const unpaidBills = bills.filter((b) => !b.isPaid);
    const unpaidTotal = unpaidBills.reduce((acc, b) => acc + b.amount, 0);
    const activeSubs = subscriptions.filter((s) => s.isActive !== false);
    const subsTotal = activeSubs.reduce((acc, s) => acc + s.monthlyCost, 0);
    const pctUsed =
      budgetLimit > 0 ? Math.round((monthSummary.monthlySpending / budgetLimit) * 100) : 0;

    return [
      {
        id: 'fin-pace',
        category: 'Budget Pace',
        metricValue: `${pctUsed}%`,
        deltaLabel: `${formatCurrency(Math.max(0, budgetLimit - monthSummary.monthlySpending))} left`,
        deltaTone: pctUsed <= 80 ? 'positive' : 'alert',
        trendPoints: [0.3, 0.42, 0.5, 0.58, 0.64, 0.7, Math.min(1, Math.max(0.2, pctUsed / 100))],
        headline:
          pctUsed <= 80
            ? 'Monthly spending is inside target'
            : 'Spending is nearing your monthly cap',
        summary: `Weekly average is ${formatCurrency(monthSummary.weeklyAverage)} across ${selectedMonthMeta.cycleRangeLabel}.`,
        followUpLabel: 'Adjust monthly budget target',
        onPressFollowUp: () => setBudgetModalVisible(true),
      },
      {
        id: 'fin-bills',
        category: 'Upcoming Bills',
        metricValue: formatCurrency(unpaidTotal),
        deltaLabel: `${unpaidBills.length} due`,
        deltaTone: unpaidBills.length === 0 ? 'positive' : 'neutral',
        trendPoints: [0.55, 0.5, 0.65, 0.45, 0.4, 0.35, Math.min(1, Math.max(0.2, unpaidBills.length / 4))],
        headline:
          unpaidBills.length > 0
            ? `${unpaidBills.length} bill${unpaidBills.length === 1 ? '' : 's'} remaining this cycle`
            : 'All upcoming bills are paid',
        summary: 'Tap any bill in the Bills tab to mark paid with instant Undo.',
        followUpLabel: 'View all upcoming bills',
        onPressFollowUp: () => handleSelectTab('bills'),
      },
      {
        id: 'fin-subs',
        category: 'Recurring Subscriptions',
        metricValue: `${formatCurrency(subsTotal)}/mo`,
        deltaLabel: `${activeSubs.length} active`,
        deltaTone: 'neutral',
        trendPoints: [0.6, 0.6, 0.65, 0.65, 0.7, 0.68, 0.68],
        headline: `${activeSubs.length} active recurring service${activeSubs.length === 1 ? '' : 's'}`,
        summary: 'Pause unused subscriptions anytime to reduce your fixed monthly baseline.',
        followUpLabel: 'Ask Copilot to review recurring costs',
        onPressFollowUp: () => router.push('/copilot' as any),
      },
    ];
  }, [bills, subscriptions, budgetLimit, monthSummary, selectedMonthMeta, router]);

  const overviewContent = isDesktop ? (
    <View testID="finance-desktop-split" style={styles.desktopGrid}>
      <View style={styles.desktopCol}>
        <SpringEntrance delayMs={80} offsetY={16}>
          <SpotlightAnchor id="finance-hero-card">
            <SpendingOverviewCard
              summary={monthSummary}
              daysLeftLabel={selectedMonthMeta.daysLeftLabel}
              onEditBudgetPress={() => setBudgetModalVisible(true)}
            />
          </SpotlightAnchor>
        </SpringEntrance>
        <SpringEntrance delayMs={135} offsetY={16}>
          <SpotlightAnchor id="finance-weekly-pace-card">
            <WeeklyDistributionCard
              weeklySpending={monthSummary.weeklySpending}
              weeklyAverage={monthSummary.weeklyAverage}
              cycleRangeLabel={selectedMonthMeta.cycleRangeLabel}
            />
          </SpotlightAnchor>
        </SpringEntrance>
        <SpringEntrance delayMs={185} offsetY={16}>
          <PaginatedInsightCard
            testID="finance-paginated-insight-card"
            slides={financeInsightSlides}
          />
        </SpringEntrance>
      </View>

      <View style={styles.desktopCol}>
        <SpringEntrance delayMs={110} offsetY={16}>
          <SpotlightAnchor id="finance-bills-card">
            <UpcomingBillsSection
              bills={bills}
              onSelectBill={handleOpenEditBill}
              onAddBillPress={handleOpenAddBill}
              onPayBill={handlePayBillWithToast}
              onDeleteBill={deleteBill}
              onSeeAllPress={() => handleSelectTab('bills')}
            />
          </SpotlightAnchor>
        </SpringEntrance>
        <SpringEntrance delayMs={165} offsetY={16}>
          <RecentTransactionsSection
            recentTransactions={monthSummary.recentVisibleTransactions}
            allMonthTransactions={monthSummary.eligibleTransactions}
            onSelectTransaction={handleOpenEditTx}
            onAddTransactionPress={handleOpenAddTx}
            onDeleteTransaction={deleteTransaction}
            onSeeAllPress={() => handleSelectTab('transactions')}
          />
        </SpringEntrance>
      </View>
    </View>
  ) : (
    <View style={styles.mobileStack}>
      <SpringEntrance delayMs={80} offsetY={16}>
        <SpotlightAnchor id="finance-hero-card">
          <SpendingOverviewCard
            summary={monthSummary}
            daysLeftLabel={selectedMonthMeta.daysLeftLabel}
            onEditBudgetPress={() => setBudgetModalVisible(true)}
          />
        </SpotlightAnchor>
      </SpringEntrance>

      <SpringEntrance delayMs={130} offsetY={16}>
        <SpotlightAnchor id="finance-weekly-pace-card">
          <WeeklyDistributionCard
            weeklySpending={monthSummary.weeklySpending}
            weeklyAverage={monthSummary.weeklyAverage}
            cycleRangeLabel={selectedMonthMeta.cycleRangeLabel}
          />
        </SpotlightAnchor>
      </SpringEntrance>

      <SpringEntrance delayMs={160} offsetY={16}>
        <PaginatedInsightCard
          testID="finance-paginated-insight-card"
          slides={financeInsightSlides}
        />
      </SpringEntrance>

      <SpringEntrance delayMs={195} offsetY={16}>
        <SpotlightAnchor id="finance-bills-card">
          <UpcomingBillsSection
            bills={bills}
            onSelectBill={handleOpenEditBill}
            onAddBillPress={handleOpenAddBill}
            onPayBill={handlePayBillWithToast}
            onDeleteBill={deleteBill}
            onSeeAllPress={() => handleSelectTab('bills')}
          />
        </SpotlightAnchor>
      </SpringEntrance>

      <SpringEntrance delayMs={235} offsetY={16}>
        <RecentTransactionsSection
          recentTransactions={monthSummary.recentVisibleTransactions}
          allMonthTransactions={monthSummary.eligibleTransactions}
          onSelectTransaction={handleOpenEditTx}
          onAddTransactionPress={handleOpenAddTx}
          onDeleteTransaction={deleteTransaction}
          onSeeAllPress={() => handleSelectTab('transactions')}
        />
      </SpringEntrance>
    </View>
  );

  const tabBody = (
    <View style={styles.tabBody}>
      {activeCategory === 'overview' ? overviewContent : null}

      {activeCategory === 'bills' ? (
        <UpcomingBillsSection
          bills={bills}
          onSelectBill={handleOpenEditBill}
          onAddBillPress={handleOpenAddBill}
          onPayBill={handlePayBillWithToast}
          onDeleteBill={deleteBill}
          isFocusedView
        />
      ) : null}

      {activeCategory === 'transactions' ? (
        <RecentTransactionsSection
          recentTransactions={monthSummary.recentVisibleTransactions}
          allMonthTransactions={monthSummary.eligibleTransactions}
          onSelectTransaction={handleOpenEditTx}
          onAddTransactionPress={handleOpenAddTx}
          onDeleteTransaction={deleteTransaction}
          isFocusedView
        />
      ) : null}

      {activeCategory === 'subscriptions' ? (
        <SubscriptionsRibbonSection
          subscriptions={subscriptions}
          onSelectSubscription={handleOpenEditSub}
          onAddSubscriptionPress={handleOpenAddSub}
          onToggleStatus={toggleSubscriptionStatus}
          onDeleteSubscription={deleteSubscription}
          isFocusedView
        />
      ) : null}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.backgroundPrimary }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScreenContainer themed contentContainerStyle={styles.scrollContent}>
        {/* 1. Compact Floating Header Pill */}
        <SpringEntrance delayMs={0} offsetY={12}>
          <FinanceTopBar
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            onAddPress={handleContextualAdd}
            addAccessibilityLabel={addAccessibilityLabel}
          />
        </SpringEntrance>

        {/* 2. Spring Sliding 4-Tab Control (Overview | Bills | Activity | Subs) */}
        <SpringEntrance delayMs={45} offsetY={12}>
          <FinanceCategoryTabs
            activeTab={activeCategory}
            onSelectTab={handleSelectTab}
          />
        </SpringEntrance>

        {/* 3. Directional Tab Content */}
        {HAS_ANIMATED && tabSlideX.current && tabOpacity.current && !prefersReducedMotion ? (
          <Animated.View
            style={{
              opacity: tabOpacity.current,
              transform: [{ translateX: tabSlideX.current }],
            }}
          >
            {tabBody}
          </Animated.View>
        ) : (
          tabBody
        )}
      </ScreenContainer>

      {/* Floating Copilot Trigger */}
      <FloatingCopilotPill />

      {/* Dark Floating Undo Toast for Bill Payments */}
      <FloatingUndoToast
        testID="finance-undo-toast"
        visible={Boolean(paidToast)}
        message={paidToast ? `Marked "${paidToast.merchant}" paid` : ''}
        onUndo={handleUndoPaidBill}
        bottomOffset={toastBottom}
      />

      {/* Sculpted Apple Studio Modals */}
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
        onPayBill={handlePayBillWithToast}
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
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 64,
  },
  tabBody: {
    width: '100%',
  },
  mobileStack: {
    gap: 16,
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 20,
  },
  desktopCol: {
    flex: 1,
    gap: 18,
    minWidth: 0,
  },
});
