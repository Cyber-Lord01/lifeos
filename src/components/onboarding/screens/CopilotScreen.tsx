import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  CheckCircle2,
  Hourglass,
  Lock,
  Sliders,
  Sparkles,
  Wallet,
} from 'lucide-react-native';
import { OnboardingSpacing } from '../../../constants/onboardingTheme';
import { useTheme } from '../../../context/ThemeContext';
import { OnboardingSubNav } from '../OnboardingSubNav';

interface CopilotScreenProps {
  onBack: () => void;
}

export const CopilotScreen: React.FC<CopilotScreenProps> = ({ onBack }) => {
  const {
    colors,
    fonts,
    typography,
    radii,
    shadows,
    getModuleAccent,
    prefersReducedMotion,
  } = useTheme();
  const copilotAccent = getModuleAccent('copilot');
  const financeAccent = getModuleAccent('finance');
  const calendarAccent = getModuleAccent('calendar');
  const tasksAccent = getModuleAccent('tasks');

  // Waveform bar pulse animations
  const barAnim1 = useRef(new Animated.Value(12)).current;
  const barAnim2 = useRef(new Animated.Value(20)).current;
  const barAnim3 = useRef(new Animated.Value(10)).current;
  const barAnim4 = useRef(new Animated.Value(16)).current;

  // Icon breathing pulse
  const iconPulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (prefersReducedMotion) {
      barAnim1.setValue(12);
      barAnim2.setValue(20);
      barAnim3.setValue(10);
      barAnim4.setValue(16);
      iconPulse.setValue(1);
      return;
    }

    const createWaveLoop = (
      val: Animated.Value,
      minH: number,
      maxH: number,
      duration: number,
      delay: number
    ) => {
      return Animated.loop(
        Animated.sequence([
          Animated.timing(val, {
            toValue: maxH,
            duration,
            delay,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
          Animated.timing(val, {
            toValue: minH,
            duration,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
        ])
      );
    };

    const w1 = createWaveLoop(barAnim1, 8, 16, 600, 0);
    const w2 = createWaveLoop(barAnim2, 10, 22, 500, 150);
    const w3 = createWaveLoop(barAnim3, 6, 14, 700, 300);
    const w4 = createWaveLoop(barAnim4, 10, 18, 550, 75);

    const iconLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(iconPulse, {
          toValue: 1.08,
          duration: 1500,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(iconPulse, {
          toValue: 1,
          duration: 1500,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    w1.start();
    w2.start();
    w3.start();
    w4.start();
    iconLoop.start();

    return () => {
      w1.stop();
      w2.stop();
      w3.stop();
      w4.stop();
      iconLoop.stop();
    };
  }, [barAnim1, barAnim2, barAnim3, barAnim4, iconPulse, prefersReducedMotion]);

  return (
    <View style={styles.container}>
      {/* Top Sub-Nav */}
      <OnboardingSubNav
        onBack={onBack}
        badgeLabel="Core Neural Engine"
        stepIndicator="05/05"
        moduleAccent="copilot"
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.stepPill,
              {
                borderRadius: radii.pill,
                backgroundColor: copilotAccent.tint,
                borderColor: copilotAccent.border,
              },
            ]}
          >
            <Text
              style={[
                styles.stepPillText,
                typography.tabular,
                { fontFamily: fonts.semiBold, color: copilotAccent.primary },
              ]}
            >
              Step 05 / 05
            </Text>
          </View>
          <Text style={[styles.badgeText, { fontFamily: fonts.semiBold, color: colors.textSecondary }]}>
            AUTONOMOUS SYNERGY
          </Text>
        </View>

        <Text style={[styles.headline, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
          An Intelligent Companion for Everyday Life.
        </Text>

        <Text style={[styles.paragraph, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
          LifeOS Copilot connects your tasks, calendar, and finances into one unified
          daily rhythm.
        </Text>
      </View>

      {/* Central Ambient Copilot Card */}
      <View
        style={[
          shadows.intelligenceGlow,
          styles.copilotCard,
          {
            borderRadius: radii.xl,
            backgroundColor: colors.surfaceIntelligence,
            borderColor: colors.surfaceIntelligenceBorder,
          },
        ]}
      >
        {/* AI Identity Header */}
        <View style={styles.identityRow}>
          <View style={styles.identityLeft}>
            <Animated.View
              style={[
                styles.copilotIconBox,
                {
                  borderRadius: radii.control,
                  backgroundColor: copilotAccent.tint,
                  borderColor: copilotAccent.border,
                  transform: [{ scale: iconPulse }],
                },
              ]}
            >
              <Sparkles size={20} color={copilotAccent.primary} strokeWidth={2.4} />
            </Animated.View>
            <View>
              <View style={styles.copilotTitleRow}>
                <Text style={[styles.copilotTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                  Copilot AI
                </Text>
                <View
                  style={[
                    styles.activeTag,
                    {
                      backgroundColor: colors.cyanTint,
                      borderColor: colors.borderActive,
                    },
                  ]}
                >
                  <Text style={[styles.activeTagText, { fontFamily: fonts.bold, color: colors.accentCyan }]}>
                    Active
                  </Text>
                </View>
              </View>
              <Text
                style={[
                  styles.latencyText,
                  typography.tabular,
                  { fontFamily: fonts.regular, color: colors.textMuted },
                ]}
              >
                Continuous Synthesis • 0.12s latency
              </Text>
            </View>
          </View>

          {/* Dynamic Waveform Animation */}
          <View
            style={[
              styles.waveformContainer,
              {
                backgroundColor: colors.backgroundSecondary,
                borderColor: colors.borderSubtle,
                borderRadius: radii.pill,
              },
            ]}
          >
            <Animated.View style={[styles.waveBar, { height: barAnim1, backgroundColor: copilotAccent.primary }]} />
            <Animated.View style={[styles.waveBar, { height: barAnim2, backgroundColor: colors.accentCyan }]} />
            <Animated.View style={[styles.waveBar, { height: barAnim3, backgroundColor: copilotAccent.primary }]} />
            <Animated.View style={[styles.waveBar, { height: barAnim4, backgroundColor: colors.accentCyan }]} />
          </View>
        </View>

        {/* Dialogue Bubble */}
        <View
          style={[
            styles.dialogueBubble,
            {
              backgroundColor: colors.surfaceSecondary,
              borderRadius: radii.control,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <Text style={[styles.dialogueText, { fontFamily: fonts.regular, color: colors.textPrimary }]}>
            <Text style={{ fontFamily: fonts.semiBold, color: colors.accentCyan }}>
              Good morning, Alex.{' '}
            </Text>
            I've aligned your 3 priority tasks with your afternoon design sprint. Would
            you like me to reserve a 90-min deep focus block at 3:00 PM?
          </Text>
        </View>

        {/* Autonomous Alignment Action Cards */}
        <View style={styles.actionGroup}>
          <View
            style={[
              styles.actionCard,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.control,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={styles.actionLeft}>
              <View style={[styles.actionIconBox, { backgroundColor: calendarAccent.tint }]}>
                <Hourglass size={15} color={calendarAccent.primary} strokeWidth={2.4} />
              </View>
              <View style={styles.actionTextCol}>
                <Text
                  style={[styles.actionTitle, { fontFamily: fonts.medium, color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  Deep Focus Block
                </Text>
                <Text
                  style={[
                    styles.actionSubtitle,
                    typography.tabular,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  3:00 PM – 4:30 PM • Auto-Mute Alerts
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.actionBadge,
                {
                  backgroundColor: calendarAccent.tint,
                  borderColor: calendarAccent.border,
                  borderRadius: radii.xs,
                },
              ]}
            >
              <Text style={[styles.actionBadgeText, { fontFamily: fonts.semiBold, color: calendarAccent.primary }]}>
                Reserved
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.actionCard,
              {
                backgroundColor: colors.backgroundSecondary,
                borderRadius: radii.control,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View style={styles.actionLeft}>
              <View style={[styles.actionIconBox, { backgroundColor: financeAccent.tint }]}>
                <Wallet size={15} color={financeAccent.primary} strokeWidth={2.4} />
              </View>
              <View style={styles.actionTextCol}>
                <Text
                  style={[styles.actionTitle, { fontFamily: fonts.medium, color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  Nordic Clean Energy Bill
                </Text>
                <Text
                  style={[
                    styles.actionSubtitle,
                    typography.tabular,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  Auto-scheduled for Oct 25 • $64.20
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.actionBadge,
                {
                  backgroundColor: financeAccent.tint,
                  borderColor: financeAccent.border,
                  borderRadius: radii.xs,
                },
              ]}
            >
              <Text style={[styles.actionBadgeText, { fontFamily: fonts.semiBold, color: financeAccent.primary }]}>
                Scheduled
              </Text>
            </View>
          </View>
        </View>

        {/* Quick Suggested Routines Chips */}
        <View style={styles.suggestionsWrap}>
          <Text style={[styles.suggestionsLabel, { fontFamily: fonts.semiBold, color: colors.textMuted }]}>
            SUGGESTED ROUTINES
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScroll}
          >
            {['Optimize my day', 'Weekly summary', 'Reschedule workout'].map((chip) => (
              <View
                key={chip}
                style={[
                  styles.suggestionChip,
                  {
                    backgroundColor: colors.surfaceTertiary,
                    borderColor: colors.borderSubtle,
                    borderRadius: radii.pill,
                  },
                ]}
              >
                <Text style={[styles.suggestionChipText, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
                  {chip}
                </Text>
              </View>
            ))}
          </ScrollView>
        </View>

        {/* 3 Pillars Synchronized Status Card */}
        <View
          style={[
            styles.pillarsCard,
            {
              backgroundColor: colors.backgroundSecondary,
              borderRadius: radii.control,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <View style={styles.pillarsLeft}>
            <View
              style={[
                styles.pillarsIconBox,
                {
                  borderRadius: radii.sm,
                  backgroundColor: tasksAccent.tint,
                  borderColor: tasksAccent.border,
                },
              ]}
            >
              <Sliders size={16} color={tasksAccent.primary} strokeWidth={2.4} />
            </View>
            <View>
              <Text style={[styles.pillarsTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                All 3 Pillars Synchronized
              </Text>
              <Text style={[styles.pillarsSubtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
                Calendar, Tasks, and Vault aligned
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.pillarsBadge,
              {
                backgroundColor: tasksAccent.tint,
                borderColor: tasksAccent.border,
                borderRadius: radii.pill,
              },
            ]}
          >
            <Text
              style={[
                styles.pillarsPercent,
                typography.tabular,
                { fontFamily: fonts.bold, color: tasksAccent.primary },
              ]}
            >
              100%
            </Text>
            <CheckCircle2 size={13} color={tasksAccent.primary} strokeWidth={2.4} />
          </View>
        </View>
      </View>

      {/* Trust & Privacy Tagline */}
      <View style={styles.trustRow}>
        <Lock size={12} color={colors.textMuted} />
        <Text style={[styles.trustText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
          No credit card required • Privacy-first intelligent assistance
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
    gap: 8,
    marginBottom: OnboardingSpacing.sm,
  },
  stepPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
  },
  stepPillText: {
    fontSize: 10,
  },
  badgeText: {
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  headline: {
    fontSize: 25,
    lineHeight: 32,
    letterSpacing: -0.4,
    marginBottom: OnboardingSpacing.xs,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 21,
  },
  copilotCard: {
    width: '100%',
    borderWidth: 1,
    padding: OnboardingSpacing.md,
    gap: OnboardingSpacing.md,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  identityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  copilotIconBox: {
    width: 38,
    height: 38,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copilotTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  copilotTitle: {
    fontSize: 14,
  },
  activeTag: {
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  activeTagText: {
    fontSize: 9,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  latencyText: {
    fontSize: 10,
    marginTop: 1,
  },
  waveformContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    height: 28,
  },
  waveBar: {
    width: 3,
    borderRadius: 1.5,
  },
  dialogueBubble: {
    borderWidth: 1,
    padding: OnboardingSpacing.md,
  },
  dialogueText: {
    fontSize: 13,
    lineHeight: 19,
  },
  actionGroup: {
    gap: 10,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 3,
  },
  actionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  actionIconBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTextCol: {
    flex: 1,
  },
  actionTitle: {
    fontSize: 12,
  },
  actionSubtitle: {
    fontSize: 10,
    marginTop: 1,
  },
  actionBadge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  actionBadgeText: {
    fontSize: 10,
  },
  suggestionsWrap: {
    gap: 6,
  },
  suggestionsLabel: {
    fontSize: 10,
    letterSpacing: 0.8,
  },
  chipsScroll: {
    flexDirection: 'row',
    gap: 6,
  },
  suggestionChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  suggestionChipText: {
    fontSize: 11,
  },
  pillarsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    padding: OnboardingSpacing.sm + 3,
  },
  pillarsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pillarsIconBox: {
    width: 32,
    height: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillarsTitle: {
    fontSize: 12,
  },
  pillarsSubtitle: {
    fontSize: 10,
    marginTop: 1,
  },
  pillarsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillarsPercent: {
    fontSize: 11,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: OnboardingSpacing.md,
  },
  trustText: {
    fontSize: 11,
  },
});
