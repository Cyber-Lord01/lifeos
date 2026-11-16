import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import {
  Target,
  Plus,
  SlidersHorizontal,
  PieChart,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react-native';
import {
  Colors,
  Fonts as FontFamily,
  BorderRadius,
} from '../../constants/theme';
import { Bill, SubscriptionService } from '../../types';
import {
  MonthlyFinancialSummary,
  formatCurrency,
  calculateBillsSummary,
  calculateSubscriptionsSummary,
} from '../../utils/financeUtils';

interface FinanceBudgetSectionProps {
  summary: MonthlyFinancialSummary;
  daysLeftLabel: string;
  bills: Bill[];
  subscriptions: SubscriptionService[];
  onEditBudgetPress: () => void;
}

export const FinanceBudgetSection: React.FC<FinanceBudgetSectionProps> = ({
  summary,
  daysLeftLabel,
  bills,
  subscriptions,
  onEditBudgetPress,
}) => {
  const {
    monthlyBudget,
    monthlySpending,
    remainingBudget,
    isOverBudget,
    budgetPercentage,
    progressBarPercent,
    eligibleTransactions,
  } = summary;

  const hasBudget = monthlyBudget > 0;

  const billsSummary = useMemo(() => calculateBillsSummary(bills), [bills]);
  const subsSummary = useMemo(
    () => calculateSubscriptionsSummary(subscriptions),
    [subscriptions]
  );

  const categoryBreakdown = useMemo(() => {
    const debits = eligibleTransactions.filter(
      (tx) => tx.transactionType === 'debit'
    );
    const totals = new Map<string, number>();

    for (const tx of debits) {
      const key = tx.category?.trim() || 'Other';
      totals.set(key, (totals.get(key) || 0) + (Number(tx.amount) || 0));
    }

    return Array.from(totals.entries())
      .map(([category, amount]) => ({
        category,
        amount: Number(amount.toFixed(2)),
        sharePercent:
          monthlySpending > 0
            ? Math.min(100, Math.round((amount / monthlySpending) * 100))
            : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [eligibleTransactions, monthlySpending]);

  return (
    <View style={styles.section}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <View style={styles.titleRow}>
            <Target size={16} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.sectionTitle}>Monthly Budget</Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            {hasBudget
              ? `${formatCurrency(monthlyBudget)} limit · ${daysLeftLabel}`
              : 'No spending ceiling set yet'}
          </Text>
        </View>

        <Pressable
          onPress={onEditBudgetPress}
          style={({ pressed }) => [
            styles.headerActionBtn,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            hasBudget ? 'Edit monthly budget' : 'Create monthly budget'
          }
          hitSlop={8}
        >
          {hasBudget ? (
            <SlidersHorizontal size={13} color="#FFFFFF" strokeWidth={2.4} />
          ) : (
            <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
          )}
          <Text style={styles.headerActionBtnText}>
            {hasBudget ? 'Edit Budget' : 'Create Budget'}
          </Text>
        </Pressable>
      </View>

      {/* Main Budget Card or Empty State */}
      {!hasBudget ? (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconCircle}>
            <Target size={20} color={Colors.primary} strokeWidth={2} />
          </View>
          <Text style={styles.emptyTitle}>No Monthly Budget Set</Text>
          <Text style={styles.emptySubtitle}>
            Set a clear monthly target to track remaining spending headroom and
            keep recurring commitments balanced.
          </Text>
          <Pressable
            onPress={onEditBudgetPress}
            style={({ pressed }) => [
              styles.emptyAddButton,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Create Monthly Budget"
          >
            <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.emptyAddButtonText}>Create Monthly Budget</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.card}>
          <View style={styles.statusHeaderRow}>
            <View>
              <Text style={styles.cardEyebrow}>TARGET UTILIZATION</Text>
              <View style={styles.amountRow}>
                <Text style={styles.spentLarge}>
                  {formatCurrency(monthlySpending)}
                </Text>
                <Text style={styles.limitLabel}>
                  of {formatCurrency(monthlyBudget)}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.statusPill,
                isOverBudget ? styles.statusPillOver : styles.statusPillOk,
              ]}
            >
              {isOverBudget ? (
                <AlertCircle size={13} color="#93000A" strokeWidth={2.2} />
              ) : (
                <CheckCircle2
                  size={13}
                  color={Colors.onSecondaryContainer}
                  strokeWidth={2.2}
                />
              )}
              <Text
                style={[
                  styles.statusPillText,
                  isOverBudget && styles.statusPillTextOver,
                ]}
              >
                {budgetPercentage}% used
              </Text>
            </View>
          </View>

          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${progressBarPercent}%`,
                  backgroundColor: isOverBudget ? Colors.error : Colors.primary,
                },
              ]}
            />
          </View>

          <Text
            style={[
              styles.remainingCopy,
              isOverBudget && styles.remainingCopyOver,
            ]}
          >
            {remainingBudget >= 0
              ? `${formatCurrency(remainingBudget)} remaining for ${daysLeftLabel.toLowerCase()}`
              : `${formatCurrency(Math.abs(remainingBudget))} over your monthly target`}
          </Text>

          <View style={styles.divider} />

          <View style={styles.commitmentsRow}>
            <View style={styles.commitmentCol}>
              <Text style={styles.commitmentLabel}>UNPAID BILLS</Text>
              <Text style={styles.commitmentValue}>
                {formatCurrency(billsSummary.unpaidTotal)}
              </Text>
              <Text style={styles.commitmentMeta}>
                {billsSummary.unpaidCount} pending
              </Text>
            </View>

            <View style={styles.verticalDivider} />

            <View style={styles.commitmentCol}>
              <Text style={styles.commitmentLabel}>SUBSCRIPTIONS</Text>
              <Text style={styles.commitmentValue}>
                {subsSummary.formattedMonthlyCost}/mo
              </Text>
              <Text style={styles.commitmentMeta}>
                {subsSummary.activeCount} active plans
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* Category Spending Breakdown */}
      <View style={styles.card}>
        <View style={styles.breakdownHeader}>
          <PieChart size={15} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.breakdownTitle}>Spending by Category</Text>
        </View>

        {categoryBreakdown.length === 0 ? (
          <Text style={styles.emptyBreakdownText}>
            No debit transactions recorded in this billing period yet.
          </Text>
        ) : (
          <View style={styles.breakdownList}>
            {categoryBreakdown.map((item) => (
              <View key={item.category} style={styles.breakdownItem}>
                <View style={styles.breakdownLabelRow}>
                  <Text style={styles.breakdownCatName}>{item.category}</Text>
                  <Text style={styles.breakdownCatAmount}>
                    {formatCurrency(item.amount)} · {item.sharePercent}%
                  </Text>
                </View>
                <View style={styles.breakdownBarTrack}>
                  <View
                    style={[
                      styles.breakdownBarFill,
                      { width: `${item.sharePercent}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 20,
    marginTop: 6,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  sectionSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    minHeight: 34,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 2,
  },
  headerActionBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 16,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.18)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.03,
    shadowRadius: 16,
    elevation: 2,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardEyebrow: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    letterSpacing: 0.5,
    color: Colors.onSurfaceVariant,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 2,
    flexWrap: 'wrap',
  },
  spentLarge: {
    fontFamily: FontFamily.semiBold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: Colors.onSurface,
  },
  limitLabel: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  statusPillOk: {
    backgroundColor: Colors.secondaryContainer,
  },
  statusPillOver: {
    backgroundColor: '#FFDAD6',
  },
  statusPillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    color: Colors.onSecondaryContainer,
  },
  statusPillTextOver: {
    color: '#93000A',
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerHigh,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
  },
  remainingCopy: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
  },
  remainingCopyOver: {
    color: Colors.error,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.surfaceContainerHigh,
  },
  commitmentsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  commitmentCol: {
    flex: 1,
    gap: 2,
  },
  verticalDivider: {
    width: 1,
    height: 36,
    backgroundColor: Colors.surfaceContainerHigh,
    marginHorizontal: 14,
  },
  commitmentLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    letterSpacing: 0.4,
    color: Colors.onSurfaceVariant,
  },
  commitmentValue: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    color: Colors.onSurface,
  },
  commitmentMeta: {
    fontFamily: FontFamily.regular,
    fontSize: 11,
    color: Colors.onSurfaceVariant,
  },
  breakdownHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  breakdownTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    color: Colors.onSurface,
  },
  breakdownList: {
    gap: 12,
  },
  breakdownItem: {
    gap: 6,
  },
  breakdownLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  breakdownCatName: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    color: Colors.onSurface,
  },
  breakdownCatAmount: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
  },
  breakdownBarTrack: {
    width: '100%',
    height: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLow,
    overflow: 'hidden',
  },
  breakdownBarFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
  emptyBreakdownText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 18,
    color: Colors.onSurfaceVariant,
  },
  emptyCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.2)',
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  emptyTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    color: Colors.onSurface,
  },
  emptySubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 18,
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  emptyAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: BorderRadius.full,
  },
  emptyAddButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
