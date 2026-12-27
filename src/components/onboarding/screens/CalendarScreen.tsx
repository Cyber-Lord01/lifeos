import React, { useEffect, useRef, useState } from 'react';
import { Animated, LayoutChangeEvent, Platform, StyleSheet, Text, View } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';
import { useTheme } from '../../../context/ThemeContext';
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
    typeof Animated.timing === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CalendarScreenProps {
  onBack?: () => void;
}

const WEEK_STRIP = [
  { letter: 'M', num: 22 },
  { letter: 'T', num: 23 },
  { letter: 'W', num: 24 },
  { letter: 'T', num: 25 },
  { letter: 'F', num: 26 },
  { letter: 'S', num: 27 },
  { letter: 'S', num: 28 },
];

interface DemoDayPlan {
  openLabel: string;
  events: Array<{
    time: string;
    title: string;
    tag: string;
    kind: 'meeting' | 'focus';
  }>;
}

const SCHEDULES: Record<number, DemoDayPlan> = {
  1: {
    openLabel: '90m focus open',
    events: [
      { time: '10:00', title: 'Product Architecture Sync', tag: 'Team · 60m', kind: 'meeting' },
      { time: '02:00', title: 'Deep Design Sprint', tag: 'Protected Focus · 90m', kind: 'focus' },
    ],
  },
  2: {
    openLabel: '2h focus open',
    events: [
      { time: '09:30', title: 'Q4 Roadmap Alignment', tag: 'Studio B · 45m', kind: 'meeting' },
      { time: '01:30', title: 'Protected Focus Block', tag: 'Auto-fit in open slot', kind: 'focus' },
    ],
  },
  3: {
    openLabel: '75m focus open',
    events: [
      { time: '10:30', title: 'Weekly Rhythm Review', tag: 'Personal · 30m', kind: 'meeting' },
      { time: '03:00', title: 'Deep Strategy Window', tag: 'Protected Focus · 75m', kind: 'focus' },
    ],
  },
  4: {
    openLabel: '90m focus open',
    events: [
      { time: '09:00', title: 'Release Ship & Demo', tag: 'Team · 45m', kind: 'meeting' },
      { time: '02:30', title: 'Quiet Planning Hour', tag: 'Protected Focus · 90m', kind: 'focus' },
    ],
  },
};

const ACTIVE_SEQUENCE = [1, 2, 3, 4];

/**
 * Slide 3 — Glassmorphic Calendar & Focus-Block Preview.
 * Glides the active date selector smoothly across the week while sliding in
 * organized schedule rows and showing how focus blocks fit into open time.
 */
