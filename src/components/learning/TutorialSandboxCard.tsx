import React from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  FlaskConical,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import type { PracticeKind } from '../../data/learningContent';

export interface TutorialSandboxState {
  quickActionAnswer: string | null;
  taskTitle: string;
  taskPriority: 'low' | 'medium' | 'high' | 'urgent';
  taskRitual: 'morning' | 'afternoon' | 'evening';
  taskTime: string;
  taskAlarm: boolean;
  taskSaved: boolean;
  taskCompleted: boolean;
  eventTitle: string;
  eventCategory: 'Work' | 'Focus' | 'Personal';
  eventTime: string;
  eventSaved: boolean;
  expenseMerchant: string;
  expenseAmount: string;
  expenseType: 'debit' | 'credit';
  expenseCategory: 'Food' | 'Transport' | 'Bills';
  expenseSaved: boolean;
  copilotPromptChosen: string | null;
  copilotApproved: boolean;
}

export function createInitialSandboxState(): TutorialSandboxState {
  return {
    quickActionAnswer: null,
    taskTitle: 'Prepare weekly plan',
    taskPriority: 'high',
    taskRitual: 'morning',
    taskTime: '9:00 AM',
    taskAlarm: true,
    taskSaved: false,
    taskCompleted: false,
    eventTitle: 'Deep Focus Block',
    eventCategory: 'Focus',
    eventTime: '10:00 AM – 11:00 AM',
    eventSaved: false,
    expenseMerchant: 'Coffee Shop',
    expenseAmount: '12.50',
    expenseType: 'debit',
    expenseCategory: 'Food',
    expenseSaved: false,
    copilotPromptChosen: null,
    copilotApproved: false,
  };
}

export interface TutorialSandboxCardProps {
  kind: PracticeKind;
  state: TutorialSandboxState;
  onChange: (patch: Partial<TutorialSandboxState>) => void;
  onPracticeDone?: () => void;
}

const SAMPLE_COPILOT_REPLIES: Record<string, string> = {
  'Help me organise my day':
    '1. Review your 2 highest-priority tasks first.\n2. Block 60 minutes on Calendar for focused work.\n3. Check upcoming bills only after deep work.',
  'Draft a task to call the dentist':
    'Draft ready: "Call dentist" (Medium priority, Tomorrow at 10:00 AM). Status: Pending your confirmation before saving.',
  'How do I track expenses?':
    'Open Finance → tap + in the top bar → choose Expense (debit), enter merchant & amount, pick a category, and tap Add transaction.',
};

