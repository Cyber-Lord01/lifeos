import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  Modal,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { X, Trash2, Check, Plus } from 'lucide-react-native';
import { Colors, Fonts, BorderRadius, Spacing } from '../../constants/theme';
import { Task, LifeDomain, TaskPriority, RitualTime } from '../../types';
import { NewTaskInput } from '../../context/LifeOSContext';

interface TaskEditorModalProps {
  visible: boolean;
  editingTask: Task | null;
  onClose: () => void;
  onSaveNew: (input: NewTaskInput) => void;
  onUpdateExisting: (id: string, updates: Partial<Task>) => void;
  onDeleteTask: (id: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
}

const PRIORITIES: { key: TaskPriority; label: string }[] = [
  { key: 'urgent', label: 'Urgent' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
  { key: 'low', label: 'Low' },
];

const RITUAL_TIMES: { key: RitualTime; label: string }[] = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
  { key: 'anytime', label: 'Anytime' },
];

const DOMAINS: { key: LifeDomain; label: string; defaultTag: string }[] = [
  { key: 'work', label: 'Work', defaultTag: 'Design Strategy' },
  { key: 'personal', label: 'Personal', defaultTag: 'Life Admin' },
  { key: 'finance', label: 'Finance', defaultTag: 'Finance' },
  { key: 'health', label: 'Health', defaultTag: 'Fitness' },
  { key: 'growth', label: 'Growth', defaultTag: 'Growth' },
];

export const TaskEditorModal: React.FC<TaskEditorModalProps> = ({
  visible,
  editingTask,
  onClose,
  onSaveNew,
  onUpdateExisting,
  onDeleteTask,
  onToggleSubtask,
}) => {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [ritualTime, setRitualTime] = useState<RitualTime>('afternoon');
  const [domain, setDomain] = useState<LifeDomain>('work');
  const [projectTag, setProjectTag] = useState('Design Strategy');
  const [timeSlot, setTimeSlot] = useState('3:30 PM');
  const [confirmDelete, setConfirmDelete] = useState(false);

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
      setConfirmDelete(false);
    } else {
      setTitle('');
      setPriority('medium');
      setRitualTime('afternoon');
      setDomain('work');
      setProjectTag('Design Strategy');
      setTimeSlot('4:00 PM');
      setConfirmDelete(false);
    }
  }, [editingTask, visible]);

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
        dueLabel:
          editingTask.isRoutine
            ? `Due ${timeSlot.trim() || '6:45 PM'}`
            : `Today, ${timeSlot.trim() || '4:00 PM'}`,
        isPriority: priority === 'high' || priority === 'urgent' || editingTask.isPriority,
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

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Modal Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>
              {editingTask ? 'Edit Task' : 'New Task'}
            </Text>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close task editor"
              hitSlop={10}
            >
              <X size={20} color={Colors.onSurfaceVariant} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.bodyScroll}
            contentContainerStyle={styles.formContent}
          >
            {/* Task Title */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>TASK TITLE</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="What needs your calm focus?"
                placeholderTextColor={Colors.outline}
                style={styles.textInput}
                autoFocus={!editingTask}
              />
            </View>

            {/* Priority Selector */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>PRIORITY</Text>
              <View style={styles.selectorRow}>
                {PRIORITIES.map((item) => {
                  const isSelected = priority === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => setPriority(item.key)}
                      style={[
                        styles.optionPill,
                        isSelected && styles.optionPillActive,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={`Priority: ${item.label}`}
                      hitSlop={6}
                    >
                      <Text
                        style={[
                          styles.optionText,
                          isSelected && styles.optionTextActive,
                        ]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Ritual Time of Day Selector */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>TIME OF DAY / SECTION</Text>
              <View style={styles.selectorRow}>
                {RITUAL_TIMES.map((item) => {
                  const isSelected = ritualTime === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => setRitualTime(item.key)}
                      style={[
                        styles.optionPill,
                        isSelected && styles.optionPillActive,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={`Time of day: ${item.label}`}
                      hitSlop={6}
                    >
                      <Text
                        style={[
                          styles.optionText,
                          isSelected && styles.optionTextActive,
                        ]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Domain / Category Selector */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>CATEGORY</Text>
              <View style={styles.selectorRow}>
                {DOMAINS.map((item) => {
                  const isSelected = domain === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => {
                        setDomain(item.key);
                        setProjectTag(item.defaultTag);
                      }}
                      style={[
                        styles.optionPill,
                        isSelected && styles.optionPillActive,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={`Category: ${item.label}`}
                      hitSlop={6}
                    >
                      <Text
                        style={[
                          styles.optionText,
                          isSelected && styles.optionTextActive,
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
                <Text style={styles.label}>PROJECT TAG</Text>
                <TextInput
                  value={projectTag}
                  onChangeText={setProjectTag}
                  placeholder="e.g. Design Strategy"
                  placeholderTextColor={Colors.outline}
                  style={styles.textInput}
                />
              </View>
              <View style={[styles.fieldGroup, { width: 120 }]}>
                <Text style={styles.label}>SCHEDULE TIME</Text>
                <TextInput
                  value={timeSlot}
                  onChangeText={setTimeSlot}
                  placeholder="4:00 PM"
                  placeholderTextColor={Colors.outline}
                  style={styles.textInput}
                />
              </View>
            </View>

            {/* Interactive Checklist Subtasks (when editing a task with subtasks) */}
            {editingTask?.checklist && editingTask.checklist.length > 0 && (
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>
                  SUBTASKS ({editingTask.checklistCompleted ?? 0}/
                  {editingTask.checklistTotal ?? editingTask.checklist.length})
                </Text>
                <View style={styles.checklistBox}>
                  {editingTask.checklist.map((sub) => (
                    <Pressable
                      key={sub.id}
                      onPress={() => onToggleSubtask(editingTask.id, sub.id)}
                      style={styles.subtaskRow}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: sub.completed }}
                      accessibilityLabel={`${sub.title}, ${sub.completed ? 'completed' : 'pending'}`}
                      hitSlop={6}
                    >
                      <View
                        style={[
                          styles.subtaskCheck,
                          sub.completed && styles.subtaskCheckDone,
                        ]}
                      >
                        {sub.completed && (
                          <Check size={11} color="#FFFFFF" strokeWidth={2.8} />
                        )}
                      </View>
                      <Text
                        style={[
                          styles.subtaskItemText,
                          sub.completed && styles.subtaskItemTextDone,
                        ]}
                      >
                        {sub.title}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footer}>
            {editingTask && (
              <Pressable
                onPress={handleDelete}
                style={[
                  styles.deleteButton,
                  confirmDelete && styles.deleteButtonConfirm,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  confirmDelete ? 'Confirm delete task' : 'Delete task'
                }
              >
                <Trash2
                  size={16}
                  color={confirmDelete ? '#FFFFFF' : Colors.error}
                />
                <Text
                  style={[
                    styles.deleteButtonText,
                    confirmDelete && styles.deleteButtonTextConfirm,
                  ]}
                >
                  {confirmDelete ? 'Confirm Delete' : 'Delete'}
                </Text>
              </Pressable>
            )}

            <Pressable
              onPress={handleSave}
              style={[
                styles.saveButton,
                !title.trim() && styles.saveButtonDisabled,
              ]}
              disabled={!title.trim()}
              accessibilityRole="button"
              accessibilityLabel={editingTask ? 'Save task changes' : 'Create task'}
            >
              {!editingTask && <Plus size={18} color="#FFFFFF" />}
              <Text style={styles.saveButtonText}>
                {editingTask ? 'Save Changes' : 'Add Task'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(24, 28, 35, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    minHeight: '70%',
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.16,
    shadowRadius: 28,
    elevation: 10,
  },
  bodyScroll: {
    flexGrow: 1,
    flexShrink: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  headerTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 18,
    lineHeight: 24,
    color: Colors.onSurface,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formContent: {
    gap: 20,
    paddingTop: 6,
    paddingBottom: 24,
  },
  fieldGroup: {
    gap: 10,
  },
  label: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.7,
    color: Colors.secondary,
  },
  textInput: {
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
    paddingHorizontal: 16,
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Colors.onSurface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  selectorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  optionPill: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  optionPillActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  optionText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
  },
  optionTextActive: {
    color: Colors.onPrimary,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 12,
  },
  checklistBox: {
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  subtaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  subtaskCheck: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: Colors.outlineVariant,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtaskCheckDone: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  subtaskItemText: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: 13,
    color: Colors.onSurface,
  },
  subtaskItemTextDone: {
    color: Colors.outline,
    textDecorationLine: 'line-through',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.errorContainer,
  },
  deleteButtonConfirm: {
    backgroundColor: Colors.error,
  },
  deleteButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: '#93000A',
  },
  deleteButtonTextConfirm: {
    color: '#FFFFFF',
  },
  saveButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
  saveButtonDisabled: {
    opacity: 0.45,
  },
  saveButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    color: Colors.onPrimary,
  },
});
