import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';
import { CheckCircle2, RefreshCw } from 'lucide-react-native';
import { useTheme } from '../../../context/ThemeContext';
import { OdometerCounter } from '../../ui/MotionPrimitives';
import {
  GlassSurface,
  OnboardingSlideHeader,
  SamplePreviewBadge,
} from '../OnboardingGlassPrimitives';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface FinancesScreenProps {
  onBack?: () => void;
}

const CYCLES = [
  {
    total: '$2,480',
    sub: '$1,020 remaining of $3,500 sample budget',
    bars: [0.54, 0.78, 0.92, 0.48],
    breakdown: [
      { label: 'Essentials', pct: '48%' },
      { label: 'Living', pct: '32%' },
      { label: 'Subs', pct: '20%' },
    ],
    billPaid: false,
    subsStatus: '3 active · On track',
  },
  {
    total: '$2,608',
    sub: '$892 remaining · Sample bill settled',
    bars: [0.62, 0.84, 0.70, 0.88],
    breakdown: [
      { label: 'Essentials', pct: '51%' },
      { label: 'Living', pct: '30%' },
      { label: 'Subs', pct: '19%' },
    ],
    billPaid: true,
    subsStatus: '3 active · Verified',
  },
  {
    total: '$2,340',
    sub: '$1,160 remaining of $3,500 sample budget',
    bars: [0.48, 0.68, 0.86, 0.54],
    breakdown: [
      { label: 'Essentials', pct: '46%' },
      { label: 'Living', pct: '34%' },
      { label: 'Subs', pct: '20%' },
    ],
    billPaid: false,
    subsStatus: '3 active · On track',
  },
];

const WEEK_LABELS = ['W1', 'W2', 'W3', 'W4'];

/**
 * Slide 4 — Glassmorphic Finance, Cash Flow & Bills Preview.
 * Demonstrates animated financial summaries, spending breakdown, weekly pace chart,
 * and bill/subscription status indicators using clearly labeled sample data.
 */
