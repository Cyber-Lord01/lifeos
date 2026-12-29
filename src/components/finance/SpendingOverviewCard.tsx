import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { SlidersHorizontal } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';
import {
  MonthlyFinancialSummary,
  formatCurrency,
  formatSignedWholeCurrency,
} from '../../utils/financeUtils';
import { OdometerCounter, SegmentedProgressBar } from '../ui/MotionPrimitives';

interface SpendingOverviewCardProps {
  summary: MonthlyFinancialSummary;
  daysLeftLabel: string;
  onEditBudgetPress: () => void;
}

/**
 * Sculpted 26px Apple Studio Hero Spend & Budget card.
 * Features oversized tabular OdometerCounter spend, 5-segment budget bar,
 * quiet Remaining / Income / Target metrics, and Edit budget pill.
 */
export const SpendingOverviewCard: React.FC<SpendingOverviewCardProps> = ({
  summary,
  daysLeftLabel,
  onEditBudgetPress,
}) => {
  const { colors, fonts, radii, shadows, typography } = useTheme();
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const formattedSpend = formatCurrency(summary.monthlySpending, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const formattedRemaining = formatCurrency(Math.abs(summary.remainingBudget), {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const formattedTarget = formatCurrency(summary.monthlyBudget, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const formattedIncome = formatSignedWholeCurrency(summary.monthlyIncome, 'plus');

  return (
    <View
      testID="finance-hero-card"
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.card,
        },
      ]}
    >
      {/* Top Row: Label + Edit Budget Pill */}
      <View style={styles.topRow}>
        <View>
          <Text
            style={[
              styles.cardLabel,
              { fontFamily: fonts.medium, color: colors.textMuted },
            ]}
          >
            Monthly spend
          </Text>
          <Text
            style={[
              styles.cycleCaption,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {daysLeftLabel}
          </Text>
        </View>

        <SpotlightAnchor id="finance-edit-budget-btn">
          <Pressable
            testID="finance-edit-budget-btn"
            onPress={onEditBudgetPress}
            style={({ pressed }) => [
              styles.editBudgetBtn,
              {
                backgroundColor: colors.surfaceSecondary,
                borderRadius: radii.pill,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Edit monthly budget target"
            hitSlop={6}
          >
            <SlidersHorizontal size={13} color={colors.textPrimary} strokeWidth={2} />
            <Text
              style={[
                styles.editBudgetText,
                { fontFamily: fonts.medium, color: colors.textPrimary },
              ]}
            >
              Edit budget
            </Text>
          </Pressable>
        </SpotlightAnchor>
      </View>

      {/* Oversized Rolling Odometer Metric */}
      <View style={styles.heroMetricWrap}>
        <OdometerCounter
          testID="finance-hero-odometer"
          value={formattedSpend}
          color={summary.isOverBudget ? colors.danger : colors.textPrimary}
          textStyle={styles.heroAmountText}
        />
        <Text
          style={[
            styles.heroStatusLine,
            typography.tabular,
            {
              fontFamily: fonts.medium,
              color: summary.isOverBudget ? colors.danger : colors.textSecondary,
            },
          ]}
        >
          {summary.isOverBudget
            ? `${formattedRemaining} over ${formattedTarget} target`
            : `${formattedRemaining} remaining of ${formattedTarget} target`}
        </Text>
      </View>

      {/* 5-Segment Budget Progress Bar */}
      <View style={styles.barWrap}>
        <SegmentedProgressBar
          testID="finance-budget-segmented-bar"
          completed={Math.min(summary.monthlySpending, summary.monthlyBudget)}
          total={Math.max(1, summary.monthlyBudget)}
          segments={5}
        />
      </View>

      {/* Inset 2-Tile Summary Strip */}
      <View style={styles.metricsGrid}>
        <View style={[styles.metricTile, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={[styles.metricLabel, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            Income
          </Text>
          <Text
            style={[
              styles.metricValue,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.success },
            ]}
          >
            {formattedIncome}
          </Text>
        </View>

        <View style={[styles.metricTile, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={[styles.metricLabel, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            Budget used
          </Text>
          <Text
            style={[
              styles.metricValue,
              typography.tabular,
              {
                fontFamily: fonts.semiBold,
                color: summary.isOverBudget ? colors.danger : colors.textPrimary,
              },
            ]}
          >
            {Math.round(summary.budgetPercentage)}%
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 20,
    gap: 16,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardLabel: {
    fontSize: 13,
    lineHeight: 18,
  },
  cycleCaption: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 1,
  },
  editBudgetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  editBudgetText: {
    fontSize: 12,
    lineHeight: 15,
  },
  heroMetricWrap: {
    alignItems: 'flex-start',
    gap: 4,
  },
  heroAmountText: {
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1.6,
    textAlign: 'left',
  },
  heroStatusLine: {
    fontSize: 13,
    lineHeight: 18,
  },
  barWrap: {
    paddingVertical: 2,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  metricTile: {
    flex: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 3,
  },
  metricLabel: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  metricValue: {
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.3,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.96 }],
  },
});
