import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { Bell, Check, Plus, Trash2, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { NewTaskInput } from '../../context/LifeOSContext';
import { LifeDomain, RitualTime, Task, TaskPriority } from '../../types';
import { SlidingSegmentedControl } from '../ui/MotionPrimitives';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface TaskEditorModalProps {
  visible: boolean;
  editingTask: Task | null;
  onClose: () => void;
  onSaveNew: (input: NewTaskInput) => void;
  onUpdateExisting: (id: string, updates: Partial<Task>) => void;
  onDeleteTask: (id: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
}

const PRIORITIES: readonly { key: TaskPriority; label: string }[] = [
  { key: 'low', label: 'Low' },
  { key: 'medium', label: 'Medium' },
  { key: 'high', label: 'High' },
  { key: 'urgent', label: 'Urgent' },
];

const RITUAL_TIMES: readonly { key: RitualTime; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
  { key: 'anytime', label: 'Anytime' },
];

const DOMAINS: readonly { key: LifeDomain; label: string; defaultTag: string }[] = [
  { key: 'work', label: 'Work', defaultTag: 'Strategy' },
  { key: 'personal', label: 'Personal', defaultTag: 'Life Admin' },
  { key: 'finance', label: 'Finance', defaultTag: 'Finance' },
  { key: 'health', label: 'Health', defaultTag: 'Wellness' },
  { key: 'growth', label: 'Growth', defaultTag: 'Growth' },
];

/**
 * Sculpted 26px Apple Studio modal sheet for creating and editing tasks.
 */
export const TaskEditorModal: React.FC<TaskEditorModalProps> = ({
  visible,
  editingTask,
  onClose,
  onSaveNew,
  onUpdateExisting,
  onDeleteTask,
  onToggleSubtask,
}) => {
  const { colors, fonts, radii, shadows, isDark, prefersReducedMotion } = useTheme();

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [ritualTime, setRitualTime] = useState<RitualTime>('afternoon');
  const [domain, setDomain] = useState<LifeDomain>('work');
  const [projectTag, setProjectTag] = useState('Strategy');
  const [timeSlot, setTimeSlot] = useState('3:30 PM');
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const sheetAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (editingTask) {
      setTitle(editingTask.title);
      setPriority(editingTask.priority);
      setRitualTime(editingTask.ritualTime);
      setDomain(editingTask.domain);
      setProjectTag(
        editingTask.projectTag ||
          editingTask.domain.charAt(0).toUpperCase() + editingTask.domain.slice(1)
      );
      setTimeSlot(editingTask.timeSlot || '3:30 PM');
      setReminderEnabled(Boolean(editingTask.reminderEnabled));
      setConfirmDelete(false);
    } else {
      setTitle('');
      setPriority('medium');
      setRitualTime('afternoon');
      setDomain('work');
      setProjectTag('Strategy');
      setTimeSlot('4:00 PM');
      setReminderEnabled(false);
      setConfirmDelete(false);
    }
  }, [editingTask, visible]);

  useEffect(() => {
    if (!visible || !HAS_ANIMATED || !sheetAnim.current) return;
    if (prefersReducedMotion) {
      sheetAnim.current.setValue(1);
      return;
    }
    sheetAnim.current.setValue(0);
    Animated.spring(sheetAnim.current, {
      toValue: 1,
      stiffness: 260,
      damping: 24,
      mass: 0.85,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [visible, prefersReducedMotion]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const handleSave = () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;

    if (editingTask) {
      onUpdateExisting(editingTask.id, {
        title: trimmedTitle,
        priority,
        ritualTime,
        domain,
        projectTag: projectTag.trim() || 'General',
        timeSlot: timeSlot.trim() || '4:00 PM',
        dueLabel: editingTask.isRoutine
          ? `Due ${timeSlot.trim() || '6:45 PM'}`
          : `Today, ${timeSlot.trim() || '4:00 PM'}`,
        isPriority: priority === 'high' || priority === 'urgent' || editingTask.isPriority,
        reminderEnabled,
      });
    } else {
      onSaveNew({
        title: trimmedTitle,
        domain,
        projectTag: projectTag.trim() || 'General',
        priority,
        ritualTime,
        scheduleBucket: 'today',
        timeSlot: timeSlot.trim() || '4:00 PM',
        dueLabel:
          ritualTime === 'evening'
            ? `Due ${timeSlot.trim() || '6:45 PM'}`
            : `Today, ${timeSlot.trim() || '4:00 PM'}`,
        isPriority: priority === 'high' || priority === 'urgent',
        isRoutine: ritualTime === 'evening',
        reminderEnabled,
      });
    }
    onClose();
  };

  const handleDelete = () => {
    if (!editingTask) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    onDeleteTask(editingTask.id);
    onClose();
  };

  const sheetContent = (
    <View
      testID="task-editor-sheet"
      style={[
        styles.sheet,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.card,
        },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <Text
          style={[
            styles.headerTitle,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          {editingTask ? 'Edit task' : 'New task'}
        </Text>
        <Pressable
          onPress={onClose}
          style={({ pressed }) => [
            styles.closeBtn,
            { backgroundColor: colors.surfaceSecondary },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close task editor"
          hitSlop={10}
        >
          <X size={17} color={colors.textSecondary} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.bodyScroll}
        contentContainerStyle={styles.formContent}
      >
        {/* Task Title */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Title
          </Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="What needs your calm focus?"
            placeholderTextColor={colors.textMuted}
            style={[
              styles.textInput,
              {
                backgroundColor: colors.surfaceSecondary,
                color: colors.textPrimary,
                fontFamily: fonts.regular,
              },
            ]}
            autoFocus={!editingTask}
          />
        </View>

        {/* Priority Sliding Segmented Control */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Priority
          </Text>
          <SlidingSegmentedControl
            testID="task-editor-priority"
            options={PRIORITIES}
            value={priority}
            onChange={setPriority}
            style={styles.fullWidthSeg}
          />
        </View>

        {/* Ritual Section Sliding Segmented Control */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Ritual
          </Text>
          <SlidingSegmentedControl
            testID="task-editor-ritual"
            options={RITUAL_TIMES}
            value={ritualTime}
            onChange={setRitualTime}
            style={styles.fullWidthSeg}
          />
        </View>

        {/* Domain / Category Chips */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Category
          </Text>
          <View style={styles.chipRow}>
            {DOMAINS.map((item) => {
              const isSelected = domain === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => {
                    setDomain(item.key);
                    setProjectTag(item.defaultTag);
                  }}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: isSelected
                        ? colors.accentCyan
                        : colors.surfaceSecondary,
                    },
                    webPointer,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Category: ${item.label}`}
                  hitSlop={4}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        fontFamily: isSelected ? fonts.semiBold : fonts.medium,
                        color: isSelected ? colors.onAccentCyan : colors.textSecondary,
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Project Tag & Scheduled Time Row */}
        <View style={styles.twoColRow}>
          <View style={[styles.fieldGroup, { flex: 1 }]}>
            <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
              Tag
            </Text>
            <TextInput
              value={projectTag}
              onChangeText={setProjectTag}
              placeholder="e.g. Strategy"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.textInput,
                {
                  backgroundColor: colors.surfaceSecondary,
                  color: colors.textPrimary,
                  fontFamily: fonts.regular,
                },
              ]}
            />
          </View>
          <View style={[styles.fieldGroup, { width: 120 }]}>
            <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
              Time
            </Text>
            <TextInput
              value={timeSlot}
              onChangeText={setTimeSlot}
              placeholder="4:00 PM"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.textInput,
                {
                  backgroundColor: colors.surfaceSecondary,
                  color: colors.textPrimary,
                  fontFamily: fonts.regular,
                },
              ]}
            />
          </View>
        </View>

        {/* Remind me (Alarm) toggle */}
        <Pressable
          onPress={() => setReminderEnabled((prev) => !prev)}
          testID="task-editor-reminder-toggle"
          accessibilityRole="switch"
          accessibilityState={{ checked: reminderEnabled }}
          accessibilityLabel="Remind me with an alarm at the scheduled time"
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              paddingVertical: 11,
              borderRadius: 12,
              backgroundColor: reminderEnabled ? colors.blueTint : colors.surfaceSecondary,
              borderWidth: 1,
              borderColor: reminderEnabled ? colors.accentBlue : colors.borderSubtle,
              marginBottom: 14,
            },
            webPointer,
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Bell
              size={18}
              color={reminderEnabled ? colors.accentBlue : colors.textSecondary}
            />
            <View>
              <Text
                style={{
                  fontFamily: fonts.medium,
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
              >
                Remind me (Alarm)
              </Text>
              <Text
                style={{
                  fontFamily: fonts.regular,
                  fontSize: 12,
                  color: colors.textMuted,
                }}
              >
                {reminderEnabled
                  ? `Chime & alert at ${timeSlot.trim() || '4:00 PM'}`
                  : 'Off — tap to enable alert chime'}
              </Text>
            </View>
          </View>
          <View
            style={{
              width: 40,
              height: 24,
              borderRadius: 12,
              padding: 2,
              justifyContent: 'center',
              alignItems: reminderEnabled ? 'flex-end' : 'flex-start',
              backgroundColor: reminderEnabled ? colors.accentBlue : colors.borderSubtle,
            }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                backgroundColor: '#FFFFFF',
              }}
            />
          </View>
        </Pressable>

        {/* Interactive Checklist Subtasks */}
        {editingTask?.checklist && editingTask.checklist.length > 0 ? (
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
              Subtasks ({editingTask.checklistCompleted ?? 0}/
              {editingTask.checklistTotal ?? editingTask.checklist.length})
            </Text>
            <View
              style={[
                styles.checklistBox,
                { backgroundColor: colors.surfaceSecondary },
              ]}
            >
              {editingTask.checklist.map((sub) => (
                <Pressable
                  key={sub.id}
                  onPress={() => onToggleSubtask(editingTask.id, sub.id)}
                  style={[styles.subtaskRow, webPointer]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: sub.completed }}
                  accessibilityLabel={`${sub.title}, ${sub.completed ? 'completed' : 'pending'}`}
                  hitSlop={6}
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
                    {sub.completed ? <Check size={11} color="#FFFFFF" strokeWidth={2.8} /> : null}
                  </View>
                  <Text
                    style={[
                      styles.subtaskItemText,
                      {
                        fontFamily: fonts.regular,
                        color: sub.completed ? colors.textMuted : colors.textPrimary,
                      },
                      sub.completed && styles.subtaskItemTextDone,
                    ]}
                  >
                    {sub.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Footer Actions */}
      <View style={[styles.footer, { borderTopColor: colors.borderSubtle }]}>
        {editingTask ? (
          <Pressable
            onPress={handleDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              {
                borderRadius: radii.pill,
                backgroundColor: confirmDelete
                  ? colors.danger
                  : isDark
                    ? 'rgba(248, 113, 113, 0.14)'
                    : 'rgba(220, 38, 38, 0.08)',
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={confirmDelete ? 'Confirm delete task' : 'Delete task'}
          >
            <Trash2
              size={15}
              color={confirmDelete ? '#FFFFFF' : colors.danger}
              strokeWidth={2}
            />
            <Text
              style={[
                styles.deleteButtonText,
                {
                  fontFamily: fonts.semiBold,
                  color: confirmDelete ? '#FFFFFF' : colors.danger,
                },
              ]}
            >
              {confirmDelete ? 'Confirm' : 'Delete'}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={handleSave}
          style={({ pressed }) => [
            styles.saveButton,
            {
              borderRadius: radii.pill,
              backgroundColor: colors.accentCyan,
            },
            !title.trim() && styles.saveButtonDisabled,
            webPointer,
            pressed && title.trim() ? styles.pressed : null,
          ]}
          disabled={!title.trim()}
          accessibilityRole="button"
          accessibilityLabel={editingTask ? 'Save task changes' : 'Create task'}
        >
          {!editingTask ? (
            <Plus size={16} color={colors.onAccentCyan} strokeWidth={2.4} />
          ) : null}
          <Text
            style={[
              styles.saveButtonText,
              { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
            ]}
          >
            {editingTask ? 'Save changes' : 'Add task'}
          </Text>
        </Pressable>
      </View>
    </View>
  );

  const animatedSheet =
    HAS_ANIMATED && sheetAnim.current && !prefersReducedMotion ? (
      <Animated.View
        style={[
          styles.sheetMotionWrap,
          {
            opacity: sheetAnim.current,
            transform: [
              {
                translateY: sheetAnim.current.interpolate({
                  inputRange: [0, 1],
                  outputRange: [24, 0],
                }),
              },
              {
                scale: sheetAnim.current.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.96, 1],
                }),
              },
            ],
          },
        ]}
      >
        {sheetContent}
      </Animated.View>
    ) : (
      <View style={styles.sheetMotionWrap}>{sheetContent}</View>
    );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.62)' : 'rgba(17, 18, 20, 0.36)' },
        ]}
      >
        {animatedSheet}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  sheetMotionWrap: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
  },
  sheet: {
    width: '100%',
    maxHeight: '100%',
    borderWidth: 1,
    padding: 22,
  },
  bodyScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formContent: {
    gap: 16,
    paddingBottom: 18,
  },
  fieldGroup: {
    gap: 7,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
  },
  textInput: {
    height: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  fullWidthSeg: {
    alignSelf: 'stretch',
    justifyContent: 'space-between',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  chipText: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  checklistBox: {
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  subtaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  subtaskCheck: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtaskItemText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  subtaskItemTextDone: {
    textDecorationLine: 'line-through',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  deleteButtonText: {
    fontSize: 13,
    lineHeight: 17,
  },
  saveButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  saveButtonDisabled: {
    opacity: 0.4,
  },
  saveButtonText: {
    fontSize: 14,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.96 }],
  },
});
