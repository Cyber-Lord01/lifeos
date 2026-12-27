import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Plus } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { CalendarEvent } from '../../types';
import {
  calculateBookedAndFreeHours,
  formatSelectedDateHeading,
  getTodayIsoDate,
  parseIsoDate,
  sortEventsChronologically,
} from '../../utils/dateUtils';

interface CalendarWeekScheduleViewProps {
  weekDays: string[]; // 7 ISO date strings (Monday to Sunday)
  selectedDate: string;
  events: CalendarEvent[];
  onSelectDate: (dateStr: string) => void;
  onPressEvent: (event: CalendarEvent) => void;
  onAddEventOnDate: (dateStr: string) => void;
}

/**
 * Sculpted 26px Apple Studio 7-day Week Schedule card with hairline day rows
 * and quick + add per day.
 */
export const CalendarWeekScheduleView: React.FC<CalendarWeekScheduleViewProps> = ({
  weekDays,
  selectedDate,
  events,
  onSelectDate,
  onPressEvent,
  onAddEventOnDate,
}) => {
  const { colors, fonts, radii, shadows, typography } = useTheme();
  const todayStr = getTodayIsoDate();

  const weekEvents = events.filter((e) => weekDays.includes(e.date));
  const { bookedHoursFormatted } = calculateBookedAndFreeHours(weekEvents, 45.0);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const getAccent = (category: CalendarEvent['category']) => {
    switch (category) {
      case 'work':
      case 'product':
        return colors.accentBlue;
      case 'health':
        return colors.success;
      case 'finance':
      case 'deep-work':
        return colors.accentTeal;
      default:
        return colors.textMuted;
    }
  };

  return (
    <View
      testID="calendar-week-card"
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.card,
        },
      ]}
    >
      {/* Card Header */}
      <View style={[styles.headerRow, { borderBottomColor: colors.borderSubtle }]}>
        <View>
          <Text
            style={[
              styles.headerTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Week Overview
          </Text>
          <Text
            style={[
              styles.headerSub,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {weekEvents.length} {weekEvents.length === 1 ? 'event' : 'events'} scheduled
          </Text>
        </View>

        <View
          style={[
            styles.bookedPill,
            { backgroundColor: colors.surfaceSecondary, borderRadius: radii.pill },
          ]}
        >
          <Text
            style={[
              styles.bookedText,
              typography.tabular,
              { fontFamily: fonts.medium, color: colors.textSecondary },
            ]}
          >
            {bookedHoursFormatted}h booked
          </Text>
        </View>
      </View>

      {/* 7 Hairline Day Rows */}
      <View>
        {weekDays.map((dayDateStr, idx) => {
          const isSelected = dayDateStr === selectedDate;
          const isToday = dayDateStr === todayStr;
          const dayNumber = parseIsoDate(dayDateStr).getDate();
          const dayEvents = sortEventsChronologically(
            events.filter((e) => e.date === dayDateStr)
          );
          const heading = formatSelectedDateHeading(dayDateStr);
          const isLast = idx === weekDays.length - 1;

          return (
            <View
              key={dayDateStr}
              style={[
                styles.dayRow,
                !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
              ]}
            >
              {/* Day Header */}
              <View style={styles.dayHeaderRow}>
                <Pressable
                  onPress={() => onSelectDate(dayDateStr)}
                  style={[styles.dayHeaderLeft, webPointer]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${heading}, ${dayEvents.length} events`}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      {
                        backgroundColor: isSelected
                          ? colors.accentCyan
                          : colors.surfaceSecondary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayCircleText,
                        typography.tabular,
                        {
                          fontFamily: fonts.semiBold,
                          color: isSelected
                            ? colors.onAccentCyan
                            : isToday
                              ? colors.accentBlue
                              : colors.textPrimary,
                        },
                      ]}
                    >
                      {dayNumber}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.dayTitle,
                      {
                        fontFamily: isSelected ? fonts.semiBold : fonts.medium,
                        color: colors.textPrimary,
                      },
                    ]}
                  >
                    {heading}
                  </Text>

                  {isToday ? (
                    <Text
                      style={[
                        styles.todayLabel,
                        { fontFamily: fonts.semiBold, color: colors.accentBlue },
                      ]}
                    >
                      Today
                    </Text>
                  ) : null}
                </Pressable>

                <Pressable
                  onPress={() => onAddEventOnDate(dayDateStr)}
                  style={({ pressed }) => [
                    styles.quickAddBtn,
                    { backgroundColor: colors.surfaceSecondary },
                    webPointer,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Add event on ${heading}`}
                  hitSlop={6}
                >
                  <Plus size={13} color={colors.textSecondary} strokeWidth={2.2} />
                </Pressable>
              </View>

              {/* Day Events */}
              {dayEvents.length > 0 ? (
                <View style={styles.eventsList}>
                  {dayEvents.map((ev) => (
                    <Pressable
                      key={ev.id}
                      onPress={() => onPressEvent(ev)}
                      style={({ pressed }) => [
                        styles.eventChip,
                        { backgroundColor: colors.surfaceSecondary },
                        webPointer,
                        pressed && { opacity: 0.78 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`${ev.title}, ${ev.startTime} to ${ev.endTime}`}
                    >
                      <View
                        style={[
                          styles.eventDot,
                          { backgroundColor: getAccent(ev.category) },
                        ]}
                      />
                      <Text
                        style={[
                          styles.eventTime,
                          typography.tabular,
                          { fontFamily: fonts.medium, color: colors.textMuted },
                        ]}
                      >
                        {ev.displayStartTime || ev.startTime}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.eventTitle,
                          { fontFamily: fonts.medium, color: colors.textPrimary },
                        ]}
                      >
                        {ev.calendarTitle || ev.title}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <Text
                  style={[
                    styles.openDayText,
                    { fontFamily: fonts.regular, color: colors.textMuted },
                  ]}
                >
                  Open day
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  headerSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  bookedPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bookedText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  dayRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
  },
  dayCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleText: {
    fontSize: 12,
    lineHeight: 15,
  },
  dayTitle: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  todayLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
  quickAddBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventsList: {
    paddingLeft: 35,
    gap: 6,
  },
  eventChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 11,
  },
  eventDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  eventTime: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  eventTitle: {
    fontSize: 13,
    lineHeight: 17,
    flex: 1,
  },
  openDayText: {
    paddingLeft: 35,
    fontSize: 12,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.94 }],
  },
});
