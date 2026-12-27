import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { Check, CheckCircle2, Pencil, Play, Plus, Square, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

export interface PlanStepItem {
  id: string;
  title: string;
  status: 'pending' | 'running' | 'done';
}

export interface AITaskPlanCardProps {
  title: string;
  initialSteps: string[];
  onExecuteStep: (stepTitle: string) => Promise<void> | void;
  onCompletePlan?: (completedCount: number) => void;
  testID?: string;
}

/**
 * Beautiful UI (#09 Task Plan) editable multi-step plan card.
 * Allows editing/adding/removing plan steps, then running the plan step-by-step
 * with live progress and a Stop control.
 */
export const AITaskPlanCard: React.FC<AITaskPlanCardProps> = ({
  title,
  initialSteps,
  onExecuteStep,
  onCompletePlan,
  testID = 'ai-task-plan-card',
}) => {
  const { colors, fonts, radii, isDark } = useTheme();
  const [steps, setSteps] = useState<PlanStepItem[]>(() =>
    initialSteps.map((s, idx) => ({
      id: `plan-step-${idx + 1}`,
      title: s,
      status: 'pending',
    }))
  );
  const [isEditing, setIsEditing] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [newStepText, setNewStepText] = useState('');
  const stopRef = React.useRef(false);

  const completedCount = steps.filter((s) => s.status === 'done').length;

  const handleUpdateStepTitle = (id: string, nextTitle: string) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, title: nextTitle } : s)));
  };

  const handleRemoveStep = (id: string) => {
    setSteps((prev) => prev.filter((s) => s.id !== id));
  };

  const handleAddStep = () => {
    const trimmed = newStepText.trim();
    if (!trimmed) return;
    setSteps((prev) => [
      ...prev,
      { id: `plan-step-${Date.now()}`, title: trimmed, status: 'pending' },
    ]);
    setNewStepText('');
  };

  const handleRunPlan = async () => {
    if (isRunning || steps.length === 0) return;
    setIsEditing(false);
    setIsRunning(true);
    stopRef.current = false;

    let doneSoFar = 0;
    for (let i = 0; i < steps.length; i++) {
      if (stopRef.current) break;
      const step = steps[i];
      if (step.status === 'done') {
        doneSoFar += 1;
        continue;
      }
      setSteps((prev) =>
        prev.map((s) => (s.id === step.id ? { ...s, status: 'running' } : s))
      );
      await new Promise((r) => setTimeout(r, 240));
      if (stopRef.current) {
        setSteps((prev) =>
          prev.map((s) => (s.id === step.id ? { ...s, status: 'pending' } : s))
        );
        break;
      }
      await Promise.resolve(onExecuteStep(step.title));
      doneSoFar += 1;
      setSteps((prev) =>
        prev.map((s) => (s.id === step.id ? { ...s, status: 'done' } : s))
      );
    }

    setIsRunning(false);
    if (!stopRef.current && doneSoFar >= steps.length) {
      setIsFinished(true);
      onCompletePlan?.(doneSoFar);
    }
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: isDark
            ? 'rgba(255, 255, 255, 0.05)'
            : 'rgba(255, 255, 255, 0.58)',
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTextCol}>
          <Text
            style={[
              styles.title,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {title}
          </Text>
          <Text
            style={[
              styles.meta,
              { fontFamily: fonts.medium, color: isFinished ? colors.success : colors.textMuted },
            ]}
          >
            {isFinished
              ? `All ${steps.length} tasks added to LifeOS`
              : isRunning
                ? `Adding step ${Math.min(completedCount + 1, steps.length)} of ${steps.length}...`
                : `${steps.length} editable steps`}
          </Text>
        </View>

        {!isRunning && !isFinished ? (
          <Pressable
            onPress={() => setIsEditing((prev) => !prev)}
            style={({ pressed }) => [
              styles.editBtn,
              {
                backgroundColor: colors.surfaceSecondary,
                borderRadius: radii.pill,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={isEditing ? 'Done editing plan' : 'Edit plan steps'}
          >
            <Pencil size={12} color={colors.textPrimary} strokeWidth={2} />
            <Text
              style={[
                styles.editBtnText,
                { fontFamily: fonts.medium, color: colors.textPrimary },
              ]}
            >
              {isEditing ? 'Done' : 'Edit'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Step Checklist */}
      <View style={styles.stepsList}>
        {steps.map((step, idx) => (
          <View
            key={step.id}
            style={[
              styles.stepRow,
              {
                backgroundColor:
                  step.status === 'running'
                    ? colors.blueTint
                    : isDark
                      ? 'rgba(255, 255, 255, 0.04)'
                      : 'rgba(255, 255, 255, 0.72)',
                borderColor:
                  step.status === 'running' ? colors.accentBlue : colors.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.stepBadge,
                {
                  backgroundColor:
                    step.status === 'done'
                      ? colors.success
                      : step.status === 'running'
                        ? colors.accentBlue
                        : colors.surfaceSecondary,
                },
              ]}
            >
              {step.status === 'done' ? (
                <Check size={11} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <Text
                  style={[
                    styles.stepNum,
                    {
                      fontFamily: fonts.semiBold,
                      color:
                        step.status === 'running' ? '#FFFFFF' : colors.textSecondary,
                    },
                  ]}
                >
                  {idx + 1}
                </Text>
              )}
            </View>

            {isEditing ? (
              <TextInput
                value={step.title}
                onChangeText={(txt) => handleUpdateStepTitle(step.id, txt)}
                style={[
                  styles.stepInput,
                  { fontFamily: fonts.medium, color: colors.textPrimary },
                ]}
              />
            ) : (
              <Text
                style={[
                  styles.stepTitle,
                  {
                    fontFamily: fonts.medium,
                    color:
                      step.status === 'done' ? colors.textMuted : colors.textPrimary,
                  },
                ]}
              >
                {step.title}
              </Text>
            )}

            {isEditing && steps.length > 1 ? (
              <Pressable
                onPress={() => handleRemoveStep(step.id)}
                hitSlop={6}
                style={webPointer}
                accessibilityRole="button"
                accessibilityLabel={`Remove step ${step.title}`}
              >
                <Trash2 size={13.5} color={colors.danger} strokeWidth={2} />
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>

      {isEditing ? (
        <View style={styles.addRow}>
          <TextInput
            value={newStepText}
            onChangeText={setNewStepText}
            onSubmitEditing={handleAddStep}
            placeholder="Add another step..."
            placeholderTextColor={colors.textMuted}
            style={[
              styles.addInput,
              {
                backgroundColor: colors.surfacePrimary,
                borderColor: colors.borderSubtle,
                color: colors.textPrimary,
                fontFamily: fonts.regular,
              },
            ]}
          />
          <Pressable
            onPress={handleAddStep}
            style={({ pressed }) => [
              styles.addBtn,
              { backgroundColor: colors.surfaceSecondary },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Add plan step"
          >
            <Plus size={15} color={colors.textPrimary} strokeWidth={2.2} />
          </Pressable>
        </View>
      ) : null}

      {/* Footer CTA */}
      <View style={styles.footerRow}>
        {isFinished ? (
          <View style={styles.doneBanner}>
            <CheckCircle2 size={15} color={colors.success} strokeWidth={2.2} />
            <Text
              style={[
                styles.doneText,
                { fontFamily: fonts.semiBold, color: colors.success },
              ]}
            >
              Plan created in Tasks
            </Text>
          </View>
        ) : isRunning ? (
          <Pressable
            onPress={() => {
              stopRef.current = true;
            }}
            style={({ pressed }) => [
              styles.stopBtn,
              { backgroundColor: colors.danger, borderRadius: radii.pill },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Stop running plan"
          >
            <Square size={12} color="#FFFFFF" strokeWidth={2.4} />
            <Text style={[styles.ctaText, { fontFamily: fonts.semiBold, color: '#FFFFFF' }]}>
              Stop
            </Text>
          </Pressable>
        ) : (
          <Pressable
            testID={`${testID}-run-btn`}
            onPress={handleRunPlan}
            style={({ pressed }) => [
              styles.runBtn,
              { backgroundColor: colors.accentCyan, borderRadius: radii.pill },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Run plan and add tasks"
          >
            <Play size={13} color={colors.onAccentCyan} strokeWidth={2.3} />
            <Text
              style={[
                styles.ctaText,
                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
              ]}
            >
              Run plan ({steps.length} tasks)
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTextCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 14.5,
    lineHeight: 19,
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  editBtnText: {
    fontSize: 12,
    lineHeight: 15,
  },
  stepsList: {
    gap: 7,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 13,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  stepBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stepNum: {
    fontSize: 11,
    lineHeight: 14,
  },
  stepTitle: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 18,
  },
  stepInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addInput: {
    flex: 1,
    height: 36,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 11,
    fontSize: 13,
  },
  addBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  runBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  stopBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  ctaText: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  doneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 4,
  },
  doneText: {
    fontSize: 13,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
});
