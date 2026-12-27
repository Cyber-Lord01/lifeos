import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';
import { Check, Moon, Sun, Sunrise } from 'lucide-react-native';
import { useTheme } from '../../../context/ThemeContext';
import { OdometerCounter, SegmentedProgressBar } from '../../ui/MotionPrimitives';
import {
  GlassSurface,
  OnboardingSlideHeader,
  SamplePreviewBadge,
} from '../OnboardingGlassPrimitives';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.timing === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface TasksScreenProps {
  onBack?: () => void;
}

const DEMO_TASKS = [
  { id: '1', title: 'Morning hydration & plan', phase: 'Morning', time: '8:00 AM' },
  { id: '2', title: 'Finalize Q4 product roadmap', phase: 'Afternoon', time: '2:00 PM' },
  { id: '3', title: 'Evening shutdown & reflection', phase: 'Evening', time: '7:30 PM' },
];

const ROUTINE_PHASES = [
  { label: 'Morning Ritual', icon: 'sunrise' as const },
  { label: 'Afternoon Focus', icon: 'sun' as const },
  { label: 'Evening Shutdown', icon: 'moon' as const },
  { label: 'Day Complete', icon: 'moon' as const },
];

/**
 * Slide 2 — Glassmorphic Tasks & Daily Rituals Preview.
 * Demonstrates animated task completion, smoothly progressing daily momentum,
 * animated productivity percentage, and how routines evolve across the day.
 */
