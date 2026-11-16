import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
} from 'react-native';
import {
  Check,
  CheckCheck,
  Zap,
  Sparkles,
  Clock,
  GripVertical,
  ShieldCheck,
  Pointer,
} from 'lucide-react-native';
import { Fonts } from '../../../constants/theme';
import {
  OnboardingSpacing,
  OnboardingColors,
  OnboardingRadius,
} from '../../../constants/onboardingTheme';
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
  const completedCount = 3 + tasks.filter((t) => t.completed).length; // 3 + 1 = 4 of 6 initially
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
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <ShieldCheck size={16} color="#2563EB" strokeWidth={2.4} />
          <Text style={styles.badgeText}>INTELLIGENT TASK ORCHESTRATION</Text>
        </View>

        <Text style={styles.headline}>Turn Plans Into Progress.</Text>

        <Text style={styles.paragraph}>
          Capture your ideas, organise your priorities, and keep track of everything
          that matters.
        </Text>
      </View>

      {/* Central Glassmorphic Interface Module */}
      <View style={styles.glassModule}>
        {/* Telemetry Dashboard Header Card */}
        <View style={styles.telemetryCard}>
          <View style={styles.telemetryHeader}>
            <View style={styles.momentumTitleGroup}>
              <View style={styles.momentumDot} />
              <Text style={styles.momentumTitle}>Today's Momentum</Text>
            </View>
            <Text style={styles.momentumPercentText}>{momentumPercent}%</Text>
          </View>

          {/* Animated Progress Bar */}
          <View style={styles.progressBarTrack}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${momentumPercent}%` },
              ]}
            >
              <View style={styles.progressBarCapGlow} />
            </View>
          </View>

          {/* Productivity Summary Footer */}
          <View style={styles.telemetryFooter}>
            <View style={styles.doneCounterRow}>
              <CheckCheck size={14} color="#2563EB" strokeWidth={2.4} />
              <Text style={styles.doneCounterText}>
                <Text style={styles.doneBold}>{completedCount} of {totalTasks}</Text> Done
              </Text>
            </View>
            <View style={styles.remainingPill}>
              <Text style={styles.remainingText}>{remainingCount} Remaining</Text>
            </View>
          </View>
        </View>

        {/* Interactive Tasks Stack */}
        <View style={styles.tasksStack}>
          {tasks.map((task) => (
            <View key={task.id} style={styles.taskCard}>
              {/* Checkbox Button */}
              <Pressable
                onPress={() => toggleTask(task.id)}
                style={({ pressed }) => [
                  styles.checkbox,
                  task.completed ? styles.checkboxChecked : styles.checkboxUnchecked,
                  pressed && styles.buttonPressed,
                ]}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: task.completed }}
                accessibilityLabel={`Task: ${task.title}`}
              >
                {task.completed && <Check size={14} color="#FFFFFF" strokeWidth={2.8} />}
              </Pressable>

              {/* Task Details */}
              <View style={styles.taskDetails}>
                <Text
                  style={[
                    styles.taskTitle,
                    task.completed && styles.taskTitleCompleted,
                  ]}
                  numberOfLines={2}
                >
                  {task.title}
                </Text>

                <View style={styles.tagsRow}>
                  {task.priorityColor === 'high' && (
                    <View style={[styles.tagBadge, styles.tagHigh]}>
                      <Text style={styles.tagHighText}>High</Text>
                    </View>
                  )}
                  {task.priorityColor === 'medium' && (
                    <View style={[styles.tagBadge, styles.tagMedium]}>
                      <Text style={styles.tagMediumText}>Medium</Text>
                    </View>
                  )}
                  {task.priorityColor === 'finance' && (
                    <View style={[styles.tagBadge, styles.tagFinance]}>
                      <Text style={styles.tagFinanceText}>Finance</Text>
                    </View>
                  )}

                  {task.timeSlot ? (
                    <View style={[styles.tagBadge, styles.tagNeutralWithIcon]}>
                      <Clock size={11} color="#2563EB" strokeWidth={2.4} />
                      <Text style={styles.tagNeutralText}>{task.timeSlot}</Text>
                    </View>
                  ) : (
                    <View style={[styles.tagBadge, styles.tagNeutral]}>
                      <Text style={styles.tagNeutralText}>{task.categoryTag}</Text>
                    </View>
                  )}
                </View>
              </View>

              {/* Right Side Icon Indicator */}
              <View style={styles.taskRightSlot}>
                {task.completed ? (
                  <CheckCheck size={18} color="#2563EB" strokeWidth={2.2} />
                ) : task.id === 'task-2' ? (
                  <View style={styles.boltCircle}>
                    <Zap size={14} color="#2563EB" strokeWidth={2.4} />
                  </View>
                ) : (
                  <GripVertical size={16} color="#94A3B8" />
                )}
              </View>
            </View>
          ))}
        </View>

        {/* Smart Suggestion Banner */}
        <View style={styles.suggestionBanner}>
          <View style={styles.suggestionIconBox}>
            <Sparkles size={14} color="#2563EB" strokeWidth={2.4} />
          </View>
          <Text style={styles.suggestionText} numberOfLines={2}>
            Smart Suggestion: Shift roadmap review to 3:30 PM for peak focus
          </Text>
        </View>
      </View>

      {/* Interactive Hint Pill */}
      <View style={styles.hintWrap}>
        <View style={styles.hintPill}>
          <Pointer size={13} color="#2563EB" strokeWidth={2.4} />
          <Text style={styles.hintText}>Tap checkboxes to test task automation</Text>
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
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: OnboardingColors.primaryBlueDark,
  },
  headline: {
    fontFamily: Fonts.bold,
    fontSize: 26,
    lineHeight: 33,
    color: OnboardingColors.primaryText,
    letterSpacing: -0.4,
    marginBottom: OnboardingSpacing.xs,
  },
  paragraph: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: OnboardingColors.secondaryText,
  },
  glassModule: {
    width: '100%',
    borderRadius: OnboardingRadius.xl,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    padding: OnboardingSpacing.md,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 18,
    elevation: 3,
    gap: OnboardingSpacing.md,
  },
  telemetryCard: {
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.lg,
    borderWidth: 1,
    borderColor: OnboardingColors.borderSubtle,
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
    backgroundColor: OnboardingColors.primaryBlue,
  },
  momentumTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: OnboardingColors.primaryText,
  },
  momentumPercentText: {
    fontFamily: Fonts.bold,
    fontSize: 15,
    color: OnboardingColors.primaryBlueDark,
  },
  progressBarTrack: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    backgroundColor: OnboardingColors.border,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: OnboardingColors.primaryBlue,
    position: 'relative',
  },
  progressBarCapGlow: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 6,
    borderRadius: 3,
    backgroundColor: OnboardingColors.cyanAccent,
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
    fontFamily: Fonts.regular,
    fontSize: 12,
    color: OnboardingColors.secondaryText,
  },
  doneBold: {
    fontFamily: Fonts.semiBold,
    color: OnboardingColors.primaryText,
  },
  remainingPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: OnboardingRadius.full,
    backgroundColor: 'rgba(226, 232, 240, 0.7)',
  },
  remainingText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
  },
  tasksStack: {
    width: '100%',
    gap: 10,
  },
  taskCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: OnboardingColors.cardBackground,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    padding: OnboardingSpacing.md - 3,
    gap: 10,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: OnboardingColors.primaryBlueDark,
    shadowColor: OnboardingColors.primaryBlue,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 2,
  },
  checkboxUnchecked: {
    backgroundColor: OnboardingColors.background,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
  },
  taskDetails: {
    flex: 1,
    minWidth: 0,
  },
  taskTitle: {
    fontFamily: Fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: OnboardingColors.primaryText,
    marginBottom: 4,
  },
  taskTitleCompleted: {
    color: OnboardingColors.mutedText,
    textDecorationLine: 'line-through',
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
  tagHigh: {
    backgroundColor: OnboardingColors.urgentSurface,
    borderWidth: 1,
    borderColor: OnboardingColors.urgentBorder,
  },
  tagHighText: {
    fontFamily: Fonts.bold,
    fontSize: 9,
    color: OnboardingColors.urgent,
    textTransform: 'uppercase',
  },
  tagMedium: {
    backgroundColor: OnboardingColors.warningSurface,
    borderWidth: 1,
    borderColor: OnboardingColors.warningBorder,
  },
  tagMediumText: {
    fontFamily: Fonts.bold,
    fontSize: 9,
    color: OnboardingColors.warning,
    textTransform: 'uppercase',
  },
  tagFinance: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#E0F2FE',
  },
  tagFinanceText: {
    fontFamily: Fonts.bold,
    fontSize: 9,
    color: '#0284C7',
  },
  tagNeutral: {
    backgroundColor: '#F1F5F9',
  },
  tagNeutralWithIcon: {
    backgroundColor: '#F1F5F9',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  tagNeutralText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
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
    backgroundColor: OnboardingColors.secondarySurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: OnboardingSpacing.sm + 3,
    borderRadius: OnboardingRadius.md,
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  suggestionIconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionText: {
    flex: 1,
    fontFamily: Fonts.medium,
    fontSize: 11,
    lineHeight: 16,
    color: '#1E40AF',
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
    borderRadius: OnboardingRadius.full,
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  hintText: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
  buttonPressed: {
    opacity: 0.7,
  },
});
