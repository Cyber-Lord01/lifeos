import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { TrendingDown, TrendingUp } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { formatCurrency } from '../../utils/financeUtils';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface WeeklyDistributionCardProps {
  weeklySpending: [number, number, number, number];
  weeklyAverage: number;
  cycleRangeLabel: string;
}

const WEEK_LABELS = ['Week 1', 'Week 2', 'Week 3', 'Week 4'] as const;
const SHORT_LABELS = ['W1', 'W2', 'W3', 'W4'] as const;
const CHART_HEIGHT = 128;

function computeNiceCeiling(maxVal: number): number {
  if (maxVal <= 100) return 100;
  const step = maxVal <= 500 ? 100 : maxVal <= 2000 ? 200 : 500;
  return Math.ceil((maxVal * 1.15) / step) * step;
}

/**
 * Modern, self-explanatory interactive Weekly Spending Chart.
 * Features Y-axis scale guides, a dashed weekly average benchmark line,
 * slim tactile capsule bars, and tap-to-inspect week detail with delta vs average.
 */
export const WeeklyDistributionCard: React.FC<WeeklyDistributionCardProps> = ({
  weeklySpending,
  weeklyAverage,
  cycleRangeLabel,
}) => {
  const { colors, fonts, radii, shadows, typography, isDark, prefersReducedMotion } = useTheme();

  const peakIdx = useMemo(() => {
    const maxAmount = Math.max(...weeklySpending);
    const idx = weeklySpending.indexOf(maxAmount);
    return idx >= 0 ? idx : 0;
  }, [weeklySpending]);

  const [selectedIdx, setSelectedIdx] = useState<number>(peakIdx);

  useEffect(() => {
    setSelectedIdx(peakIdx);
  }, [peakIdx]);

  const ceiling = useMemo(
    () => computeNiceCeiling(Math.max(1, ...weeklySpending, weeklyAverage)),
    [weeklySpending, weeklyAverage]
  );

  const barAnims = useRef(
    SHORT_LABELS.map(() => (HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0.05) : null))
  );

  useEffect(() => {
    barAnims.current.forEach((anim, idx) => {
      if (!anim) return;
      if (prefersReducedMotion) {
        anim.setValue(1);
        return;
      }
      anim.setValue(0.05);
      Animated.spring(anim, {
        toValue: 1,
        stiffness: 190,
        damping: 20,
        delay: idx * 65,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    });
  }, [weeklySpending, prefersReducedMotion]);

  const selectedAmount = weeklySpending[selectedIdx] ?? 0;
  const deltaPct =
    weeklyAverage > 0
      ? Math.round(((selectedAmount - weeklyAverage) / weeklyAverage) * 100)
      : 0;
  const isAboveAvg = deltaPct > 0;

  const formattedAvg = formatCurrency(weeklyAverage, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const formattedSelected = formatCurrency(selectedAmount, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const formattedCeiling = formatCurrency(ceiling, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const formattedMid = formatCurrency(Math.round(ceiling / 2), {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  const avgLineBottom = Math.min(
    CHART_HEIGHT - 8,
    Math.max(8, Math.round((weeklyAverage / ceiling) * CHART_HEIGHT))
  );

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="finance-weekly-pace-card"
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
      {/* Header */}
      <View style={styles.headerRow}>
        <View>
          <Text style={[styles.title, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            Weekly spending
          </Text>
          <Text style={[styles.subtitle, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            {cycleRangeLabel} · Tap a week to inspect
          </Text>
        </View>

        <View
          style={[
            styles.avgPill,
            { backgroundColor: colors.surfaceSecondary, borderRadius: radii.pill },
          ]}
        >
          <Text
            style={[
              styles.avgText,
              typography.tabular,
              { fontFamily: fonts.medium, color: colors.textSecondary },
            ]}
          >
            Avg {formattedAvg}/wk
          </Text>
        </View>
      </View>

      {/* Interactive Selected-Week Summary Callout */}
      <View
        style={[
          styles.inspectorStrip,
          {
            backgroundColor: colors.surfaceSecondary,
            borderColor: colors.borderSubtle,
          },
        ]}
      >
        <View style={styles.inspectorLeft}>
          <Text style={[styles.inspectorWeek, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
            {WEEK_LABELS[selectedIdx]}
            {selectedIdx === peakIdx && selectedAmount > 0 ? ' · Peak' : ''}
          </Text>
          <Text
            style={[
              styles.inspectorAmount,
              typography.tabular,
              { fontFamily: fonts.bold, color: colors.textPrimary },
            ]}
          >
            {formattedSelected}
          </Text>
        </View>

        <View
          style={[
            styles.deltaPill,
            {
              backgroundColor: isAboveAvg ? colors.blueTint : colors.successTint,
              borderRadius: radii.pill,
            },
          ]}
        >
          {isAboveAvg ? (
            <TrendingUp size={12.5} color={colors.accentBlue} strokeWidth={2.4} />
          ) : (
            <TrendingDown size={12.5} color={colors.success} strokeWidth={2.4} />
          )}
          <Text
            style={[
              styles.deltaText,
              typography.tabular,
              {
                fontFamily: fonts.semiBold,
                color: isAboveAvg ? colors.accentBlue : colors.success,
              },
            ]}
          >
            {deltaPct === 0
              ? 'On avg'
              : `${deltaPct > 0 ? '+' : ''}${deltaPct}% vs avg`}
          </Text>
        </View>
      </View>

      {/* Clean Grid + Y-Axis + Dashed Avg Line + Slim Capsule Bars */}
      <View style={styles.chartBody}>
        {/* Y-Axis Scale Column */}
        <View style={styles.yAxisCol}>
          <Text style={[styles.axisLabel, typography.tabular, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            {formattedCeiling}
          </Text>
          <Text style={[styles.axisLabel, typography.tabular, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            {formattedMid}
          </Text>
          <Text style={[styles.axisLabel, typography.tabular, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            $0
          </Text>
        </View>

        {/* Plot Area */}
        <View style={styles.plotWrap}>
          {/* Horizontal Grid Lines */}
          <View pointerEvents="none" style={styles.gridOverlay}>
            <View style={[styles.gridLine, { borderBottomColor: colors.borderSubtle }]} />
            <View style={[styles.gridLine, { borderBottomColor: colors.borderSubtle }]} />
            <View style={[styles.gridLine, { borderBottomColor: colors.borderActive }]} />
          </View>

          {/* Dashed Average Pace Reference Line */}
          {weeklyAverage > 0 ? (
            <View
              pointerEvents="none"
              style={[
                styles.avgRefLine,
                {
                  bottom: avgLineBottom,
                  borderColor: colors.accentBlue,
                },
              ]}
            />
          ) : null}

          {/* Slim Interactive Capsule Columns */}
          <View style={styles.barsRow}>
            {weeklySpending.map((amount, idx) => {
              const barHeight = Math.max(10, Math.round((amount / ceiling) * CHART_HEIGHT));
              const isSelected = idx === selectedIdx;
              const anim = barAnims.current[idx];
              const shortAmt = formatCurrency(amount, {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              });

              const barColor = isSelected
                ? colors.accentBlue
                : isDark
                  ? 'rgba(245, 246, 248, 0.24)'
                  : 'rgba(17, 18, 20, 0.16)';

              return (
                <Pressable
                  key={SHORT_LABELS[idx]}
                  onPress={() => setSelectedIdx(idx)}
                  style={[styles.barCol, webPointer]}
                  accessibilityRole="button"
                  accessibilityLabel={`${WEEK_LABELS[idx]} spending ${shortAmt}`}
                  accessibilityState={{ selected: isSelected }}
                >
                  <View style={styles.barStage}>
                    {HAS_ANIMATED && anim && !prefersReducedMotion ? (
                      <Animated.View
                        style={[
                          styles.capsuleBar,
                          {
                            height: barHeight,
                            backgroundColor: barColor,
                            transform: [{ scaleY: anim }],
                          },
                        ]}
                      />
                    ) : (
                      <View
                        style={[
                          styles.capsuleBar,
                          {
                            height: barHeight,
                            backgroundColor: barColor,
                          },
                        ]}
                      />
                    )}
                  </View>

                  <Text
                    style={[
                      styles.weekLabel,
                      {
                        fontFamily: isSelected ? fonts.bold : fonts.medium,
                        color: isSelected ? colors.textPrimary : colors.textMuted,
                      },
                    ]}
                  >
                    {SHORT_LABELS[idx]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.25,
  },
  subtitle: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 2,
  },
  avgPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  avgText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  inspectorStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  inspectorLeft: {
    gap: 2,
  },
  inspectorWeek: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  inspectorAmount: {
    fontSize: 21,
    lineHeight: 25,
    letterSpacing: -0.6,
  },
  deltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  deltaText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  chartBody: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingTop: 4,
  },
  yAxisCol: {
    height: CHART_HEIGHT,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingRight: 2,
  },
  axisLabel: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  plotWrap: {
    flex: 1,
    position: 'relative',
  },
  gridOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: CHART_HEIGHT,
    justifyContent: 'space-between',
  },
  gridLine: {
    borderBottomWidth: 1,
    width: '100%',
  },
  avgRefLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderBottomWidth: 1.5,
    borderStyle: 'dashed',
    opacity: 0.45,
    zIndex: 1,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    zIndex: 2,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
  },
  barStage: {
    height: CHART_HEIGHT,
    justifyContent: 'flex-end',
    alignItems: 'center',
    width: '100%',
  },
  capsuleBar: {
    width: 24,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  weekLabel: {
    fontSize: 11.5,
    lineHeight: 15,
  },
});
