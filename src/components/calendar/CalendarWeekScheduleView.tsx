import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Video, MapPin, Clock, CalendarDays, Sparkles } from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { CalendarEvent } from '../../types';
import {
  parseIsoDate,
  formatSelectedDateHeading,
  getTodayIsoDate,
  getCategoryDotColor,
  calculateBookedAndFreeHours,
} from '../../utils/dateUtils';

interface CalendarWeekScheduleViewProps {
  weekDays: string[]; // 7 ISO date strings (Monday to Sunday)
  selectedDate: string;
  events: CalendarEvent[];
  onSelectDate: (dateStr: string) => void;
  onPressEvent: (event: CalendarEvent) => void;
  onAddEventOnDate: (dateStr: string) => void;
}

export const CalendarWeekScheduleView: React.FC<CalendarWeekScheduleViewProps> = ({
  weekDays,
  selectedDate,
  events,
  onSelectDate,
  onPressEvent,
  onAddEventOnDate,
}) => {
  const todayStr = getTodayIsoDate();

  // Calculate week-wide stats
  const weekEvents = events.filter((e) => weekDays.includes(e.date));
  const { bookedHoursFormatted } = calculateBookedAndFreeHours(weekEvents, 45.0);

  return (
    <View style={styles.container}>
      {/* Week Overview Header */}
      <View style={styles.weekHeaderCard}>
        <View style={styles.weekHeaderLeft}>
          <View style={styles.weekIconBox}>
            <CalendarDays size={18} color={Colors.primary} strokeWidth={2.2} />
          </View>
          <View>
            <Text style={styles.weekHeaderTitle}>7-Day Weekly Schedule</Text>
            <Text style={styles.weekHeaderSubtitle}>
              {weekEvents.length} {weekEvents.length === 1 ? 'commitment' : 'commitments'} scheduled across the week
            </Text>
          </View>
        </View>

        <View style={styles.weekBookedPill}>
          <Text style={styles.weekBookedText}>{bookedHoursFormatted}h Booked</Text>
        </View>
      </View>

      {/* 7 Days Stack */}
      <View style={styles.daysStack}>
        {weekDays.map((dayDateStr) => {
          const isSelected = dayDateStr === selectedDate;
          const isCurrentToday = dayDateStr === todayStr || dayDateStr === '2024-10-24';
          const dayDateObj = parseIsoDate(dayDateStr);
          const dayNumber = dayDateObj.getDate();
          const dayEvents = events.filter((e) => e.date === dayDateStr);
          const heading = formatSelectedDateHeading(dayDateStr);

          return (
            <View
              key={dayDateStr}
              style={[
                styles.dayCard,
                isSelected && styles.dayCardSelected,
              ]}
            >
              {/* Day Header Row */}
              <Pressable
                onPress={() => onSelectDate(dayDateStr)}
                style={styles.dayTopRow}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${heading}, ${dayEvents.length} events${isSelected ? ', selected' : ''}`}
                hitSlop={6}
              >
                <View style={styles.dayTitleGroup}>
                  <View
                    style={[
                      styles.dayNumberCircle,
                      isSelected && styles.dayNumberCircleSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayNumberText,
                        isSelected && styles.dayNumberTextSelected,
                      ]}
                    >
                      {dayNumber}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.dayHeadingText,
                      isSelected && styles.dayHeadingTextSelected,
                    ]}
                  >
                    {heading}
                  </Text>

                  {isCurrentToday && (
                    <View style={styles.todayPill}>
                      <Text style={styles.todayPillText}>Today</Text>
                    </View>
                  )}
                </View>

                <Text style={styles.dayEventsCount}>
                  {dayEvents.length > 0
                    ? `${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`
                    : 'Open'}
                </Text>
              </Pressable>

              {/* Day Events List */}
              {dayEvents.length > 0 ? (
                <View style={styles.eventsList}>
                  {dayEvents.map((ev) => {
                    const dotColor = getCategoryDotColor(ev.category);
                    return (
                      <Pressable
                        key={ev.id}
                        onPress={() => onPressEvent(ev)}
                        style={({ pressed }) => [
                          styles.eventRow,
                          pressed && styles.eventRowPressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`${ev.title}, ${ev.startTime} to ${ev.endTime}`}
                        hitSlop={6}
                      >
                        <View style={[styles.categoryIndicatorBar, { backgroundColor: dotColor }]} />

                        <View style={styles.eventContent}>
                          <View style={styles.eventTimeRow}>
                            <Text style={styles.eventTimeText}>
                              {ev.startTime} – {ev.endTime}
                            </Text>

                            {ev.tagLabel && (
                              <View style={styles.eventTagBadge}>
                                <Text style={styles.eventTagText}>{ev.tagLabel}</Text>
                              </View>
                            )}
                          </View>

                          <Text style={styles.eventTitle} numberOfLines={1}>
                            {ev.title}
                          </Text>

                          {ev.location && (
                            <View style={styles.locationRow}>
                              {ev.hasVideoCall ? (
                                <Video size={11} color={Colors.onSurfaceVariant} strokeWidth={2} />
                              ) : (
                                <MapPin size={11} color={Colors.onSurfaceVariant} strokeWidth={2} />
                              )}
                              <Text style={styles.locationText} numberOfLines={1}>
                                {ev.location}
                              </Text>
                            </View>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Pressable
                  onPress={() => onAddEventOnDate(dayDateStr)}
                  style={styles.emptyDayRow}
                  accessibilityRole="button"
                  accessibilityLabel={`No scheduled events on ${heading}. Tap to add event`}
                  hitSlop={8}
                >
                  <Sparkles size={13} color={Colors.secondary} strokeWidth={1.8} />
                  <Text style={styles.emptyDayText}>No scheduled events · Open focus day</Text>
                </Pressable>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    marginTop: 12,
  },
  weekHeaderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 16,
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  weekHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  weekIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekHeaderTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  weekHeaderSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
    marginTop: 1,
  },
  weekBookedPill: {
    backgroundColor: Colors.surfaceContainerHigh,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  weekBookedText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    color: Colors.primary,
  },
  daysStack: {
    gap: 12,
  },
  dayCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.16)',
    padding: 14,
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 6,
    elevation: 1,
  },
  dayCardSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.onPrimaryContainer,
  },
  dayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 6,
  },
  dayTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dayNumberCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumberCircleSelected: {
    backgroundColor: Colors.primary,
  },
  dayNumberText: {
    fontFamily: FontFamily.bold,
    fontSize: 12,
    color: Colors.onSurface,
  },
  dayNumberTextSelected: {
    color: '#FFFFFF',
  },
  dayHeadingText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    lineHeight: 18,
    color: Colors.onSurface,
  },
  dayHeadingTextSelected: {
    color: Colors.primary,
  },
  todayPill: {
    backgroundColor: Colors.secondaryContainer,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  todayPillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 9,
    color: Colors.onSecondaryContainer,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  dayEventsCount: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: Colors.secondary,
  },
  eventsList: {
    marginTop: 6,
    gap: 6,
  },
  eventRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.12)',
  },
  eventRowPressed: {
    opacity: 0.85,
  },
  categoryIndicatorBar: {
    width: 4,
  },
  eventContent: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
  eventTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eventTimeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 13,
    color: Colors.primary,
    letterSpacing: 0.3,
  },
  eventTagBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: BorderRadius.full,
  },
  eventTagText: {
    fontFamily: FontFamily.medium,
    fontSize: 9,
    color: Colors.secondary,
  },
  eventTitle: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 17,
    color: Colors.onSurface,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  locationText: {
    fontFamily: FontFamily.regular,
    fontSize: 11,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  emptyDayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  emptyDayText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    color: Colors.secondary,
    fontStyle: 'italic',
  },
});
