import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  X,
  Trash2,
  AlertTriangle,
  Check,
  Clock,
  MapPin,
  Video,
  Sparkles,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { CalendarEvent, CalendarEventCategory } from '../../types';
import { NewCalendarEventInput } from '../../context/LifeOSContext';
import { parseTimeToMinutes } from '../../utils/dateUtils';

interface CalendarEventModalProps {
  visible: boolean;
  editingEvent: CalendarEvent | null;
  selectedDate: string; // YYYY-MM-DD
  existingEventsOnDate: CalendarEvent[];
  onClose: () => void;
  onSaveNew: (input: NewCalendarEventInput) => void;
  onSaveEdit: (id: string, updates: Partial<CalendarEvent>) => void;
  onDelete: (id: string) => void;
}

const CATEGORIES: Array<{
  key: CalendarEventCategory;
  label: string;
  tagLabel: string;
  dotColor: string;
}> = [
  { key: 'work', label: 'Work', tagLabel: 'Work', dotColor: Colors.primary },
  { key: 'product', label: 'Product', tagLabel: 'Product', dotColor: Colors.secondary },
  { key: 'finance', label: 'Finance', tagLabel: 'Finance', dotColor: Colors.domainFinance },
  { key: 'health', label: 'Health & Motion', tagLabel: 'Health & Motion', dotColor: Colors.domainHealth },
];

const TIME_PRESETS = [
  { start: '09:00 AM', end: '10:00 AM', displayStart: '09:00', displayEnd: '10:00 AM', mins: 60 },
  { start: '11:30 AM', end: '12:30 PM', displayStart: '11:30', displayEnd: '12:30 PM', mins: 60 },
  { start: '01:30 PM', end: '02:30 PM', displayStart: '01:30', displayEnd: '02:30 PM', mins: 60 },
  { start: '03:00 PM', end: '04:30 PM', displayStart: '03:00', displayEnd: '04:30 PM', mins: 90 },
  { start: '05:00 PM', end: '06:00 PM', displayStart: '05:00', displayEnd: '06:00 PM', mins: 60 },
  { start: '06:30 PM', end: '07:30 PM', displayStart: '06:30', displayEnd: '07:30 PM', mins: 60 },
];