export const CalendarScreen: React.FC<CalendarScreenProps> = () => {
  const { colors, fonts, radii, shadows, typography, prefersReducedMotion } = useTheme();
  const [seqPos, setSeqPos] = useState(0);
  const [cellLayouts, setCellLayouts] = useState<Record<number, { x: number; width: number }>>({});

  const activeDayIdx = ACTIVE_SEQUENCE[seqPos];
  const circleX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const rowsSlideX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const rowsOpacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const interval = setInterval(() => {
      setSeqPos((prev) => (prev + 1) % ACTIVE_SEQUENCE.length);
    }, 2350);
    return () => clearInterval(interval);
  }, [prefersReducedMotion]);

  useEffect(() => {
    const layout = cellLayouts[activeDayIdx];
    if (HAS_ANIMATED && layout && circleX.current) {
      const targetX = layout.x + (layout.width - 34) / 2;
      if (prefersReducedMotion) {
        circleX.current.setValue(targetX);
      } else {
        Animated.spring(circleX.current, {
          toValue: targetX,
          stiffness: 250,
          damping: 23,
          mass: 0.85,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }
    }

    if (HAS_ANIMATED && rowsSlideX.current && rowsOpacity.current && !prefersReducedMotion) {
      rowsSlideX.current.setValue(20);
      rowsOpacity.current.setValue(0);
      Animated.parallel([
        Animated.spring(rowsSlideX.current, {
          toValue: 0,
          stiffness: 240,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(rowsOpacity.current, {
          toValue: 1,
          duration: 240,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    }
  }, [activeDayIdx, cellLayouts, prefersReducedMotion]);

  const handleCellLayout = (idx: number) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setCellLayouts((prev) => {
      if (prev[idx] && Math.abs(prev[idx].x - x) < 0.5) return prev;
      return { ...prev, [idx]: { x, width } };
    });
  };

  const dayPlan = SCHEDULES[activeDayIdx] || SCHEDULES[1];

  return (
    <View testID="onboarding-slide-calendar" style={styles.container}>
      {/* Layered Frosted-Glass Calendar Preview */}
      <GlassSurface
        variant="card"
        glowTone="blue"
        style={styles.previewCard}
        contentStyle={styles.previewInner}
      >
        <View style={styles.headerRow}>
          <Text style={[styles.monthTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            Schedule · Oct
          </Text>
          <View style={styles.headerRight}>
            <View
              style={[
                styles.openPill,
                { backgroundColor: colors.blueTint, borderRadius: radii.pill },
              ]}
            >
              <Text style={[styles.openText, { fontFamily: fonts.semiBold, color: colors.accentBlue }]}>
                {dayPlan.openLabel}
              </Text>
            </View>
          </View>
        </View>

        {/* Frosted 7-Day Strip with Spring-Gliding Active Circle */}
        <GlassSurface variant="inset" contentStyle={styles.stripBar}>
          {HAS_ANIMATED && cellLayouts[activeDayIdx] && circleX.current ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.glidingCircle,
                shadows.subtle,
                {
                  backgroundColor: colors.accentCyan,
                  transform: [{ translateX: circleX.current }],
                },
              ]}
            />
          ) : null}

          {WEEK_STRIP.map((d, idx) => {
            const isActive = idx === activeDayIdx;
            const showFallbackBg = isActive && (!HAS_ANIMATED || !cellLayouts[activeDayIdx]);
            return (
              <View key={d.num} onLayout={handleCellLayout(idx)} style={styles.dayCell}>
                <Text style={[styles.dayLetter, { fontFamily: fonts.medium, color: colors.textMuted }]}>
                  {d.letter}
                </Text>
                <View
                  style={[
                    styles.dayNumCircle,
                    showFallbackBg ? { backgroundColor: colors.accentCyan } : undefined,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNum,
                      typography.tabular,
                      {
                        fontFamily: fonts.semiBold,
                        color: isActive ? colors.onAccentCyan : colors.textPrimary,
                      },
                    ]}
                  >
                    {d.num}
                  </Text>
                </View>
              </View>
            );
          })}
        </GlassSurface>

        {/* Directionally Sliding Organized Schedule Rows */}
        <Animated.View
          style={[
            styles.eventsStack,
            HAS_ANIMATED && rowsSlideX.current && rowsOpacity.current && !prefersReducedMotion
              ? {
                  opacity: rowsOpacity.current,
                  transform: [{ translateX: rowsSlideX.current }],
                }
              : undefined,
          ]}
        >
          {dayPlan.events.map((ev) => {
            const isFocus = ev.kind === 'focus';
            return (
              <GlassSurface
                key={`${activeDayIdx}-${ev.time}`}
                variant="inset"
                glowTone={isFocus ? 'green' : 'none'}
                contentStyle={styles.eventCardInner}
              >
                <Text
                  style={[
                    styles.eventTime,
                    typography.tabular,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  {ev.time}
                </Text>
                <View
                  style={[
                    styles.accentBar,
                    {
                      backgroundColor: isFocus ? colors.success : colors.accentBlue,
                    },
                  ]}
                />
                <View style={styles.eventTextCol}>
                  <Text
                    numberOfLines={1}
                    style={[styles.eventTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
                  >
                    {ev.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.eventTag,
                      {
                        fontFamily: fonts.regular,
                        color: isFocus ? colors.success : colors.textMuted,
                      },
                    ]}
                  >
                    {ev.tag}
                  </Text>
                </View>
                {isFocus ? (
                  <ShieldCheck size={16} color={colors.success} strokeWidth={2.2} />
                ) : null}
              </GlassSurface>
            );
          })}
        </Animated.View>

        <View style={styles.cardFooter}>
          <SamplePreviewBadge label="Sample schedule preview" />
        </View>
      </GlassSurface>

      {/* Editorial Copy */}
      <OnboardingSlideHeader
        eyebrow="CALENDAR & SCHEDULE"
        eyebrowColor={colors.accentBlue}
        title="Protect your deep focus blocks."
        subtitle="Glide effortlessly across your week with conflict-aware timelines that fit focus sessions into open windows."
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
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  monthTitle: {
    fontSize: 14.5,
    lineHeight: 19,
    letterSpacing: -0.2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  openPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  openText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  stripBar: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 6,
    position: 'relative',
  },
  glidingCircle: {
    position: 'absolute',
    bottom: 10,
    left: 6,
    width: 34,
    height: 34,
    borderRadius: 17,
    zIndex: 0,
  },
  dayCell: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
    zIndex: 1,
  },
  dayLetter: {
    fontSize: 11,
    lineHeight: 14,
  },
  dayNumCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNum: {
    fontSize: 13.5,
    lineHeight: 17,
  },
  eventsStack: {
    gap: 8,
  },
  eventCardInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  eventTime: {
    width: 42,
    fontSize: 12.5,
    lineHeight: 16,
  },
  accentBar: {
    width: 3.5,
    height: 28,
    borderRadius: 2,
  },
  eventTextCol: {
    flex: 1,
    gap: 2,
  },
  eventTitle: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  eventTag: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  cardFooter: {
    alignItems: 'flex-end',
  },
});
