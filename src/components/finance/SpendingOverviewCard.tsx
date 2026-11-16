import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import {
  Leaf,
  ArrowDown,
  ArrowUp,
  PiggyBank,
  SlidersHorizontal,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import {
  MonthlyFinancialSummary,
  formatCurrency,
  formatSignedWholeCurrency,
} from '../../utils/financeUtils';

interface SpendingOverviewCardProps {
  summary: MonthlyFinancialSummary;
  daysLeftLabel: string;
  onEditBudgetPress?: () => void;
}

export const SpendingOverviewCard: React.FC<SpendingOverviewCardProps> = ({
  summary,
  daysLeftLabel,
  onEditBudgetPress,
}) => {
  const {
    monthlyBudget,
    monthlySpending,
    monthlyIncome,
    netSavings,
    remainingBudget,
    isOverBudget,
    budgetPercentage,
    progressBarPercent,
  } = summary;

  return (
    <View style={styles.outerWrap}>
      <View style={styles.card}>
        {/* Top Row: Monthly Spend Target & Usage + Budget Action */}
        <View style={styles.topRow}>
          <View style={styles.budgetLeftCol}>
            <Text style={styles.targetLabel}>MONTHLY SPEND TARGET</Text>
            <View style={styles.amountBaselineRow}>
              <Text style={styles.spentAmount}>
                {formatCurrency(monthlySpending)}
              </Text>
              <Text style={styles.targetTotalText}>
                {monthlyBudget > 0
                  ? `of ${formatCurrency(monthlyBudget)}`
                  : 'no target set'}
              </Text>
            </View>
          </View>

          <View style={styles.topRightActions}>
            <View
              style={[
                styles.usagePill,
                isOverBudget && styles.usagePillOver,
              ]}
            >
              <Leaf
                size={13}
                color={isOverBudget ? '#93000A' : Colors.onSecondaryContainer}
                strokeWidth={2.2}
              />
              <Text
                style={[
                  styles.usagePillText,
                  isOverBudget && styles.usagePillTextOver,
                ]}
              >
                {monthlyBudget > 0 ? `${budgetPercentage}% used` : 'No budget'}
              </Text>
            </View>

            {onEditBudgetPress ? (
              <Pressable
                onPress={onEditBudgetPress}
                style={({ pressed }) => [
                  styles.budgetActionBtn,
                  monthlyBudget <= 0 && styles.budgetActionBtnPrimary,
                  pressed && styles.budgetActionBtnPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  monthlyBudget > 0
                    ? 'Edit monthly budget target'
                    : 'Set monthly budget target'
                }
                hitSlop={6}
              >
                <SlidersHorizontal
                  size={12}
                  color={monthlyBudget <= 0 ? '#FFFFFF' : Colors.primary}
                  strokeWidth={2.3}
                />
                <Text
                  style={[
                    styles.budgetActionBtnText,
                    monthlyBudget <= 0 && styles.budgetActionBtnTextPrimary,
                  ]}
                >
                  {monthlyBudget > 0 ? 'Edit Budget' : 'Set Budget'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Soft Ambient Progress Bar */}
        <View style={styles.progressSection}>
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

          <View style={styles.progressSubRow}>
            <Text
              style={[
                styles.remainingText,
                isOverBudget && styles.remainingTextOver,
              ]}
            >
              {remainingBudget >= 0
                ? `${formatCurrency(remainingBudget)} remaining`
                : `${formatCurrency(Math.abs(remainingBudget))} over budget`}
            </Text>
            <Text style={styles.cycleText}>{daysLeftLabel}</Text>
          </View>
        </View>

        {/* 3-Column Cash Flow Metrics Grid */}
        <View style={styles.metricsGrid}>
          {/* 1. Income */}
          <View style={styles.metricBoxNeutral}>
            <View style={styles.metricLabelRow}>
              <ArrowDown size={13} color={Colors.primary} strokeWidth={2.3} />
              <Text style={styles.metricLabelIncome}>Income</Text>
            </View>
            <Text style={styles.metricValueDark}>
              {formatSignedWholeCurrency(monthlyIncome, 'plus')}
            </Text>
          </View>

          {/* 2. Expenses */}
          <View style={styles.metricBoxNeutral}>
            <View style={styles.metricLabelRow}>
              <ArrowUp
                size={13}
                color={Colors.onSurfaceVariant}
                strokeWidth={2.3}
              />
              <Text style={styles.metricLabelExpense}>Expenses</Text>
            </View>
            <Text style={styles.metricValueDark}>
              {formatSignedWholeCurrency(monthlySpending, 'minus')}
            </Text>
          </View>

          {/* 3. Net Savings */}
          <View style={styles.metricBoxSavings}>
            <View style={styles.metricLabelRow}>
              <PiggyBank size={13} color={Colors.secondary} strokeWidth={2.1} />
              <Text style={styles.metricLabelSavings}>Net Savings</Text>
            </View>
            <Text
              style={[
                styles.metricValueSavings,
                netSavings < 0 && { color: Colors.error },
              ]}
            >
              {formatSignedWholeCurrency(netSavings, 'auto')}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    paddingHorizontal: 20,
    marginTop: 10,
  },
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 16,
    padding: 18,
    gap: 16,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.14)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.04,
    shadowRadius: 24,
    elevation: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  budgetLeftCol: {
    flex: 1,
    paddingRight: 8,
  },
  targetLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.5,
    color: Colors.onSurfaceVariant,
    textTransform: 'uppercase',
  },
  amountBaselineRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 2,
    flexWrap: 'wrap',
  },
  spentAmount: {
    fontFamily: FontFamily.semiBold,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.6,
    color: Colors.onSurface,
  },
  targetTotalText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  usagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  usagePillOver: {
    backgroundColor: '#FFDAD6',
  },
  usagePillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
  },
  usagePillTextOver: {
    color: '#93000A',
  },
  topRightActions: {
    alignItems: 'flex-end',
    gap: 6,
  },
  budgetActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  budgetActionBtnPrimary: {
    backgroundColor: Colors.primary,
  },
  budgetActionBtnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  budgetActionBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 14,
    color: Colors.primary,
  },
  budgetActionBtnTextPrimary: {
    color: '#FFFFFF',
  },
  progressSection: {
    gap: 6,
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerHigh, // #E5E8F3
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
  },
  progressSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  remainingText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  remainingTextOver: {
    color: '#93000A',
  },
  cycleText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  metricBoxNeutral: {
    flex: 1,
    padding: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(241, 243, 254, 0.72)', // surface-container-low/70
  },
  metricBoxSavings: {
    flex: 1,
    padding: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(213, 231, 220, 0.52)', // secondary-container/50
  },
  metricLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metricLabelIncome: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
  },
  metricLabelExpense: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  metricLabelSavings: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  metricValueDark: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
    marginTop: 4,
  },
  metricValueSavings: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.primary,
    marginTop: 4,
  },
});
