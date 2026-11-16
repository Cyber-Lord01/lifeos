import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
} from 'react-native';
import Svg, { Rect, Line, Circle } from 'react-native-svg';
import {
  Wallet,
  Lock,
  TrendingUp,
  ArrowDown,
  ArrowUp,
  BarChart2,
  Zap,
  Building2,
  Sparkles,
} from 'lucide-react-native';
import { Fonts } from '../../../constants/theme';
import {
  OnboardingSpacing,
  OnboardingColors,
  OnboardingRadius,
} from '../../../constants/onboardingTheme';
import { OnboardingSubNav } from '../OnboardingSubNav';

interface FinancesScreenProps {
  onBack: () => void;
}

export const FinancesScreen: React.FC<FinancesScreenProps> = ({ onBack }) => {
  // Animated balance tally counter simulation
  const [balance, setBalance] = useState<string>('14,820.50');

  useEffect(() => {
    let start = 14200.0;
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
  }, []);

  return (
    <View style={styles.container}>
      {/* Top Sub-Nav */}
      <OnboardingSubNav
        onBack={onBack}
        badgeLabel="Step 4 of 5"
        stepIndicator="04/05"
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <Wallet size={15} color="#2563EB" strokeWidth={2.4} />
          <Text style={styles.badgeText}>INTELLIGENT CAPITAL ENGINE</Text>
        </View>

        <Text style={styles.headline}>
          Know Where Your <Text style={styles.headlineHighlight}>Money Goes.</Text>
        </Text>

        <Text style={styles.paragraph}>
          Track your spending, understand your financial habits, and make smarter
          everyday decisions with autonomous telemetry.
        </Text>
      </View>

      {/* Financial Telemetry Cockpit */}
      <View style={styles.cockpitStage}>
        {/* Net Liquidity Card */}
        <View style={styles.netLiquidityCard}>
          <View style={styles.netHeaderRow}>
            <View style={styles.netTitleGroup}>
              <Text style={styles.netTitleText}>Total Net Liquidity</Text>
              <Lock size={12} color="#64748B" />
            </View>
            <View style={styles.trendBadge}>
              <TrendingUp size={12} color="#059669" strokeWidth={2.5} />
              <Text style={styles.trendText}>+12.4%</Text>
            </View>
          </View>

          <View style={styles.balanceRow}>
            <Text style={styles.balanceAmount}>${balance}</Text>
            <Text style={styles.currencyLabel}>USD</Text>
          </View>

          {/* Flow Velocity Strips (Income vs Expense) */}
          <View style={styles.flowStripsRow}>
            <View style={styles.flowStrip}>
              <View style={styles.flowIconCircleIncome}>
                <ArrowDown size={14} color="#059669" strokeWidth={2.5} />
              </View>
              <View>
                <Text style={styles.flowLabel}>Income</Text>
                <Text style={styles.incomeAmount}>+$5,850</Text>
              </View>
            </View>

            <View style={styles.flowStrip}>
              <View style={styles.flowIconCircleExpense}>
                <ArrowUp size={14} color="#E11D48" strokeWidth={2.5} />
              </View>
              <View>
                <Text style={styles.flowLabel}>Outflow</Text>
                <Text style={styles.expenseAmount}>-$2,480</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Weekly Burn Velocity Bar Chart */}
        <View style={styles.burnChartCard}>
          <View style={styles.burnChartHeader}>
            <View style={styles.burnTitleGroup}>
              <BarChart2 size={16} color="#2563EB" strokeWidth={2.4} />
              <Text style={styles.burnTitle}>Weekly Burn Velocity</Text>
            </View>
            <View style={styles.optimalBadge}>
              <Text style={styles.optimalText}>Optimal Pace</Text>
            </View>
          </View>

          {/* SVG Bar Chart */}
          <View style={styles.chartSvgWrap}>
            <Svg height="84" width="100%" viewBox="0 0 280 84">
              {/* Reference Grid Lines */}
              <Line x1="0" y1="20" x2="280" y2="20" stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="1" />
              <Line x1="0" y1="52" x2="280" y2="52" stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="1" />

              {/* Week 1 Bar */}
              <Rect x="20" y="38" width="30" height="42" rx="4" fill="#BFDBFE" />

              {/* Week 2 (Peak Highlight Bar) */}
              <Rect x="90" y="10" width="30" height="70" rx="4" fill="#3B82F6" />
              {/* Peak Marker Dot */}
              <Circle cx="105" cy="5" r="3" fill="#3B82F6" opacity={0.5} />
              <Circle cx="105" cy="5" r="2" fill="#3B82F6" />

              {/* Week 3 Bar */}
              <Rect x="160" y="44" width="30" height="36" rx="4" fill="#BFDBFE" />

              {/* Week 4 Bar (Now) */}
              <Rect x="230" y="28" width="30" height="52" rx="4" fill="#60A5FA" />
            </Svg>

            <View style={styles.chartLabelsRow}>
              <Text style={styles.chartLabelMuted}>W1</Text>
              <Text style={styles.chartLabelPeak}>W2 (Peak)</Text>
              <Text style={styles.chartLabelMuted}>W3</Text>
              <Text style={styles.chartLabelActive}>W4 (Now)</Text>
            </View>
          </View>
        </View>

        {/* Category Allocation Stream */}
        <View style={styles.categoryPillsRow}>
          <View style={styles.categoryPill}>
            <View style={[styles.catDot, { backgroundColor: '#3B82F6' }]} />
            <Text style={styles.catName}>Groceries</Text>
            <Text style={styles.catAmount}>$640</Text>
          </View>
          <View style={styles.categoryPill}>
            <View style={[styles.catDot, { backgroundColor: '#60A5FA' }]} />
            <Text style={styles.catName}>Workspace</Text>
            <Text style={styles.catAmount}>$420</Text>
          </View>
          <View style={styles.categoryPill}>
            <View style={[styles.catDot, { backgroundColor: '#38BDF8' }]} />
            <Text style={styles.catName}>Utilities</Text>
            <Text style={styles.catAmount}>$180</Text>
          </View>
        </View>

        {/* Automated Ledger Transactions */}
        <View style={styles.ledgerStack}>
          {/* Transaction 1: Nordic Clean Energy */}
          <View style={styles.txCard}>
            <View style={styles.txLeft}>
              <View style={styles.txIconBox}>
                <Zap size={18} color="#2563EB" strokeWidth={2.4} />
              </View>
              <View style={styles.txInfoCol}>
                <View style={styles.txTitleRow}>
                  <Text style={styles.txTitle} numberOfLines={1}>
                    Nordic Clean Energy
                  </Text>
                  <View style={styles.autoPayBadge}>
                    <Text style={styles.autoPayText}>Auto-pay</Text>
                  </View>
                </View>
                <Text style={styles.txSubtitle}>Due tomorrow • Recurring Utility</Text>
              </View>
            </View>
            <View style={styles.txRight}>
              <Text style={styles.txAmountNegative}>-$128.40</Text>
              <Text style={styles.txStatusScheduled}>Scheduled</Text>
            </View>
          </View>

          {/* Transaction 2: Acme Corp */}
          <View style={styles.txCard}>
            <View style={styles.txLeft}>
              <View style={styles.txIconBox}>
                <Building2 size={18} color="#2563EB" strokeWidth={2.4} />
              </View>
              <View style={styles.txInfoCol}>
                <Text style={styles.txTitle}>Acme Corp</Text>
                <Text style={styles.txSubtitle}>Bi-weekly Retainer • Settled</Text>
              </View>
            </View>
            <View style={styles.txRight}>
              <Text style={styles.txAmountPositive}>+$2,925.00</Text>
              <Text style={styles.txStatusCleared}>Cleared</Text>
            </View>
          </View>
        </View>

        {/* Smart Financial Tip Box */}
        <View style={styles.predictionBox}>
          <View style={styles.predictionIconBox}>
            <Sparkles size={15} color="#2563EB" strokeWidth={2.4} />
          </View>
          <View style={styles.predictionTextCol}>
            <Text style={styles.predictionTitle}>Autonomous Prediction</Text>
            <Text style={styles.predictionDesc}>
              Based on past cycles, you will safely save an extra{' '}
              <Text style={styles.predictionHighlight}>$410.00</Text> by month-end
              without altering routine lifestyle expenditures.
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
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: OnboardingColors.primaryBlueDark,
  },
  headline: {
    fontFamily: Fonts.bold,
    fontSize: 26,
    lineHeight: 33,
    color: OnboardingColors.primaryText,
    letterSpacing: -0.4,
    marginBottom: OnboardingSpacing.xs,
  },
  headlineHighlight: {
    color: OnboardingColors.primaryBlueDark,
  },
  paragraph: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: OnboardingColors.secondaryText,
  },
  cockpitStage: {
    width: '100%',
    borderRadius: OnboardingRadius.xl,
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    padding: OnboardingSpacing.md,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 18,
    elevation: 3,
    gap: OnboardingSpacing.md,
  },
  netLiquidityCard: {
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.lg,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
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
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: OnboardingColors.secondaryText,
  },
  trendBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: OnboardingColors.successSurface,
    borderWidth: 1,
    borderColor: OnboardingColors.successBorder,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: OnboardingRadius.full,
  },
  trendText: {
    fontFamily: Fonts.bold,
    fontSize: 10,
    color: OnboardingColors.success,
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginVertical: 2,
  },
  balanceAmount: {
    fontFamily: Fonts.bold,
    fontSize: 26,
    lineHeight: 32,
    color: OnboardingColors.primaryText,
    letterSpacing: -0.5,
  },
  currencyLabel: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: OnboardingColors.secondaryText,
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
    backgroundColor: OnboardingColors.cardBackground,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    padding: OnboardingSpacing.sm + 2,
  },
  flowIconCircleIncome: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flowIconCircleExpense: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: OnboardingColors.urgentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flowLabel: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
  },
  incomeAmount: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: OnboardingColors.success,
  },
  expenseAmount: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: OnboardingColors.primaryText,
  },
  burnChartCard: {
    backgroundColor: OnboardingColors.cardBackground,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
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
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: OnboardingColors.primaryText,
  },
  optimalBadge: {
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: OnboardingRadius.full,
  },
  optimalText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.primaryBlueDark,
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
  chartLabelMuted: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
  },
  chartLabelPeak: {
    fontFamily: Fonts.bold,
    fontSize: 10,
    color: OnboardingColors.primaryBlueDark,
  },
  chartLabelActive: {
    fontFamily: Fonts.bold,
    fontSize: 10,
    color: '#0284C7',
  },
  categoryPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'space-between',
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.full,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  catDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  catName: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: OnboardingColors.primaryText,
  },
  catAmount: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
  ledgerStack: {
    gap: 10,
  },
  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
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
    borderRadius: OnboardingRadius.sm + 2,
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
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
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: OnboardingColors.primaryText,
  },
  autoPayBadge: {
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: OnboardingRadius.full,
  },
  autoPayText: {
    fontFamily: Fonts.medium,
    fontSize: 9,
    color: OnboardingColors.primaryBlueDark,
  },
  txSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
    marginTop: 1,
  },
  txRight: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  txAmountNegative: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: OnboardingColors.primaryText,
  },
  txAmountPositive: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: OnboardingColors.success,
  },
  txStatusScheduled: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.primaryBlueDark,
    marginTop: 1,
  },
  txStatusCleared: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
    marginTop: 1,
  },
  predictionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: OnboardingRadius.md,
    padding: OnboardingSpacing.sm + 3,
  },
  predictionIconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  predictionTextCol: {
    flex: 1,
  },
  predictionTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: OnboardingColors.primaryText,
    marginBottom: 2,
  },
  predictionDesc: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    lineHeight: 16,
    color: '#475569',
  },
  predictionHighlight: {
    fontFamily: Fonts.semiBold,
    color: OnboardingColors.primaryBlueDark,
  },
});
