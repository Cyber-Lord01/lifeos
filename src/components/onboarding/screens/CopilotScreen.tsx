import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { Calendar, Check, CheckCircle2, Clock, Sparkles } from 'lucide-react-native';
import { useTheme } from '../../../context/ThemeContext';
import {
  GlassSurface,
  OnboardingSlideHeader,
  SamplePreviewBadge,
} from '../OnboardingGlassPrimitives';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.spring === 'function' &&
    typeof Animated.timing === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CopilotScreenProps {
  onBack?: () => void;
}

/**
 * 7-Step Intelligent Copilot Demonstration (strictly isolated sample simulation):
 * 0: User request ("Schedule a 90-minute focus session for me this afternoon.")
 * 1: Copilot processing request
 * 2: Intelligent analysis animation (scanning calendar & energy window)
 * 3: Available calendar slot discovered (2:00 PM – 3:30 PM Open Window)
 * 4: Proposed focus session card
 * 5: Explicit confirmation interface (Confirm / Adjust)
 * 6: Animated successful completion (Protected on calendar — Demo)
 */
type DemoPhase = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const PHASE_TIMINGS_MS: Record<DemoPhase, number> = {
  0: 1200,
  1: 1150,
  2: 1450,
  3: 1450,
  4: 1350,
  5: 1750,
  6: 2400,
};

const ANALYSIS_STEPS = ['Checking afternoon calendar', 'Protecting energy window', 'Zero conflicts found'];