export const FinancesScreen: React.FC<FinancesScreenProps> = () => {
  const { colors, fonts, radii, typography, prefersReducedMotion } = useTheme();
  const [cycleIdx, setCycleIdx] = useState(0);

  const barAnims = useRef(
    CYCLES[0].bars.map((v) => (HAS_ANIMATED ? new Animated.Value(v) : null))
  );

  useEffect(() => {
    if (prefersReducedMotion) return;
    const interval = setInterval(() => {
      setCycleIdx((prev) => (prev + 1) % CYCLES.length);
    }, 2500);
    return () => clearInterval(interval);
  }, [prefersReducedMotion]);

  const active = CYCLES[cycleIdx];

  useEffect(() => {
    if (!HAS_ANIMATED) return;
    barAnims.current.forEach((anim, idx) => {
      if (!anim) return;
      const target = active.bars[idx];
      if (prefersReducedMotion) {
        anim.setValue(target);
      } else {
        Animated.spring(anim, {
          toValue: target,
          stiffness: 185,
          damping: 20,
          delay: idx * 45,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }
    });
  }, [active, prefersReducedMotion]);

  return (
    <View testID="onboarding-slide-finances" style={styles.container}>
      {/* Layered Frosted-Glass Finance Preview */}
      <GlassSurface
        variant="card"
        glowTone={active.billPaid ? 'green' : 'none'}
        style={styles.previewCard}
        contentStyle={styles.previewInner}
      >
        {/* Top Row: Title + Explicit Sample Data Label */}
        <View style={styles.headerRow}>
          <Text style={[styles.cardTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            Monthly Cash Flow
          </Text>
          <SamplePreviewBadge label="Sample data" />
        </View>

        {/* Rolling Odometer Hero Summary */}
        <View style={styles.metricCenter}>
          <OdometerCounter
            value={active.total}
            color={colors.textPrimary}
            textStyle={styles.heroAmount}
          />
          <Text
            style={[
              styles.heroSub,
              typography.tabular,
              { fontFamily: fonts.medium, color: colors.textSecondary },
            ]}
          >
            {active.sub}
          </Text>
        </View>

        {/* Spending Breakdown Chips */}
        <View style={styles.breakdownRow}>
          {active.breakdown.map((item, idx) => (
            <View
              key={item.label}
              style={[
                styles.breakdownChip,
                { backgroundColor: colors.surfaceSecondary, borderRadius: radii.pill },
              ]}
            >
              <View
                style={[
                  styles.breakdownDot,
                  {
                    backgroundColor:
                      idx === 0
                        ? colors.accentBlue
                        : idx === 1
                          ? colors.accentTeal
                          : colors.accentViolet,
                  },
                ]}
              />
              <Text style={[styles.breakdownText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                {item.label}{' '}
                <Text style={[typography.tabular, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                  {item.pct}
                </Text>
              </Text>
            </View>
          ))}
        </View>

        {/* Continuously Morphing 4-Week Pace Chart */}
        <GlassSurface variant="inset" contentStyle={styles.barsInner}>
          <View style={styles.barsRow}>
            {WEEK_LABELS.map((label, idx) => {
              const anim = barAnims.current[idx];
              const isPeak = active.bars[idx] === Math.max(...active.bars);
              return (
                <View key={label} style={styles.barCol}>
                  <View
                    style={[
                      styles.barTrack,
                      { backgroundColor: colors.backgroundSecondary },
                    ]}
                  >
                    {HAS_ANIMATED && anim && !prefersReducedMotion ? (
                      <Animated.View
                        style={[
                          styles.barFill,
                          {
                            backgroundColor: isPeak ? colors.accentBlue : colors.accentCyan,
                            opacity: isPeak ? 1 : 0.68,
                            transform: [{ scaleY: anim }],
                          },
                        ]}
                      />
                    ) : (
                      <View
                        style={[
                          styles.barFill,
                          {
                            height: `${Math.round(active.bars[idx] * 100)}%`,
                            backgroundColor: isPeak ? colors.accentBlue : colors.accentCyan,
                            opacity: isPeak ? 1 : 0.68,
                          },
                        ]}
                      />
                    )}
                  </View>
                  <Text style={[styles.weekLabel, { fontFamily: fonts.medium, color: colors.textMuted }]}>
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>
        </GlassSurface>

        {/* Auto-Settling Bill & Subscription Status Footer */}
        <GlassSurface
          variant="inset"
          glowTone={active.billPaid ? 'green' : 'none'}
          contentStyle={styles.billInner}
        >
          <View style={styles.billLeft}>
            {active.billPaid ? (
              <CheckCircle2 size={15} color={colors.success} strokeWidth={2.3} />
            ) : (
              <View style={[styles.billDot, { backgroundColor: colors.accentBlue }]} />
            )}
            <View>
              <Text style={[styles.billName, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                Nordic Clean Energy
              </Text>
              <View style={styles.subRow}>
                <RefreshCw size={10} color={colors.textMuted} strokeWidth={2} />
                <Text style={[styles.subText, { fontFamily: fonts.regular, color: colors.textMuted }]}>
                  Subscriptions · {active.subsStatus}
                </Text>
              </View>
            </View>
          </View>
          <View
            style={[
              styles.billStatusPill,
              {
                backgroundColor: active.billPaid ? colors.successTint : colors.backgroundSecondary,
                borderRadius: radii.pill,
              },
            ]}
          >
            <Text
              style={[
                styles.billStatusText,
                typography.tabular,
                {
                  fontFamily: fonts.semiBold,
                  color: active.billPaid ? colors.success : colors.textPrimary,
                },
              ]}
            >
              {active.billPaid ? 'Paid · $128.40' : '$128.40 due'}
            </Text>
          </View>
        </GlassSurface>
      </GlassSurface>

      {/* Editorial Copy */}
      <OnboardingSlideHeader
        eyebrow="FINANCE & BILLS"
        eyebrowColor={colors.accentTeal}
        title="Effortless cash-flow clarity."
        subtitle="Track monthly pace, visualize spending breakdowns, and stay ahead of upcoming bills and subscriptions."
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 22,
  },
  previewCard: {
    width: '100%',
  },
  previewInner: {
    padding: 16,
    gap: 11,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: -0.2,
  },
  metricCenter: {
    alignItems: 'center',
    gap: 2,
  },
  heroAmount: {
    fontSize: 38,
    lineHeight: 44,
    letterSpacing: -1.6,
  },
  heroSub: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  breakdownRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  breakdownChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  breakdownDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  breakdownText: {
    fontSize: 11,
    lineHeight: 14,
  },
  barsInner: {
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 11,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  barTrack: {
    width: '100%',
    height: 62,
    borderRadius: 10,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
  },
  weekLabel: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  billInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  billLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  billDot: {
    width: 7.5,
    height: 7.5,
    borderRadius: 3.75,
  },
  billName: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  subText: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  billStatusPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  billStatusText: {
    fontSize: 11,
    lineHeight: 14,
  },
});
