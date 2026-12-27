import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Check, ChevronDown } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { Task } from '../../types';
import { AnimatedChevron, AnimatedDisclosure } from '../ui/MotionPrimitives';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface PriorityTasksSectionProps {
  onTaskCompleted?: (task: Task) => void;
}

interface AnimatedTaskRowProps {
  task: Task;
  isCompleted: boolean;
  isLast: boolean;
  isJustEntered: boolean;
  onCommitToggle: (task: Task) => void;
}

/**
 * Individual task row with pronounced 3-beat slide-down completion animation:
 * 1. Checkbox springs to Emerald + strikethrough sweeps across title + soft emerald highlight
 * 2. Row visibly slides DOWNWARD (+44px) out toward the Completed (n) section below
 * 3. Newly completed row settles downward (-20px -> 0) into the Completed list
 */
const AnimatedTaskRow: React.FC<AnimatedTaskRowProps> = ({
  task,
  isCompleted,
  isLast,
  isJustEntered,
  onCommitToggle,
}) => {
  const { colors, fonts, typography, prefersReducedMotion } = useTheme();
  const [isCompleting, setIsCompleting] = useState(false);

  const slideY = useRef(
    HAS_ANIMATED ? new Animated.Value(isJustEntered && !prefersReducedMotion ? (isCompleted ? -20 : 18) : 0) : null
  );
  const opacity = useRef(
    HAS_ANIMATED ? new Animated.Value(isJustEntered && !prefersReducedMotion ? 0 : 1) : null
  );
  const scale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const checkScale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const strikeScale = useRef(HAS_ANIMATED ? new Animated.Value(isCompleted ? 1 : 0) : null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isJustEntered && HAS_ANIMATED && slideY.current && opacity.current && !prefersReducedMotion) {
      Animated.parallel([
        Animated.spring(slideY.current, {
          toValue: 0,
          stiffness: 240,
          damping: 22,
          mass: 0.85,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(opacity.current, {
          toValue: 1,
          duration: 240,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    }
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [isJustEntered, prefersReducedMotion]);

  const formatDomainLabel = (domain: string) =>
    domain.charAt(0).toUpperCase() + domain.slice(1);

  const metaLine = isCompleted
    ? `Completed ${task.completedAt || 'today'}`
    : `${formatDomainLabel(task.domain)}${task.timeSlot ? ` · ${task.timeSlot}` : ''}`;

  const handlePress = () => {
    if (isCompleting) return;

    if (!HAS_ANIMATED || prefersReducedMotion || !slideY.current || !opacity.current || !scale.current) {
      onCommitToggle(task);
      return;
    }

    setIsCompleting(true);

    if (!isCompleted) {
      // Beat 1 (0–240ms): Spring checkbox pop + strikethrough sweep
      if (checkScale.current) {
        Animated.sequence([
          Animated.spring(checkScale.current, {
            toValue: 1.24,
            stiffness: 420,
            damping: 16,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.spring(checkScale.current, {
            toValue: 1,
            stiffness: 300,
            damping: 18,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]).start();
      }
      if (strikeScale.current) {
        Animated.timing(strikeScale.current, {
          toValue: 1,
          duration: 220,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }

      // Beat 2 (240–560ms): Pronounced downward slide-out (+44px) into Completed section below
      timerRef.current = setTimeout(() => {
        Animated.parallel([
          Animated.timing(slideY.current!, {
            toValue: 44,
            duration: 310,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(opacity.current!, {
            toValue: 0,
            duration: 270,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(scale.current!, {
            toValue: 0.96,
            duration: 280,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]).start(() => {
          onCommitToggle(task);
        });
      }, 240);
    } else {
      // Reverse: slide smoothly upward (-26px) back to Active list
      Animated.parallel([
        Animated.timing(slideY.current, {
          toValue: -26,
          duration: 240,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(opacity.current, {
          toValue: 0,
          duration: 210,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(() => {
        onCommitToggle(task);
      });
    }
  };

  const checkedVisual = isCompleted || isCompleting;
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const rowInner = (
    <Pressable
      testID={`priority-task-card-${task.id}`}
      onPress={handlePress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: isCompleted }}
      accessibilityLabel={`${task.title}, priority ${task.priority}, ${isCompleted ? 'completed' : 'not completed'}`}
      style={({ pressed }) => [
        styles.rowButton,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
        isCompleting && !isCompleted && { backgroundColor: colors.successTint },
        webPointer,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={styles.rowLeft}>
        {HAS_ANIMATED && checkScale.current && !prefersReducedMotion ? (
          <Animated.View
            style={[
              styles.checkCircle,
              {
                borderColor: checkedVisual ? colors.success : colors.borderActive,
                backgroundColor: checkedVisual ? colors.success : 'transparent',
                transform: [{ scale: checkScale.current }],
              },
            ]}
          >
            {checkedVisual ? <Check size={12} color="#FFFFFF" strokeWidth={3} /> : null}
          </Animated.View>
        ) : (
          <View
            style={[
              styles.checkCircle,
              {
                borderColor: checkedVisual ? colors.success : colors.borderActive,
                backgroundColor: checkedVisual ? colors.success : 'transparent',
              },
            ]}
          >
            {checkedVisual ? <Check size={12} color="#FFFFFF" strokeWidth={3} /> : null}
          </View>
        )}

        <View style={styles.textCol}>
          <View style={styles.titleWrap}>
            <Text
              numberOfLines={2}
              style={[
                styles.taskTitle,
                {
                  fontFamily: isCompleted ? fonts.medium : fonts.semiBold,
                  color: checkedVisual ? colors.textMuted : colors.textPrimary,
                },
                isCompleted && styles.strikethroughFallback,
              ]}
            >
              {task.title}
            </Text>
            {HAS_ANIMATED && strikeScale.current && !isCompleted && isCompleting ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.strikeOverlay,
                  {
                    backgroundColor: colors.textMuted,
                    transform: [{ scaleX: strikeScale.current }],
                  },
                ]}
              />
            ) : null}
          </View>

          {!isCompleted ? (
            <Text
              numberOfLines={1}
              style={[
                styles.taskMeta,
                typography.tabular,
                { fontFamily: fonts.regular, color: colors.textMuted },
              ]}
            >
              {metaLine}
            </Text>
          ) : null}
        </View>
      </View>

      {!isCompleted && task.priority === 'high' ? (
        <View
          style={[styles.highDot, { backgroundColor: colors.danger }]}
          accessibilityLabel="High priority"
        />
      ) : null}
    </Pressable>
  );

  if (!HAS_ANIMATED || !slideY.current || !opacity.current || !scale.current || prefersReducedMotion) {
    return rowInner;
  }

  return (
    <Animated.View
      style={{
        opacity: opacity.current,
        transform: [{ translateY: slideY.current }, { scale: scale.current }],
      }}
    >
      {rowInner}
    </Animated.View>
  );
};

export const PriorityTasksSection: React.FC<PriorityTasksSectionProps> = ({
  onTaskCompleted,
}) => {
  const router = useRouter();
  const { priorityTasks, toggleTask } = useLifeOS();
  const { colors, fonts, shadows, typography, prefersReducedMotion } = useTheme();

  const [completedOpen, setCompletedOpen] = useState(true);
  const [recentMovedId, setRecentMovedId] = useState<string | null>(null);
  const badgeScale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  const activeTasks = priorityTasks.filter((t) => !t.completed);
  const completedTasks = priorityTasks.filter((t) => t.completed);

  const handleCommitToggle = (task: Task) => {
    const wasCompleted = task.completed;
    setRecentMovedId(task.id);
    toggleTask(task.id);

    if (!wasCompleted) {
      onTaskCompleted?.(task);
      if (HAS_ANIMATED && badgeScale.current && !prefersReducedMotion) {
        Animated.sequence([
          Animated.spring(badgeScale.current, {
            toValue: 1.15,
            stiffness: 360,
            damping: 14,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.spring(badgeScale.current, {
            toValue: 1,
            stiffness: 260,
            damping: 18,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]).start();
      }
    }
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="dashboard-priority-tasks-section"
      style={[
        styles.card,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      {/* Header Row */}
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.cardTitle,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          Priority tasks
        </Text>

        <Pressable
          onPress={() => router.push('/(tabs)/tasks' as any)}
          hitSlop={8}
          style={webPointer}
          accessibilityRole="link"
          accessibilityLabel={`See all ${priorityTasks.length} priority tasks`}
        >
          <Text
            style={[
              styles.seeAllLink,
              typography.tabular,
              { fontFamily: fonts.medium, color: colors.textMuted },
            ]}
          >
            See all ({priorityTasks.length})
          </Text>
        </Pressable>
      </View>

      {/* Active Priority Tasks */}
      {activeTasks.length > 0 ? (
        <View>
          {activeTasks.map((task, idx) => (
            <AnimatedTaskRow
              key={`${task.id}-active`}
              task={task}
              isCompleted={false}
              isLast={idx === activeTasks.length - 1}
              isJustEntered={recentMovedId === task.id}
              onCommitToggle={handleCommitToggle}
            />
          ))}
        </View>
      ) : (
        <View style={styles.emptyWrap}>
          {completedTasks.length > 0 ? (
            <View style={[styles.allDonePill, { backgroundColor: colors.successTint }]}>
              <View style={[styles.allDoneIcon, { backgroundColor: colors.success }]}>
                <Check size={11} color="#FFFFFF" strokeWidth={3} />
              </View>
              <Text style={[styles.emptyText, { fontFamily: fonts.semiBold, color: colors.success }]}>
                You&apos;re all set for today
              </Text>
            </View>
          ) : (
            <Text style={[styles.emptyText, { fontFamily: fonts.medium, color: colors.textMuted }]}>
              All priority tasks completed today.
            </Text>
          )}
        </View>
      )}

      {/* Collapsible Completed (n) Section */}
      {completedTasks.length > 0 ? (
        <View style={[styles.completedSection, { borderTopColor: colors.borderSubtle }]}>
          <Pressable
            testID="priority-completed-toggle"
            onPress={() => setCompletedOpen((prev) => !prev)}
            style={[styles.completedHeader, webPointer]}
            accessibilityRole="button"
            accessibilityLabel={`Completed tasks, ${completedTasks.length}`}
          >
            {HAS_ANIMATED && badgeScale.current && !prefersReducedMotion ? (
              <Animated.Text
                style={[
                  styles.completedLabel,
                  typography.tabular,
                  {
                    fontFamily: fonts.semiBold,
                    color: colors.textMuted,
                    transform: [{ scale: badgeScale.current }],
                  },
                ]}
              >
                Completed ({completedTasks.length})
              </Animated.Text>
            ) : (
              <Text
                style={[
                  styles.completedLabel,
                  typography.tabular,
                  { fontFamily: fonts.semiBold, color: colors.textMuted },
                ]}
              >
                Completed ({completedTasks.length})
              </Text>
            )}

            <AnimatedChevron open={completedOpen}>
              <ChevronDown size={15} color={colors.textMuted} strokeWidth={2.2} />
            </AnimatedChevron>
          </Pressable>

          <AnimatedDisclosure open={completedOpen} testID="priority-completed-list">
            <View style={styles.completedList}>
              {completedTasks.map((task, idx) => (
                <AnimatedTaskRow
                  key={`${task.id}-done`}
                  task={task}
                  isCompleted
                  isLast={idx === completedTasks.length - 1}
                  isJustEntered={recentMovedId === task.id}
                  onCommitToggle={handleCommitToggle}
                />
              ))}
            </View>
          </AnimatedDisclosure>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 26,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 10,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  seeAllLink: {
    fontSize: 12,
    lineHeight: 16,
  },
  rowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingVertical: 14,
    gap: 12,
  },
  rowPressed: {
    opacity: 0.85,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    flex: 1,
    minWidth: 0,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  titleWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  taskTitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  strikethroughFallback: {
    textDecorationLine: 'line-through',
  },
  strikeOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    height: 1.5,
  },
  taskMeta: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 2,
  },
  highDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    flexShrink: 0,
  },
  emptyWrap: {
    paddingHorizontal: 22,
    paddingVertical: 18,
    alignItems: 'center',
  },
  allDonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 9999,
  },
  allDoneIcon: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  completedSection: {
    borderTopWidth: 1,
  },
  completedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingVertical: 13,
  },
  completedLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  completedList: {
    paddingBottom: 6,
  },
});
