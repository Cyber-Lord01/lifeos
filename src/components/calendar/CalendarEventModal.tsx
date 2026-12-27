import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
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
import {
  AlertTriangle,
  Clock,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { NewCalendarEventInput } from '../../context/LifeOSContext';
import { CalendarEvent, CalendarEventCategory } from '../../types';
import { parseTimeToMinutes } from '../../utils/dateUtils';
import { SlidingSegmentedControl } from '../ui/MotionPrimitives';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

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

const CATEGORIES: readonly {
  key: CalendarEventCategory;
  label: string;
  tagLabel: string;
}[] = [
  { key: 'work', label: 'Work', tagLabel: 'Work' },
  { key: 'product', label: 'Product', tagLabel: 'Product' },
  { key: 'finance', label: 'Finance', tagLabel: 'Finance' },
  { key: 'health', label: 'Health', tagLabel: 'Health & Motion' },
];

const TIME_PRESETS = [
  { start: '09:00 AM', end: '10:00 AM', displayStart: '09:00', displayEnd: '10:00 AM' },
  { start: '11:30 AM', end: '12:30 PM', displayStart: '11:30', displayEnd: '12:30 PM' },
  { start: '01:30 PM', end: '02:30 PM', displayStart: '01:30', displayEnd: '02:30 PM' },
  { start: '03:00 PM', end: '04:30 PM', displayStart: '03:00', displayEnd: '04:30 PM' },
  { start: '05:00 PM', end: '06:00 PM', displayStart: '05:00', displayEnd: '06:00 PM' },
  { start: '06:30 PM', end: '07:30 PM', displayStart: '06:30', displayEnd: '07:30 PM' },
];

/**
 * Sculpted 26px Apple Studio modal sheet for creating and editing calendar events.
 */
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
  const { colors, fonts, radii, shadows, typography, isDark, prefersReducedMotion } = useTheme();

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

  const sheetAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (editingEvent) {
      setTitle(editingEvent.calendarTitle || editingEvent.title);
      setCategory(
        CATEGORIES.some((c) => c.key === editingEvent.category)
          ? editingEvent.category
          : 'work'
      );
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

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const dangerTint = isDark ? 'rgba(248, 113, 113, 0.14)' : 'rgba(220, 38, 38, 0.08)';

  const sheetInner = (
    <View
      testID="calendar-event-modal-sheet"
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
        <View>
          <Text
            style={[
              styles.headerTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {editingEvent ? 'Edit event' : 'New event'}
          </Text>
          <Text
            style={[
              styles.headerSub,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {selectedDate}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          style={({ pressed }) => [
            styles.closeBtn,
            { backgroundColor: colors.surfaceSecondary },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close modal"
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
        {/* Validation Error */}
        {errorMsg ? (
          <View style={[styles.alertBanner, { backgroundColor: dangerTint }]}>
            <AlertTriangle size={15} color={colors.danger} strokeWidth={2} />
            <Text style={[styles.alertText, { fontFamily: fonts.medium, color: colors.danger }]}>
              {errorMsg}
            </Text>
          </View>
        ) : null}

        {/* Scheduling Conflict Warning */}
        {conflictingEvent ? (
          <View style={[styles.alertBanner, { backgroundColor: dangerTint }]}>
            <AlertTriangle size={15} color={colors.danger} strokeWidth={2} />
            <View style={styles.conflictTextCol}>
              <Text style={[styles.alertText, { fontFamily: fonts.semiBold, color: colors.danger }]}>
                Time overlap with &ldquo;{conflictingEvent.calendarTitle || conflictingEvent.title}&rdquo;
              </Text>
              <Text style={[styles.conflictSub, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                {conflictingEvent.startTime} – {conflictingEvent.endTime}.{' '}
                {conflictConfirmed
                  ? 'Tap Confirm overlap below to save anyway.'
                  : 'Pick another slot or confirm overlap.'}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Title */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Title
          </Text>
          <TextInput
            value={title}
            onChangeText={(val) => {
              setTitle(val);
              if (errorMsg) setErrorMsg('');
            }}
            placeholder="e.g. Product Architecture Sync"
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

        {/* Category Sliding Segmented Control */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Category
          </Text>
          <SlidingSegmentedControl
            testID="calendar-event-category"
            options={CATEGORIES}
            value={category}
            onChange={setCategory}
            style={styles.fullWidthSeg}
          />
        </View>

        {/* Time Slot Presets */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Time slot
          </Text>
          <View style={styles.presetGrid}>
            {TIME_PRESETS.map((preset) => {
              const active = startTime === preset.start && endTime === preset.end;
              return (
                <Pressable
                  key={`${preset.start}-${preset.end}`}
                  onPress={() => {
                    setStartTime(preset.start);
                    setEndTime(preset.end);
                    setConflictConfirmed(false);
                    setErrorMsg('');
                  }}
                  style={({ pressed }) => [
                    styles.presetPill,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: active ? colors.accentCyan : colors.surfaceSecondary,
                    },
                    webPointer,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Time slot: ${preset.displayStart} to ${preset.displayEnd}`}
                  hitSlop={4}
                >
                  <Clock
                    size={12}
                    color={active ? colors.onAccentCyan : colors.textMuted}
                    strokeWidth={2}
                  />
                  <Text
                    style={[
                      styles.presetText,
                      typography.tabular,
                      {
                        fontFamily: active ? fonts.semiBold : fonts.medium,
                        color: active ? colors.onAccentCyan : colors.textSecondary,
                      },
                    ]}
                  >
                    {preset.displayStart} – {preset.displayEnd}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Location Input */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { fontFamily: fonts.medium, color: colors.textMuted }]}>
            Location or room
          </Text>
          <View
            testID="lifeos-input-group"
            style={[
              styles.inputWithIcon,
              { backgroundColor: colors.surfaceSecondary },
            ]}
          >
            <MapPin size={15} color={colors.textMuted} strokeWidth={2} />
            <TextInput
              value={location}
              onChangeText={setLocation}
              placeholder="e.g. Room 402 · Hybrid Meet"
              placeholderTextColor={colors.textMuted}
              style={[
                styles.iconTextInput,
                { color: colors.textPrimary, fontFamily: fonts.regular },
              ]}
            />
          </View>
        </View>

        {/* Toggles: Zoom Video + Focus Mode */}
        <View style={styles.togglesRow}>
          <Pressable
            onPress={() => setHasVideoCall((prev) => !prev)}
            style={({ pressed }) => [
              styles.togglePill,
              {
                borderRadius: radii.pill,
                backgroundColor: hasVideoCall ? colors.accentCyan : colors.surfaceSecondary,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: hasVideoCall }}
            accessibilityLabel="Include Zoom video meeting link"
          >
            <Video
              size={13.5}
              color={hasVideoCall ? colors.onAccentCyan : colors.textSecondary}
              strokeWidth={2}
            />
            <Text
              style={[
                styles.toggleText,
                {
                  fontFamily: fonts.medium,
                  color: hasVideoCall ? colors.onAccentCyan : colors.textSecondary,
                },
              ]}
            >
              Zoom video
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setFocusModeOn((prev) => !prev)}
            style={({ pressed }) => [
              styles.togglePill,
              {
                borderRadius: radii.pill,
                backgroundColor: focusModeOn ? colors.accentCyan : colors.surfaceSecondary,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: focusModeOn }}
            accessibilityLabel="Enable Focus Mode Do Not Disturb"
          >
            <Sparkles
              size={13.5}
              color={focusModeOn ? colors.onAccentCyan : colors.textSecondary}
              strokeWidth={2}
            />
            <Text
              style={[
                styles.toggleText,
                {
                  fontFamily: fonts.medium,
                  color: focusModeOn ? colors.onAccentCyan : colors.textSecondary,
                },
              ]}
            >
              Focus DND
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Footer Actions */}
      <View style={[styles.footer, { borderTopColor: colors.borderSubtle }]}>
        {editingEvent ? (
          <Pressable
            onPress={handleDeletePress}
            style={({ pressed }) => [
              styles.deleteBtn,
              {
                borderRadius: radii.pill,
                backgroundColor: confirmingDelete ? colors.danger : dangerTint,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={confirmingDelete ? 'Confirm delete event' : 'Delete event'}
          >
            <Trash2
              size={15}
              color={confirmingDelete ? '#FFFFFF' : colors.danger}
              strokeWidth={2}
            />
            <Text
              style={[
                styles.deleteText,
                {
                  fontFamily: fonts.semiBold,
                  color: confirmingDelete ? '#FFFFFF' : colors.danger,
                },
              ]}
            >
              {confirmingDelete ? 'Confirm' : 'Delete'}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={handleSave}
          style={({ pressed }) => [
            styles.saveBtn,
            {
              borderRadius: radii.pill,
              backgroundColor: colors.accentCyan,
            },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            conflictConfirmed
              ? 'Confirm overlap and save event'
              : editingEvent
                ? 'Save event changes'
                : 'Schedule event'
          }
        >
          {!editingEvent && !conflictConfirmed ? (
            <Plus size={16} color={colors.onAccentCyan} strokeWidth={2.4} />
          ) : null}
          <Text
            style={[
              styles.saveText,
              { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
            ]}
          >
            {conflictConfirmed
              ? 'Confirm overlap'
              : editingEvent
                ? 'Save changes'
                : 'Schedule event'}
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
        {sheetInner}
      </Animated.View>
    ) : (
      <View style={styles.sheetMotionWrap}>{sheetInner}</View>
    );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[
          styles.backdrop,
          { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.62)' : 'rgba(17, 18, 20, 0.36)' },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {animatedSheet}
      </KeyboardAvoidingView>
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
    maxWidth: 430,
    maxHeight: '90%',
  },
  sheet: {
    width: '100%',
    maxHeight: '100%',
    borderWidth: 1,
    padding: 22,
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
  headerSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  formContent: {
    gap: 15,
    paddingBottom: 18,
  },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 14,
  },
  conflictTextCol: {
    flex: 1,
    gap: 2,
  },
  alertText: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  conflictSub: {
    fontSize: 11.5,
    lineHeight: 16,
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
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  presetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  presetText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  inputWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  iconTextInput: {
    flex: 1,
    fontSize: 14,
    minWidth: 0,
  },
  togglesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  togglePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  toggleText: {
    fontSize: 12.5,
    lineHeight: 16,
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
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  deleteText: {
    fontSize: 13,
    lineHeight: 17,
  },
  saveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  saveText: {
    fontSize: 14,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.96 }],
  },
});
