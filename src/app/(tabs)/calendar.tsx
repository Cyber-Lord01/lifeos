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
import {
  TimelineEventItem,
  FreeTimeLunchBlock,
} from '../../components/calendar/TimelineEventItem';
import { EveningReflectionBanner } from '../../components/calendar/EveningReflectionBanner';
import { CalendarEventModal } from '../../components/calendar/CalendarEventModal';

type MonthKey = '2024-09' | '2024-10' | '2024-11';

const MONTH_LABELS: Record<MonthKey, string> = {
  '2024-09': 'September 2024',
  '2024-10': 'October 2024',
  '2024-11': 'November 2024',
};

const MONTH_ORDER: MonthKey[] = ['2024-09', '2024-10', '2024-11'];

function parseEventStartMinutes(startTime: string): number {
  const cleaned = startTime.trim().toUpperCase();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!match) return 9 * 60;
  let hours = parseInt(match[1], 10);
  const mins = parseInt(match[2], 10);
  const meridiem = match[3];
  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}

function formatSelectedDateHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dateObj = new Date(y, (m || 10) - 1, d || 24);
  const weekdays = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];
  const monthsShort = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const weekday = weekdays[dateObj.getDay()] || 'Thursday';
  const monthShort = monthsShort[(m || 10) - 1] || 'Oct';
  return `${weekday}, ${monthShort} ${d || 24}`;
}

export default function CalendarScreen() {
  const router = useRouter();
  const { events, addEvent, updateEvent, deleteEvent } = useLifeOS();

  const [monthKey, setMonthKey] = useState<MonthKey>('2024-10');
  const [selectedDate, setSelectedDate] = useState<string>('2024-10-24');
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);

  // Events for the selected date sorted chronologically
  const selectedDateEvents = useMemo(() => {
    return events
      .filter((e) => e.date === selectedDate)
      .slice()
      .sort(
        (a, b) =>
          parseEventStartMinutes(a.startTime) -
          parseEventStartMinutes(b.startTime)
      );
  }, [events, selectedDate]);

  // Split events into morning/midday (< 13:15) and afternoon/evening (>= 13:15) so the 01:15 PM Free Time & Lunch Block sits naturally between them
  const morningMiddayEvents = useMemo(
    () =>
      selectedDateEvents.filter(
        (e) => parseEventStartMinutes(e.startTime) < 13 * 60 + 15
      ),
    [selectedDateEvents]
  );

  const afternoonEveningEvents = useMemo(
    () =>
      selectedDateEvents.filter(
        (e) => parseEventStartMinutes(e.startTime) >= 13 * 60 + 15
      ),
    [selectedDateEvents]
  );

  // Calculate total booked hours & free hours dynamically from actual events state
  const { bookedHoursFormatted, freeHoursFormatted } = useMemo(() => {
    const totalMinutes = selectedDateEvents.reduce(
      (sum, ev) => sum + (ev.durationMinutes || 60),
      0
    );
    const bookedHrs = totalMinutes / 60;
    // Standard 9.0-hour active workday window (9.0h - 5.5h = 3.5 hrs free on Oct 24)
    const freeHrs = Math.max(0.5, 9.0 - bookedHrs);

    const fmt = (val: number) =>
      Number.isInteger(val) ? `${val}.0` : val.toFixed(1);

    return {
      bookedHoursFormatted: fmt(bookedHrs),
      freeHoursFormatted: fmt(freeHrs),
    };
  }, [selectedDateEvents]);

  const handlePrevMonth = () => {
    const idx = MONTH_ORDER.indexOf(monthKey);
    if (idx > 0) {
      const nextKey = MONTH_ORDER[idx - 1];
      setMonthKey(nextKey);
      setSelectedDate(`${nextKey}-24`);
    }
  };

  const handleNextMonth = () => {
    const idx = MONTH_ORDER.indexOf(monthKey);
    if (idx < MONTH_ORDER.length - 1) {
      const nextKey = MONTH_ORDER[idx + 1];
      setMonthKey(nextKey);
      setSelectedDate(`${nextKey}-24`);
    }
  };

  const handleTodayPress = () => {
    setMonthKey('2024-10');
    setSelectedDate('2024-10-24');
  };

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    if (dateStr.startsWith('2024-09')) {
      setMonthKey('2024-09');
    } else if (dateStr.startsWith('2024-11')) {
      setMonthKey('2024-11');
    } else if (dateStr.startsWith('2024-10')) {
      setMonthKey('2024-10');
    }
  };

  const handleOpenCreateModal = () => {
    setEditingEvent(null);
    setModalVisible(true);
  };

  const handleOpenEditModal = (event: CalendarEvent) => {
    setEditingEvent(event);
    setModalVisible(true);
  };

  const isSelectedToday = selectedDate === '2024-10-24';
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
          {/* Month Selector & View Mode Segmented Control */}
          <CalendarHeaderControls
            monthLabel={MONTH_LABELS[monthKey]}
            viewMode={viewMode}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            onTodayPress={handleTodayPress}
            onAddEventPress={handleOpenCreateModal}
            onSelectViewMode={setViewMode}
          />

          {/* Interactive Monthly / Weekly Calendar Grid Card */}
          <CalendarMonthCard
            monthKey={monthKey}
            selectedDate={selectedDate}
            viewMode={viewMode}
            events={events}
            onSelectDate={handleSelectDate}
          />

          {/* Selected Date Agenda Section */}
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
    paddingBottom: Spacing.bottomDockOffset + 64,
  },
  agendaSection: {
    paddingHorizontal: 20,
    marginTop: 24,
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
    flexWrap: 'wrap',
  },
  agendaDateTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: Colors.onSurface,
  },
  todayBadge: {
    backgroundColor: Colors.secondaryContainer, // #D5E7DC
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  todayBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: '#3B4A42', // on-secondary-fixed-variant
  },
  agendaSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary, // #52625A
    marginTop: 2,
  },
  bookedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(229, 232, 243, 0.65)', // surface-container-high/60
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  bookedBadgeText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: '#424846',
  },
  timelineStack: {
    gap: 16,
  },
  emptyAgendaCard: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.2)',
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    color: Colors.onSurface,
  },
  emptySubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 18,
    color: Colors.secondary,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  emptyAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
  emptyAddButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  buttonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
});
