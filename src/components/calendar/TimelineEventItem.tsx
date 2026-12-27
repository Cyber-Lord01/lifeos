import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import {
  ChevronDown,
  MapPin,
  Pencil,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { CalendarEvent } from '../../types';
import { AnimatedChevron, AnimatedDisclosure } from '../ui/MotionPrimitives';

export interface TimelineEventItemProps {
  event: CalendarEvent;
  onPress: (event: CalendarEvent) => void;
  onDelete?: (id: string) => void;
  isLast?: boolean;
}

/**
 * Apple Studio minimal hairline event row inside the sculpted Day Schedule card.
 * Tap the row to smoothly expand inline event details + quiet Edit / Delete pills.
 */
export const TimelineEventItem: React.FC<TimelineEventItemProps> = ({
  event,
  onPress,
  onDelete,
  isLast = false,
}) => {
  const { colors, fonts, radii, typography, isDark } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const displayStart = event.displayStartTime || event.startTime.replace(/\s*(AM|PM)/i, '');
  const displayEnd = event.displayEndTime || event.endTime;
  const title = event.calendarTitle || event.title;
  const locationText = event.roomLabel || event.footerLeftLabel || event.location || '';

  const accentColor = (() => {
    switch (event.category) {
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
  })();

  const categoryLabel =
    event.tagLabel ||
    event.category.charAt(0).toUpperCase() + event.category.slice(1);

  const metaParts: string[] = [categoryLabel];
  if (event.hasVideoCall && event.videoProvider) {
    metaParts.push(event.videoProvider);
  } else if (locationText) {
    metaParts.push(locationText);
  }
  if (event.focusModeOn) {
    metaParts.push('Focus DND');
  }

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const handleToggleExpand = () => {
    setExpanded((prev) => {
      if (prev) setConfirmDelete(false);
      return !prev;
    });
  };

  const handleDeletePress = () => {
    if (!onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    onDelete(event.id);
  };

  return (
    <View
      testID={`calendar-event-row-${event.id}`}
      style={[
        styles.rowWrapper,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
      ]}
    >
      <Pressable
        onPress={handleToggleExpand}
        onLongPress={() => onPress(event)}
        style={({ pressed }) => [
          styles.mainRow,
          webPointer,
          pressed && { opacity: 0.74 },
        ]}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${title}, ${displayStart} to ${displayEnd}. Tap to ${expanded ? 'collapse' : 'expand'} details.`}
      >
        {/* Left Time Column */}
        <View style={styles.timeCol}>
          <Text
            style={[
              styles.startTime,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {displayStart}
          </Text>
          <Text
            style={[
              styles.endTime,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {displayEnd}
          </Text>
        </View>

        {/* Subtle Vertical Domain Accent Bar */}
        <View style={[styles.accentBar, { backgroundColor: accentColor }]} />

        {/* Event Title & Quiet Meta Line */}
        <View style={styles.contentCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { fontFamily: fonts.medium, color: colors.textPrimary },
            ]}
          >
            {title}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.metaLine,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {metaParts.join(' · ')}
          </Text>
        </View>

        <AnimatedChevron open={expanded} style={styles.chevronWrap}>
          <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
        </AnimatedChevron>
      </Pressable>

      {/* Smooth Inline Disclosure: Context Details + Edit / Delete Pills */}
      <AnimatedDisclosure open={expanded}>
        <View style={styles.disclosureBody}>
          <View
            style={[
              styles.detailBox,
              { backgroundColor: colors.surfaceSecondary },
            ]}
          >
            <Text
              style={[
                styles.detailLine,
                typography.tabular,
                { fontFamily: fonts.medium, color: colors.textPrimary },
              ]}
            >
              {event.startTime} – {event.endTime}
              {event.durationMinutes ? ` · ${event.durationMinutes} min` : ''}
            </Text>

            {locationText ? (
              <View style={styles.detailMetaRow}>
                {event.hasVideoCall ? (
                  <Video size={13} color={colors.accentBlue} strokeWidth={2} />
                ) : (
                  <MapPin size={13} color={colors.textSecondary} strokeWidth={2} />
                )}
                <Text
                  style={[
                    styles.detailSub,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  {locationText}
                </Text>
              </View>
            ) : null}

            {event.focusModeOn ? (
              <View style={styles.detailMetaRow}>
                <Sparkles size={13} color={colors.accentBlue} strokeWidth={2} />
                <Text
                  style={[
                    styles.detailSub,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  Focus Mode Do Not Disturb enabled
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.actionRow}>
            <Pressable
              testID={`calendar-event-edit-${event.id}`}
              onPress={() => onPress(event)}
              style={({ pressed }) => [
                styles.actionPill,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radii.pill,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${title}`}
            >
              <Pencil size={12.5} color={colors.textPrimary} strokeWidth={2} />
              <Text
                style={[
                  styles.actionText,
                  { fontFamily: fonts.medium, color: colors.textPrimary },
                ]}
              >
                Edit
              </Text>
            </Pressable>

            {onDelete ? (
              <Pressable
                testID={`calendar-event-delete-${event.id}`}
                onPress={handleDeletePress}
                style={({ pressed }) => [
                  styles.actionPill,
                  {
                    backgroundColor: confirmDelete
                      ? colors.danger
                      : isDark
                        ? 'rgba(248, 113, 113, 0.14)'
                        : 'rgba(220, 38, 38, 0.08)',
                    borderRadius: radii.pill,
                  },
                  webPointer,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  confirmDelete ? `Confirm delete ${title}` : `Delete ${title}`
                }
              >
                <Trash2
                  size={12.5}
                  color={confirmDelete ? '#FFFFFF' : colors.danger}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    styles.actionText,
                    {
                      fontFamily: fonts.medium,
                      color: confirmDelete ? '#FFFFFF' : colors.danger,
                    },
                  ]}
                >
                  {confirmDelete ? 'Confirm delete' : 'Delete'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </AnimatedDisclosure>
    </View>
  );
};

/**
 * Removed hardcoded Lunch filler block in Apple Studio Calendar redesign.
 */
export const FreeTimeLunchBlock: React.FC<{ onPress?: () => void }> = () => null;

const styles = StyleSheet.create({
  rowWrapper: {
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  timeCol: {
    width: 54,
    alignItems: 'flex-end',
  },
  startTime: {
    fontSize: 13,
    lineHeight: 17,
  },
  endTime: {
    fontSize: 10.5,
    lineHeight: 14,
    marginTop: 1,
  },
  accentBar: {
    width: 3,
    height: 30,
    borderRadius: 2,
  },
  contentCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 14.5,
    lineHeight: 20,
    letterSpacing: -0.15,
  },
  metaLine: {
    fontSize: 12,
    lineHeight: 16,
  },
  chevronWrap: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disclosureBody: {
    paddingLeft: 69,
    paddingTop: 10,
    gap: 10,
  },
  detailBox: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  detailLine: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailSub: {
    fontSize: 12,
    lineHeight: 16,
    flex: 1,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  actionText: {
    fontSize: 12,
    lineHeight: 15,
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.96 }],
  },
});
