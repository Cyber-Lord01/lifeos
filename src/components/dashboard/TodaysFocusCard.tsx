import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { formatCurrency } from '../../utils/financeUtils';
import { OdometerCounter, SegmentedProgressBar } from '../ui/MotionPrimitives';
import { AiInsightCard } from './AiInsightCard';

export interface TodaysFocusCardProps {
  onSelectScheduleTile?: () => void;
  onSelectSpendingTile?: () => void;
  onNotify?: (message: string, onUndo?: () => void) => void;
  hideInlineInsight?: boolean;
}

/**
 * Apple-style sculpted Hero Today Card featuring an oversized rolling odometer counter,
 * 5-segment Royal Blue -> Emerald progress bar, 2 soft gray inset tiles,
 * solid charcoal pill CTA, and quiet expandable inline AI Insight strip.
 */
export const TodaysFocusCard: React.FC<TodaysFocusCardProps> = ({
  onSelectScheduleTile,
  onSelectSpendingTile,
  onNotify,
  hideInlineInsight = false,
}) => {
  const router = useRouter();
  const { colors, fonts, radii, shadows, typography } = useTheme();
  const {
    tasks,
    priorityTasks,
    completedTasksCount,
    totalTasksCount,
    momentumPercentage,
    meetingsCount,
    todaySpent,
  } = useLifeOS();

  const remainingCount = Math.max(totalTasksCount - completedTasksCount, 0);
  const allDone = remainingCount === 0 && totalTasksCount > 0;
  const nextUncompletedTask =
    priorityTasks.find((t) => !t.completed) || tasks.find((t) => !t.completed);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const handlePrimaryCta = () => {
    if (allDone) {
      router.push('/(tabs)/calendar' as any);
    } else {
      router.push('/(tabs)/tasks' as any);
    }
  };

  return (
    <View
      testID="todays-focus-hero-card"
      style={[
        styles.heroCard,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      {/* Top Eyebrow + Soft Status Pill */}
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.eyebrow,
            { fontFamily: fonts.semiBold, color: colors.textMuted },
          ]}
        >
          TODAY&apos;S FOCUS
        </Text>

        <View
          style={[
            styles.statusPill,
            {
              borderRadius: radii.pill,
              backgroundColor: allDone ? colors.successTint : colors.blueTint,
            },
          ]}
        >
          <Text
            style={[
              styles.statusPillText,
              {
                fontFamily: fonts.semiBold,
                color: allDone ? colors.success : colors.accentBlue,
              },
            ]}
          >
            {allDone ? 'ALL SET' : 'ON TRACK'}
          </Text>
        </View>
      </View>

      {/* Centered Oversized Odometer Metric */}
      <View style={styles.heroCenter}>
        <Text
          style={[
            styles.heroTitle,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          {allDone ? "You're all set" : 'Deep work & priorities'}
        </Text>

        <OdometerCounter
          testID="daily-focus-odometer"
          value={allDone ? '✓' : String(remainingCount)}
          color={allDone ? colors.success : colors.textPrimary}
        />

        <Text
          style={[
            styles.heroSubtitle,
            { fontFamily: fonts.regular, color: colors.textSecondary },
          ]}
        >
          {allDone
            ? 'Every priority completed today'
            : remainingCount === 1
              ? 'Task remaining'
              : 'Tasks remaining'}
        </Text>
      </View>

      {/* 5-Segment Apple Royal Blue -> Emerald Progress Bar */}
      <View style={styles.progressBlock}>
        <View style={styles.progressHeader}>
          <Text
            style={[
              styles.progressCaption,
              typography.tabular,
              { fontFamily: fonts.medium, color: colors.textSecondary },
            ]}
          >
            {allDone
              ? 'All milestones complete'
              : `Milestone ${completedTasksCount} of ${totalTasksCount}`}
          </Text>
          <Text
            style={[
              styles.progressPct,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {momentumPercentage}%
          </Text>
        </View>

        <SegmentedProgressBar
          testID="daily-focus-segmented-bar"
          completed={completedTasksCount}
          total={Math.max(1, totalTasksCount)}
          segments={5}
        />
      </View>

      {/* 2 Soft Gray Inset Tiles */}
      <View style={styles.tilesRow}>
        <Pressable
          testID="focus-stat-meetings"
          onPress={
            onSelectScheduleTile ?? (() => router.push('/(tabs)/calendar' as any))
          }
          style={({ pressed }) => [
            styles.insetTile,
            { backgroundColor: colors.surfaceSecondary },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Meetings today: ${meetingsCount}`}
        >
          <Text
            style={[
              styles.tileLabel,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            Meetings today
          </Text>
          <Text
            style={[
              styles.tileValue,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {meetingsCount} {meetingsCount === 1 ? 'event' : 'events'}
          </Text>
        </Pressable>

        <Pressable
          testID="focus-stat-spent"
          onPress={
            onSelectSpendingTile ?? (() => router.push('/(tabs)/finance' as any))
          }
          style={({ pressed }) => [
            styles.insetTile,
            { backgroundColor: colors.surfaceSecondary },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Spent today: ${formatCurrency(todaySpent)}`}
        >
          <Text
            style={[
              styles.tileLabel,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            Spent today
          </Text>
          <Text
            style={[
              styles.tileValue,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {formatCurrency(todaySpent)}
          </Text>
        </Pressable>
      </View>

      {/* Adaptive Solid Charcoal Pill CTA */}
      <Pressable
        testID="todays-focus-cta"
        onPress={handlePrimaryCta}
        style={({ pressed }) => [
          styles.pillCta,
          {
            backgroundColor: colors.accentCyan,
            borderRadius: radii.pill,
          },
          webPointer,
          pressed && styles.ctaPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={
          allDone ? 'Review schedule' : nextUncompletedTask ? `Focus on ${nextUncompletedTask.title}` : 'Open tasks'
        }
      >
        <View style={styles.ctaSpacer} />
        <Text
          numberOfLines={1}
          style={[
            styles.ctaLabel,
            { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
          ]}
        >
          {allDone ? 'Review tomorrow' : 'Focus on next task'}
        </Text>
        <ArrowRight size={16} color={colors.onAccentCyan} strokeWidth={2.2} />
      </Pressable>

      {/* Quiet Expandable Inline AI Insight Strip */}
      {!hideInlineInsight ? <AiInsightCard inline onNotify={onNotify} /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 22,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  eyebrow: {
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.1,
  },
  statusPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 0.5,
  },
  heroCenter: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  heroTitle: {
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.2,
    marginBottom: 2,
  },
  heroSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 2,
  },
  progressBlock: {
    marginTop: 18,
    marginBottom: 16,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressCaption: {
    fontSize: 12,
    lineHeight: 16,
  },
  progressPct: {
    fontSize: 12,
    lineHeight: 16,
  },
  tilesRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  insetTile: {
    flex: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  tileLabel: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  tileValue: {
    fontSize: 15.5,
    lineHeight: 21,
    marginTop: 3,
  },
  pillCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 20,
    minHeight: 48,
  },
  ctaSpacer: {
    width: 16,
  },
  ctaLabel: {
    fontSize: 14.5,
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.9,
  },
  ctaPressed: {
    transform: [{ scale: 0.975 }],
    opacity: 0.92,
  },
});
