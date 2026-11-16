import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Hourglass, CalendarPlus, Sparkles } from 'lucide-react-native';
import { Colors, Fonts as FontFamily, Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { CalendarEvent } from '../../types';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { CalendarTopBar } from '../../components/calendar/CalendarTopBar';
import {
  CalendarHeaderControls,
  CalendarViewMode,
} from '../../components/calendar/CalendarHeaderControls';
import { CalendarMonthCard } from '../../components/calendar/CalendarMonthCard';
import { CalendarWeekScheduleView } from '../../components/calendar/CalendarWeekScheduleView';
import {
  TimelineEventItem,
  FreeTimeLunchBlock,
} from '../../components/calendar/TimelineEventItem';
import { EveningReflectionBanner } from '../../components/calendar/EveningReflectionBanner';
import { CalendarEventModal } from '../../components/calendar/CalendarEventModal';
import {
  getTodayIsoDate,
  formatMonthLabel,
  getPrevMonthKey,
  getNextMonthKey,
  getPrevWeekDate,
  getNextWeekDate,
  getPrevDayDate,
  getNextDayDate,
  formatSelectedDateHeading,
  formatFullDateHeading,
  formatWeekRangeHeading,
  getWeekDaysForDate,
  parseTimeToMinutes,
  calculateBookedAndFreeHours,
  sortEventsChronologically,
} from '../../utils/dateUtils';

export default function CalendarScreen() {
  const router = useRouter();
  const { events, addEvent, updateEvent, deleteEvent } = useLifeOS();

  // Initialize with actual current system date per requirement
  const systemToday = getTodayIsoDate();
  const [selectedDate, setSelectedDate] = useState<string>(systemToday);
  const [monthKey, setMonthKey] = useState<string>(systemToday.slice(0, 7));
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);

  // Weekdays (Monday to Sunday) for the selected week
  const weekDays = useMemo(() => getWeekDaysForDate(selectedDate), [selectedDate]);

  // Events for the selected date sorted chronologically
  const selectedDateEvents = useMemo(() => {
    return sortEventsChronologically(events.filter((e) => e.date === selectedDate));
  }, [events, selectedDate]);

  // Split events into morning/midday (< 13:15) and afternoon/evening (>= 13:15) so the 01:15 PM Free Time & Lunch Block sits naturally between them
  const morningMiddayEvents = useMemo(
    () =>
      selectedDateEvents.filter(
        (e) => parseTimeToMinutes(e.startTime) < 13 * 60 + 15
      ),
    [selectedDateEvents]
  );

  const afternoonEveningEvents = useMemo(
    () =>
      selectedDateEvents.filter(
        (e) => parseTimeToMinutes(e.startTime) >= 13 * 60 + 15
      ),
    [selectedDateEvents]
  );

  // Calculate booked & free hours dynamically without double-counting overlapping events (MED-04)
  const { bookedHoursFormatted, freeHoursFormatted } = useMemo(() => {
    return calculateBookedAndFreeHours(selectedDateEvents);
  }, [selectedDateEvents]);

  // Header Title based on active view mode
  const headerTitle = useMemo(() => {
    if (viewMode === 'month') {
      return formatMonthLabel(monthKey);
    }
    if (viewMode === 'week') {
      return formatWeekRangeHeading(weekDays[0], weekDays[6]);
    }
    return formatFullDateHeading(selectedDate);
  }, [viewMode, monthKey, weekDays, selectedDate]);

  // Navigation handlers for chevrons
  const handlePrev = () => {
    if (viewMode === 'month') {
      const prevKey = getPrevMonthKey(monthKey);
      setMonthKey(prevKey);
      setSelectedDate(`${prevKey}-01`);
    } else if (viewMode === 'week') {
      const prevDate = getPrevWeekDate(selectedDate);
      setSelectedDate(prevDate);
      setMonthKey(prevDate.slice(0, 7));
    } else {
      const prevDate = getPrevDayDate(selectedDate);
      setSelectedDate(prevDate);
      setMonthKey(prevDate.slice(0, 7));
    }
  };

  const handleNext = () => {
    if (viewMode === 'month') {
      const nextKey = getNextMonthKey(monthKey);
      setMonthKey(nextKey);
      setSelectedDate(`${nextKey}-01`);
    } else if (viewMode === 'week') {
      const nextDate = getNextWeekDate(selectedDate);
      setSelectedDate(nextDate);
      setMonthKey(nextDate.slice(0, 7));
    } else {
      const nextDate = getNextDayDate(selectedDate);
      setSelectedDate(nextDate);
      setMonthKey(nextDate.slice(0, 7));
    }
  };

  // Jump to actual current system date
  const handleTodayPress = () => {
    const today = getTodayIsoDate();
    setSelectedDate(today);
    setMonthKey(today.slice(0, 7));
  };

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    setMonthKey(dateStr.slice(0, 7));
  };

  const handleOpenCreateModal = () => {
    setEditingEvent(null);
    setModalVisible(true);
  };

  const handleOpenEditModal = (event: CalendarEvent) => {
    setEditingEvent(event);
    setModalVisible(true);
  };

  const isSelectedToday = selectedDate === systemToday || selectedDate === '2024-10-24';
  const dateHeading = formatSelectedDateHeading(selectedDate);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.rootContainer}>
        {/* Sticky Top App Bar */}
        <CalendarTopBar
          onProfilePress={() => router.push('/(tabs)/profile')}
        />

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Calendar Header Controls with dynamic title & navigation */}
          <CalendarHeaderControls
            headerTitle={headerTitle}
            viewMode={viewMode}
            onPrevMonth={handlePrev}
            onNextMonth={handleNext}
            onTodayPress={handleTodayPress}
            onAddEventPress={handleOpenCreateModal}
            onSelectViewMode={setViewMode}
          />

          {/* Interactive Monthly / Weekly Strip Grid Card */}
          <CalendarMonthCard
            monthKey={monthKey}
            selectedDate={selectedDate}
            viewMode={viewMode}
            events={events}
            onSelectDate={handleSelectDate}
          />

          {/* VIEW MODE 1: WEEK VIEW (7-Day Schedule) */}
          {viewMode === 'week' && (
            <CalendarWeekScheduleView
              weekDays={weekDays}
              selectedDate={selectedDate}
              events={events}
              onSelectDate={handleSelectDate}
              onPressEvent={handleOpenEditModal}
              onAddEventOnDate={(dateStr) => {
                setSelectedDate(dateStr);
                handleOpenCreateModal();
              }}
            />
          )}

          {/* VIEW MODE 2 & 3: MONTH & DAY VIEWS (Selected Date Agenda / Single-Day Timeline) */}
          {viewMode !== 'week' && (
            <View style={styles.agendaSection}>
              {/* Agenda Subheader */}
              <View style={styles.agendaHeaderRow}>
                <View style={styles.agendaTitleCol}>
                  <View style={styles.agendaDateRow}>
                    <Text style={styles.agendaDateTitle}>{dateHeading}</Text>
                    {isSelectedToday && (
                      <View style={styles.todayBadge}>
                        <Text style={styles.todayBadgeText}>Today</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.agendaSubtitle}>
                    {selectedDateEvents.length}{' '}
                    {selectedDateEvents.length === 1 ? 'event' : 'events'}{' '}
                    scheduled · {freeHoursFormatted} hrs free
                  </Text>
                </View>

                <View style={styles.bookedBadge}>
                  <Hourglass size={13} color={Colors.primary} strokeWidth={2.2} />
                  <Text style={styles.bookedBadgeText}>
                    {bookedHoursFormatted}h Booked
                  </Text>
                </View>
              </View>

              {/* Timeline Schedule Flow */}
              {selectedDateEvents.length > 0 ? (
                <View style={styles.timelineStack}>
                  {morningMiddayEvents.map((ev) => (
                    <TimelineEventItem
                      key={ev.id}
                      event={ev}
                      onPress={handleOpenEditModal}
                    />
                  ))}

                  {/* Stitch Decompression / Free Time & Lunch Block */}
                  <FreeTimeLunchBlock onPress={handleOpenCreateModal} />

                  {afternoonEveningEvents.map((ev) => (
                    <TimelineEventItem
                      key={ev.id}
                      event={ev}
                      onPress={handleOpenEditModal}
                    />
                  ))}
                </View>
              ) : (
                <View style={styles.emptyAgendaCard}>
                  <View style={styles.emptyIconCircle}>
                    <Sparkles size={20} color={Colors.primary} strokeWidth={2} />
                  </View>
                  <Text style={styles.emptyTitle}>Open Day for Mindful Focus</Text>
                  <Text style={styles.emptySubtitle}>
                    No commitments scheduled on {dateHeading}. Enjoy unstructured
                    recovery or block dedicated focus time.
                  </Text>
                  <Pressable
                    onPress={handleOpenCreateModal}
                    style={({ pressed }) => [
                      styles.emptyAddButton,
                      pressed && styles.buttonPressed,
                    ]}
                  >
                    <CalendarPlus size={15} color="#FFFFFF" strokeWidth={2.2} />
                    <Text style={styles.emptyAddButtonText}>
                      Schedule Event on {dateHeading.split(',')[1]?.trim() || 'Day'}
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}

          {/* Evening Wind-Down Card Preview */}
          <EveningReflectionBanner
            onPress={() => router.push('/copilot')}
          />
        </ScrollView>

        {/* Floating Copilot Trigger Pill */}
        <FloatingCopilotPill />

        {/* Add / Edit / Delete Event Modal */}
        <CalendarEventModal
          visible={modalVisible}
          editingEvent={editingEvent}
          selectedDate={selectedDate}
          existingEventsOnDate={selectedDateEvents}
          onClose={() => setModalVisible(false)}
          onSaveNew={addEvent}
          onSaveEdit={updateEvent}
          onDelete={deleteEvent}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background, // #FAF9FE
  },
  rootContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 76,
  },
  agendaSection: {
    paddingHorizontal: 20,
    marginTop: 28,
  },
  agendaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  agendaTitleCol: {
    flex: 1,
    paddingRight: 8,
  },
  agendaDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  agendaDateTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
    color: Colors.onSurface,
  },
  todayBadge: {
    backgroundColor: Colors.secondaryContainer,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  todayBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    color: Colors.onSecondaryContainer,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  agendaSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
  },
  bookedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surfaceContainerHighest,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9999,
  },
  bookedBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    color: Colors.primary,
  },
  timelineStack: {
    gap: 18,
  },
  emptyAgendaCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.16)',
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.tertiaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontFamily: FontFamily.medium,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 280,
  },
  emptyAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 9999,
    marginTop: 18,
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  emptyAddButtonText: {
    fontFamily: FontFamily.medium,
    fontSize: 12.5,
    color: '#FFFFFF',
  },
  buttonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
