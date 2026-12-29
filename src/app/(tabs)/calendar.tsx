import React, { useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Plus } from 'lucide-react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { SpotlightAnchor } from '../../components/learning/SpotlightAnchor';
import { CalendarTopBar } from '../../components/calendar/CalendarTopBar';
import {
  CalendarHeaderControls,
  CalendarViewMode,
} from '../../components/calendar/CalendarHeaderControls';
import { CalendarMonthCard } from '../../components/calendar/CalendarMonthCard';
import { CalendarWeekScheduleView } from '../../components/calendar/CalendarWeekScheduleView';
import { TimelineEventItem } from '../../components/calendar/TimelineEventItem';
import { CalendarEventModal } from '../../components/calendar/CalendarEventModal';
import { SpringEntrance } from '../../components/ui/MotionPrimitives';
import { Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { CalendarEvent } from '../../types';
import {
  calculateBookedAndFreeHours,
  formatFullDateHeading,
  formatMonthLabel,
  formatSelectedDateHeading,
  formatWeekRangeHeading,
  getNextDayDate,
  getNextMonthKey,
  getNextWeekDate,
  getPrevDayDate,
  getPrevMonthKey,
  getPrevWeekDate,
  getTodayIsoDate,
  getWeekDaysForDate,
  sortEventsChronologically,
} from '../../utils/dateUtils';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const MODE_ORDER: readonly CalendarViewMode[] = ['day', 'week', 'month'];

export default function CalendarScreen() {
  const { colors, fonts, radii, shadows, typography, isDark, isDesktop, prefersReducedMotion } =
    useTheme();
  const { events, addEvent, updateEvent, deleteEvent } = useLifeOS();

  const systemToday = getTodayIsoDate();
  const [selectedDate, setSelectedDate] = useState<string>(systemToday);
  const [monthKey, setMonthKey] = useState<string>(systemToday.slice(0, 7));
  const [viewMode, setViewMode] = useState<CalendarViewMode>('day');
  const [modalVisible, setModalVisible] = useState<boolean>(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);

  // Directional slide + scale animation for day / week / month transitions
  const slideX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const contentOpacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const contentScale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  const triggerDirectionalSlide = (direction: 1 | -1) => {
    if (
      !HAS_ANIMATED ||
      !slideX.current ||
      !contentOpacity.current ||
      !contentScale.current ||
      prefersReducedMotion
    ) {
      return;
    }
    slideX.current.setValue(direction * 34);
    contentOpacity.current.setValue(0.2);
    contentScale.current.setValue(0.975);
    Animated.parallel([
      Animated.spring(slideX.current, {
        toValue: 0,
        stiffness: 240,
        damping: 23,
        mass: 0.9,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(contentScale.current, {
        toValue: 1,
        stiffness: 240,
        damping: 23,
        mass: 0.9,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(contentOpacity.current, {
        toValue: 1,
        duration: 240,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  };

  const animateViewModeTransition = (nextMode: CalendarViewMode, direction: 1 | -1) => {
    if (
      !HAS_ANIMATED ||
      !slideX.current ||
      !contentOpacity.current ||
      !contentScale.current ||
      prefersReducedMotion
    ) {
      setViewMode(nextMode);
      return;
    }

    Animated.parallel([
      Animated.timing(slideX.current, {
        toValue: direction * -28,
        duration: 110,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(contentOpacity.current, {
        toValue: 0,
        duration: 105,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(contentScale.current, {
        toValue: 0.97,
        duration: 110,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(() => {
      setViewMode(nextMode);
      slideX.current!.setValue(direction * 38);
      contentScale.current!.setValue(0.97);
      Animated.parallel([
        Animated.spring(slideX.current!, {
          toValue: 0,
          stiffness: 230,
          damping: 23,
          mass: 0.9,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(contentScale.current!, {
          toValue: 1,
          stiffness: 230,
          damping: 23,
          mass: 0.9,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(contentOpacity.current!, {
          toValue: 1,
          duration: 240,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    });
  };

  const weekDays = useMemo(() => getWeekDaysForDate(selectedDate), [selectedDate]);

  const selectedDateEvents = useMemo(
    () => sortEventsChronologically(events.filter((e) => e.date === selectedDate)),
    [events, selectedDate]
  );

  const { bookedHoursFormatted, freeHoursFormatted } = useMemo(
    () => calculateBookedAndFreeHours(selectedDateEvents),
    [selectedDateEvents]
  );

  const headerTitle = useMemo(() => {
    if (viewMode === 'month') {
      return formatMonthLabel(monthKey);
    }
    if (viewMode === 'week') {
      return formatWeekRangeHeading(weekDays[0], weekDays[6]);
    }
    return formatFullDateHeading(selectedDate);
  }, [viewMode, monthKey, weekDays, selectedDate]);

  const handlePrev = () => {
    triggerDirectionalSlide(-1);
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
    triggerDirectionalSlide(1);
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

  const handleTodayPress = () => {
    const today = getTodayIsoDate();
    if (today !== selectedDate) {
      triggerDirectionalSlide(today > selectedDate ? 1 : -1);
    }
    setSelectedDate(today);
    setMonthKey(today.slice(0, 7));
  };

  const handleSelectDate = (dateStr: string) => {
    if (dateStr !== selectedDate) {
      triggerDirectionalSlide(dateStr > selectedDate ? 1 : -1);
    }
    setSelectedDate(dateStr);
    setMonthKey(dateStr.slice(0, 7));
  };

  const handleSelectViewMode = (nextMode: CalendarViewMode) => {
    if (nextMode === viewMode) return;
    const prevIdx = MODE_ORDER.indexOf(viewMode);
    const nextIdx = MODE_ORDER.indexOf(nextMode);
    animateViewModeTransition(nextMode, nextIdx >= prevIdx ? 1 : -1);
  };

  const handleOpenCreateModal = () => {
    setEditingEvent(null);
    setModalVisible(true);
  };

  const handleOpenEditModal = (event: CalendarEvent) => {
    setEditingEvent(event);
    setModalVisible(true);
  };

  const isSelectedToday = selectedDate === systemToday;
  const dateHeading = formatSelectedDateHeading(selectedDate);
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  // Sculpted 26px Day Schedule Card (used in Day & Month views)
  const dayScheduleCard = (
    <SpotlightAnchor id="calendar-day-schedule-card">
      <View
        testID="calendar-day-schedule-card"
        style={[
          styles.scheduleCard,
          shadows.subtle,
          {
            backgroundColor: colors.surfacePrimary,
            borderColor: colors.borderSubtle,
            borderRadius: radii.card,
          },
        ]}
      >
      {/* Card Header */}
      <View style={[styles.scheduleHeader, { borderBottomColor: colors.borderSubtle }]}>
        <View style={styles.scheduleTitleCol}>
          <View style={styles.scheduleDateRow}>
            <Text
              style={[
                styles.scheduleDateTitle,
                { fontFamily: fonts.semiBold, color: colors.textPrimary },
              ]}
            >
              {dateHeading}
            </Text>
            {isSelectedToday ? (
              <View
                style={[
                  styles.todayPill,
                  { backgroundColor: colors.blueTint, borderRadius: radii.pill },
                ]}
              >
                <Text
                  style={[
                    styles.todayPillText,
                    { fontFamily: fonts.semiBold, color: colors.accentBlue },
                  ]}
                >
                  Today
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            style={[
              styles.scheduleSub,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {selectedDateEvents.length}{' '}
            {selectedDateEvents.length === 1 ? 'event' : 'events'} · {freeHoursFormatted}h free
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

      {/* Hairline Event Rows or Calm Empty State */}
      {selectedDateEvents.length > 0 ? (
        <View style={styles.scheduleRows}>
          {selectedDateEvents.map((ev, idx) => (
            <TimelineEventItem
              key={ev.id}
              event={ev}
              onPress={handleOpenEditModal}
              onDelete={deleteEvent}
              isLast={idx === selectedDateEvents.length - 1}
            />
          ))}
        </View>
      ) : (
        <View testID="calendar-empty-state" style={styles.emptyState}>
          <Text
            style={[
              styles.emptyTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Open schedule
          </Text>
          <Text
            style={[
              styles.emptySub,
              { fontFamily: fonts.regular, color: colors.textSecondary },
            ]}
          >
            No events booked for this day yet.
          </Text>
          <Pressable
            onPress={handleOpenCreateModal}
            style={({ pressed }) => [
              styles.emptyAddBtn,
              {
                backgroundColor: colors.accentCyan,
                borderRadius: radii.pill,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Schedule new event"
          >
            <Plus size={14} color={colors.onAccentCyan} strokeWidth={2.4} />
            <Text
              style={[
                styles.emptyAddText,
                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
              ]}
            >
              Schedule event
            </Text>
          </Pressable>
        </View>
      )}
      </View>
    </SpotlightAnchor>
  );

  const scheduleContent =
    viewMode === 'week' ? (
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
    ) : (
      dayScheduleCard
    );

  const animatedSchedule =
    HAS_ANIMATED &&
    slideX.current &&
    contentOpacity.current &&
    contentScale.current &&
    !prefersReducedMotion ? (
      <Animated.View
        style={{
          opacity: contentOpacity.current,
          transform: [
            { translateX: slideX.current },
            { scale: contentScale.current },
          ],
        }}
      >
        {scheduleContent}
      </Animated.View>
    ) : (
      scheduleContent
    );

  return (
    <View style={[styles.root, { backgroundColor: colors.backgroundPrimary }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScreenContainer themed contentContainerStyle={styles.scrollContent}>
        {/* 1. Compact Floating Header Pill */}
        <SpringEntrance delayMs={0} offsetY={12}>
          <CalendarTopBar
            headerTitle={headerTitle}
            onPrev={handlePrev}
            onNext={handleNext}
            onTodayPress={handleTodayPress}
            onAddEventPress={handleOpenCreateModal}
          />
        </SpringEntrance>

        {/* 2. Spring Sliding View Switcher (Day | Week | Month) */}
        <SpringEntrance delayMs={45} offsetY={12}>
          <SpotlightAnchor id="calendar-view-segmented">
            <CalendarHeaderControls
              viewMode={viewMode}
              onSelectViewMode={handleSelectViewMode}
            />
          </SpotlightAnchor>
        </SpringEntrance>

        {/* 3. Responsive Content: 2-Column Split on Desktop, Animated Stack on Mobile */}
        {isDesktop ? (
          <View testID="calendar-desktop-split" style={styles.desktopGrid}>
            <View style={styles.desktopLeftCol}>
              <SpringEntrance delayMs={90} offsetY={16}>
                <CalendarMonthCard
                  monthKey={monthKey}
                  selectedDate={selectedDate}
                  viewMode="month"
                  events={events}
                  onSelectDate={handleSelectDate}
                />
              </SpringEntrance>
            </View>

            <View style={styles.desktopRightCol}>
              <SpringEntrance delayMs={135} offsetY={16}>
                {animatedSchedule}
              </SpringEntrance>
            </View>
          </View>
        ) : HAS_ANIMATED &&
          slideX.current &&
          contentOpacity.current &&
          contentScale.current &&
          !prefersReducedMotion ? (
          <Animated.View
            style={[
              styles.mobileStack,
              {
                opacity: contentOpacity.current,
                transform: [
                  { translateX: slideX.current },
                  { scale: contentScale.current },
                ],
              },
            ]}
          >
            <CalendarMonthCard
              monthKey={monthKey}
              selectedDate={selectedDate}
              viewMode={viewMode}
              events={events}
              onSelectDate={handleSelectDate}
            />
            {scheduleContent}
          </Animated.View>
        ) : (
          <View style={styles.mobileStack}>
            <CalendarMonthCard
              monthKey={monthKey}
              selectedDate={selectedDate}
              viewMode={viewMode}
              events={events}
              onSelectDate={handleSelectDate}
            />
            {scheduleContent}
          </View>
        )}
      </ScreenContainer>

      {/* Floating Copilot Trigger */}
      <FloatingCopilotPill />

      {/* Sculpted Apple Studio Event Modal */}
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
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 64,
  },
  mobileStack: {
    gap: 16,
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 20,
  },
  desktopLeftCol: {
    flex: 5,
    minWidth: 0,
  },
  desktopRightCol: {
    flex: 7,
    minWidth: 0,
  },
  scheduleCard: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  scheduleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  scheduleTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  scheduleDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scheduleDateTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  todayPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  todayPillText: {
    fontSize: 10.5,
    lineHeight: 14,
  },
  scheduleSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  bookedPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  bookedText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  scheduleRows: {
    paddingVertical: 2,
  },
  emptyState: {
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    lineHeight: 20,
  },
  emptySub: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  emptyAddBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  emptyAddText: {
    fontSize: 13,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.96 }],
  },
});