export const CopilotScreen: React.FC<CopilotScreenProps> = () => {
  const { colors, fonts, radii, shadows, typography, prefersReducedMotion } = useTheme();
  const [phase, setPhase] = useState<DemoPhase>(prefersReducedMotion ? 6 : 0);

  const userAnim = useRef(HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0) : null);
  const aiAnim = useRef(HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0) : null);
  const scanAnim = useRef(HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0) : null);
  const confirmPop = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    if (prefersReducedMotion) {
      setPhase(6);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const triggerPhaseMotion = (p: DemoPhase) => {
      if (!HAS_ANIMATED) return;
      if (p === 0 && userAnim.current && aiAnim.current) {
        userAnim.current.setValue(0);
        aiAnim.current.setValue(0);
        Animated.spring(userAnim.current, {
          toValue: 1,
          stiffness: 250,
          damping: 21,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      } else if (p === 1 && aiAnim.current) {
        aiAnim.current.setValue(0);
        Animated.spring(aiAnim.current, {
          toValue: 1,
          stiffness: 240,
          damping: 21,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      } else if (p === 2 && scanAnim.current) {
        scanAnim.current.setValue(0);
        Animated.timing(scanAnim.current, {
          toValue: 1,
          duration: 1150,
          useNativeDriver: false,
        }).start();
      } else if (p === 6 && confirmPop.current) {
        confirmPop.current.setValue(0.92);
        Animated.spring(confirmPop.current, {
          toValue: 1,
          stiffness: 280,
          damping: 18,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }
    };

    const scheduleNext = (current: DemoPhase) => {
      if (cancelled) return;
      setPhase(current);
      triggerPhaseMotion(current);
      timer = setTimeout(() => {
        const next = ((current + 1) % 7) as DemoPhase;
        scheduleNext(next);
      }, PHASE_TIMINGS_MS[current]);
    };

    scheduleNext(0);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [prefersReducedMotion]);

  const handleInteractiveConfirm = () => {
    // Strictly isolated local preview state — never writes to backend or calendar.
    setPhase(6);
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const scanWidth =
    HAS_ANIMATED && scanAnim.current
      ? scanAnim.current.interpolate({
          inputRange: [0, 1],
          outputRange: ['12%', '100%'],
        })
      : '100%';

  return (
    <View testID="onboarding-slide-copilot" style={styles.container}>
      {/* Layered Frosted-Glass Copilot Demonstration Shell */}
      <GlassSurface
        variant="card"
        glowTone={phase === 6 ? 'green' : 'violet'}
        style={styles.previewCard}
        contentStyle={styles.previewInner}
      >
        {/* Top Chrome: Copilot Identity + Isolated Simulation Badge */}
        <View style={styles.headerRow}>
          <View
            style={[
              styles.brandRow,
              {
                backgroundColor: colors.surfaceIntelligence,
                borderColor: colors.surfaceIntelligenceBorder,
                borderRadius: radii.pill,
              },
            ]}
          >
            <View style={[styles.sparkBadge, { backgroundColor: colors.violetTint }]}>
              <Sparkles size={13} color={colors.accentViolet} strokeWidth={2.2} />
            </View>
            <Text style={[styles.brandTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              LifeOS Copilot
            </Text>
          </View>
          <SamplePreviewBadge label="Isolated demo" />
        </View>

        {/* Step 1: User Request Bubble */}
        <Animated.View
          style={[
            styles.userWrap,
            HAS_ANIMATED && userAnim.current && !prefersReducedMotion
              ? {
                  opacity: userAnim.current,
                  transform: [
                    {
                      translateY: userAnim.current.interpolate({
                        inputRange: [0, 1],
                        outputRange: [20, 0],
                      }),
                    },
                  ],
                }
              : undefined,
          ]}
        >
          <View
            style={[
              styles.userBubble,
              shadows.subtle,
              { backgroundColor: colors.accentCyan },
            ]}
          >
            <Text
              style={[
                styles.userText,
                { fontFamily: fonts.medium, color: colors.onAccentCyan },
              ]}
            >
              Schedule a 90-minute focus session for me this afternoon.
            </Text>
          </View>
        </Animated.View>

        {/* Steps 2–7: Copilot Processing -> Analysis -> Open Slot -> Proposal -> Confirmation -> Done */}
        {phase >= 1 ? (
          <Animated.View
            style={[
              styles.aiWrap,
              HAS_ANIMATED && aiAnim.current && !prefersReducedMotion
                ? {
                    opacity: aiAnim.current,
                    transform: [
                      {
                        translateY: aiAnim.current.interpolate({
                          inputRange: [0, 1],
                          outputRange: [12, 0],
                        }),
                      },
                    ],
                  }
                : undefined,
            ]}
          >
            <GlassSurface variant="inset" contentStyle={styles.aiCardInner}>
              {phase === 1 ? (
                <View testID="copilot-demo-processing" style={styles.statusRow}>
                  <View style={[styles.pulseDot, { backgroundColor: colors.accentViolet }]} />
                  <Text style={[styles.statusText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                    Processing your request...
                  </Text>
                </View>
              ) : null}

              {phase === 2 ? (
                <View testID="copilot-demo-analysis" style={styles.analysisCol}>
                  <Text style={[styles.statusText, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                    Analyzing afternoon schedule...
                  </Text>
                  <View style={[styles.scanTrack, { backgroundColor: colors.backgroundSecondary }]}>
                    {HAS_ANIMATED && !prefersReducedMotion ? (
                      <Animated.View
                        style={[
                          styles.scanFill,
                          { width: scanWidth, backgroundColor: colors.accentBlue },
                        ]}
                      />
                    ) : (
                      <View
                        style={[
                          styles.scanFill,
                          { width: '100%', backgroundColor: colors.accentBlue },
                        ]}
                      />
                    )}
                  </View>
                  <View style={styles.chipsRow}>
                    {ANALYSIS_STEPS.map((step) => (
                      <View
                        key={step}
                        style={[
                          styles.analysisChip,
                          { backgroundColor: colors.blueTint, borderRadius: radii.pill },
                        ]}
                      >
                        <Text style={[styles.chipText, { fontFamily: fonts.medium, color: colors.accentBlue }]}>
                          {step}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {phase >= 3 ? (
                <View style={styles.proposalCol}>
                  {/* Step 4: Discovered Available Calendar Slot */}
                  <View
                    testID="copilot-demo-slot"
                    style={[
                      styles.slotBanner,
                      {
                        backgroundColor: colors.blueTint,
                        borderColor: colors.borderSubtle,
                      },
                    ]}
                  >
                    <Calendar size={13} color={colors.accentBlue} strokeWidth={2.2} />
                    <Text
                      style={[
                        styles.slotText,
                        typography.tabular,
                        { fontFamily: fonts.semiBold, color: colors.accentBlue },
                      ]}
                    >
                      Open slot found · Today, 2:00 PM – 3:30 PM
                    </Text>
                  </View>

                  {/* Step 5: Proposed Focus Session Card */}
                  {phase >= 4 ? (
                    <View
                      testID="copilot-demo-proposal"
                      style={[
                        styles.proposalCard,
                        {
                          backgroundColor: colors.surfacePrimary,
                          borderColor: colors.borderSubtle,
                        },
                      ]}
                    >
                      <View style={styles.proposalTop}>
                        <View style={styles.proposalMeta}>
                          <Text
                            style={[
                              styles.proposalTitle,
                              { fontFamily: fonts.semiBold, color: colors.textPrimary },
                            ]}
                          >
                            Deep Focus Session
                          </Text>
                          <View style={styles.timeRow}>
                            <Clock size={11} color={colors.textMuted} strokeWidth={2} />
                            <Text
                              style={[
                                styles.proposalSub,
                                typography.tabular,
                                { fontFamily: fonts.regular, color: colors.textMuted },
                              ]}
                            >
                              90 min · 2:00 PM – 3:30 PM · Focus DND
                            </Text>
                          </View>
                        </View>
                      </View>

                      {/* Step 6: Confirmation Interface / Step 7: Animated Completion */}
                      {phase === 5 ? (
                        <View testID="copilot-demo-confirm-bar" style={styles.confirmRow}>
                          <Pressable
                            onPress={handleInteractiveConfirm}
                            style={({ pressed }) => [
                              styles.confirmBtn,
                              {
                                backgroundColor: colors.accentCyan,
                                borderRadius: radii.pill,
                              },
                              webPointer,
                              pressed && { opacity: 0.85 },
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel="Preview confirm focus session"
                          >
                            <Check size={12.5} color={colors.onAccentCyan} strokeWidth={2.6} />
                            <Text
                              style={[
                                styles.confirmBtnText,
                                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                              ]}
                            >
                              Confirm Focus Block
                            </Text>
                          </Pressable>

                          <View
                            style={[
                              styles.adjustBtn,
                              {
                                backgroundColor: colors.surfaceSecondary,
                                borderRadius: radii.pill,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.adjustBtnText,
                                { fontFamily: fonts.medium, color: colors.textSecondary },
                              ]}
                            >
                              Adjust
                            </Text>
                          </View>
                        </View>
                      ) : null}

                      {phase === 6 ? (
                        <Animated.View
                          testID="copilot-demo-completed"
                          style={[
                            styles.completedPill,
                            {
                              backgroundColor: colors.successTint,
                              borderRadius: radii.pill,
                            },
                            HAS_ANIMATED && confirmPop.current && !prefersReducedMotion
                              ? { transform: [{ scale: confirmPop.current }] }
                              : undefined,
                          ]}
                        >
                          <CheckCircle2 size={14} color={colors.success} strokeWidth={2.4} />
                          <Text
                            style={[
                              styles.completedText,
                              { fontFamily: fonts.semiBold, color: colors.success },
                            ]}
                          >
                            Focus session scheduled · Preview complete
                          </Text>
                        </Animated.View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </GlassSurface>
          </Animated.View>
        ) : null}
      </GlassSurface>

      {/* Editorial Copy */}
      <OnboardingSlideHeader
        eyebrow="INTELLIGENT COPILOT"
        eyebrowColor={colors.accentViolet}
        title="An assistant that coordinates, then asks first."
        subtitle="LifeOS finds open focus windows and proposes clear actions—never modifying your calendar or bills without your approval."
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 20,
  },
  previewCard: {
    width: '100%',
  },
  previewInner: {
    padding: 16,
    gap: 12,
    minHeight: 282,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 4,
    paddingRight: 11,
    paddingVertical: 4,
    borderWidth: 1,
  },
  sparkBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 13.5,
    lineHeight: 17,
    letterSpacing: -0.2,
  },
  userWrap: {
    alignSelf: 'flex-end',
    maxWidth: '90%',
  },
  userBubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderBottomRightRadius: 5,
  },
  userText: {
    fontSize: 13,
    lineHeight: 18,
  },
  aiWrap: {
    width: '100%',
  },
  aiCardInner: {
    padding: 13,
    gap: 10,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  analysisCol: {
    gap: 9,
  },
  scanTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
    width: '100%',
  },
  scanFill: {
    height: '100%',
    borderRadius: 3,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  analysisChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  chipText: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  proposalCol: {
    gap: 9,
  },
  slotBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  slotText: {
    fontSize: 11.5,
    lineHeight: 15,
    flex: 1,
  },
  proposalCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 11,
    gap: 10,
  },
  proposalTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  proposalMeta: {
    gap: 3,
    flex: 1,
  },
  proposalTitle: {
    fontSize: 13.5,
    lineHeight: 17,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  proposalSub: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  confirmBtnText: {
    fontSize: 12,
    lineHeight: 15,
  },
  adjustBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  adjustBtnText: {
    fontSize: 12,
    lineHeight: 15,
  },
  completedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    alignSelf: 'flex-start',
  },
  completedText: {
    fontSize: 12,
    lineHeight: 15,
  },
});
