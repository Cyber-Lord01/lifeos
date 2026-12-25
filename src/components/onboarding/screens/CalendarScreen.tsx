import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  BarChart2,
  BellRing,
  Calendar,
  Clock,
  MinusCircle,
  Sliders,
  Sparkles,
  Timer,
  Video,
} from 'lucide-react-native';
import { OnboardingRadius, OnboardingSpacing } from '../../../constants/onboardingTheme';
import { useTheme } from '../../../context/ThemeContext';
import { OnboardingSubNav } from '../OnboardingSubNav';

interface CalendarScreenProps {
  onBack: () => void;
}

export const CalendarScreen: React.FC<CalendarScreenProps> = ({ onBack }) => {
  const { colors, fonts, typography, radii, shadows, getModuleAccent } = useTheme();
  const calendarAccent = getModuleAccent('calendar');
  const copilotAccent = getModuleAccent('copilot');

  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(3); // Thu 24 default

  const days = [
    { label: 'M', date: 21, hasDot: false },
    { label: 'T', date: 22, hasDot: true },
    { label: 'W', date: 23, hasDot: true },
    { label: 'T', date: 24, hasDot: true },
    { label: 'F', date: 25, hasDot: true },
    { label: 'S', date: 26, hasDot: false },
    { label: 'S', date: 27, hasDot: false },
  ];

  return (
    <View style={styles.container}>
      {/* Top Sub-Nav */}
      <OnboardingSubNav
        onBack={onBack}
        badgeLabel="Time Sync"
        stepIndicator="03/05"
        moduleAccent="calendar"
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <Clock size={15} color={calendarAccent.primary} strokeWidth={2.4} />
          <Text
            style={[
              styles.badgeText,
              { fontFamily: fonts.semiBold, color: calendarAccent.primary },
            ]}
          >
            CHRONOS ARCHITECTURE
          </Text>
        </View>

        <Text style={[styles.headline, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
          Make Every Moment Count.
        </Text>

        <Text style={[styles.paragraph, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
          Plan your days, organise your schedule, and stay ahead of important events
          with predictive cadence.
        </Text>
      </View>

      {/* Interactive Mock Viewport Stage */}
      <View
        style={[
          shadows.elevated,
          styles.calendarStage,
          {
            borderRadius: radii.xl,
            backgroundColor: colors.surfacePrimary,
            borderColor: colors.borderSubtle,
          },
        ]}
      >
        {/* Floating Urgent Notification Banner */}
        <View
          style={[
            styles.urgentBanner,
            {
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.borderActive,
              borderRadius: radii.card,
            },
          ]}
        >
          <View style={styles.urgentLeftCol}>
            <View
              style={[
                styles.urgentIconCircle,
                {
                  backgroundColor: calendarAccent.tint,
                  borderColor: calendarAccent.border,
                },
              ]}
            >
              <BellRing size={18} color={calendarAccent.primary} strokeWidth={2.4} />
              <View style={[styles.urgentPingDot, { backgroundColor: calendarAccent.primary }]} />
            </View>
            <View style={styles.urgentTextCol}>
              <View style={styles.urgentMetaRow}>
                <Text
                  style={[
                    styles.urgentMetaHighlight,
                    typography.tabular,
                    { fontFamily: fonts.semiBold, color: calendarAccent.primary },
                  ]}
                >
                  In 15 Mins
                </Text>
                <View style={[styles.metaDot, { backgroundColor: colors.textMuted }]} />
                <Text
                  style={[
                    styles.urgentMetaLocation,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  Studio A
                </Text>
              </View>
              <Text
                style={[styles.urgentTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
                numberOfLines={1}
              >
                Design Sprint Sync
              </Text>
            </View>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.joinButton,
              {
                backgroundColor: calendarAccent.primary,
                borderRadius: radii.pill,
                shadowColor: calendarAccent.primary,
              },
              pressed && styles.buttonPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Join meeting"
          >
            <Text style={[styles.joinText, { fontFamily: fonts.semiBold, color: calendarAccent.onPrimary }]}>
              Join
            </Text>
            <Video size={14} color={calendarAccent.onPrimary} strokeWidth={2.4} />
          </Pressable>
        </View>

        {/* Week Calendar Horizon Bar */}
        <View
          style={[
            styles.horizonWrap,
            {
              backgroundColor: colors.backgroundSecondary,
              borderRadius: radii.card,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.horizonHeader}>
            <Text style={[styles.horizonMonth, { fontFamily: fonts.semiBold, color: colors.textSecondary }]}>
              October 2025
            </Text>
            <View style={styles.horizonWeekTag}>
              <Sliders size={12} color={calendarAccent.primary} strokeWidth={2.4} />
              <Text
                style={[
                  styles.horizonWeekText,
                  typography.tabular,
                  { fontFamily: fonts.semiBold, color: calendarAccent.primary },
                ]}
              >
                Week 43
              </Text>
            </View>
          </View>

          <View style={styles.daysGrid}>
            {days.map((d, idx) => {
              const isSelected = idx === selectedDayIndex;
              return (
                <Pressable
                  key={`day-${d.date}`}
                  onPress={() => setSelectedDayIndex(idx)}
                  style={[
                    styles.dayCell,
                    { borderRadius: radii.control },
                    isSelected
                      ? {
                          backgroundColor: calendarAccent.primary,
                          shadowColor: calendarAccent.primary,
                          shadowOffset: { width: 0, height: 3 },
                          shadowOpacity: 0.35,
                          shadowRadius: 8,
                          elevation: 3,
                        }
                      : undefined,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`${d.label} ${d.date}`}
                >
                  <Text
                    style={[
                      styles.dayLabelText,
                      {
                        fontFamily: isSelected ? fonts.bold : fonts.medium,
                        color: isSelected ? calendarAccent.onPrimary : colors.textMuted,
                      },
                    ]}
                  >
                    {d.label}
                  </Text>
                  <Text
                    style={[
                      styles.dayDateText,
                      typography.tabular,
                      {
                        fontFamily: isSelected ? fonts.bold : fonts.semiBold,
                        color: isSelected ? calendarAccent.onPrimary : colors.textPrimary,
                      },
                    ]}
                  >
                    {d.date}
                  </Text>
                  {isSelected ? (
                    <View style={[styles.dayDot, { backgroundColor: calendarAccent.onPrimary }]} />
                  ) : d.hasDot ? (
                    <View style={[styles.dayDot, { backgroundColor: calendarAccent.primary, opacity: 0.7 }]} />
                  ) : (
                    <View style={styles.dayDotPlaceholder} />
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Timeline of Events Section with Vertical Backbone */}
        <View style={styles.timelineSection}>
          <View style={[styles.timelineBackbone, { backgroundColor: colors.borderSubtle }]} />

          <View style={styles.timelineEventsList}>
            {/* Timeline Item 1: 09:30 AM Sync */}
            <View style={styles.timelineItem}>
              <View
                style={[
                  styles.timelineNode,
                  { backgroundColor: colors.surfacePrimary, borderColor: colors.borderSubtle },
                ]}
              >
                <View style={[styles.nodeDot, { backgroundColor: calendarAccent.primary }]} />
              </View>
              <View
                style={[
                  styles.eventCard,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderRadius: radii.control,
                    borderColor: colors.borderSubtle,
                  },
                ]}
              >
                <View style={styles.eventHeaderRow}>
                  <Text
                    style={[
                      styles.eventTimeText,
                      typography.tabular,
                      { fontFamily: fonts.medium, color: colors.textSecondary },
                    ]}
                  >
                    09:30 AM – 10:30 AM
                  </Text>
                  <View
                    style={[
                      styles.liveTag,
                      { backgroundColor: calendarAccent.tint, borderRadius: radii.pill },
                    ]}
                  >
                    <Text style={[styles.liveTagText, { fontFamily: fonts.semiBold, color: calendarAccent.primary }]}>
                      Video Call
                    </Text>
                  </View>
                </View>
                <Text style={[styles.eventTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                  Design Sprint Sync
                </Text>
                <Text style={[styles.eventSubtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                  Video Conference • Studio A
                </Text>
              </View>
            </View>

            {/* Timeline Item 2: 01:30 PM Deep Work Block */}
            <View style={styles.timelineItem}>
              <View
                style={[
                  styles.timelineNode,
                  { backgroundColor: colors.surfacePrimary, borderColor: colors.borderSubtle },
                ]}
              >
                <View style={[styles.nodeDot, { backgroundColor: copilotAccent.primary }]} />
              </View>
              <View
                style={[
                  styles.eventCard,
                  {
                    backgroundColor: colors.surfaceIntelligence,
                    borderRadius: radii.control,
                    borderColor: colors.surfaceIntelligenceBorder,
                  },
                ]}
              >
                <View style={styles.eventHeaderRow}>
                  <Text
                    style={[
                      styles.eventTimeText,
                      typography.tabular,
                      { fontFamily: fonts.medium, color: colors.textSecondary },
                    ]}
                  >
                    01:30 PM – 03:00 PM
                  </Text>
                  <View
                    style={[
                      styles.autoMuteTag,
                      {
                        backgroundColor: colors.cyanTint,
                        borderColor: colors.borderActive,
                        borderRadius: radii.pill,
                      },
                    ]}
                  >
                    <MinusCircle size={11} color={colors.accentCyan} strokeWidth={2.4} />
                    <Text style={[styles.autoMuteText, { fontFamily: fonts.semiBold, color: colors.accentCyan }]}>
                      Auto-Mute
                    </Text>
                  </View>
                </View>

                <Text style={[styles.eventTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                  Deep Work Block
                </Text>
                <Text style={[styles.eventSubtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                  System Architecture & Specs
                </Text>

                {/* Progress bar inside deep work */}
                <View style={[styles.deepWorkProgressTrack, { backgroundColor: colors.surfaceTertiary }]}>
                  <View
                    style={[
                      styles.deepWorkProgressFill,
                      { width: '72%', backgroundColor: calendarAccent.primary },
                    ]}
                  />
                </View>
                <View style={styles.deepWorkMetaRow}>
                  <Text style={[styles.deepWorkShieldText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                    Shielding 4 notifications
                  </Text>
                  <Text
                    style={[
                      styles.deepWorkPercentText,
                      typography.tabular,
                      { fontFamily: fonts.semiBold, color: calendarAccent.primary },
                    ]}
                  >
                    72% Completed
                  </Text>
                </View>
              </View>
            </View>

            {/* Timeline Item 3: 04:00 PM Strategy Review */}
            <View style={styles.timelineItem}>
              <View
                style={[
                  styles.timelineNode,
                  { backgroundColor: colors.surfacePrimary, borderColor: colors.borderSubtle },
                ]}
              >
                <View style={[styles.nodeDot, { backgroundColor: colors.textMuted }]} />
              </View>
              <View
                style={[
                  styles.eventCard,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderRadius: radii.control,
                    borderColor: colors.borderSubtle,
                  },
                ]}
              >
                <View style={styles.eventHeaderRow}>
                  <Text
                    style={[
                      styles.eventTimeText,
                      typography.tabular,
                      { fontFamily: fonts.medium, color: colors.textSecondary },
                    ]}
                  >
                    04:00 PM • 1 hr
                  </Text>
                  <Calendar size={14} color={colors.textMuted} />
                </View>
                <Text style={[styles.eventTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                  Quarterly Strategy Review
                </Text>
                <Text style={[styles.eventSubtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                  Executive Boardroom 02
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Quick Stats Pill Ribbon */}
        <View style={styles.statsRibbon}>
          <View
            style={[
              styles.statCard,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.control,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.statIconBox,
                {
                  borderRadius: radii.sm,
                  backgroundColor: calendarAccent.tint,
                  borderColor: calendarAccent.border,
                },
              ]}
            >
              <Timer size={16} color={calendarAccent.primary} strokeWidth={2.4} />
            </View>
            <View>
              <Text style={[styles.statLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                Free Buffer
              </Text>
              <Text
                style={[
                  styles.statValue,
                  typography.tabular,
                  { fontFamily: fonts.semiBold, color: colors.textPrimary },
                ]}
              >
                1h 45m
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.statCard,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.control,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.statIconBox,
                {
                  borderRadius: radii.sm,
                  backgroundColor: calendarAccent.tint,
                  borderColor: calendarAccent.border,
                },
              ]}
            >
              <BarChart2 size={16} color={calendarAccent.primary} strokeWidth={2.4} />
            </View>
            <View>
              <Text style={[styles.statLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                Flow Score
              </Text>
              <Text
                style={[
                  styles.statValueAccent,
                  typography.tabular,
                  { fontFamily: fonts.bold, color: calendarAccent.primary },
                ]}
              >
                94%
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Interactive Micro-Hint */}
      <View style={styles.hintWrap}>
        <View style={styles.hintRow}>
          <Sparkles size={13} color={copilotAccent.primary} strokeWidth={2.4} />
          <Text style={[styles.hintText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
            Dynamic Smart Rescheduling active
          </Text>
        </View>
        <Text style={[styles.hintLink, { fontFamily: fonts.semiBold, color: calendarAccent.primary }]}>
          Preview AI slotting
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingHorizontal: OnboardingSpacing.gutter,
    alignItems: 'center',
  },
  narrativeHeader: {
    width: '100%',
    marginTop: OnboardingSpacing.sm,
    marginBottom: OnboardingSpacing.md,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: OnboardingSpacing.sm,
  },
  badgeText: {
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  headline: {
    fontSize: 26,
    lineHeight: 33,
    letterSpacing: -0.4,
    marginBottom: OnboardingSpacing.xs,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 21,
  },
  calendarStage: {
    width: '100%',
    borderWidth: 1,
    padding: OnboardingSpacing.md,
    gap: OnboardingSpacing.md,
  },
  urgentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 4,
  },
  urgentLeftCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  urgentIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  urgentPingDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  urgentTextCol: {
    flex: 1,
  },
  urgentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  urgentMetaHighlight: {
    fontSize: 11,
    textTransform: 'uppercase',
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  urgentMetaLocation: {
    fontSize: 11,
  },
  urgentTitle: {
    fontSize: 13,
    marginTop: 1,
  },
  joinButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 2,
  },
  joinText: {
    fontSize: 12,
  },
  horizonWrap: {
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 4,
    gap: 8,
  },
  horizonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  horizonMonth: {
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  horizonWeekTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  horizonWeekText: {
    fontSize: 11,
  },
  daysGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  dayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    backgroundColor: 'transparent',
  },
  dayLabelText: {
    fontSize: 10,
  },
  dayDateText: {
    fontSize: 13,
    marginTop: 2,
  },
  dayDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 3,
  },
  dayDotPlaceholder: {
    width: 4,
    height: 4,
    marginTop: 3,
  },
  timelineSection: {
    position: 'relative',
    paddingLeft: 4,
  },
  timelineBackbone: {
    position: 'absolute',
    left: 10,
    top: 10,
    bottom: 10,
    width: 2,
    borderRadius: 1,
  },
  timelineEventsList: {
    gap: 10,
    paddingLeft: 22,
  },
  timelineItem: {
    position: 'relative',
  },
  timelineNode: {
    position: 'absolute',
    left: -20,
    top: 12,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  nodeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  eventCard: {
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 4,
    gap: 3,
  },
  eventHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eventTimeText: {
    fontSize: 11,
  },
  liveTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  liveTagText: {
    fontSize: 9,
  },
  autoMuteTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderWidth: 1,
  },
  autoMuteText: {
    fontSize: 9,
  },
  eventTitle: {
    fontSize: 13,
  },
  eventSubtitle: {
    fontSize: 11,
  },
  deepWorkProgressTrack: {
    width: '100%',
    height: 5,
    borderRadius: 2.5,
    marginTop: 4,
    overflow: 'hidden',
  },
  deepWorkProgressFill: {
    height: '100%',
    borderRadius: 2.5,
  },
  deepWorkMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  deepWorkShieldText: {
    fontSize: 10,
  },
  deepWorkPercentText: {
    fontSize: 10,
  },
  statsRibbon: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: OnboardingSpacing.sm + 2,
    borderWidth: 1,
  },
  statIconBox: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  statLabel: {
    fontSize: 10,
  },
  statValue: {
    fontSize: 13,
  },
  statValueAccent: {
    fontSize: 13,
  },
  hintWrap: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginTop: OnboardingSpacing.md,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hintText: {
    fontSize: 11,
  },
  hintLink: {
    fontSize: 11,
  },
  buttonPressed: {
    opacity: 0.75,
  },
});
