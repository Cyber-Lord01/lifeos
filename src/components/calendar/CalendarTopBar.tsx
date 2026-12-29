import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';

export interface CalendarTopBarProps {
  headerTitle?: string;
  onPrev?: () => void;
  onNext?: () => void;
  onTodayPress?: () => void;
  onAddEventPress?: () => void;
  onProfilePress?: () => void;
}

/**
 * Compact Apple Studio floating header pill for Calendar & Schedule.
 * Unifies active date/month navigation, Today jump, and New Event (+) action
 * into one clean monochrome bar without stacking multiple headers.
 */
export const CalendarTopBar: React.FC<CalendarTopBarProps> = ({
  headerTitle = 'Calendar',
  onPrev,
  onNext,
  onTodayPress,
  onAddEventPress,
}) => {
  const { colors, fonts, radii, shadows } = useTheme();
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="calendar-top-bar"
      style={[
        styles.pillCard,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.pill,
        },
      ]}
    >
      {/* Left: Calendar Icon + Active Period Heading */}
      <View style={styles.leftGroup}>
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: colors.accentCyan },
          ]}
        >
          <CalendarIcon size={16} color={colors.onAccentCyan} strokeWidth={2.2} />
        </View>

        <View style={styles.titleCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {headerTitle}
          </Text>
        </View>
      </View>

      {/* Right: Prev / Next Chevrons, Today Pill, + Add Button */}
      <View style={styles.rightGroup}>
        {onPrev && onNext ? (
          <View style={styles.chevronPair}>
            <Pressable
              testID="calendar-prev-btn"
              onPress={onPrev}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: colors.surfaceSecondary },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Previous period"
              hitSlop={6}
            >
              <ChevronLeft size={16} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
            <Pressable
              testID="calendar-next-btn"
              onPress={onNext}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: colors.surfaceSecondary },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Next period"
              hitSlop={6}
            >
              <ChevronRight size={16} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
          </View>
        ) : null}

        {onTodayPress ? (
          <Pressable
            testID="calendar-today-btn"
            onPress={onTodayPress}
            style={({ pressed }) => [
              styles.todayBtn,
              {
                backgroundColor: colors.surfaceSecondary,
                borderRadius: radii.pill,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Jump to today"
            hitSlop={6}
          >
            <Text
              style={[
                styles.todayText,
                { fontFamily: fonts.semiBold, color: colors.textPrimary },
              ]}
            >
              Today
            </Text>
          </Pressable>
        ) : null}

        {onAddEventPress ? (
          <SpotlightAnchor id="calendar-add-event-btn">
            <Pressable
              testID="calendar-add-event-btn"
              onPress={onAddEventPress}
              style={({ pressed }) => [
                styles.addBtn,
                { backgroundColor: colors.accentCyan },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Add new event"
              hitSlop={6}
            >
              <Plus size={17} color={colors.onAccentCyan} strokeWidth={2.4} />
            </Pressable>
          </SpotlightAnchor>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  pillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderWidth: 1,
    marginBottom: 14,
    gap: 8,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.25,
  },
  rightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chevronPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  todayText: {
    fontSize: 12,
    lineHeight: 16,
  },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.94 }],
  },
});
