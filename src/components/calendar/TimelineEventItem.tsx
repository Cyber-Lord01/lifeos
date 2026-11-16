import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Image,
} from 'react-native';
import {
  Video,
  DoorOpen,
  Timer,
  MinusCircle,
  Activity,
  Flower2,
  Sun,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { CalendarEvent } from '../../types';

interface TimelineEventItemProps {
  event: CalendarEvent;
  onPress: (event: CalendarEvent) => void;
}

export const TimelineEventItem: React.FC<TimelineEventItemProps> = ({
  event,
  onPress,
}) => {
  const displayStart = event.displayStartTime || event.startTime.replace(/\s*(AM|PM)/i, '');
  const displayEnd = event.displayEndTime || event.endTime;
  const title = event.calendarTitle || event.title;

  // Determine left accent bar and badge colors based on Stitch category
  const getCategoryTheme = () => {
    switch (event.category) {
      case 'work':
        return {
          accentColor: Colors.primary,            // Electric Azure
          badgeBg: Colors.secondaryContainer,     // Light Azure
          badgeText: Colors.onSecondaryContainer, // Deep Azure Text
          badgeLabel: event.tagLabel || 'Work',
        };
      case 'product':
        return {
          accentColor: Colors.secondary,          // Bright Azure
          badgeBg: Colors.primaryFixed,           // Ice Blue
          badgeText: '#1E3A8A',
          badgeLabel: event.tagLabel || 'Product',
        };
      case 'finance':
      case 'deep-work':
        return {
          accentColor: '#74737F', // bg-tertiary-container
          badgeBg: '#E4E1EF',     // bg-tertiary-fixed
          badgeText: '#1B1B24',   // text-on-tertiary-fixed
          badgeLabel: event.tagLabel || 'Finance',
        };
      case 'health':
        return {
          accentColor: Colors.domainHealth,       // Semantic Health Green (#3D8A66)
          badgeBg: Colors.successContainer,       // Semantic Green Container (#D5E7DC)
          badgeText: '#26543E',
          badgeLabel: event.tagLabel || 'Health & Motion',
        };
      case 'ritual':
      case 'personal':
      default:
        return {
          accentColor: Colors.secondary,
          badgeBg: Colors.secondaryContainer,
          badgeText: Colors.onSecondaryContainer,
          badgeLabel: event.tagLabel || 'Personal',
        };
    }
  };

  const theme = getCategoryTheme();

  return (
    <View style={styles.timelineRow}>
      {/* Left Time Column */}
      <View style={styles.timeColumn}>
        <Text style={styles.startTimeText}>{displayStart}</Text>
        <Text style={styles.endTimeText}>{displayEnd}</Text>
      </View>

      {/* Right Event Card */}
      <Pressable
        onPress={() => onPress(event)}
        style={({ pressed }) => [
          styles.card,
          pressed && styles.cardPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${displayStart} to ${displayEnd}`}
      >
        {/* Left Accent Strip */}
        <View
          style={[
            styles.leftAccentBar,
            { backgroundColor: theme.accentColor },
          ]}
        />

        {/* Top Header Row: Category Pill + Right Metadata */}
        <View style={styles.topMetaRow}>
          <View style={[styles.categoryPill, { backgroundColor: theme.badgeBg }]}>
            <Text style={[styles.categoryPillText, { color: theme.badgeText }]}>
              {theme.badgeLabel}
            </Text>
          </View>

          {/* Right Header Variants matching Stitch */}
          {event.hasVideoCall && event.videoProvider ? (
            <View style={styles.zoomPill}>
              <Video size={13} color={Colors.primary} strokeWidth={2.2} />
              <Text style={styles.zoomPillText}>{event.videoProvider}</Text>
            </View>
          ) : event.category === 'finance' && event.headerRightLabel ? (
            <View style={styles.inlineMetaRight}>
              <Timer size={13} color="#464651" strokeWidth={2} />
              <Text style={styles.financeRightText}>{event.headerRightLabel}</Text>
            </View>
          ) : event.isTennisHabit && event.headerRightLabel ? (
            <View style={styles.inlineMetaRight}>
              <Activity size={13} color={Colors.secondary} strokeWidth={2.1} />
              <Text style={styles.tennisRightText}>{event.headerRightLabel}</Text>
            </View>
          ) : event.headerRightLabel ? (
            <Text style={styles.plainRightText}>{event.headerRightLabel}</Text>
          ) : null}
        </View>

        {/* Event Title */}
        <Text style={styles.eventTitle}>{title}</Text>

        {/* Bottom Metadata Row */}
        {event.attendeeAvatars && event.attendeeAvatars.length > 0 ? (
          <View style={styles.footerRowBetween}>
            <View style={styles.avatarStack}>
              {event.attendeeAvatars.map((uri, idx) => (
                <Image
                  key={`${event.id}-av-${idx}`}
                  source={{ uri }}
                  style={[
                    styles.avatarCircle,
                    idx > 0 && styles.avatarOverlap,
                  ]}
                />
              ))}
              {event.extraAttendeesCount ? (
                <View style={[styles.extraCountCircle, styles.avatarOverlap]}>
                  <Text style={styles.extraCountText}>
                    +{event.extraAttendeesCount}
                  </Text>
                </View>
              ) : null}
            </View>
            {event.footerRightLabel ? (
              <Text style={styles.footerRightMuted}>{event.footerRightLabel}</Text>
            ) : null}
          </View>
        ) : event.roomLabel ? (
          <View style={styles.roomRow}>
            <DoorOpen size={14} color={Colors.primary} strokeWidth={2} />
            <Text style={styles.roomText}>{event.roomLabel}</Text>
          </View>
        ) : (
          <View style={styles.footerRowBetween}>
            <Text style={styles.footerLeftText}>
              {event.footerLeftLabel || event.location || 'Scheduled Session'}
            </Text>

            {event.focusModeOn ? (
              <View style={styles.focusModeBadge}>
                <MinusCircle size={13} color={Colors.primary} strokeWidth={2.2} />
                <Text style={styles.focusModeText}>
                  {event.footerRightLabel || 'Focus Mode On'}
                </Text>
              </View>
            ) : event.footerRightLabel ? (
              <Text style={styles.habitRightText}>{event.footerRightLabel}</Text>
            ) : null}
          </View>
        )}
      </Pressable>
    </View>
  );
};

/**
 * Stitch Decompression / Free Time & Lunch Block (01:15 – 02:00 PM)
 */
export const FreeTimeLunchBlock: React.FC<{ onPress?: () => void }> = ({
  onPress,
}) => {
  return (
    <View style={styles.timelineRow}>
      <View style={[styles.timeColumn, styles.freeTimeCol]}>
        <Text style={styles.freeStartTimeText}>01:15</Text>
        <Text style={styles.endTimeText}>02:00 PM</Text>
      </View>

      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.freeTimeCard,
          pressed && styles.cardPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Free Time and Lunch Block, Suggested: Take a 20 min walk outside"
      >
        <View style={styles.freeTimeLeft}>
          <View style={styles.freeTimeIconCircle}>
            <Flower2 size={16} color={Colors.secondary} strokeWidth={2} />
          </View>
          <View style={styles.freeTimeTextCol}>
            <Text style={styles.freeTimeTitle}>Free Time & Lunch Block</Text>
            <Text style={styles.freeTimeSubtitle}>
              Suggested: Take a 20 min walk outside
            </Text>
          </View>
        </View>
        <Sun size={18} color={Colors.outline} strokeWidth={1.9} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  timeColumn: {
    width: 56,
    paddingTop: 4,
    alignItems: 'flex-end',
  },
  startTimeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  endTimeText: {
    fontFamily: FontFamily.regular,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.outline, // #727876
    marginTop: 1,
  },
  card: {
    flex: 1,
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderRadius: 16,
    padding: 16,
    paddingLeft: 18,
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.14)',
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  cardPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  leftAccentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 6,
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  categoryPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  categoryPillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
  },
  zoomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surfaceContainerLow, // #F1F3FE
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  zoomPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
  },
  inlineMetaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  financeRightText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: '#464651',
  },
  tennisRightText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  plainRightText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.outline,
  },
  eventTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 21,
    color: Colors.onSurface,
  },
  footerRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  avatarStack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: Colors.surfaceContainerHigh,
  },
  avatarOverlap: {
    marginLeft: -6,
  },
  extraCountCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: Colors.surfaceContainerHigh, // #E5E8F3
    alignItems: 'center',
    justifyContent: 'center',
  },
  extraCountText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 9,
    color: '#424846',
  },
  footerRightMuted: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  roomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  roomText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  footerLeftText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  focusModeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  focusModeText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
  },
  habitRightText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
  },
  freeTimeCol: {
    paddingTop: 12,
  },
  freeStartTimeText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  freeTimeCard: {
    flex: 1,
    backgroundColor: 'rgba(241, 243, 254, 0.72)', // surface-container-low/70
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.25)',
  },
  freeTimeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  freeTimeIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surfaceContainer, // #EBEDF9
    alignItems: 'center',
    justifyContent: 'center',
  },
  freeTimeTextCol: {
    flex: 1,
  },
  freeTimeTitle: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  freeTimeSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
    marginTop: 1,
  },
});
