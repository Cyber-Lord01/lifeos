import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Check, Clock, ListChecks } from 'lucide-react-native';
import { Colors, Fonts, BorderRadius } from '../../constants/theme';
import { Task } from '../../types';

interface TaskItemCardProps {
  task: Task;
  onToggle: (id: string) => void;
  onPressEdit: (task: Task) => void;
  isMorningRitualVariant?: boolean;
}

export const TaskItemCard: React.FC<TaskItemCardProps> = ({
  task,
  onToggle,
  onPressEdit,
  isMorningRitualVariant = false,
}) => {
  const isCompleted = task.completed;

  // Compact Morning Ritual Card (Matches Stitch Morning section style)
  if (isMorningRitualVariant) {
    return (
      <Pressable
        onPress={() => onToggle(task.id)}
        onLongPress={() => onPressEdit(task)}
        style={({ pressed }) => [
          styles.morningCard,
          !isCompleted && styles.morningCardActive,
          pressed && styles.cardPressed,
        ]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isCompleted }}
        accessibilityLabel={`${task.title}, ${isCompleted ? 'completed' : 'pending'}`}
      >
        <Pressable
          onPress={() => onToggle(task.id)}
          hitSlop={12}
          style={[
            styles.morningCheckbox,
            isCompleted ? styles.morningCheckboxChecked : styles.morningCheckboxUnchecked,
          ]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isCompleted }}
          accessibilityLabel={`Mark ${task.title} as ${isCompleted ? 'incomplete' : 'complete'}`}
        >
          {isCompleted && <Check size={14} color="#FFFFFF" strokeWidth={2.8} />}
        </Pressable>

        <View style={styles.morningContent}>
          <Text
            style={[
              styles.morningTitle,
              isCompleted && styles.morningTitleCompleted,
            ]}
            numberOfLines={1}
          >
            {task.title}
          </Text>

          <View style={styles.morningMetaRow}>
            <View style={styles.morningTimeItem}>
              <Clock size={12} color={Colors.outline} strokeWidth={2} />
              <Text style={styles.morningTimeText}>
                {task.timeSlot || task.dueLabel || '8:00 AM'}
              </Text>
            </View>

            <View style={styles.morningDomainBadge}>
              <Text style={styles.morningDomainText}>
                {task.projectTag ||
                  task.domain.charAt(0).toUpperCase() + task.domain.slice(1)}
              </Text>
            </View>
          </View>
        </View>
      </Pressable>
    );
  }

  // Determine left accent border (High = coral red, Medium = secondary sage, Normal/Routine = none)
  const getLeftBorderStyle = () => {
    if (task.isRoutine) return null;
    if (task.priority === 'high' || task.priority === 'urgent') return styles.borderLeftHigh;
    if (task.priority === 'medium') return styles.borderLeftMedium;
    return null;
  };

  // Determine project tag pill styling matching Stitch tokens
  const getProjectPillStyles = () => {
    const tag = task.projectTag || '';
    if (tag === 'Design Strategy' || tag === 'Strategy') {
      return {
        pill: styles.projectPillSecondaryContainer,
        text: styles.projectTextSecondaryContainer,
      };
    }
    if (tag === 'Finance' || tag === 'Investments') {
      return {
        pill: styles.projectPillSecondaryFixed,
        text: styles.projectTextSecondaryFixed,
      };
    }
    if (tag === 'Life Admin') {
      return {
        pill: styles.projectPillLow,
        text: styles.projectTextLow,
      };
    }
    if (tag === 'Fitness') {
      return {
        pill: styles.projectPillHighContainer,
        text: styles.projectTextHighContainer,
      };
    }
    return {
      pill: styles.projectPillDefault,
      text: styles.projectTextDefault,
    };
  };

  const projectStyles = getProjectPillStyles();
  const hasSubtasks =
    typeof task.checklistTotal === 'number' && task.checklistTotal > 0;
  const subtaskProgressPercent = hasSubtasks
    ? Math.round(((task.checklistCompleted ?? 0) / (task.checklistTotal || 1)) * 100)
    : 0;

  return (
    <Pressable
      onPress={() => onPressEdit(task)}
      style={({ pressed }) => [
        styles.card,
        getLeftBorderStyle(),
        isCompleted && styles.cardCompleted,
        pressed && styles.cardPressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${task.title}. Tap to edit, or tap checkbox to toggle completion.`}
    >
      <View style={styles.topRow}>
        {/* Interactive Checkbox */}
        <Pressable
          onPress={() => onToggle(task.id)}
          hitSlop={10}
          style={[
            styles.checkbox,
            isCompleted ? styles.checkboxChecked : styles.checkboxUnchecked,
          ]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isCompleted }}
          accessibilityLabel={`Mark ${task.title} as ${isCompleted ? 'incomplete' : 'complete'}`}
        >
          {isCompleted && <Check size={13} color="#FFFFFF" strokeWidth={2.8} />}
        </Pressable>

        {/* Main Content Column */}
        <View style={styles.contentCol}>
          <Text
            style={[styles.title, isCompleted && styles.titleCompleted]}
            numberOfLines={1}
          >
            {task.title}
          </Text>

          {/* Tags Row */}
          <View style={styles.tagsRow}>
            {/* Priority Badge (omitted on Evening Routine to match Stitch) */}
            {!task.isRoutine && task.priority === 'high' && (
              <View style={[styles.tagPill, styles.highPriorityPill]}>
                <View style={styles.highPriorityDot} />
                <Text style={styles.highPriorityText}>High</Text>
              </View>
            )}

            {!task.isRoutine && task.priority === 'medium' && (
              <View style={[styles.tagPill, styles.mediumPriorityPill]}>
                <View style={styles.mediumPriorityDot} />
                <Text style={styles.mediumPriorityText}>Medium</Text>
              </View>
            )}

            {!task.isRoutine && task.priority === 'low' && (
              <View style={[styles.tagPill, styles.normalPriorityPill]}>
                <Text style={styles.normalPriorityText}>Normal</Text>
              </View>
            )}

            {/* Due Time Pill */}
            <View style={[styles.tagPill, styles.dueTimePill]}>
              <Clock size={12} color={Colors.outline} strokeWidth={2} />
              <Text style={styles.dueTimeText}>
                {task.dueLabel || `Today, ${task.timeSlot || '12:00 PM'}`}
              </Text>
            </View>

            {/* Project / Domain Tag */}
            <View style={[styles.tagPill, projectStyles.pill]}>
              <Text style={projectStyles.text}>
                {task.projectTag ||
                  task.domain.charAt(0).toUpperCase() + task.domain.slice(1)}
              </Text>
            </View>
          </View>

          {/* Micro Subtask Tracker */}
          {hasSubtasks && (
            <View style={styles.subtaskContainer}>
              <View style={styles.subtaskLeft}>
                <ListChecks size={15} color={Colors.primary} strokeWidth={2.2} />
                <Text style={styles.subtaskLabel}>
                  {task.checklistCompleted ?? 0}/{task.checklistTotal} subtasks done
                </Text>
              </View>

              <View style={styles.subtaskTrack}>
                <View
                  style={[
                    styles.subtaskFill,
                    { width: `${subtaskProgressPercent}%` },
                  ]}
                />
              </View>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  // Morning Ritual Variant Styles
  morningCard: {
    padding: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(241, 243, 254, 0.75)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  morningCardActive: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  morningCheckbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  morningCheckboxChecked: {
    backgroundColor: Colors.secondary,
  },
  morningCheckboxUnchecked: {
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1.5,
    borderColor: Colors.outlineVariant,
  },
  morningContent: {
    flex: 1,
  },
  morningTitle: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  morningTitleCompleted: {
    color: Colors.onSurfaceVariant,
    textDecorationLine: 'line-through',
  },
  morningMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  morningTimeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  morningTimeText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.outline,
  },
  morningDomainBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainer,
  },
  morningDomainText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },

  // Standard / Priority Task Card Styles
  card: {
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(193, 200, 196, 0.25)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  borderLeftHigh: {
    borderLeftWidth: 4,
    borderLeftColor: Colors.error,
  },
  borderLeftMedium: {
    borderLeftWidth: 4,
    borderLeftColor: Colors.secondary,
  },
  cardCompleted: {
    opacity: 0.72,
  },
  cardPressed: {
    transform: [{ scale: 0.99 }],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  checkbox: {
    marginTop: 2,
    width: 20,
    height: 20,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxUnchecked: {
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: 'rgba(193, 200, 196, 0.75)',
  },
  checkboxChecked: {
    backgroundColor: Colors.primary,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  contentCol: {
    flex: 1,
  },
  title: {
    fontFamily: Fonts.medium,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  titleCompleted: {
    color: '#858B98',
    textDecorationLine: 'line-through',
  },
  tagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: BorderRadius.full,
  },
  highPriorityPill: {
    backgroundColor: Colors.errorContainer,
  },
  highPriorityDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.error,
  },
  highPriorityText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: '#93000A',
    letterSpacing: 0.2,
  },
  mediumPriorityPill: {
    backgroundColor: Colors.surfaceContainerHigh,
  },
  mediumPriorityDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.secondary,
  },
  mediumPriorityText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurface,
    letterSpacing: 0.2,
  },
  normalPriorityPill: {
    backgroundColor: Colors.surfaceContainer,
  },
  normalPriorityText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
    letterSpacing: 0.2,
  },
  dueTimePill: {
    backgroundColor: Colors.surfaceContainer,
  },
  dueTimeText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  projectPillSecondaryContainer: {
    backgroundColor: Colors.secondaryContainer,
  },
  projectTextSecondaryContainer: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
  },
  projectPillSecondaryFixed: {
    backgroundColor: Colors.secondaryContainer,
  },
  projectTextSecondaryFixed: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
  },
  projectPillLow: {
    backgroundColor: Colors.surfaceContainerLow,
  },
  projectTextLow: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  projectPillHighContainer: {
    backgroundColor: Colors.surfaceContainerHigh,
  },
  projectTextHighContainer: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  projectPillDefault: {
    backgroundColor: Colors.surfaceContainer,
  },
  projectTextDefault: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  subtaskContainer: {
    marginTop: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: 'rgba(241, 243, 254, 0.55)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subtaskLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subtaskLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
    letterSpacing: 0.2,
  },
  subtaskTrack: {
    width: 64,
    height: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerHigh,
    overflow: 'hidden',
  },
  subtaskFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
});