export const TutorialSandboxCard: React.FC<TutorialSandboxCardProps> = ({
  kind,
  state,
  onChange,
  onPracticeDone,
}) => {
  const { colors, fonts, isDark } = useTheme();
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const chipBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)';
  const inputBg = isDark ? 'rgba(14,15,18,0.65)' : 'rgba(236,238,243,0.92)';

  const renderChip = (
    label: string,
    selected: boolean,
    onPress: () => void,
    testID?: string
  ) => (
    <Pressable
      key={label}
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? colors.accentCyan : chipBg,
          borderColor: selected ? colors.accentCyan : colors.borderSubtle,
        },
        webPointer,
        pressed && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.chipText,
          {
            fontFamily: selected ? fonts.semiBold : fonts.medium,
            color: selected ? colors.onAccentCyan : colors.textPrimary,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  let content: React.ReactNode = null;

  switch (kind) {
    case 'quick_actions_quiz': {
      const answeredCorrectly = state.quickActionAnswer === 'event';
      content = (
        <View style={styles.block}>
          <Text style={[styles.promptLabel, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
            You want to block a 2 PM meeting. Which Home shortcut should you tap?
          </Text>
          <View style={styles.chipRow}>
            {renderChip('New Task', state.quickActionAnswer === 'task', () =>
              onChange({ quickActionAnswer: 'task' })
            )}
            {renderChip(
              'New Event',
              state.quickActionAnswer === 'event',
              () => {
                onChange({ quickActionAnswer: 'event' });
                onPracticeDone?.();
              },
              'sandbox-qa-correct'
            )}
            {renderChip('Log Expense', state.quickActionAnswer === 'expense', () =>
              onChange({ quickActionAnswer: 'expense' })
            )}
          </View>
          {state.quickActionAnswer ? (
            <Text
              style={[
                styles.feedbackText,
                {
                  fontFamily: fonts.medium,
                  color: answeredCorrectly ? colors.success : colors.warning,
                },
              ]}
            >
              {answeredCorrectly
                ? 'Correct! New Event takes you straight to Calendar to block time.'
                : 'Close — meetings go on your Calendar, so try tapping New Event.'}
            </Text>
          ) : null}
        </View>
      );
      break;
    }

    case 'task_name_priority':
      content = (
        <View style={styles.block}>
          <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Task title
          </Text>
          <TextInput
            testID="sandbox-task-title-input"
            value={state.taskTitle}
            onChangeText={(val) => onChange({ taskTitle: val, taskSaved: false })}
            placeholder="e.g. Call client"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.input,
              { backgroundColor: inputBg, color: colors.textPrimary, fontFamily: fonts.regular },
            ]}
          />
          <View style={styles.chipRow}>
            {['Prepare weekly plan', 'Buy groceries', 'Reply to email'].map((preset) =>
              renderChip(preset, state.taskTitle === preset, () =>
                onChange({ taskTitle: preset, taskSaved: false })
              )
            )}
          </View>
          <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Priority (High & Urgent show on Home)
          </Text>
          <View style={styles.chipRow}>
            {(['low', 'medium', 'high', 'urgent'] as const).map((p) =>
              renderChip(p.charAt(0).toUpperCase() + p.slice(1), state.taskPriority === p, () => {
                onChange({ taskPriority: p, taskSaved: false });
                onPracticeDone?.();
              })
            )}
          </View>
        </View>
      );
      break;

    case 'task_schedule_alarm':
      content = (
        <View style={styles.block}>
          <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Ritual section
          </Text>
          <View style={styles.chipRow}>
            {(['morning', 'afternoon', 'evening'] as const).map((r) =>
              renderChip(r.charAt(0).toUpperCase() + r.slice(1), state.taskRitual === r, () =>
                onChange({ taskRitual: r, taskSaved: false })
              )
            )}
          </View>
          <Text style={[styles.fieldLabel, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Scheduled time
          </Text>
          <View style={styles.chipRow}>
            {['9:00 AM', '2:00 PM', '6:30 PM'].map((t) =>
              renderChip(t, state.taskTime === t, () => onChange({ taskTime: t }))
            )}
          </View>
          <Pressable
            testID="sandbox-task-alarm-toggle"
            onPress={() => {
              onChange({ taskAlarm: !state.taskAlarm });
              onPracticeDone?.();
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: state.taskAlarm }}
            style={[
              styles.toggleRow,
              {
                backgroundColor: state.taskAlarm ? colors.blueTint : chipBg,
                borderColor: state.taskAlarm ? colors.accentBlue : colors.borderSubtle,
              },
              webPointer,
            ]}
          >
            <Bell
              size={15}
              color={state.taskAlarm ? colors.accentBlue : colors.textSecondary}
              strokeWidth={2.2}
            />
            <Text style={[styles.toggleText, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
              Remind me (Alarm) · {state.taskAlarm ? `On at ${state.taskTime}` : 'Off'}
            </Text>
          </Pressable>
        </View>
      );
      break;

    case 'task_save_preview':
      content = (
        <View style={styles.block}>
          <View
            style={[
              styles.previewCard,
              { backgroundColor: inputBg, borderColor: colors.borderSubtle },
            ]}
          >
            <Text style={[styles.previewTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              {state.taskTitle.trim() || 'Untitled practice task'}
            </Text>
            <Text style={[styles.previewMeta, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              {state.taskPriority.toUpperCase()} · {state.taskRitual} · {state.taskTime}
              {state.taskAlarm ? ' · Alarm ON' : ''}
            </Text>
          </View>
          <Pressable
            testID="sandbox-task-save-btn"
            onPress={() => {
              onChange({ taskSaved: true });
              onPracticeDone?.();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.actionBtn,
              { backgroundColor: state.taskSaved ? colors.success : colors.accentBlue },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <Check size={15} color="#FFFFFF" strokeWidth={2.4} />
            <Text style={[styles.actionBtnText, { fontFamily: fonts.semiBold }]}>
              {state.taskSaved ? 'Saved in Practice Sandbox' : 'Save Practice Task'}
            </Text>
          </Pressable>
        </View>
      );
      break;

    case 'task_complete_check':
      content = (
        <View style={styles.block}>
          <Pressable
            testID="sandbox-task-complete-btn"
            onPress={() => {
              onChange({ taskCompleted: !state.taskCompleted });
              onPracticeDone?.();
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: state.taskCompleted }}
            style={[
              styles.taskCheckRow,
              {
                backgroundColor: state.taskCompleted ? colors.successTint : inputBg,
                borderColor: state.taskCompleted ? colors.success : colors.borderSubtle,
              },
              webPointer,
            ]}
          >
            <View
              style={[
                styles.checkCircle,
                {
                  borderColor: state.taskCompleted ? colors.success : colors.textMuted,
                  backgroundColor: state.taskCompleted ? colors.success : 'transparent',
                },
              ]}
            >
              {state.taskCompleted ? <Check size={12} color="#FFFFFF" strokeWidth={3} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.previewTitle,
                  {
                    fontFamily: fonts.semiBold,
                    color: colors.textPrimary,
                    textDecorationLine: state.taskCompleted ? 'line-through' : 'none',
                  },
                ]}
              >
                {state.taskTitle.trim() || 'Prepare weekly plan'}
              </Text>
              <Text style={[styles.previewMeta, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                {state.taskCompleted
                  ? 'Completed! In the real app, an Undo toast appears below.'
                  : 'Tap the circle to practice completing this task.'}
              </Text>
            </View>
          </Pressable>
        </View>
      );
      break;

    case 'calendar_create_form':
      content = (
        <View style={styles.block}>
          <TextInput
            testID="sandbox-event-title-input"
            value={state.eventTitle}
            onChangeText={(val) => onChange({ eventTitle: val, eventSaved: false })}
            placeholder="Event title"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.input,
              { backgroundColor: inputBg, color: colors.textPrimary, fontFamily: fonts.regular },
            ]}
          />
          <View style={styles.chipRow}>
            {(['Work', 'Focus', 'Personal'] as const).map((cat) =>
              renderChip(cat, state.eventCategory === cat, () =>
                onChange({ eventCategory: cat, eventSaved: false })
              )
            )}
          </View>
          <View style={styles.chipRow}>
            {['9:00 AM – 10:00 AM', '10:00 AM – 11:00 AM', '2:00 PM – 3:00 PM'].map((slot) =>
              renderChip(slot, state.eventTime === slot, () => {
                onChange({ eventTime: slot, eventSaved: false });
                onPracticeDone?.();
              })
            )}
          </View>
        </View>
      );
      break;

    case 'calendar_save_preview':
      content = (
        <View style={styles.block}>
          <View
            style={[
              styles.previewCard,
              {
                backgroundColor: state.eventSaved ? colors.blueTint : inputBg,
                borderColor: state.eventSaved ? colors.accentBlue : colors.borderSubtle,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              },
            ]}
          >
            <Calendar size={16} color={colors.accentBlue} strokeWidth={2.2} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.previewTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                {state.eventTitle.trim() || 'Deep Focus Block'}
              </Text>
              <Text style={[styles.previewMeta, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                {state.eventCategory} · {state.eventTime}
              </Text>
            </View>
          </View>
          <Pressable
            testID="sandbox-event-save-btn"
            onPress={() => {
              onChange({ eventSaved: true });
              onPracticeDone?.();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.actionBtn,
              { backgroundColor: state.eventSaved ? colors.success : colors.accentBlue },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <Check size={15} color="#FFFFFF" strokeWidth={2.4} />
            <Text style={[styles.actionBtnText, { fontFamily: fonts.semiBold }]}>
              {state.eventSaved ? 'Previewed on Practice Timeline' : 'Save Practice Event'}
            </Text>
          </Pressable>
        </View>
      );
      break;

    case 'finance_log_expense': {
      const parsedAmount = Number.parseFloat(state.expenseAmount);
      const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
      const sampleCap = 200;
      const pct = Math.min(100, Math.round((validAmount / sampleCap) * 100));
      content = (
        <View style={styles.block}>
          <View style={styles.chipRow}>
            {renderChip('Expense', state.expenseType === 'debit', () =>
              onChange({ expenseType: 'debit', expenseSaved: false })
            )}
            {renderChip('Income', state.expenseType === 'credit', () =>
              onChange({ expenseType: 'credit', expenseSaved: false })
            )}
          </View>
          <View style={styles.twoCol}>
            <TextInput
              testID="sandbox-expense-merchant-input"
              value={state.expenseMerchant}
              onChangeText={(val) => onChange({ expenseMerchant: val, expenseSaved: false })}
              placeholder="Merchant"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                { flex: 1.3, backgroundColor: inputBg, color: colors.textPrimary, fontFamily: fonts.regular },
              ]}
            />
            <TextInput
              testID="sandbox-expense-amount-input"
              value={state.expenseAmount}
              onChangeText={(val) => onChange({ expenseAmount: val, expenseSaved: false })}
              placeholder="0.00"
              keyboardType="decimal-pad"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                { flex: 0.7, backgroundColor: inputBg, color: colors.textPrimary, fontFamily: fonts.regular },
              ]}
            />
          </View>
          <View style={styles.chipRow}>
            {(['Food', 'Transport', 'Bills'] as const).map((cat) =>
              renderChip(cat, state.expenseCategory === cat, () =>
                onChange({ expenseCategory: cat, expenseSaved: false })
              )
            )}
          </View>
          <Pressable
            testID="sandbox-expense-save-btn"
            onPress={() => {
              onChange({ expenseSaved: true });
              onPracticeDone?.();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.actionBtn,
              { backgroundColor: state.expenseSaved ? colors.success : colors.accentBlue },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <Wallet size={15} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={[styles.actionBtnText, { fontFamily: fonts.semiBold }]}>
              {state.expenseSaved
                ? `Logged in Sandbox (${state.expenseType === 'debit' ? '-' : '+'}${validAmount.toFixed(2)})`
                : 'Log Practice Entry'}
            </Text>
          </Pressable>
          {state.expenseSaved ? (
            <Text style={[styles.feedbackText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              Sample budget impact: {pct}% of a 200.00 practice budget (real balance untouched).
            </Text>
          ) : null}
        </View>
      );
      break;
    }

    case 'copilot_try_prompt':
      content = (
        <View style={styles.block}>
          <View style={styles.promptStack}>
            {Object.keys(SAMPLE_COPILOT_REPLIES).map((prompt) =>
              renderChip(
                prompt,
                state.copilotPromptChosen === prompt,
                () => {
                  onChange({ copilotPromptChosen: prompt });
                  onPracticeDone?.();
                },
                prompt === 'Help me organise my day' ? 'sandbox-copilot-prompt-btn' : undefined
              )
            )}
          </View>
          {state.copilotPromptChosen ? (
            <View
              style={[
                styles.previewCard,
                { backgroundColor: colors.blueTint, borderColor: colors.accentBlue },
              ]}
            >
              <View style={styles.inlineRow}>
                <Sparkles size={13} color={colors.accentBlue} strokeWidth={2.2} />
                <Text style={[styles.fieldLabel, { fontFamily: fonts.semiBold, color: colors.accentBlue }]}>
                  Sample Copilot Reply
                </Text>
              </View>
              <Text style={[styles.previewMeta, { fontFamily: fonts.regular, color: colors.textPrimary }]}>
                {SAMPLE_COPILOT_REPLIES[state.copilotPromptChosen]}
              </Text>
            </View>
          ) : null}
        </View>
      );
      break;

    case 'copilot_approval_demo':
      content = (
        <View style={styles.block}>
          <View
            style={[
              styles.previewCard,
              {
                backgroundColor: state.copilotApproved ? colors.successTint : inputBg,
                borderColor: state.copilotApproved ? colors.success : colors.borderSubtle,
              },
            ]}
          >
            <View style={styles.inlineRow}>
              {state.copilotApproved ? (
                <CheckCircle2 size={15} color={colors.success} strokeWidth={2.2} />
              ) : (
                <ShieldCheck size={15} color={colors.accentBlue} strokeWidth={2.2} />
              )}
              <Text style={[styles.previewTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                {state.copilotApproved ? 'Status: Confirmed (Practice)' : 'Status: Pending Approval'}
              </Text>
            </View>
            <Text style={[styles.previewMeta, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
              {state.copilotApproved
                ? 'Only after you tap Confirm does LifeOS actually save a proposed task or event.'
                : 'Proposed task: "Review monthly budget" · Tomorrow at 6:00 PM'}
            </Text>
          </View>
          <Pressable
            testID="sandbox-copilot-confirm-btn"
            onPress={() => {
              onChange({ copilotApproved: !state.copilotApproved });
              onPracticeDone?.();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.actionBtn,
              { backgroundColor: state.copilotApproved ? colors.surfaceSecondary : colors.accentCyan },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <Text
              style={[
                styles.actionBtnText,
                {
                  fontFamily: fonts.semiBold,
                  color: state.copilotApproved ? colors.textPrimary : colors.onAccentCyan,
                },
              ]}
            >
              {state.copilotApproved ? 'Reset Practice Preview' : 'Confirm Practice Action'}
            </Text>
          </Pressable>
        </View>
      );
      break;
  }

  return (
    <View
      testID={`tutorial-sandbox-${kind}`}
      style={[
        styles.container,
        {
          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.sandboxBadgeRow}>
        <FlaskConical size={12} color={colors.accentTeal} strokeWidth={2.2} />
        <Text
          style={[
            styles.sandboxBadgeText,
            { fontFamily: fonts.semiBold, color: colors.accentTeal },
          ]}
        >
          Practice Sandbox · Not saved to your account
        </Text>
      </View>
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    marginBottom: 10,
  },
  sandboxBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sandboxBadgeText: {
    fontSize: 11,
  },
  block: {
    gap: 8,
  },
  promptLabel: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  fieldLabel: {
    fontSize: 11,
    lineHeight: 15,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  promptStack: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 11.5,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  toggleText: {
    fontSize: 12.5,
  },
  previewCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 3,
  },
  previewTitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  previewMeta: {
    fontSize: 11.5,
    lineHeight: 17,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 999,
    paddingHorizontal: 14,
  },
  actionBtnText: {
    fontSize: 12.5,
    color: '#FFFFFF',
  },
  taskCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackText: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
});
