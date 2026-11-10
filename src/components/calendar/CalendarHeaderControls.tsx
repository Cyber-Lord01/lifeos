import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';

export type CalendarViewMode = 'day' | 'week' | 'month';

interface CalendarHeaderControlsProps {
  monthLabel?: string;
  headerTitle?: string;
  viewMode: CalendarViewMode;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onTodayPress: () => void;
  onAddEventPress: () => void;
  onSelectViewMode: (mode: CalendarViewMode) => void;
}

export const CalendarHeaderControls: React.FC<CalendarHeaderControlsProps> = ({
  monthLabel,
  headerTitle,
  viewMode,
  onPrevMonth,
  onNextMonth,
  onTodayPress,
  onAddEventPress,
  onSelectViewMode,
}) => {
  const displayTitle = headerTitle || monthLabel || 'Calendar';

  return (
    <View style={styles.container}>
      {/* Top Row: Title + Chevrons on Left, Today Pill + Plus Button on Right */}
      <View style={styles.topRow}>
        <View style={styles.monthSelectorRow}>
          <Text style={styles.monthTitle}>{displayTitle}</Text>
          <View style={styles.chevronGroup}>
            <Pressable
              onPress={onPrevMonth}
              style={({ pressed }) => [
                styles.chevronButton,
                pressed && styles.buttonPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Previous month or period"
              hitSlop={10}
            >
              <ChevronLeft size={18} color="#424846" strokeWidth={2.2} />
            </Pressable>
            <Pressable
              onPress={onNextMonth}
              style={({ pressed }) => [
                styles.chevronButton,
                pressed && styles.buttonPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Next month or period"
              hitSlop={10}
            >
              <ChevronRight size={18} color="#424846" strokeWidth={2.2} />
            </Pressable>
          </View>
        </View>

        <View style={styles.rightActionsRow}>
          <Pressable
            onPress={onTodayPress}
            style={({ pressed }) => [
              styles.todayPillButton,
              pressed && styles.buttonPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Jump to Today"
            hitSlop={8}
          >
            <Text style={styles.todayPillText}>Today</Text>
          </Pressable>

          <Pressable
            onPress={onAddEventPress}
            style={({ pressed }) => [
              styles.addEventButton,
              pressed && styles.buttonPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Add new calendar event"
            hitSlop={8}
          >
            <Plus size={18} color="#FFFFFF" strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>

      {/* Bottom Row: Day / Week / Month Segmented Control */}
      <View style={styles.segmentedTrack}>
        {(['day', 'week', 'month'] as CalendarViewMode[]).map((mode) => {
          const isActive = viewMode === mode;
          const label = mode.charAt(0).toUpperCase() + mode.slice(1);
          return (
            <Pressable
              key={mode}
              onPress={() => onSelectViewMode(mode)}
              style={[
                styles.segmentButton,
                isActive && styles.segmentButtonActive,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={`${label} calendar view`}
              hitSlop={6}
            >
              <Text
                style={[
                  styles.segmentText,
                  isActive && styles.segmentTextActive,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  monthTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: Colors.onSurface,
  },
  chevronGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  chevronButton: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  todayPillButton: {
    backgroundColor: Colors.secondaryContainer, // #D5E7DC
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: '#3B4A42', // on-secondary-fixed-variant
  },
  addEventButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primary, // #48615A
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 2,
  },
  segmentedTrack: {
    marginTop: 12,
    flexDirection: 'row',
    backgroundColor: Colors.surfaceContainerLow, // #F1F3FE
    padding: 4,
    borderRadius: 12,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentButtonActive: {
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 1,
  },
  segmentText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: '#424846',
  },
  segmentTextActive: {
    fontFamily: FontFamily.semiBold,
    color: Colors.onSurface,
  },
  buttonPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.97 }],
  },
});
