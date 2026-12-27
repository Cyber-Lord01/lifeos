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
import { Check, ChevronDown, Pencil, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { Task } from '../../types';
import { AnimatedChevron, AnimatedDisclosure } from '../ui/MotionPrimitives';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface TaskItemCardProps {
  task: Task;
  onToggle: (id: string) => void;
  onPressEdit: (task: Task) => void;
  onDelete?: (id: string) => void;
  onToggleSubtask?: (taskId: string, subtaskId: string) => void;
  onCompletedToast?: (task: Task) => void;
  isLast?: boolean;
  isMorningRitualVariant?: boolean;
}

/**
 * Apple Studio minimal hairline task row for sculpted ritual cards.
 * - Checkbox tap triggers a crisp 2-beat animation:
 *   1. Spring checkbox pop to Emerald + strikethrough sweep
 *   2. Pronounced downward slide-out (+44px) before committing completion
 * - Row body tap smoothly expands inline subtasks + quiet Edit / Delete pills.
 */
export const TaskItemCard: React.FC<TaskItemCardProps> = ({
  task,
  onToggle,
  onPressEdit,
  onDelete,
  onToggleSubtask,
  onCompletedToast,
  isLast = false,
}) => {
  const { colors, fonts, radii, typography, isDark, prefersReducedMotion } = useTheme();
  const isCompleted = task.completed;

  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);

  const slideY = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const opacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const scale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const checkScale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const strikeScale = useRef(HAS_ANIMATED ? new Animated.Value(isCompleted ? 1 : 0) : null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevCompletedRef = useRef(isCompleted);

  useEffect(() => {
    if (prevCompletedRef.current !== isCompleted) {
      prevCompletedRef.current = isCompleted;
      setIsCompleting(false);

      if (HAS_ANIMATED && slideY.current && opacity.current && scale.current) {
        if (prefersReducedMotion) {
          slideY.current.setValue(0);
          opacity.current.setValue(1);
          scale.current.setValue(1);
          strikeScale.current?.setValue(isCompleted ? 1 : 0);
        } else {
          // Settle cleanly into new state (downward settle when completed, upward settle when restored)
          slideY.current.setValue(isCompleted ? -16 : 16);
          opacity.current.setValue(0);
          scale.current.setValue(0.98);
          strikeScale.current?.setValue(isCompleted ? 1 : 0);

          Animated.parallel([
            Animated.spring(slideY.current, {
              toValue: 0,
              stiffness: 250,
              damping: 22,
              mass: 0.85,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(opacity.current, {
              toValue: 1,
              duration: 220,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.spring(scale.current, {
              toValue: 1,
              stiffness: 260,
              damping: 22,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]).start();
        }
      }
    }
  }, [isCompleted, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const handleTogglePress = () => {
    if (isCompleting) return;

    if (!HAS_ANIMATED || prefersReducedMotion || !slideY.current || !opacity.current || !scale.current) {
      onToggle(task.id);
      if (!isCompleted) {
        onCompletedToast?.(task);
      }
      return;
    }

    setIsCompleting(true);
    setExpanded(false);
    setConfirmDelete(false);

    if (!isCompleted) {
      // Beat 1 (0–220ms): Spring checkbox pop + strikethrough sweep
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
          duration: 210,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }

      // Beat 2 (220–520ms): Pronounced downward slide-out (+44px)
      timerRef.current = setTimeout(() => {
        Animated.parallel([
          Animated.timing(slideY.current!, {
            toValue: 44,
            duration: 300,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(opacity.current!, {
            toValue: 0,
            duration: 260,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(scale.current!, {
            toValue: 0.96,
            duration: 260,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]).start(() => {
          onToggle(task.id);
          onCompletedToast?.(task);
        });
      }, 220);
    } else {
      // Reverse: crisp upward slide (-26px) back to active
      Animated.parallel([
        Animated.timing(slideY.current, {
          toValue: -26,
          duration: 230,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(opacity.current, {
          toValue: 0,
          duration: 200,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(() => {
        onToggle(task.id);
      });
    }
  };

  const handleRowPress = () => {
    setExpanded((prev) => {
      if (prev) setConfirmDelete(false);
      return !prev;
    });
  };

  const handleDeletePress = () => {
    if (!onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    onDelete(task.id);
  };

  const domainLabel =
    task.projectTag || task.domain.charAt(0).toUpperCase() + task.domain.slice(1);
  const timeLabel = task.timeSlot || task.dueLabel || '';
  const hasSubtasks =
    Array.isArray(task.checklist) && task.checklist.length > 0;
  const subtaskTotal = hasSubtasks ? task.checklist!.length : task.checklistTotal ?? 0;
  const subtaskDone = hasSubtasks
    ? task.checklist!.filter((s) => s.completed).length
    : task.checklistCompleted ?? 0;

  const metaParts: string[] = [domainLabel];
  if (timeLabel) metaParts.push(timeLabel);
  if (subtaskTotal > 0) metaParts.push(`${subtaskDone}/${subtaskTotal} steps`);
  const metaLine = isCompleted
    ? `Completed${task.completedAt ? ` · ${task.completedAt}` : ''}`
    : metaParts.join(' · ');

  const priorityDotColor =
    !isCompleted && !task.isRoutine
      ? task.priority === 'urgent' || task.priority === 'high'
        ? colors.danger
        : task.priority === 'medium'
          ? colors.accentBlue
          : null
      : null;

  const showChecked = isCompleted || isCompleting;
  const completingBg =
    isCompleting && !isCompleted
      ? isDark
        ? 'rgba(34, 197, 94, 0.14)'
        : 'rgba(22, 163, 74, 0.08)'
      : 'transparent';

  const rowInner = (
    <View
      style={[
        styles.rowWrapper,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
        { backgroundColor: completingBg },
      ]}
    >
      <View style={styles.mainRow}>
        {/* Circular Apple Checkbox */}
        <Pressable
          testID={`task-checkbox-${task.id}`}
          onPress={handleTogglePress}
          hitSlop={10}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: showChecked }}
          accessibilityLabel={`Mark ${task.title} as ${isCompleted ? 'incomplete' : 'complete'}`}
          style={[styles.checkboxTouch, webPointer]}
        >
          {HAS_ANIMATED && checkScale.current ? (
            <Animated.View
              style={[
                styles.checkbox,
                {
                  borderColor: showChecked ? colors.success : colors.borderActive,
                  backgroundColor: showChecked ? colors.success : 'transparent',
                  transform: [{ scale: checkScale.current }],
                },
              ]}
            >
              {showChecked ? <Check size={12.5} color="#FFFFFF" strokeWidth={2.8} /> : null}
            </Animated.View>
          ) : (
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: showChecked ? colors.success : colors.borderActive,
                  backgroundColor: showChecked ? colors.success : 'transparent',
                },
              ]}
            >
              {showChecked ? <Check size={12.5} color="#FFFFFF" strokeWidth={2.8} /> : null}
            </View>
          )}
        </Pressable>

        {/* Row Body — Tap to expand subtasks & Edit/Delete */}
        <Pressable
          testID={`task-row-${task.id}`}
          onPress={handleRowPress}
          onLongPress={() => onPressEdit(task)}
          style={({ pressed }) => [
            styles.bodyPressable,
            webPointer,
            pressed && { opacity: 0.72 },
          ]}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${task.title}. ${metaLine}. Tap to ${expanded ? 'collapse' : 'expand'} details.`}
        >
          <View style={styles.textCol}>
            <View style={styles.titleWrap}>
              <Text
                numberOfLines={1}
                style={[
                  styles.title,
                  {
                    fontFamily: fonts.medium,
                    color: showChecked ? colors.textMuted : colors.textPrimary,
                  },
                  isCompleted && !HAS_ANIMATED ? styles.titleStrikeFallback : null,
                ]}
              >
                {task.title}
              </Text>
              {HAS_ANIMATED && strikeScale.current && showChecked ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.strikeLine,
                    {
                      backgroundColor: colors.textMuted,
                      transform: [{ scaleX: strikeScale.current }],
                    },
                  ]}
                />
              ) : null}
            </View>

            <View style={[styles.metaRow, { flexWrap: 'wrap' }]}>
              {priorityDotColor ? (
                <View style={[styles.priorityDot, { backgroundColor: priorityDotColor }]} />
              ) : null}
              <Text
                numberOfLines={1}
                style={[
                  styles.metaText,
                  typography.tabular,
                  { fontFamily: fonts.regular, color: colors.textMuted },
                ]}
              >
                {metaLine}
              </Text>
              {!isCompleted &&
              task.dueDate &&
              task.dueDate < new Date().toISOString().slice(0, 10) ? (
                <View
                  testID={`task-overdue-badge-${task.id}`}
                  style={{
                    paddingHorizontal: 6,
                    paddingVertical: 1.5,
                    borderRadius: 6,
                    backgroundColor: colors.dangerTint,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.semiBold,
                      fontSize: 10.5,
                      color: colors.danger,
                    }}
                  >
                    Overdue
                  </Text>
                </View>
              ) : null}
              {task.recurrence && task.recurrence !== 'none' ? (
                <View
                  style={{
                    paddingHorizontal: 6,
                    paddingVertical: 1.5,
                    borderRadius: 6,
                    backgroundColor: colors.blueTint,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.medium,
                      fontSize: 10.5,
                      color: colors.accentBlue,
                    }}
                  >
                    {task.recurrence.charAt(0).toUpperCase() + task.recurrence.slice(1)}
                  </Text>
                </View>
              ) : null}
              {task.isRoutine ? (
                <View
                  testID={`task-streak-badge-${task.id}`}
                  style={{
                    paddingHorizontal: 6,
                    paddingVertical: 1.5,
                    borderRadius: 6,
                    backgroundColor: colors.successTint,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.semiBold,
                      fontSize: 10.5,
                      color: colors.success,
                    }}
                  >
                    {`${task.streakCount ?? (isCompleted ? 1 : 0)}d streak`}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          <AnimatedChevron open={expanded} style={styles.chevronWrap}>
            <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
          </AnimatedChevron>
        </Pressable>
      </View>

      {/* Smooth Inline Disclosure: Subtasks + Quiet Edit / Delete Actions */}
      <AnimatedDisclosure open={expanded}>
        <View style={styles.disclosureBody}>
          {hasSubtasks ? (
            <View
              style={[
                styles.subtaskBox,
                { backgroundColor: colors.surfaceSecondary },
              ]}
            >
              {task.checklist!.map((sub) => (
                <Pressable
                  key={sub.id}
                  onPress={() => onToggleSubtask?.(task.id, sub.id)}
                  style={[styles.subtaskRow, webPointer]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: sub.completed }}
                  accessibilityLabel={`${sub.title}, ${sub.completed ? 'completed' : 'pending'}`}
                  hitSlop={4}
                >
                  <View
                    style={[
                      styles.subtaskCheck,
                      {
                        borderColor: sub.completed ? colors.success : colors.borderActive,
                        backgroundColor: sub.completed ? colors.success : 'transparent',
                      },
                    ]}
                  >
                    {sub.completed ? <Check size={10} color="#FFFFFF" strokeWidth={2.8} /> : null}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.subtaskText,
                      {
                        fontFamily: fonts.regular,
                        color: sub.completed ? colors.textMuted : colors.textPrimary,
                      },
                      sub.completed && styles.titleStrikeFallback,
                    ]}
                  >
                    {sub.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.actionRow}>
            <Pressable
              testID={`task-edit-${task.id}`}
              onPress={() => onPressEdit(task)}
              style={({ pressed }) => [
                styles.actionPill,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radii.pill,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${task.title}`}
            >
              <Pencil size={12.5} color={colors.textPrimary} strokeWidth={2} />
              <Text
                style={[
                  styles.actionText,
                  { fontFamily: fonts.medium, color: colors.textPrimary },
                ]}
              >
                Edit
              </Text>
            </Pressable>

            {onDelete ? (
              <Pressable
                testID={`task-delete-${task.id}`}
                onPress={handleDeletePress}
                style={({ pressed }) => [
                  styles.actionPill,
                  {
                    backgroundColor: confirmDelete
                      ? colors.danger
                      : isDark
                        ? 'rgba(248, 113, 113, 0.14)'
                        : 'rgba(220, 38, 38, 0.08)',
                    borderRadius: radii.pill,
                  },
                  webPointer,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  confirmDelete ? `Confirm delete ${task.title}` : `Delete ${task.title}`
                }
              >
                <Trash2
                  size={12.5}
                  color={confirmDelete ? '#FFFFFF' : colors.danger}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.actionText,
                    {
                      fontFamily: fonts.medium,
                      color: confirmDelete ? '#FFFFFF' : colors.danger,
                    },
                  ]}
                >
                  {confirmDelete ? 'Confirm delete' : 'Delete'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </AnimatedDisclosure>
    </View>
  );

  if (!HAS_ANIMATED || !slideY.current || !opacity.current || !scale.current) {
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

const styles = StyleSheet.create({
  rowWrapper: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkboxTouch: {
    paddingVertical: 2,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyPressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  titleWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    justifyContent: 'center',
  },
  title: {
    fontSize: 14.5,
    lineHeight: 20,
    letterSpacing: -0.15,
  },
  titleStrikeFallback: {
    textDecorationLine: 'line-through',
  },
  strikeLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1.5,
    borderRadius: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  priorityDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  metaText: {
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
  },
  chevronWrap: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disclosureBody: {
    paddingLeft: 34,
    paddingTop: 10,
    gap: 10,
  },
  subtaskBox: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  subtaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  subtaskCheck: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtaskText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  actionText: {
    fontSize: 12,
    lineHeight: 15,
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.96 }],
  },
});
