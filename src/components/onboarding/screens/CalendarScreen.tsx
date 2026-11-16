import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
} from 'react-native';
import {
  Clock,
  BellRing,
  Video,
  Sliders,
  MinusCircle,
  Calendar,
  Timer,
  BarChart2,
  Sparkles,
} from 'lucide-react-native';
import { Fonts } from '../../../constants/theme';
import {
  OnboardingSpacing,
  OnboardingColors,
  OnboardingRadius,
} from '../../../constants/onboardingTheme';
import { OnboardingSubNav } from '../OnboardingSubNav';

interface CalendarScreenProps {
  onBack: () => void;
}

export const CalendarScreen: React.FC<CalendarScreenProps> = ({ onBack }) => {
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
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <Clock size={15} color="#2563EB" strokeWidth={2.4} />
          <Text style={styles.badgeText}>CHRONOS ARCHITECTURE</Text>
        </View>

        <Text style={styles.headline}>Make Every Moment Count.</Text>

        <Text style={styles.paragraph}>
          Plan your days, organise your schedule, and stay ahead of important events
          with predictive cadence.
        </Text>
      </View>

      {/* Interactive Mock Viewport Stage */}
      <View style={styles.calendarStage}>
        {/* Floating Urgent Notification Banner */}
        <View style={styles.urgentBanner}>
          <View style={styles.urgentLeftCol}>
            <View style={styles.urgentIconCircle}>
              <BellRing size={18} color="#2563EB" strokeWidth={2.4} />
              <View style={styles.urgentPingDot} />
            </View>
            <View style={styles.urgentTextCol}>
              <View style={styles.urgentMetaRow}>
                <Text style={styles.urgentMetaHighlight}>In 15 Mins</Text>
                <View style={styles.metaDot} />
                <Text style={styles.urgentMetaLocation}>Studio A</Text>
              </View>
              <Text style={styles.urgentTitle} numberOfLines={1}>
                Design Sprint Sync
              </Text>
            </View>
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.joinButton,
              pressed && styles.buttonPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Join meeting"
          >
            <Text style={styles.joinText}>Join</Text>
            <Video size={14} color="#FFFFFF" strokeWidth={2.4} />
          </Pressable>
        </View>

        {/* Week Calendar Horizon Bar */}
        <View style={styles.horizonWrap}>
          <View style={styles.horizonHeader}>
            <Text style={styles.horizonMonth}>October 2025</Text>
            <View style={styles.horizonWeekTag}>
              <Sliders size={12} color="#2563EB" strokeWidth={2.4} />
              <Text style={styles.horizonWeekText}>Week 43</Text>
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
                    isSelected && styles.dayCellSelected,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`${d.label} ${d.date}`}
                >
                  <Text
                    style={[
                      styles.dayLabelText,
                      isSelected && styles.dayLabelTextSelected,
                    ]}
                  >
                    {d.label}
                  </Text>
                  <Text
                    style={[
                      styles.dayDateText,
                      isSelected && styles.dayDateTextSelected,
                    ]}
                  >
                    {d.date}
                  </Text>
                  {isSelected ? (
                    <View style={styles.dayDotWhite} />
                  ) : d.hasDot ? (
                    <View style={styles.dayDotBlue} />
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
          {/* Vertical Timeline Backbone */}
          <View style={styles.timelineBackbone} />

          <View style={styles.timelineEventsList}>
            {/* Timeline Item 1: 09:30 AM Sync */}
            <View style={styles.timelineItem}>
              <View style={styles.timelineNode}>
                <View style={styles.nodeDotActive} />
              </View>
              <View style={styles.eventCard}>
                <View style={styles.eventHeaderRow}>
                  <Text style={styles.eventTimeText}>09:30 AM – 10:30 AM</Text>
                  <View style={styles.liveTag}>
                    <Text style={styles.liveTagText}>Video Call</Text>
                  </View>
                </View>
                <Text style={styles.eventTitle}>Design Sprint Sync</Text>
                <Text style={styles.eventSubtitle}>Video Conference • Studio A</Text>
              </View>
            </View>

            {/* Timeline Item 2: 01:30 PM Deep Work Block */}
            <View style={styles.timelineItem}>
              <View style={styles.timelineNode}>
                <View style={styles.nodeDotSky} />
              </View>
              <View style={[styles.eventCard, styles.eventCardDeepWork]}>
                <View style={styles.eventHeaderRow}>
                  <Text style={styles.eventTimeText}>01:30 PM – 03:00 PM</Text>
                  <View style={styles.autoMuteTag}>
                    <MinusCircle size={11} color="#0284C7" strokeWidth={2.4} />
                    <Text style={styles.autoMuteText}>Auto-Mute</Text>
                  </View>
                </View>

                <Text style={styles.eventTitle}>Deep Work Block</Text>
                <Text style={styles.eventSubtitle}>System Architecture & Specs</Text>

                {/* Progress bar inside deep work */}
                <View style={styles.deepWorkProgressTrack}>
                  <View style={[styles.deepWorkProgressFill, { width: '72%' }]} />
                </View>
                <View style={styles.deepWorkMetaRow}>
                  <Text style={styles.deepWorkShieldText}>Shielding 4 notifications</Text>
                  <Text style={styles.deepWorkPercentText}>72% Completed</Text>
                </View>
              </View>
            </View>

            {/* Timeline Item 3: 04:00 PM Strategy Review */}
            <View style={styles.timelineItem}>
              <View style={styles.timelineNode}>
                <View style={styles.nodeDotMuted} />
              </View>
              <View style={styles.eventCard}>
                <View style={styles.eventHeaderRow}>
                  <Text style={styles.eventTimeText}>04:00 PM • 1 hr</Text>
                  <Calendar size={14} color="#64748B" />
                </View>
                <Text style={styles.eventTitle}>Quarterly Strategy Review</Text>
                <Text style={styles.eventSubtitle}>Executive Boardroom 02</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Quick Stats Pill Ribbon */}
        <View style={styles.statsRibbon}>
          <View style={styles.statCard}>
            <View style={styles.statIconBox}>
              <Timer size={16} color="#0284C7" strokeWidth={2.4} />
            </View>
            <View>
              <Text style={styles.statLabel}>Free Buffer</Text>
              <Text style={styles.statValue}>1h 45m</Text>
            </View>
          </View>

          <View style={styles.statCard}>
            <View style={styles.statIconBox}>
              <BarChart2 size={16} color="#2563EB" strokeWidth={2.4} />
            </View>
            <View>
              <Text style={styles.statLabel}>Flow Score</Text>
              <Text style={styles.statValueAccent}>94%</Text>
            </View>
          </View>
        </View>
      </View>

      {/* Interactive Micro-Hint */}
      <View style={styles.hintWrap}>
        <View style={styles.hintRow}>
          <Sparkles size={13} color="#0284C7" strokeWidth={2.4} />
          <Text style={styles.hintText}>Dynamic Smart Rescheduling active</Text>
        </View>
        <Text style={styles.hintLink}>Preview AI slotting</Text>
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
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: OnboardingColors.primaryBlueDark,
  },
  headline: {
    fontFamily: Fonts.bold,
    fontSize: 26,
    lineHeight: 33,
    color: OnboardingColors.primaryText,
    letterSpacing: -0.4,
    marginBottom: OnboardingSpacing.xs,
  },
  paragraph: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: OnboardingColors.secondaryText,
  },
  calendarStage: {
    width: '100%',
    borderRadius: OnboardingRadius.xl,
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    padding: OnboardingSpacing.md,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 18,
    elevation: 3,
    gap: OnboardingSpacing.md,
  },
  urgentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    borderRadius: OnboardingRadius.lg,
    padding: OnboardingSpacing.sm + 4,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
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
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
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
    backgroundColor: OnboardingColors.primaryBlue,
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
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: OnboardingColors.primaryBlueDark,
    textTransform: 'uppercase',
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#CBD5E1',
  },
  urgentMetaLocation: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
  urgentTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: OnboardingColors.primaryText,
    marginTop: 1,
  },
  joinButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: OnboardingColors.primaryBlue,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: OnboardingRadius.full,
    shadowColor: OnboardingColors.primaryBlue,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 2,
  },
  joinText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  horizonWrap: {
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.lg,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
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
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: OnboardingColors.secondaryText,
  },
  horizonWeekTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  horizonWeekText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: OnboardingColors.primaryBlueDark,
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
    borderRadius: OnboardingRadius.md,
    backgroundColor: 'transparent',
  },
  dayCellSelected: {
    backgroundColor: OnboardingColors.primaryBlue,
    shadowColor: OnboardingColors.primaryBlue,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 3,
  },
  dayLabelText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.mutedText,
  },
  dayLabelTextSelected: {
    color: '#FFFFFF',
    fontFamily: Fonts.bold,
  },
  dayDateText: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: '#334155',
    marginTop: 2,
  },
  dayDateTextSelected: {
    color: '#FFFFFF',
    fontFamily: Fonts.bold,
  },
  dayDotWhite: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    marginTop: 3,
  },
  dayDotBlue: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(59, 130, 246, 0.6)',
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
    backgroundColor: '#CBD5E1',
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
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1.5,
    borderColor: OnboardingColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  nodeDotActive: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: OnboardingColors.primaryBlue,
  },
  nodeDotSky: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0284C7',
  },
  nodeDotMuted: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#CBD5E1',
  },
  eventCard: {
    backgroundColor: OnboardingColors.cardBackground,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    padding: OnboardingSpacing.sm + 4,
    gap: 3,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  eventCardDeepWork: {
    backgroundColor: '#FAFCFF',
    borderColor: '#DBEAFE',
  },
  eventHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eventTimeText: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
  liveTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: OnboardingRadius.full,
    backgroundColor: OnboardingColors.secondarySurface,
  },
  liveTagText: {
    fontFamily: Fonts.semiBold,
    fontSize: 9,
    color: OnboardingColors.primaryBlueDark,
  },
  autoMuteTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: OnboardingRadius.full,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  autoMuteText: {
    fontFamily: Fonts.semiBold,
    fontSize: 9,
    color: '#0284C7',
  },
  eventTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: OnboardingColors.primaryText,
  },
  eventSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
  deepWorkProgressTrack: {
    width: '100%',
    height: 5,
    borderRadius: 2.5,
    backgroundColor: OnboardingColors.border,
    marginTop: 4,
    overflow: 'hidden',
  },
  deepWorkProgressFill: {
    height: '100%',
    borderRadius: 2.5,
    backgroundColor: OnboardingColors.primaryBlue,
  },
  deepWorkMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  deepWorkShieldText: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
  },
  deepWorkPercentText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    color: '#0284C7',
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
    backgroundColor: OnboardingColors.secondarySurface,
    borderRadius: OnboardingRadius.md,
    padding: OnboardingSpacing.sm + 2,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  statIconBox: {
    width: 34,
    height: 34,
    borderRadius: OnboardingRadius.sm,
    backgroundColor: OnboardingColors.cardBackground,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  statLabel: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
  },
  statValue: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: OnboardingColors.primaryText,
  },
  statValueAccent: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    color: OnboardingColors.primaryBlueDark,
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
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
  hintLink: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: OnboardingColors.primaryBlueDark,
  },
  buttonPressed: {
    opacity: 0.7,
  },
});
