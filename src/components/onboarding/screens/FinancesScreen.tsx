import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import {
  ArrowDown,
  ArrowUp,
  BarChart2,
  Building2,
  Lock,
  Sparkles,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react-native';
import { OnboardingSpacing } from '../../../constants/onboardingTheme';
import { useTheme } from '../../../context/ThemeContext';
import { OnboardingSubNav } from '../OnboardingSubNav';

interface FinancesScreenProps {
  onBack: () => void;
}

export const FinancesScreen: React.FC<FinancesScreenProps> = ({ onBack }) => {
  const {
    colors,
    fonts,
    typography,
    radii,
    shadows,
    getModuleAccent,
    prefersReducedMotion,
  } = useTheme();
  const financeAccent = getModuleAccent('finance');
  const copilotAccent = getModuleAccent('copilot');

  // Animated balance tally counter simulation
  const [balance, setBalance] = useState<string>('14,820.50');

  useEffect(() => {
    if (prefersReducedMotion) {
      setBalance('14,820.50');
      return;
    }

    const start = 14200.0;
    const target = 14820.5;
    const duration = 900;
    const startTime = Date.now();

    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      const current = start + (target - start) * ease;
      setBalance(
        current.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      );
      if (progress >= 1) {
        clearInterval(interval);
      }
    }, 30);

    return () => clearInterval(interval);
  }, [prefersReducedMotion]);

  return (
    <View style={styles.container}>
      {/* Top Sub-Nav */}
      <OnboardingSubNav
        onBack={onBack}
        badgeLabel="Capital Engine"
        stepIndicator="04/05"
        moduleAccent="finance"
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <Wallet size={15} color={financeAccent.primary} strokeWidth={2.4} />
          <Text
            style={[
              styles.badgeText,
              { fontFamily: fonts.semiBold, color: financeAccent.primary },
            ]}
          >
            INTELLIGENT CAPITAL ENGINE
          </Text>
        </View>

        <Text style={[styles.headline, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
          Know Where Your{' '}
          <Text style={{ color: financeAccent.primary }}>Money Goes.</Text>
        </Text>

        <Text style={[styles.paragraph, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
          Track your spending, understand your financial habits, and make smarter
          everyday decisions with autonomous telemetry.
        </Text>
      </View>

      {/* Financial Telemetry Cockpit */}
      <View
        style={[
          shadows.elevated,
          styles.cockpitStage,
          {
            borderRadius: radii.xl,
            backgroundColor: colors.surfacePrimary,
            borderColor: colors.borderSubtle,
          },
        ]}
      >
        {/* Net Liquidity Card */}
        <View
          style={[
            styles.netLiquidityCard,
            {
              backgroundColor: colors.backgroundSecondary,
              borderRadius: radii.card,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.netHeaderRow}>
            <View style={styles.netTitleGroup}>
              <Text style={[styles.netTitleText, { fontFamily: fonts.semiBold, color: colors.textSecondary }]}>
                Total Net Liquidity
              </Text>
              <Lock size={12} color={colors.textMuted} />
            </View>
            <View
              style={[
                styles.trendBadge,
                {
                  backgroundColor: colors.successTint,
                  borderColor: colors.success,
                  borderRadius: radii.pill,
                },
              ]}
            >
              <TrendingUp size={12} color={colors.success} strokeWidth={2.5} />
              <Text
                style={[
                  styles.trendText,
                  typography.tabular,
                  { fontFamily: fonts.bold, color: colors.success },
                ]}
              >
                +12.4%
              </Text>
            </View>
          </View>

          <View style={styles.balanceRow}>
            <Text
              style={[
                styles.balanceAmount,
                typography.tabular,
                { fontFamily: fonts.bold, color: colors.textPrimary },
              ]}
            >
              ${balance}
            </Text>
            <Text style={[styles.currencyLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
              USD
            </Text>
          </View>

          {/* Flow Velocity Strips (Income vs Expense) */}
          <View style={styles.flowStripsRow}>
            <View
              style={[
                styles.flowStrip,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radii.control,
                  borderColor: colors.borderSubtle,
                },
              ]}
            >
              <View style={[styles.flowIconCircle, { backgroundColor: colors.successTint }]}>
                <ArrowDown size={14} color={colors.success} strokeWidth={2.5} />
              </View>
              <View>
                <Text style={[styles.flowLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                  Income
                </Text>
                <Text
                  style={[
                    styles.flowAmount,
                    typography.tabular,
                    { fontFamily: fonts.semiBold, color: colors.success },
                  ]}
                >
                  +$5,850
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.flowStrip,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radii.control,
                  borderColor: colors.borderSubtle,
                },
              ]}
            >
              <View style={[styles.flowIconCircle, { backgroundColor: colors.dangerTint }]}>
                <ArrowUp size={14} color={colors.danger} strokeWidth={2.5} />
              </View>
              <View>
                <Text style={[styles.flowLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                  Outflow
                </Text>
                <Text
                  style={[
                    styles.flowAmount,
                    typography.tabular,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  -$2,480
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Weekly Burn Velocity Bar Chart */}
        <View
          style={[
            styles.burnChartCard,
            {
              backgroundColor: colors.surfaceSecondary,
              borderRadius: radii.control,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.burnChartHeader}>
            <View style={styles.burnTitleGroup}>
              <BarChart2 size={16} color={financeAccent.primary} strokeWidth={2.4} />
              <Text style={[styles.burnTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                Weekly Burn Velocity
              </Text>
            </View>
            <View
              style={[
                styles.optimalBadge,
                {
                  backgroundColor: financeAccent.tint,
                  borderColor: financeAccent.border,
                  borderRadius: radii.pill,
                },
              ]}
            >
              <Text style={[styles.optimalText, { fontFamily: fonts.medium, color: financeAccent.primary }]}>
                Optimal Pace
              </Text>
            </View>
          </View>

          {/* SVG Bar Chart */}
          <View style={styles.chartSvgWrap}>
            <Svg height="84" width="100%" viewBox="0 0 280 84">
              <Line
                x1="0"
                y1="20"
                x2="280"
                y2="20"
                stroke={colors.borderSubtle}
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <Line
                x1="0"
                y1="52"
                x2="280"
                y2="52"
                stroke={colors.borderSubtle}
                strokeDasharray="3 3"
                strokeWidth="1"
              />

              {/* Week 1 Bar */}
              <Rect x="20" y="38" width="30" height="42" rx="4" fill={colors.surfaceTertiary} />

              {/* Week 2 (Peak Highlight Bar) */}
              <Rect x="90" y="10" width="30" height="70" rx="4" fill={financeAccent.primary} />
              <Circle cx="105" cy="5" r="3" fill={financeAccent.primary} opacity={0.45} />
              <Circle cx="105" cy="5" r="2" fill={financeAccent.primary} />

              {/* Week 3 Bar */}
              <Rect x="160" y="44" width="30" height="36" rx="4" fill={colors.surfaceTertiary} />

              {/* Week 4 Bar (Now) */}
              <Rect x="230" y="28" width="30" height="52" rx="4" fill={colors.accentCyan} />
            </Svg>

            <View style={styles.chartLabelsRow}>
              <Text style={[styles.chartLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                W1
              </Text>
              <Text style={[styles.chartLabel, { fontFamily: fonts.bold, color: financeAccent.primary }]}>
                W2 (Peak)
              </Text>
              <Text style={[styles.chartLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                W3
              </Text>
              <Text style={[styles.chartLabel, { fontFamily: fonts.bold, color: colors.accentCyan }]}>
                W4 (Now)
              </Text>
            </View>
          </View>
        </View>

        {/* Category Allocation Stream */}
        <View style={styles.categoryPillsRow}>
          <View
            style={[
              styles.categoryPill,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.pill,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={[styles.catDot, { backgroundColor: financeAccent.primary }]} />
            <Text style={[styles.catName, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
              Groceries
            </Text>
            <Text
              style={[
                styles.catAmount,
                typography.tabular,
                { fontFamily: fonts.semiBold, color: colors.textSecondary },
              ]}
            >
              $640
            </Text>
          </View>

          <View
            style={[
              styles.categoryPill,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.pill,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={[styles.catDot, { backgroundColor: colors.accentCyan }]} />
            <Text style={[styles.catName, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
              Workspace
            </Text>
            <Text
              style={[
                styles.catAmount,
                typography.tabular,
                { fontFamily: fonts.semiBold, color: colors.textSecondary },
              ]}
            >
              $420
            </Text>
          </View>

          <View
            style={[
              styles.categoryPill,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.pill,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={[styles.catDot, { backgroundColor: colors.accentTeal }]} />
            <Text style={[styles.catName, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
              Utilities
            </Text>
            <Text
              style={[
                styles.catAmount,
                typography.tabular,
                { fontFamily: fonts.semiBold, color: colors.textSecondary },
              ]}
            >
              $180
            </Text>
          </View>
        </View>

        {/* Automated Ledger Transactions */}
        <View style={styles.ledgerStack}>
          {/* Transaction 1: Nordic Clean Energy */}
          <View
            style={[
              styles.txCard,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.control,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={styles.txLeft}>
              <View
                style={[
                  styles.txIconBox,
                  {
                    borderRadius: radii.sm + 2,
                    backgroundColor: financeAccent.tint,
                    borderColor: financeAccent.border,
                  },
                ]}
              >
                <Zap size={18} color={financeAccent.primary} strokeWidth={2.4} />
              </View>
              <View style={styles.txInfoCol}>
                <View style={styles.txTitleRow}>
                  <Text
                    style={[styles.txTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    Nordic Clean Energy
                  </Text>
                  <View
                    style={[
                      styles.autoPayBadge,
                      {
                        backgroundColor: financeAccent.tint,
                        borderColor: financeAccent.border,
                        borderRadius: radii.pill,
                      },
                    ]}
                  >
                    <Text style={[styles.autoPayText, { fontFamily: fonts.medium, color: financeAccent.primary }]}>
                      Auto-pay
                    </Text>
                  </View>
                </View>
                <Text style={[styles.txSubtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                  Due tomorrow • Recurring Utility
                </Text>
              </View>
            </View>
            <View style={styles.txRight}>
              <Text
                style={[
                  styles.txAmount,
                  typography.tabular,
                  { fontFamily: fonts.bold, color: colors.textPrimary },
                ]}
              >
                -$128.40
              </Text>
              <Text style={[styles.txStatus, { fontFamily: fonts.medium, color: financeAccent.primary }]}>
                Scheduled
              </Text>
            </View>
          </View>

          {/* Transaction 2: Acme Corp */}
          <View
            style={[
              styles.txCard,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.control,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={styles.txLeft}>
              <View
                style={[
                  styles.txIconBox,
                  {
                    borderRadius: radii.sm + 2,
                    backgroundColor: colors.successTint,
                    borderColor: colors.success,
                  },
                ]}
              >
                <Building2 size={18} color={colors.success} strokeWidth={2.4} />
              </View>
              <View style={styles.txInfoCol}>
                <Text style={[styles.txTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                  Acme Corp
                </Text>
                <Text style={[styles.txSubtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                  Bi-weekly Retainer • Settled
                </Text>
              </View>
            </View>
            <View style={styles.txRight}>
              <Text
                style={[
                  styles.txAmount,
                  typography.tabular,
                  { fontFamily: fonts.bold, color: colors.success },
                ]}
              >
                +$2,925.00
              </Text>
              <Text style={[styles.txStatus, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                Cleared
              </Text>
            </View>
          </View>
        </View>

        {/* Smart Financial Tip Box */}
        <View
          style={[
            styles.predictionBox,
            {
              backgroundColor: colors.surfaceIntelligence,
              borderColor: colors.surfaceIntelligenceBorder,
              borderRadius: radii.control,
            },
          ]}
        >
          <View style={[styles.predictionIconBox, { backgroundColor: copilotAccent.tint }]}>
            <Sparkles size={15} color={copilotAccent.primary} strokeWidth={2.4} />
          </View>
          <View style={styles.predictionTextCol}>
            <Text style={[styles.predictionTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              Autonomous Prediction
            </Text>
            <Text style={[styles.predictionDesc, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              Based on past cycles, you will safely save an extra{' '}
              <Text
                style={[
                  typography.tabular,
                  { fontFamily: fonts.semiBold, color: colors.accentCyan },
                ]}
              >
                $410.00
              </Text>{' '}
              by month-end without altering routine lifestyle expenditures.
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingHorizontal: OnboardingSpacing.gutter,
    alignItems: 'center',
  },
  narrativeHeader: {
    width: '100%',
    marginTop: OnboardingSpacing.sm,
    marginBottom: OnboardingSpacing.md,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: OnboardingSpacing.sm,
  },
  badgeText: {
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  headline: {
    fontSize: 26,
    lineHeight: 33,
    letterSpacing: -0.4,
    marginBottom: OnboardingSpacing.xs,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 21,
  },
  cockpitStage: {
    width: '100%',
    borderWidth: 1,
    padding: OnboardingSpacing.md,
    gap: OnboardingSpacing.md,
  },
  netLiquidityCard: {
    borderWidth: 1,
    padding: OnboardingSpacing.md - 2,
    gap: 6,
  },
  netHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  netTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  netTitleText: {
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  trendBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  trendText: {
    fontSize: 10,
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginVertical: 2,
  },
  balanceAmount: {
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  currencyLabel: {
    fontSize: 12,
  },
  flowStripsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  flowStrip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 2,
  },
  flowIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flowLabel: {
    fontSize: 10,
  },
  flowAmount: {
    fontSize: 12,
  },
  burnChartCard: {
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 4,
    gap: 8,
  },
  burnChartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  burnTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  burnTitle: {
    fontSize: 12,
  },
  optimalBadge: {
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  optimalText: {
    fontSize: 10,
  },
  chartSvgWrap: {
    width: '100%',
    paddingTop: 4,
  },
  chartLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: 6,
  },
  chartLabel: {
    fontSize: 10,
  },
  categoryPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  catDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  catName: {
    fontSize: 11,
  },
  catAmount: {
    fontSize: 11,
  },
  ledgerStack: {
    gap: 10,
  },
  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 4,
  },
  txLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  txIconBox: {
    width: 36,
    height: 36,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txInfoCol: {
    flex: 1,
  },
  txTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  txTitle: {
    fontSize: 13,
  },
  autoPayBadge: {
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  autoPayText: {
    fontSize: 9,
  },
  txSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  txRight: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  txAmount: {
    fontSize: 13,
  },
  txStatus: {
    fontSize: 10,
    marginTop: 1,
  },
  predictionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 3,
  },
  predictionIconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  predictionTextCol: {
    flex: 1,
  },
  predictionTitle: {
    fontSize: 12,
    marginBottom: 2,
  },
  predictionDesc: {
    fontSize: 11,
    lineHeight: 16,
  },
});
