import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Target, Users, CreditCard, Receipt } from 'lucide-react-native';
import { GlassCard } from '../common/GlassCard';
import { CalmProgressRing } from '../common/CalmProgressRing';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { formatCurrency } from '../../utils/financeUtils';

export const TodaysFocusCard: React.FC = () => {
  const router = useRouter();
  const {
    tasks,
    priorityTasks,
    completedTasksCount,
    totalTasksCount,
    momentumPercentage,
    meetingsCount,
    todaySpent,
    dueTomorrowCount,
  } = useLifeOS();

  const remainingTasksCount = totalTasksCount - completedTasksCount;
  const remainingPrioritiesCount = priorityTasks.filter((t) => !t.completed).length;
  const nextUncompletedTask =
    priorityTasks.find((t) => !t.completed) || tasks.find((t) => !t.completed);

  const getStatusHeadline = () => {
    if (remainingTasksCount === 0) return 'All goals conquered!';
    if (remainingPrioritiesCount === 1 || remainingTasksCount === 1) return 'Final stretch';
    return 'Steady momentum';
  };

  const getStatusDescription = () => {
    if (remainingTasksCount === 0) {
      return 'Every milestone completed. Excellent work today!';
    }
    if (remainingPrioritiesCount === 1 || remainingTasksCount === 1) {
      return 'Just 1 milestone remaining before wrap-up.';
    }
    return `${remainingTasksCount} core milestones pending before 5:00 PM review block.`;
  };

  const getNextMilestoneText = () => {
    if (!nextUncompletedTask) {
      return 'All daily milestones completed';
    }
    if (nextUncompletedTask.id === 't-1') {
      return `Next: Q4 Roadmap (${nextUncompletedTask.timeSlot || '11:30 AM'})`;
    }
    const shortTitle =
      nextUncompletedTask.title.length > 22
        ? `${nextUncompletedTask.title.slice(0, 22)}…`
        : nextUncompletedTask.title;
    return `Next: ${shortTitle}${nextUncompletedTask.timeSlot ? ` (${nextUncompletedTask.timeSlot})` : ''}`;
  };

  return (
    <GlassCard style={styles.card}>
      {/* Top Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Target size={19} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.cardTitle}>Today's Focus</Text>
        </View>
        <View style={styles.percentageBadge}>
          <Text style={styles.percentageBadgeText}>{momentumPercentage}% Finished</Text>
        </View>
      </View>

      {/* Progress Dial & Contextual Summary */}
      <View style={styles.dialRow}>
        <CalmProgressRing
          progress={momentumPercentage}
          completedCount={completedTasksCount}
          totalCount={totalTasksCount}
          size={80}
          strokeWidth={5}
        />

        <View style={styles.summaryCol}>
          <Text style={styles.statusHeadline}>{getStatusHeadline()}</Text>
          <Text style={styles.statusDescription}>{getStatusDescription()}</Text>
          <View style={styles.nextRow}>
            <View style={styles.nextDot} />
            <Text style={styles.nextText} numberOfLines={1}>
              {getNextMilestoneText()}
            </Text>
          </View>
        </View>
      </View>

      {/* Micro Stat Badges Pill Strip */}
      <View style={styles.statsStrip}>
        <Pressable
          onPress={() => router.push('/(tabs)/calendar' as any)}
          style={styles.statBox}
        >
          <View style={styles.statValueRow}>
            <Users size={14} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.statValueText}>{meetingsCount}</Text>
          </View>
          <Text style={styles.statLabelText}>Meetings</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/(tabs)/finance' as any)}
          style={styles.statBox}
        >
          <View style={styles.statValueRow}>
            <CreditCard size={14} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.statValueText}>{formatCurrency(todaySpent)}</Text>
          </View>
          <Text style={styles.statLabelText}>Spent today</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/(tabs)/finance' as any)}
          style={styles.statBox}
        >
          <View style={styles.statValueRow}>
            <Receipt
              size={14}
              color={dueTomorrowCount > 0 ? Colors.error : Colors.primary}
              strokeWidth={2.2}
            />
            <Text style={styles.statValueText}>{dueTomorrowCount} Due</Text>
          </View>
          <Text style={styles.statLabelText}>Tomorrow</Text>
        </Pressable>
      </View>
    </GlassCard>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 20,
    marginBottom: Spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  percentageBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  percentageBadgeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
    letterSpacing: 0.3,
  },
  dialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    marginBottom: 16,
  },
  summaryCol: {
    flex: 1,
    justifyContent: 'center',
  },
  statusHeadline: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
    marginBottom: 4,
  },
  statusDescription: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.onSurfaceVariant,
    marginBottom: 6,
  },
  nextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nextDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
  },
  nextText: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    lineHeight: 15,
    color: Colors.primary,
    flex: 1,
  },
  statsStrip: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 2,
  },
  statBox: {
    flex: 1,
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  statValueText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  statLabelText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
});