export const TasksScreen: React.FC<TasksScreenProps> = () => {
  const { colors, fonts, radii, typography, prefersReducedMotion } = useTheme();
  const [completedCount, setCompletedCount] = useState(prefersReducedMotion ? 2 : 0);
  const [slidingIndex, setSlidingIndex] = useState<number | null>(null);

  const slideY = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const slideOpacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || prefersReducedMotion || !slideY.current || !slideOpacity.current) {
      return;
    }

    let step = 0;
    let innerTimer: ReturnType<typeof setTimeout> | null = null;

    const runStep = () => {
      if (step < 3) {
        const targetIdx = step;
        setSlidingIndex(targetIdx);
        slideY.current!.setValue(0);
        slideOpacity.current!.setValue(1);

        innerTimer = setTimeout(() => {
          Animated.parallel([
            Animated.timing(slideY.current!, {
              toValue: 26,
              duration: 320,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(slideOpacity.current!, {
              toValue: 0,
              duration: 280,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]).start(() => {
            step += 1;
            setCompletedCount(step);
            setSlidingIndex(null);
            slideY.current!.setValue(0);
            slideOpacity.current!.setValue(1);
          });
        }, 420);
      } else {
        step = 0;
        setCompletedCount(0);
        setSlidingIndex(null);
      }
    };

    const interval = setInterval(runStep, 1950);
    return () => {
      clearInterval(interval);
      if (innerTimer) clearTimeout(innerTimer);
    };
  }, [prefersReducedMotion]);

  const pct = Math.round((completedCount / 3) * 100);
  const activePhase = ROUTINE_PHASES[completedCount] ?? ROUTINE_PHASES[0];

  const renderPhaseIcon = () => {
    if (activePhase.icon === 'sunrise') {
      return <Sunrise size={13} color={colors.warning} strokeWidth={2.2} />;
    }
    if (activePhase.icon === 'sun') {
      return <Sun size={13} color={colors.accentBlue} strokeWidth={2.2} />;
    }
    return (
      <Moon
        size={13}
        color={completedCount === 3 ? colors.success : colors.accentViolet}
        strokeWidth={2.2}
      />
    );
  };

  return (
    <View testID="onboarding-slide-tasks" style={styles.container}>
      {/* Layered Frosted-Glass Dashboard Preview */}
      <GlassSurface
        variant="card"
        glowTone={completedCount === 3 ? 'green' : 'none'}
        style={styles.previewCard}
        contentStyle={styles.previewInner}
      >
        {/* Top Row: Evolving Routine Phase + Sample Badge */}
        <View style={styles.headerRow}>
          <View style={[styles.phasePill, { backgroundColor: colors.surfaceSecondary, borderRadius: radii.pill }]}>
            {renderPhaseIcon()}
            <Text style={[styles.phaseText, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              {activePhase.label}
            </Text>
          </View>
          <SamplePreviewBadge label="Sample preview" />
        </View>

        {/* Daily Productivity Stat + Animated 5-Segment Momentum Bar */}
        <View style={styles.momentumRow}>
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { fontFamily: fonts.medium, color: colors.textMuted }]}>
              Daily momentum
            </Text>
            <View style={styles.statValueRow}>
              <OdometerCounter
                value={`${pct}%`}
                color={completedCount === 3 ? colors.success : colors.textPrimary}
                textStyle={styles.statPct}
              />
              <Text
                style={[
                  styles.statMeta,
                  typography.tabular,
                  { fontFamily: fonts.medium, color: colors.textSecondary },
                ]}
              >
                {completedCount === 3 ? 'All rituals complete' : `${completedCount} of 3 complete`}
              </Text>
            </View>
          </View>
        </View>

        <SegmentedProgressBar completed={completedCount} total={3} segments={5} />

        {/* Nested Frosted Task Rows */}
        <View style={styles.rowsStack}>
          {DEMO_TASKS.map((task, idx) => {
            const isDone = idx < completedCount;
            const isSliding = slidingIndex === idx;
            const showChecked = isDone || isSliding;

            const rowNode = (
              <GlassSurface
                variant="inset"
                glowTone={isSliding ? 'green' : 'none'}
                contentStyle={[
                  styles.taskRowInner,
                  isSliding ? { backgroundColor: colors.successTint } : undefined,
                ]}
              >
                <View
                  style={[
                    styles.checkCircle,
                    {
                      borderColor: showChecked ? colors.success : colors.borderActive,
                      backgroundColor: showChecked ? colors.success : 'transparent',
                    },
                  ]}
                >
                  {showChecked ? <Check size={11.5} color="#FFFFFF" strokeWidth={2.8} /> : null}
                </View>

                <View style={styles.taskTextCol}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.taskTitle,
                      {
                        fontFamily: fonts.medium,
                        color: showChecked ? colors.textMuted : colors.textPrimary,
                      },
                      showChecked && styles.strike,
                    ]}
                  >
                    {task.title}
                  </Text>
                  <Text style={[styles.taskPhase, { fontFamily: fonts.regular, color: colors.textMuted }]}>
                    {task.phase}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.taskTime,
                    typography.tabular,
                    {
                      fontFamily: fonts.semiBold,
                      color: isDone ? colors.success : colors.textMuted,
                    },
                  ]}
                >
                  {isDone ? 'Done' : task.time}
                </Text>
              </GlassSurface>
            );

            if (isSliding && HAS_ANIMATED && slideY.current && slideOpacity.current) {
              return (
                <Animated.View
                  key={task.id}
                  style={{
                    opacity: slideOpacity.current,
                    transform: [{ translateY: slideY.current }],
                  }}
                >
                  {rowNode}
                </Animated.View>
              );
            }

            return <View key={task.id}>{rowNode}</View>;
          })}
        </View>
      </GlassSurface>

      {/* Editorial Copy */}
      <OnboardingSlideHeader
        eyebrow="TASKS & RITUALS"
        eyebrowColor={colors.success}
        title="Build rhythm without overwhelm."
        subtitle="Morning, afternoon, and evening rituals flow naturally with calm completion feedback and live daily momentum."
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
  phasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  phaseText: {
    fontSize: 12,
    lineHeight: 15,
  },
  momentumRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  statCol: {
    gap: 2,
  },
  statLabel: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  statPct: {
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.9,
  },
  statMeta: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  rowsStack: {
    gap: 8,
    marginTop: 2,
  },
  taskRowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  checkCircle: {
    width: 21,
    height: 21,
    borderRadius: 10.5,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskTextCol: {
    flex: 1,
    gap: 1,
  },
  taskTitle: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  taskPhase: {
    fontSize: 11,
    lineHeight: 14,
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  taskTime: {
    fontSize: 11.5,
    lineHeight: 15,
  },
});
