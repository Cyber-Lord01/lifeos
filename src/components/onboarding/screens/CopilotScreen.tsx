import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Animated,
  Easing,
  ScrollView,
} from 'react-native';
import {
  Sparkles,
  Hourglass,
  Wallet,
  CheckCircle2,
  Sliders,
  Lock,
} from 'lucide-react-native';
import { Fonts } from '../../../constants/theme';
import {
  OnboardingSpacing,
  OnboardingColors,
  OnboardingRadius,
} from '../../../constants/onboardingTheme';
import { OnboardingSubNav } from '../OnboardingSubNav';

interface CopilotScreenProps {
  onBack: () => void;
}

export const CopilotScreen: React.FC<CopilotScreenProps> = ({ onBack }) => {
  // Waveform bar pulse animations
  const barAnim1 = useRef(new Animated.Value(12)).current;
  const barAnim2 = useRef(new Animated.Value(20)).current;
  const barAnim3 = useRef(new Animated.Value(10)).current;
  const barAnim4 = useRef(new Animated.Value(16)).current;

  // Icon breathing pulse
  const iconPulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const createWaveLoop = (val: Animated.Value, minH: number, maxH: number, duration: number, delay: number) => {
      return Animated.loop(
        Animated.sequence([
          Animated.timing(val, {
            toValue: maxH,
            duration: duration,
            delay: delay,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
          Animated.timing(val, {
            toValue: minH,
            duration: duration,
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
  }, [barAnim1, barAnim2, barAnim3, barAnim4, iconPulse]);

  return (
    <View style={styles.container}>
      {/* Top Sub-Nav */}
      <OnboardingSubNav
        onBack={onBack}
        badgeLabel="Core Neural Engine"
        stepIndicator="05/05"
      />

      {/* Narrative Header */}
      <View style={styles.narrativeHeader}>
        <View style={styles.badgeRow}>
          <View style={styles.stepPill}>
            <Text style={styles.stepPillText}>Step 05 / 05</Text>
          </View>
          <Text style={styles.badgeText}>AUTONOMOUS SYNERGY</Text>
        </View>

        <Text style={styles.headline}>
          An Intelligent Companion for Everyday Life.
        </Text>

        <Text style={styles.paragraph}>
          LifeOS Copilot connects your tasks, calendar, and finances into one unified
          daily rhythm.
        </Text>
      </View>

      {/* Central Ambient Copilot Card */}
      <View style={styles.copilotCard}>
        {/* AI Identity Header */}
        <View style={styles.identityRow}>
          <View style={styles.identityLeft}>
            <Animated.View
              style={[
                styles.copilotIconBox,
                { transform: [{ scale: iconPulse }] },
              ]}
            >
              <Sparkles size={20} color="#2563EB" strokeWidth={2.4} />
            </Animated.View>
            <View>
              <View style={styles.copilotTitleRow}>
                <Text style={styles.copilotTitle}>Copilot AI</Text>
                <View style={styles.activeTag}>
                  <Text style={styles.activeTagText}>Active</Text>
                </View>
              </View>
              <Text style={styles.latencyText}>Continuous Synthesis • 0.12s latency</Text>
            </View>
          </View>

          {/* Dynamic Waveform Animation */}
          <View style={styles.waveformContainer}>
            <Animated.View style={[styles.waveBar, { height: barAnim1, backgroundColor: '#3B82F6' }]} />
            <Animated.View style={[styles.waveBar, { height: barAnim2, backgroundColor: '#0284C7' }]} />
            <Animated.View style={[styles.waveBar, { height: barAnim3, backgroundColor: '#3B82F6' }]} />
            <Animated.View style={[styles.waveBar, { height: barAnim4, backgroundColor: '#0284C7' }]} />
          </View>
        </View>

        {/* Dialogue Bubble */}
        <View style={styles.dialogueBubble}>
          <Text style={styles.dialogueText}>
            <Text style={styles.dialogueGreeting}>Good morning, Alex. </Text>
            I've aligned your 3 priority tasks with your afternoon design sprint. Would
            you like me to reserve a 90-min deep focus block at 3:00 PM?
          </Text>
        </View>

        {/* Autonomous Alignment Action Cards */}
        <View style={styles.actionGroup}>
          <View style={styles.actionCard}>
            <View style={styles.actionLeft}>
              <View style={styles.actionIconBox}>
                <Hourglass size={15} color="#2563EB" strokeWidth={2.4} />
              </View>
              <View style={styles.actionTextCol}>
                <Text style={styles.actionTitle} numberOfLines={1}>
                  Deep Focus Block
                </Text>
                <Text style={styles.actionSubtitle}>
                  3:00 PM – 4:30 PM • Auto-Mute Alerts
                </Text>
              </View>
            </View>
            <View style={styles.actionBadgeReserved}>
              <Text style={styles.actionBadgeTextReserved}>Reserved</Text>
            </View>
          </View>

          <View style={styles.actionCard}>
            <View style={styles.actionLeft}>
              <View style={styles.actionIconBox}>
                <Wallet size={15} color="#2563EB" strokeWidth={2.4} />
              </View>
              <View style={styles.actionTextCol}>
                <Text style={styles.actionTitle} numberOfLines={1}>
                  Nordic Clean Energy Bill
                </Text>
                <Text style={styles.actionSubtitle}>
                  Auto-scheduled for Oct 25 • $64.20
                </Text>
              </View>
            </View>
            <View style={styles.actionBadgeScheduled}>
              <Text style={styles.actionBadgeTextScheduled}>Scheduled</Text>
            </View>
          </View>
        </View>

        {/* Quick Suggested Routines Chips */}
        <View style={styles.suggestionsWrap}>
          <Text style={styles.suggestionsLabel}>SUGGESTED ROUTINES</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScroll}
          >
            <View style={styles.suggestionChip}>
              <Text style={styles.suggestionChipText}>Optimize my day</Text>
            </View>
            <View style={styles.suggestionChip}>
              <Text style={styles.suggestionChipText}>Weekly summary</Text>
            </View>
            <View style={styles.suggestionChip}>
              <Text style={styles.suggestionChipText}>Reschedule workout</Text>
            </View>
          </ScrollView>
        </View>

        {/* 3 Pillars Synchronized Status Card */}
        <View style={styles.pillarsCard}>
          <View style={styles.pillarsLeft}>
            <View style={styles.pillarsIconBox}>
              <Sliders size={16} color="#2563EB" strokeWidth={2.4} />
            </View>
            <View>
              <Text style={styles.pillarsTitle}>All 3 Pillars Synchronized</Text>
              <Text style={styles.pillarsSubtitle}>Calendar, Tasks, and Vault aligned</Text>
            </View>
          </View>

          <View style={styles.pillarsBadge}>
            <Text style={styles.pillarsPercent}>100%</Text>
            <CheckCircle2 size={13} color="#2563EB" strokeWidth={2.4} />
          </View>
        </View>
      </View>

      {/* Trust & Privacy Tagline */}
      <View style={styles.trustRow}>
        <Lock size={12} color="#64748B" />
        <Text style={styles.trustText}>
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
    borderRadius: OnboardingRadius.full,
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  stepPillText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    color: OnboardingColors.primaryBlueDark,
  },
  badgeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: OnboardingColors.secondaryText,
  },
  headline: {
    fontFamily: Fonts.bold,
    fontSize: 25,
    lineHeight: 32,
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
  copilotCard: {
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
    borderRadius: OnboardingRadius.md,
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  copilotTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  copilotTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    color: OnboardingColors.primaryText,
  },
  activeTag: {
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  activeTagText: {
    fontFamily: Fonts.bold,
    fontSize: 9,
    textTransform: 'uppercase',
    color: OnboardingColors.primaryBlueDark,
    letterSpacing: 0.5,
  },
  latencyText: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: OnboardingColors.mutedText,
    marginTop: 1,
  },
  waveformContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: OnboardingColors.background,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: OnboardingRadius.full,
    height: 28,
  },
  waveBar: {
    width: 3,
    borderRadius: 1.5,
  },
  dialogueBubble: {
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
    padding: OnboardingSpacing.md,
  },
  dialogueText: {
    fontFamily: Fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: OnboardingColors.primaryText,
  },
  dialogueGreeting: {
    fontFamily: Fonts.semiBold,
    color: OnboardingColors.primaryBlueDark,
  },
  actionGroup: {
    gap: 10,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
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
    backgroundColor: OnboardingColors.secondarySurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTextCol: {
    flex: 1,
  },
  actionTitle: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: OnboardingColors.primaryText,
  },
  actionSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
    marginTop: 1,
  },
  actionBadgeReserved: {
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  actionBadgeTextReserved: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    color: OnboardingColors.primaryBlueDark,
  },
  actionBadgeScheduled: {
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  actionBadgeTextScheduled: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    color: OnboardingColors.primaryBlueDark,
  },
  suggestionsWrap: {
    gap: 6,
  },
  suggestionsLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    color: OnboardingColors.mutedText,
    letterSpacing: 0.8,
  },
  chipsScroll: {
    flexDirection: 'row',
    gap: 6,
  },
  suggestionChip: {
    backgroundColor: '#F1F5F9',
    borderRadius: OnboardingRadius.full,
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.8)',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  suggestionChipText: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: OnboardingColors.primaryText,
  },
  pillarsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: OnboardingColors.background,
    borderRadius: OnboardingRadius.md,
    borderWidth: 1,
    borderColor: OnboardingColors.border,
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
    borderRadius: OnboardingRadius.sm,
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillarsTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: OnboardingColors.primaryText,
  },
  pillarsSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: OnboardingColors.secondaryText,
    marginTop: 1,
  },
  pillarsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: OnboardingRadius.full,
  },
  pillarsPercent: {
    fontFamily: Fonts.bold,
    fontSize: 11,
    color: OnboardingColors.primaryBlueDark,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: OnboardingSpacing.md,
  },
  trustText: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
});
