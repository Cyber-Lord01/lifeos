import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Video, MapPin, Flower2, CalendarCheck } from 'lucide-react-native';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import {
  deriveUpcomingDashboardEvents,
  getMonthShort,
  getDayNumber,
  getTodayIsoDate,
} from '../../utils/dateUtils';

export const UpNextSection: React.FC = () => {
  const router = useRouter();
  const { events } = useLifeOS();

  const { nextMeeting, focusBlock } = useMemo(() => {
    const todayStr = getTodayIsoDate();
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    return deriveUpcomingDashboardEvents(events, todayStr, currentMinutes);
  }, [events]);

  return (
    <View style={styles.section}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Up Next</Text>
        <Text style={styles.subtitleRight}>Next 6 hours</Text>
      </View>

      <View style={styles.cardsList}>
        {/* Calendar Item 1: Meeting Card */}
        {nextMeeting && (
          <Pressable
            onPress={() => router.push('/(tabs)/calendar' as any)}
            style={({ pressed }) => [
              styles.meetingCard,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Upcoming event: ${nextMeeting.title}`}
          >
            {/* Date Badge */}
            <View style={styles.dateBadge}>
              <Text style={styles.dateMonth}>
                {nextMeeting.monthShort || getMonthShort(nextMeeting.date)}
              </Text>
              <Text style={styles.dateDay}>
                {nextMeeting.dayNumber || getDayNumber(nextMeeting.date)}
              </Text>
            </View>

            {/* Meeting Details */}
            <View style={styles.meetingContent}>
              <View style={styles.meetingTopRow}>
                <Text style={styles.meetingTime}>
                  {nextMeeting.startTime} – {nextMeeting.endTime}
                </Text>

                {nextMeeting.hasVideoCall && (
                  <View style={styles.joinPill}>
                    <Video
                      size={11}
                      color={Colors.onSecondaryContainer}
                      strokeWidth={2.3}
                    />
                    <Text style={styles.joinPillText}>Join</Text>
                  </View>
                )}
              </View>

              <Text style={styles.meetingTitle} numberOfLines={1}>
                {nextMeeting.title}
              </Text>

              {nextMeeting.location && (
                <View style={styles.locationRow}>
                  <MapPin
                    size={13}
                    color={Colors.onSurfaceVariant}
                    strokeWidth={2}
                  />
                  <Text style={styles.locationText} numberOfLines={1}>
                    {nextMeeting.location}
                  </Text>
                </View>
              )}
            </View>
          </Pressable>
        )}

        {/* Calendar Item 2: Deep Work Block Card */}
        {focusBlock && (
          <Pressable
            onPress={() => router.push('/(tabs)/calendar' as any)}
            style={({ pressed }) => [
              styles.focusCard,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Upcoming focus block: ${focusBlock.title}`}
          >
            <View style={styles.focusIconBox}>
              <Flower2 size={20} color={Colors.primary} strokeWidth={2} />
            </View>

            <View style={styles.focusContent}>
              <View style={styles.focusTopRow}>
                <Text style={styles.focusTitle} numberOfLines={1}>
                  {focusBlock.title}
                </Text>
                <Text style={styles.focusTime}>{focusBlock.startTime}</Text>
              </View>
              <Text style={styles.focusSubtitle} numberOfLines={1}>
                {focusBlock.description || 'Do Not Disturb activated automatically'}
              </Text>
            </View>
          </Pressable>
        )}

        {/* Empty State when schedule is completely clear */}
        {!nextMeeting && !focusBlock && (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconBox}>
              <CalendarCheck size={20} color={Colors.primary} strokeWidth={2} />
            </View>
            <View style={styles.emptyContent}>
              <Text style={styles.emptyTitle}>No upcoming events scheduled</Text>
              <Text style={styles.emptySubtitle}>
                Your calendar is open for deep focus and personal time.
              </Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginBottom: Spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 12,
  },
  sectionTitle: {
    fontFamily: Fonts.medium,
    fontSize: 18,
    lineHeight: 24,
    color: Colors.onSurface,
    letterSpacing: -0.1,
  },
  subtitleRight: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
    letterSpacing: 0.3,
  },
  cardsList: {
    gap: 10,
  },
  meetingCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  dateBadge: {
    minWidth: 50,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateMonth: {
    fontFamily: Fonts.bold,
    fontSize: 10,
    lineHeight: 13,
    color: Colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  dateDay: {
    fontFamily: Fonts.bold,
    fontSize: 18,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  meetingContent: {
    flex: 1,
    gap: 4,
  },
  meetingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  meetingTime: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
    letterSpacing: 0.3,
  },
  joinPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  joinPillText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
  },
  meetingTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  locationText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  focusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  focusIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(228, 225, 239, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusContent: {
    flex: 1,
  },
  focusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  focusTitle: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: Colors.onSurface,
    flex: 1,
    paddingRight: 8,
  },
  focusTime: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  focusSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  emptyIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(228, 225, 239, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContent: {
    flex: 1,
  },
  emptyTitle: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: Colors.onSurface,
  },
  emptySubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
  },
  pressed: {
    transform: [{ scale: 0.99 }],
    opacity: 0.92,
  },
});
