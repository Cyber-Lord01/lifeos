import React, { useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface InsightSlide {
  id: string;
  category: string;
  headline: string;
  summary: string;
  metricValue: string;
  deltaLabel: string;
  deltaTone: 'positive' | 'neutral' | 'alert';
  trendPoints: readonly number[]; // 5–7 normalized values (0.15..1.0)
  followUpLabel: string;
  onPressFollowUp?: () => void;
}

export interface PaginatedInsightCardProps {
  slides: readonly InsightSlide[];
  testID?: string;
}

/**
 * Beautiful UI (#20 Insight Cards) paginated AI analytics card for Home & Finance.
 * Features directional spring slide transitions, metric deltas, mini trend snapshot,
 * and a 1-tap Copilot follow-up trigger.
 */
export const PaginatedInsightCard: React.FC<PaginatedInsightCardProps> = ({
  slides,
  testID = 'paginated-insight-card',
}) => {
  const { colors, fonts, radii, shadows, typography, prefersReducedMotion } = useTheme();
  const [activeIndex, setActiveIndex] = useState(0);
  const slideX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const opacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  if (!slides || slides.length === 0) {
    return null;
  }

  const safeIndex = Math.min(activeIndex, slides.length - 1);
  const activeSlide = slides[safeIndex];

  const navigateSlide = (direction: -1 | 1) => {
    const nextIdx = (safeIndex + direction + slides.length) % slides.length;
    if (nextIdx === safeIndex) return;

    if (!HAS_ANIMATED || !slideX.current || !opacity.current || prefersReducedMotion) {
      setActiveIndex(nextIdx);
      return;
    }

    Animated.parallel([
      Animated.timing(slideX.current, {
        toValue: -direction * 14,
        duration: 95,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(opacity.current, {
        toValue: 0,
        duration: 90,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(() => {
      setActiveIndex(nextIdx);
      slideX.current!.setValue(direction * 18);
      Animated.parallel([
        Animated.spring(slideX.current!, {
          toValue: 0,
          stiffness: 300,
          damping: 25,
          mass: 0.8,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(opacity.current!, {
          toValue: 1,
          duration: 160,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    });
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const deltaColor =
    activeSlide.deltaTone === 'positive'
      ? colors.success
      : activeSlide.deltaTone === 'alert'
        ? colors.danger
        : colors.accentBlue;
  const deltaBg =
    activeSlide.deltaTone === 'positive'
      ? colors.successTint
      : activeSlide.deltaTone === 'alert'
        ? colors.dangerTint
        : colors.blueTint;

  const bodyNode = (
    <View style={styles.bodyStack}>
      <View style={styles.metricRow}>
        <View style={styles.metricLeft}>
          <Text
            style={[
              styles.categoryLabel,
              { fontFamily: fonts.semiBold, color: colors.textMuted },
            ]}
          >
            {activeSlide.category}
          </Text>
          <View style={styles.valueDeltaRow}>
            <Text
              style={[
                styles.metricValue,
                typography.tabular,
                { fontFamily: fonts.bold, color: colors.textPrimary },
              ]}
            >
              {activeSlide.metricValue}
            </Text>
            <View style={[styles.deltaPill, { backgroundColor: deltaBg }]}>
              {activeSlide.deltaTone === 'alert' ? (
                <TrendingDown size={11.5} color={deltaColor} strokeWidth={2.4} />
              ) : (
                <TrendingUp size={11.5} color={deltaColor} strokeWidth={2.4} />
              )}
              <Text
                style={[
                  styles.deltaText,
                  typography.tabular,
                  { fontFamily: fonts.semiBold, color: deltaColor },
                ]}
              >
                {activeSlide.deltaLabel}
              </Text>
            </View>
          </View>
        </View>

        {/* Mini Trend Snapshot */}
        <View style={styles.sparklineWrap} accessibilityLabel="Trend snapshot">
          {activeSlide.trendPoints.map((pt, idx) => {
            const clamped = Math.max(0.18, Math.min(1, pt));
            const isLatest = idx === activeSlide.trendPoints.length - 1;
            return (
              <View
                key={`${activeSlide.id}-bar-${idx}`}
                style={[
                  styles.sparkBar,
                  {
                    height: Math.round(clamped * 34),
                    backgroundColor: isLatest ? deltaColor : colors.surfaceTertiary,
                  },
                ]}
              />
            );
          })}
        </View>
      </View>

      <Text
        style={[
          styles.headlineText,
          { fontFamily: fonts.semiBold, color: colors.textPrimary },
        ]}
      >
        {activeSlide.headline}
      </Text>
      <Text
        style={[
          styles.summaryText,
          { fontFamily: fonts.regular, color: colors.textSecondary },
        ]}
      >
        {activeSlide.summary}
      </Text>

      {/* 1-Tap Follow-Up Chip */}
      {activeSlide.onPressFollowUp ? (
        <Pressable
          testID={`${testID}-followup-btn`}
          onPress={activeSlide.onPressFollowUp}
          accessibilityRole="button"
          accessibilityLabel={activeSlide.followUpLabel}
          style={({ pressed }) => [
            styles.followUpChip,
            {
              backgroundColor: colors.surfaceSecondary,
              borderRadius: radii.pill,
            },
            webPointer,
            pressed && styles.pressed,
          ]}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.followUpText,
              { fontFamily: fonts.medium, color: colors.textPrimary },
            ]}
          >
            {activeSlide.followUpLabel}
          </Text>
          <ArrowUpRight size={14} color={colors.textMuted} strokeWidth={2.2} />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      {/* Top Bar: Insights + Page Counter + Prev/Next */}
      <View style={styles.topRow}>
        <View style={styles.topLeft}>
          <View style={[styles.sparkBadge, { backgroundColor: colors.surfaceSecondary }]}>
            <Sparkles size={12} color={colors.accentBlue} strokeWidth={2.2} />
          </View>
          <Text
            style={[
              styles.topTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Insights
          </Text>
          <View style={[styles.countPill, { backgroundColor: colors.surfaceSecondary }]}>
            <Text
              style={[
                styles.countText,
                typography.tabular,
                { fontFamily: fonts.semiBold, color: colors.textMuted },
              ]}
            >
              {safeIndex + 1} / {slides.length}
            </Text>
          </View>
        </View>

        {slides.length > 1 ? (
          <View style={styles.navBtns}>
            <Pressable
              testID={`${testID}-prev`}
              onPress={() => navigateSlide(-1)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Previous insight"
              style={({ pressed }) => [
                styles.navCircle,
                { backgroundColor: colors.surfaceSecondary },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <ChevronLeft size={14} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
            <Pressable
              testID={`${testID}-next`}
              onPress={() => navigateSlide(1)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Next insight"
              style={({ pressed }) => [
                styles.navCircle,
                { backgroundColor: colors.surfaceSecondary },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <ChevronRight size={14} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
          </View>
        ) : null}
      </View>

      {HAS_ANIMATED && slideX.current && opacity.current && !prefersReducedMotion ? (
        <Animated.View
          style={{
            opacity: opacity.current,
            transform: [{ translateX: slideX.current }],
          }}
        >
          {bodyNode}
        </Animated.View>
      ) : (
        bodyNode
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
    marginBottom: 16,
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sparkBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 9999,
  },
  countText: {
    fontSize: 11,
    lineHeight: 14,
  },
  navBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyStack: {
    gap: 8,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  metricLeft: {
    flex: 1,
    gap: 3,
  },
  categoryLabel: {
    fontSize: 11,
    lineHeight: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  valueDeltaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  metricValue: {
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.8,
  },
  deltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  deltaText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  sparklineWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    height: 36,
    paddingBottom: 2,
  },
  sparkBar: {
    width: 6,
    borderRadius: 3,
  },
  headlineText: {
    fontSize: 14,
    lineHeight: 19,
    marginTop: 2,
  },
  summaryText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  followUpChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 9,
    marginTop: 4,
  },
  followUpText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.76,
    transform: [{ scale: 0.96 }],
  },
});
