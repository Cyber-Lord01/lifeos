import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { CalendarCheck, ChevronDown } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import {
  deriveUpcomingDashboardEvents,
  getTodayIsoDate,
} from '../../utils/dateUtils';
import { AnimatedChevron, AnimatedDisclosure } from '../ui/MotionPrimitives';

export interface UpNextSectionProps {
  /** Renders without outer card chrome when embedded inside Home's Up next / Spending switcher card. */
  embedded?: boolean;
}

export const UpNextSection: React.FC<UpNextSectionProps> = ({ embedded = false }) => {
  const router = useRouter();
  const { events } = useLifeOS();
  const { colors, fonts, radii, shadows, typography } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { nextMeeting, focusBlock } = useMemo(() => {
    const todayStr = getTodayIsoDate();
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    return deriveUpcomingDashboardEvents(events, todayStr, currentMinutes);
  }, [events]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const content = (
    <View testID="dashboard-up-next-section">
      {/* Meeting Row with Inline Expandable Disclosure */}
      {nextMeeting ? (
        <View
          testID="up-next-meeting-card"
          style={[
            styles.eventBlock,
            focusBlock ? { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle } : null,
          ]}
        >
          <Pressable
            onPress={() => toggleExpand('meeting')}
            style={({ pressed }) => [styles.eventRow, webPointer, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Upcoming event: ${nextMeeting.title}`}
          >
            <View style={styles.timeCol}>
              <View style={[styles.liveDot, { backgroundColor: colors.accentBlue }]} />
              <Text
                style={[
                  styles.timeText,
                  typography.tabular,
                  { fontFamily: fonts.semiBold, color: colors.accentBlue },
                ]}
              >
                {nextMeeting.startTime}
              </Text>
            </View>

            <View style={styles.detailCol}>
              <Text
                numberOfLines={1}
                style={[styles.eventTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
              >
                {nextMeeting.title}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.eventMeta, { fontFamily: fonts.regular, color: colors.textMuted }]}
              >
                {nextMeeting.location || 'Calendar event'} · {nextMeeting.endTime}
              </Text>
            </View>

            <AnimatedChevron open={expandedId === 'meeting'}>
              <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
            </AnimatedChevron>
          </Pressable>

          <AnimatedDisclosure open={expandedId === 'meeting'}>
            <View style={[styles.disclosureBox, { backgroundColor: colors.surfaceSecondary }]}>
              <Text
                style={[styles.disclosureText, { fontFamily: fonts.regular, color: colors.textSecondary }]}
              >
                {nextMeeting.description ||
                  `${nextMeeting.startTime} – ${nextMeeting.endTime}${nextMeeting.location ? ` · ${nextMeeting.location}` : ''}`}
              </Text>
              <Pressable
                onPress={() => router.push('/(tabs)/calendar' as any)}
                style={({ pressed }) => [
                  styles.joinPill,
                  { backgroundColor: colors.accentCyan, borderRadius: radii.pill },
                  webPointer,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Open event in Calendar"
              >
                <Text
                  style={[styles.joinText, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}
                >
                  {nextMeeting.hasVideoCall ? 'Join' : 'Open'}
                </Text>
              </Pressable>
            </View>
          </AnimatedDisclosure>
        </View>
      ) : null}

      {/* Deep Work Focus Block Row with Inline Expandable Disclosure */}
      {focusBlock ? (
        <View testID="up-next-focus-card" style={styles.eventBlock}>
          <Pressable
            onPress={() => toggleExpand('focus')}
            style={({ pressed }) => [styles.eventRow, webPointer, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Upcoming focus block: ${focusBlock.title}`}
          >
            <View style={styles.timeCol}>
              <View style={[styles.liveDot, { backgroundColor: colors.borderActive }]} />
              <Text
                style={[
                  styles.timeText,
                  typography.tabular,
                  { fontFamily: fonts.semiBold, color: colors.textMuted },
                ]}
              >
                {focusBlock.startTime}
              </Text>
            </View>

            <View style={styles.detailCol}>
              <Text
                numberOfLines={1}
                style={[styles.eventTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
              >
                {focusBlock.title}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.eventMeta, { fontFamily: fonts.regular, color: colors.textMuted }]}
              >
                {focusBlock.description || 'Do Not Disturb activated'}
              </Text>
            </View>

            <AnimatedChevron open={expandedId === 'focus'}>
              <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
            </AnimatedChevron>
          </Pressable>

          <AnimatedDisclosure open={expandedId === 'focus'}>
            <View style={[styles.disclosureBox, { backgroundColor: colors.surfaceSecondary }]}>
              <Text
                style={[styles.disclosureText, { fontFamily: fonts.regular, color: colors.textSecondary }]}
              >
                Protected focus session · Notifications silenced automatically.
              </Text>
              <View
                style={[
                  styles.dndBadge,
                  { backgroundColor: colors.blueTint, borderRadius: radii.pill },
                ]}
              >
                <Text style={[styles.dndText, { fontFamily: fonts.semiBold, color: colors.accentBlue }]}>
                  DND On
                </Text>
              </View>
            </View>
          </AnimatedDisclosure>
        </View>
      ) : null}

      {/* Empty State */}
      {!nextMeeting && !focusBlock ? (
        <View testID="up-next-empty-card" style={styles.emptyRow}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceSecondary }]}>
            <CalendarCheck size={17} color={colors.textSecondary} strokeWidth={2} />
          </View>
          <View style={styles.detailCol}>
            <Text style={[styles.eventTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              Clear schedule ahead
            </Text>
            <Text style={[styles.eventMeta, { fontFamily: fonts.regular, color: colors.textMuted }]}>
              Your calendar is open for deep work and personal time.
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );

  if (embedded) {
    return content;
  }

  return (
    <View
      style={[
        styles.standaloneCard,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.standaloneHeader}>
        <Text style={[styles.standaloneTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
          Up next
        </Text>
        <Text style={[styles.standaloneSub, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          Next 6 hrs
        </Text>
      </View>
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  standaloneCard: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
    marginBottom: 16,
  },
  standaloneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  standaloneTitle: {
    fontSize: 15,
    lineHeight: 20,
  },
  standaloneSub: {
    fontSize: 12,
    lineHeight: 16,
  },
  eventBlock: {
    paddingVertical: 4,
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  timeCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: 78,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  timeText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  detailCol: {
    flex: 1,
    minWidth: 0,
  },
  eventTitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  eventMeta: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 2,
  },
  disclosureBox: {
    borderRadius: 16,
    padding: 13,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  disclosureText: {
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  joinPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  joinText: {
    fontSize: 12,
    lineHeight: 16,
  },
  dndBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dndText: {
    fontSize: 11,
    lineHeight: 14,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  emptyIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.84,
  },
});
