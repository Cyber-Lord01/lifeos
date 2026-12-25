import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Check,
  CheckCheck,
  Clock,
  GripVertical,
  Pointer,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react-native';
import { OnboardingRadius, OnboardingSpacing } from '../../../constants/onboardingTheme';
import { useTheme } from '../../../context/ThemeContext';
import { OnboardingSubNav } from '../OnboardingSubNav';

interface TasksScreenProps {
  onBack: () => void;
}

interface OnboardingTaskItem {
  id: string;
  title: string;
  completed: boolean;
  priorityTag: string;
  priorityColor: 'high' | 'medium' | 'finance';
  categoryTag: string;
  timeSlot?: string;
}

export const TasksScreen: React.FC<TasksScreenProps> = ({ onBack }) => {
  const { colors, fonts, typography, radii, shadows, getModuleAccent } = useTheme();
  const tasksAccent = getModuleAccent('tasks');
  const copilotAccent = getModuleAccent('copilot');

  const [tasks, setTasks] = useState<OnboardingTaskItem[]>([
    {
      id: 'task-1',
      title: 'Finalise Q4 Product Roadmap presentation',
      completed: true,
      priorityTag: 'High',
      priorityColor: 'high',
      categoryTag: 'Design Strategy',
    },
    {
      id: 'task-2',
      title: 'Review quarterly insurance renewal',
      completed: false,
      priorityTag: 'Medium',
      priorityColor: 'medium',
      categoryTag: '2:00 PM',
      timeSlot: '2:00 PM',
    },
    {
      id: 'task-3',
      title: 'Send weekly financial summary',
      completed: false,
      priorityTag: 'Finance',
      priorityColor: 'finance',
      categoryTag: 'Auto-sync',
    },
  ]);

  // Baseline 6 total tasks: 3 preset background + 3 visible interactive
  const completedCount = 3 + tasks.filter((t) => t.completed).length;
  const totalTasks = 6;
  const momentumPercent = Math.round((completedCount / totalTasks) * 100);
  const remainingCount = totalTasks - completedCount;

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  };

  return (
    <View style={styles.container}>
      {/* Top Sub-Nav */}
      <OnboardingSubNav
        onBack={onBack}
        badgeLabel="LifeOS Engine"
        stepIndicator="02/05"
        moduleAccent="tasks"
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <ShieldCheck size={16} color={tasksAccent.primary} strokeWidth={2.4} />
          <Text
            style={[
              styles.badgeText,
              { fontFamily: fonts.semiBold, color: tasksAccent.primary },
            ]}
          >
            INTELLIGENT TASK ORCHESTRATION
          </Text>
        </View>

        <Text style={[styles.headline, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
          Turn Plans Into Progress.
        </Text>

        <Text style={[styles.paragraph, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
          Capture your ideas, organise your priorities, and keep track of everything
          that matters.
        </Text>
      </View>

      {/* Central Interface Module */}
      <View
        style={[
          shadows.elevated,
          styles.glassModule,
          {
            borderRadius: radii.xl,
            backgroundColor: colors.surfacePrimary,
            borderColor: colors.borderSubtle,
          },
        ]}
      >
        {/* Telemetry Dashboard Header Card */}
        <View
          style={[
            styles.telemetryCard,
            {
              backgroundColor: colors.backgroundSecondary,
              borderRadius: radii.card,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.telemetryHeader}>
            <View style={styles.momentumTitleGroup}>
              <View style={[styles.momentumDot, { backgroundColor: tasksAccent.primary }]} />
              <Text style={[styles.momentumTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                Today's Momentum
              </Text>
            </View>
            <Text
              style={[
                styles.momentumPercentText,
                typography.tabular,
                { fontFamily: fonts.bold, color: tasksAccent.primary },
              ]}
            >
              {momentumPercent}%
            </Text>
          </View>

          {/* Animated Progress Bar */}
          <View style={[styles.progressBarTrack, { backgroundColor: colors.surfaceTertiary }]}>
            <View
              style={[
                styles.progressBarFill,
                {
                  width: `${momentumPercent}%`,
                  backgroundColor: tasksAccent.primary,
                },
              ]}
            >
              <View style={[styles.progressBarCapGlow, { backgroundColor: colors.accentCyan }]} />
            </View>
          </View>

          {/* Productivity Summary Footer */}
          <View style={styles.telemetryFooter}>
            <View style={styles.doneCounterRow}>
              <CheckCheck size={14} color={tasksAccent.primary} strokeWidth={2.4} />
              <Text style={[styles.doneCounterText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                <Text
                  style={[
                    typography.tabular,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  {completedCount} of {totalTasks}
                </Text>{' '}
                Done
              </Text>
            </View>
            <View
              style={[
                styles.remainingPill,
                { backgroundColor: colors.surfaceTertiary, borderRadius: radii.pill },
              ]}
            >
              <Text
                style={[
                  styles.remainingText,
                  typography.tabular,
                  { fontFamily: fonts.medium, color: colors.textSecondary },
                ]}
              >
                {remainingCount} Remaining
              </Text>
            </View>
          </View>
        </View>

        {/* Interactive Tasks Stack */}
        <View style={styles.tasksStack}>
          {tasks.map((task) => (
            <View
              key={task.id}
              style={[
                styles.taskCard,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radii.control,
                  borderColor: colors.borderSubtle,
                },
              ]}
            >
              {/* Checkbox Button */}
              <Pressable
                onPress={() => toggleTask(task.id)}
                style={({ pressed }) => [
                  styles.checkbox,
                  task.completed
                    ? {
                        backgroundColor: tasksAccent.primary,
                        shadowColor: tasksAccent.primary,
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.35,
                        shadowRadius: 4,
                        elevation: 2,
                      }
                    : {
                        backgroundColor: colors.backgroundSecondary,
                        borderWidth: 1.5,
                        borderColor: colors.borderActive,
                      },
                  pressed && styles.buttonPressed,
                ]}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: task.completed }}
                accessibilityLabel={`Task: ${task.title}`}
              >
                {task.completed && (
                  <Check size={14} color={tasksAccent.onPrimary} strokeWidth={2.8} />
                )}
              </Pressable>

              {/* Task Details */}
              <View style={styles.taskDetails}>
                <Text
                  style={[
                    styles.taskTitle,
                    {
                      fontFamily: fonts.medium,
                      color: task.completed ? colors.textMuted : colors.textPrimary,
                      textDecorationLine: task.completed ? 'line-through' : 'none',
                    },
                  ]}
                  numberOfLines={2}
                >
                  {task.title}
                </Text>

                <View style={styles.tagsRow}>
                  {task.priorityColor === 'high' && (
                    <View
                      style={[
                        styles.tagBadge,
                        {
                          backgroundColor: colors.dangerTint,
                          borderWidth: 1,
                          borderColor: colors.danger,
                        },
                      ]}
                    >
                      <Text style={[styles.tagPriorityText, { fontFamily: fonts.bold, color: colors.danger }]}>
                        High
                      </Text>
                    </View>
                  )}
                  {task.priorityColor === 'medium' && (
                    <View
                      style={[
                        styles.tagBadge,
                        {
                          backgroundColor: colors.warningTint,
                          borderWidth: 1,
                          borderColor: colors.warning,
                        },
                      ]}
                    >
                      <Text style={[styles.tagPriorityText, { fontFamily: fonts.bold, color: colors.warning }]}>
                        Medium
                      </Text>
                    </View>
                  )}
                  {task.priorityColor === 'finance' && (
                    <View
                      style={[
                        styles.tagBadge,
                        {
                          backgroundColor: colors.blueTint,
                          borderWidth: 1,
                          borderColor: colors.accentBlue,
                        },
                      ]}
                    >
                      <Text style={[styles.tagPriorityText, { fontFamily: fonts.bold, color: colors.accentBlue }]}>
                        Finance
                      </Text>
                    </View>
                  )}

                  {task.timeSlot ? (
                    <View
                      style={[
                        styles.tagBadge,
                        styles.tagNeutralWithIcon,
                        { backgroundColor: colors.surfaceTertiary },
                      ]}
                    >
                      <Clock size={11} color={colors.accentCyan} strokeWidth={2.4} />
                      <Text
                        style={[
                          styles.tagNeutralText,
                          typography.tabular,
                          { fontFamily: fonts.medium, color: colors.textSecondary },
                        ]}
                      >
                        {task.timeSlot}
                      </Text>
                    </View>
                  ) : (
                    <View style={[styles.tagBadge, { backgroundColor: colors.surfaceTertiary }]}>
                      <Text style={[styles.tagNeutralText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                        {task.categoryTag}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              {/* Right Side Icon Indicator */}
              <View style={styles.taskRightSlot}>
                {task.completed ? (
                  <CheckCheck size={18} color={tasksAccent.primary} strokeWidth={2.2} />
                ) : task.id === 'task-2' ? (
                  <View style={[styles.boltCircle, { backgroundColor: tasksAccent.tint }]}>
                    <Zap size={14} color={tasksAccent.primary} strokeWidth={2.4} />
                  </View>
                ) : (
                  <GripVertical size={16} color={colors.textMuted} />
                )}
              </View>
            </View>
          ))}
        </View>

        {/* Smart Suggestion Banner */}
        <View
          style={[
            styles.suggestionBanner,
            {
              borderRadius: radii.control,
              backgroundColor: copilotAccent.tint,
              borderColor: copilotAccent.border,
            },
          ]}
        >
          <View style={[styles.suggestionIconBox, { backgroundColor: colors.surfaceIntelligence }]}>
            <Sparkles size={14} color={copilotAccent.primary} strokeWidth={2.4} />
          </View>
          <Text
            style={[
              styles.suggestionText,
              { fontFamily: fonts.medium, color: colors.textPrimary },
            ]}
            numberOfLines={2}
          >
            Smart Suggestion: Shift roadmap review to 3:30 PM for peak focus
          </Text>
        </View>
      </View>

      {/* Interactive Hint Pill */}
      <View style={styles.hintWrap}>
        <View
          style={[
            styles.hintPill,
            {
              borderRadius: radii.pill,
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <Pointer size={13} color={tasksAccent.primary} strokeWidth={2.4} />
          <Text style={[styles.hintText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
            Tap checkboxes to test task automation
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingHorizontal: OnboardingSpacing.gutter,
    alignItems: 'center',
  },
  narrativeHeader: {
    width: '100%',
    marginTop: OnboardingSpacing.sm,
    marginBottom: OnboardingSpacing.md,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: OnboardingSpacing.sm,
  },
  badgeText: {
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  headline: {
    fontSize: 26,
    lineHeight: 33,
    letterSpacing: -0.4,
    marginBottom: OnboardingSpacing.xs,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 21,
  },
  glassModule: {
    width: '100%',
    borderWidth: 1,
    padding: OnboardingSpacing.md,
    gap: OnboardingSpacing.md,
  },
  telemetryCard: {
    borderWidth: 1,
    padding: OnboardingSpacing.md - 2,
    gap: 10,
  },
  telemetryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  momentumTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  momentumDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  momentumTitle: {
    fontSize: 13,
  },
  momentumPercentText: {
    fontSize: 15,
  },
  progressBarTrack: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
    position: 'relative',
  },
  progressBarCapGlow: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 6,
    borderRadius: 3,
  },
  telemetryFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  doneCounterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  doneCounterText: {
    fontSize: 12,
  },
  remainingPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  remainingText: {
    fontSize: 10,
  },
  tasksStack: {
    width: '100%',
    gap: 10,
  },
  taskCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    padding: OnboardingSpacing.md - 3,
    gap: 10,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskDetails: {
    flex: 1,
    minWidth: 0,
  },
  taskTitle: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 4,
  },
  tagsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  tagBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: OnboardingRadius.full,
  },
  tagPriorityText: {
    fontSize: 9,
    textTransform: 'uppercase',
  },
  tagNeutralWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  tagNeutralText: {
    fontSize: 10,
  },
  taskRightSlot: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boltCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: OnboardingSpacing.sm + 3,
    borderWidth: 1,
  },
  suggestionIconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
  },
  hintWrap: {
    width: '100%',
    alignItems: 'center',
    marginTop: OnboardingSpacing.md,
  },
  hintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
  },
  hintText: {
    fontSize: 11,
  },
  buttonPressed: {
    opacity: 0.7,
  },
});