export const CalendarEventModal: React.FC<CalendarEventModalProps> = ({
  visible,
  editingEvent,
  selectedDate,
  existingEventsOnDate,
  onClose,
  onSaveNew,
  onSaveEdit,
  onDelete,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CalendarEventCategory>('work');
  const [startTime, setStartTime] = useState('01:30 PM');
  const [endTime, setEndTime] = useState('02:30 PM');
  const [location, setLocation] = useState('');
  const [hasVideoCall, setHasVideoCall] = useState(false);
  const [focusModeOn, setFocusModeOn] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [conflictConfirmed, setConflictConfirmed] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (editingEvent) {
      setTitle(editingEvent.calendarTitle || editingEvent.title);
      setCategory(editingEvent.category);
      setStartTime(editingEvent.startTime);
      setEndTime(editingEvent.endTime);
      setLocation(
        editingEvent.roomLabel ||
          editingEvent.footerLeftLabel ||
          editingEvent.location ||
          ''
      );
      setHasVideoCall(Boolean(editingEvent.hasVideoCall));
      setFocusModeOn(Boolean(editingEvent.focusModeOn));
    } else {
      setTitle('');
      setCategory('work');
      setStartTime('01:30 PM');
      setEndTime('02:30 PM');
      setLocation('Studio Room B · Hybrid');
      setHasVideoCall(false);
      setFocusModeOn(false);
    }
    setErrorMsg('');
    setConflictConfirmed(false);
    setConfirmingDelete(false);
  }, [editingEvent, visible]);

  // Detect scheduling conflicts on the selected date
  const conflictingEvent = existingEventsOnDate.find((ev) => {
    if (editingEvent && ev.id === editingEvent.id) return false;
    const newStart = parseTimeToMinutes(startTime);
    const newEnd = parseTimeToMinutes(endTime);
    const evStart = parseTimeToMinutes(ev.startTime);
    const evEnd = parseTimeToMinutes(ev.endTime);
    return newStart < evEnd && newEnd > evStart;
  });

  const handleSave = () => {
    if (!title.trim()) {
      setErrorMsg('Please enter an event title.');
      return;
    }
    const startMins = parseTimeToMinutes(startTime);
    const endMins = parseTimeToMinutes(endTime);
    if (endMins <= startMins) {
      setErrorMsg('End time must be later than start time.');
      return;
    }

    // Require explicit user confirmation if there is a time overlap
    if (conflictingEvent && !conflictConfirmed) {
      setConflictConfirmed(true);
      return;
    }

    const durationMinutes = Math.max(30, endMins - startMins);
    const selectedCategoryMeta =
      CATEGORIES.find((c) => c.key === category) || CATEGORIES[0];
    const displayStartTime = startTime.replace(/\s*(AM|PM)/i, '').padStart(5, '0');

    if (editingEvent) {
      onSaveEdit(editingEvent.id, {
        title: title.trim(),
        calendarTitle: title.trim(),
        category,
        tagLabel: selectedCategoryMeta.tagLabel,
        startTime,
        endTime,
        displayStartTime,
        displayEndTime: endTime,
        durationMinutes,
        location: location.trim() || 'Scheduled Session',
        roomLabel: category === 'product' ? location.trim() : undefined,
        footerLeftLabel: location.trim() || 'Scheduled Session',
        hasVideoCall,
        videoProvider: hasVideoCall ? 'Zoom' : undefined,
        focusModeOn,
        footerRightLabel: focusModeOn
          ? 'Focus Mode On'
          : editingEvent.footerRightLabel,
      });
    } else {
      onSaveNew({
        title: title.trim(),
        date: selectedDate,
        startTime,
        endTime,
        displayStartTime,
        displayEndTime: endTime,
        durationMinutes,
        category,
        tagLabel: selectedCategoryMeta.tagLabel,
        location: location.trim() || 'Scheduled Session',
        roomLabel: category === 'product' ? location.trim() : undefined,
        footerLeftLabel: location.trim() || 'Scheduled Session',
        footerRightLabel: focusModeOn ? 'Focus Mode On' : undefined,
        hasVideoCall,
        videoProvider: hasVideoCall ? 'Zoom' : undefined,
        focusModeOn,
      });
    }
    onClose();
  };

  const handleDeletePress = () => {
    if (!editingEvent) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    onDelete(editingEvent.id);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.sheetOverline}>
                {editingEvent ? 'EDIT SCHEDULE BLOCK' : 'NEW SCHEDULE BLOCK'}
              </Text>
              <Text style={styles.sheetTitle}>
                {editingEvent ? 'Update Event' : 'Schedule Event'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close modal"
            >
              <X size={18} color={Colors.onSurfaceVariant} strokeWidth={2.2} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.bodyScroll}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Validation Error */}
            {errorMsg ? (
              <View style={styles.errorBanner}>
                <AlertTriangle size={15} color="#93000A" strokeWidth={2} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Scheduling Conflict Warning */}
            {conflictingEvent ? (
              <View style={styles.conflictBanner}>
                <AlertTriangle size={16} color="#93000A" strokeWidth={2} />
                <View style={styles.conflictTextCol}>
                  <Text style={styles.conflictTitle}>
                    Time overlap with &ldquo;
                    {conflictingEvent.calendarTitle || conflictingEvent.title}
                    &rdquo;
                  </Text>
                  <Text style={styles.conflictSub}>
                    Scheduled {conflictingEvent.startTime} –{' '}
                    {conflictingEvent.endTime}.{' '}
                    {conflictConfirmed
                      ? 'Tap Confirm Overlap & Save below to proceed.'
                      : 'Choose another slot or confirm overlap.'}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Event Title */}
            <Text style={styles.fieldLabel}>EVENT TITLE</Text>
            <TextInput
              value={title}
              onChangeText={(val) => {
                setTitle(val);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="e.g. Product Architecture Sync"
              placeholderTextColor={Colors.outline}
              style={styles.textInput}
            />

            {/* Category Selector */}
            <Text style={styles.fieldLabel}>CATEGORY</Text>
            <View style={styles.categoryGrid}>
              {CATEGORIES.map((cat) => {
                const isSelected = category === cat.key;
                return (
                  <Pressable
                    key={cat.key}
                    onPress={() => setCategory(cat.key)}
                    style={[
                      styles.categoryChip,
                      isSelected && styles.categoryChipSelected,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`Category: ${cat.label}`}
                    hitSlop={6}
                  >
                    <View
                      style={[
                        styles.categoryDot,
                        { backgroundColor: cat.dotColor },
                      ]}
                    />
                    <Text
                      style={[
                        styles.categoryChipText,
                        isSelected && styles.categoryChipTextSelected,
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Quick Time Slot Presets */}
            <Text style={styles.fieldLabel}>TIME SLOT PRESETS</Text>
            <View style={styles.presetGrid}>
              {TIME_PRESETS.map((preset) => {
                const active =
                  startTime === preset.start && endTime === preset.end;
                return (
                  <Pressable
                    key={`${preset.start}-${preset.end}`}
                    onPress={() => {
                      setStartTime(preset.start);
                      setEndTime(preset.end);
                      setConflictConfirmed(false);
                      setErrorMsg('');
                    }}
                    style={[
                      styles.presetPill,
                      active && styles.presetPillActive,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Time slot: ${preset.displayStart} to ${preset.displayEnd}`}
                    hitSlop={6}
                  >
                    <Clock
                      size={12}
                      color={active ? '#FFFFFF' : Colors.secondary}
                      strokeWidth={2}
                    />
                    <Text
                      style={[
                        styles.presetPillText,
                        active && styles.presetPillTextActive,
                      ]}
                    >
                      {preset.displayStart} – {preset.displayEnd}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Location / Context Input */}
            <Text style={styles.fieldLabel}>LOCATION OR ROOM</Text>
            <View testID="lifeos-input-group" style={styles.inputWithIcon}>
              <MapPin size={16} color={Colors.secondary} strokeWidth={2} />
              <TextInput
                value={location}
                onChangeText={setLocation}
                placeholder="e.g. Room 402 · Hybrid Meet"
                placeholderTextColor={Colors.outline}
                style={styles.iconTextInput}
              />
            </View>

            {/* Toggles: Zoom Video + Focus Mode */}
            <View style={styles.togglesRow}>
              <Pressable
                onPress={() => setHasVideoCall((prev) => !prev)}
                style={[
                  styles.togglePill,
                  hasVideoCall && styles.togglePillActive,
                ]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: hasVideoCall }}
                accessibilityLabel="Include Zoom video meeting link"
                hitSlop={6}
              >
                <Video
                  size={14}
                  color={hasVideoCall ? Colors.primary : Colors.secondary}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.togglePillText,
                    hasVideoCall && styles.togglePillTextActive,
                  ]}
                >
                  Zoom Video Link
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setFocusModeOn((prev) => !prev)}
                style={[
                  styles.togglePill,
                  focusModeOn && styles.togglePillActive,
                ]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: focusModeOn }}
                accessibilityLabel="Enable Focus Mode Do Not Disturb"
                hitSlop={6}
              >
                <Sparkles
                  size={14}
                  color={focusModeOn ? Colors.primary : Colors.secondary}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.togglePillText,
                    focusModeOn && styles.togglePillTextActive,
                  ]}
                >
                  Focus Mode DND
                </Text>
              </Pressable>
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footerRow}>
            {editingEvent ? (
              <Pressable
                onPress={handleDeletePress}
                style={[
                  styles.deleteButton,
                  confirmingDelete && styles.deleteButtonConfirm,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  confirmingDelete ? 'Confirm Delete Event' : 'Delete Event'
                }
              >
                <Trash2
                  size={16}
                  color={confirmingDelete ? '#FFFFFF' : '#93000A'}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.deleteButtonText,
                    confirmingDelete && styles.deleteButtonTextConfirm,
                  ]}
                >
                  {confirmingDelete ? 'Confirm Delete' : 'Delete'}
                </Text>
              </Pressable>
            ) : (
              <Pressable onPress={onClose} style={styles.cancelButton}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </Pressable>
            )}

            <Pressable
              onPress={handleSave}
              style={styles.saveButton}
              accessibilityRole="button"
              accessibilityLabel="Save calendar event"
            >
              <Check size={16} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.saveButtonText}>
                {conflictingEvent && conflictConfirmed
                  ? 'Confirm Overlap & Save'
                  : editingEvent
                  ? 'Save Changes'
                  : 'Add to Schedule'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(24, 28, 35, 0.42)',
  },
  sheet: {
    backgroundColor: Colors.background, // #FAF9FE
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 34,
    minHeight: '72%',
    maxHeight: '92%',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.3)',
  },
  bodyScroll: {
    flexGrow: 1,
    flexShrink: 1,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  sheetOverline: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    letterSpacing: 1.0,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  sheetTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 20,
    color: Colors.onSurface,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingTop: 6,
    paddingBottom: 28,
    gap: 4,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFDAD6',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  errorText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: '#93000A',
    flex: 1,
  },
  conflictBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFDAD6',
    padding: 14,
    borderRadius: 12,
    marginBottom: 14,
  },
  conflictTextCol: {
    flex: 1,
  },
  conflictTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: '#93000A',
  },
  conflictSub: {
    fontFamily: FontFamily.regular,
    fontSize: 11,
    color: '#93000A',
    marginTop: 2,
  },
  fieldLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    letterSpacing: 0.9,
    color: Colors.secondary,
    marginTop: 18,
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontFamily: FontFamily.medium,
    fontSize: 14,
    color: Colors.onSurface,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.35)',
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  categoryChipSelected: {
    backgroundColor: Colors.secondaryContainer,
    borderColor: Colors.primary,
  },
  categoryDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  categoryChipText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.onSurfaceVariant,
  },
  categoryChipTextSelected: {
    fontFamily: FontFamily.semiBold,
    color: Colors.onSurface,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  presetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: Colors.surfaceContainerLow,
  },
  presetPillActive: {
    backgroundColor: Colors.primary,
  },
  presetPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: Colors.onSurface,
  },
  presetPillTextActive: {
    fontFamily: FontFamily.semiBold,
    color: '#FFFFFF',
  },
  inputWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.35)',
  },
  iconTextInput: {
    flex: 1,
    fontFamily: FontFamily.regular,
    fontSize: 14,
    color: Colors.onSurface,
    padding: 0,
  },
  togglesRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  togglePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  togglePillActive: {
    backgroundColor: Colors.secondaryContainer,
    borderColor: Colors.primary,
  },
  togglePillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.secondary,
  },
  togglePillTextActive: {
    fontFamily: FontFamily.semiBold,
    color: Colors.primary,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceContainerLow,
  },
  cancelButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
  },
  cancelButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: Colors.secondary,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#FFDAD6',
  },
  deleteButtonConfirm: {
    backgroundColor: Colors.error,
  },
  deleteButtonText: {
    fontFamily: FontFamily.semiBold,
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
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  saveButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: '#FFFFFF',
  },
});
