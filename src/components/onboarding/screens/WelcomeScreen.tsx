import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { Calendar, CheckCircle2, Wallet } from 'lucide-react-native';
import { useTheme } from '../../../context/ThemeContext';
import { LifeOSLogoMark } from '../../common/LifeOSLogoMark';
import {
  GlassSurface,
  OnboardingSlideHeader,
  SamplePreviewBadge,
} from '../OnboardingGlassPrimitives';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.loop === 'function' &&
    typeof Animated.timing === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface WelcomeScreenProps {
  onSignInPress?: () => void;
}

/**
 * Slide 1 — Living Glassmorphic OS Constellation.
 * Continuously animates on its own: breathing multi-ring frosted core + 3 layered
 * frosted-glass domain telemetry pills drifting in staggered orbital motion.
 */
export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onSignInPress }) => {
  const { colors, fonts, shadows, isDark, prefersReducedMotion } = useTheme();

  const orbScale = useRef(HAS_ANIMATED ? new Animated.Value(0.95) : null);
  const orbFloat = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const ringRotate = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const pill1Y = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const pill2Y = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const pill3Y = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (
      !HAS_ANIMATED ||
      prefersReducedMotion ||
      !orbScale.current ||
      !orbFloat.current ||
      !ringRotate.current ||
      !pill1Y.current ||
      !pill2Y.current ||
      !pill3Y.current
    ) {
      return;
    }

    const orbLoop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(orbScale.current, {
            toValue: 1.12,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(orbScale.current, {
            toValue: 0.94,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        Animated.sequence([
          Animated.timing(orbFloat.current, {
            toValue: -6,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(orbFloat.current, {
            toValue: 4,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      ])
    );

    const spinLoop = Animated.loop(
      Animated.timing(ringRotate.current, {
        toValue: 1,
        duration: 18000,
        useNativeDriver: USE_NATIVE_DRIVER,
      })
    );

    const makeDrift = (val: Animated.Value, up: number, down: number, dur: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(val, { toValue: up, duration: dur, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(val, { toValue: down, duration: dur, useNativeDriver: USE_NATIVE_DRIVER }),
        ])
      );

    const p1 = makeDrift(pill1Y.current, -8, 5, 2000);
    const p2 = makeDrift(pill2Y.current, 7, -7, 2350);
    const p3 = makeDrift(pill3Y.current, -6, 7, 2150);

    orbLoop.start();
    spinLoop.start();
    p1.start();
    p2.start();
    p3.start();

    return () => {
      orbLoop.stop();
      spinLoop.stop();
      p1.stop();
      p2.stop();
      p3.stop();
    };
  }, [prefersReducedMotion]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const spinDeg =
    HAS_ANIMATED && ringRotate.current
      ? ringRotate.current.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', '360deg'],
        })
      : '0deg';

  return (
    <View testID="onboarding-slide-welcome" style={styles.container}>
      {/* Frosted Ecosystem Stage */}
      <View style={styles.motionStage}>
        {/* Floating Frosted Pill 1 (Top-Left): Tasks */}
        <Animated.View
          style={[
            styles.floatWrap,
            styles.pillTopLeft,
            HAS_ANIMATED && pill1Y.current && !prefersReducedMotion
              ? { transform: [{ translateY: pill1Y.current }] }
              : undefined,
          ]}
        >
          <GlassSurface variant="pill" glowTone="green" contentStyle={styles.pillInner}>
            <CheckCircle2 size={14} color={colors.success} strokeWidth={2.3} />
            <Text style={[styles.pillText, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              3 / 4 rituals done
            </Text>
          </GlassSurface>
        </Animated.View>

        {/* Floating Frosted Pill 2 (Top-Right): Calendar */}
        <Animated.View
          style={[
            styles.floatWrap,
            styles.pillTopRight,
            HAS_ANIMATED && pill2Y.current && !prefersReducedMotion
              ? { transform: [{ translateY: pill2Y.current }] }
              : undefined,
          ]}
        >
          <GlassSurface variant="pill" glowTone="blue" contentStyle={styles.pillInner}>
            <Calendar size={14} color={colors.accentBlue} strokeWidth={2.2} />
            <Text style={[styles.pillText, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              2:00 PM Focus
            </Text>
          </GlassSurface>
        </Animated.View>

        {/* Center Living Multi-Ring Frosted Core */}
        <View style={styles.orbWrap}>
          {HAS_ANIMATED && orbScale.current && !prefersReducedMotion ? (
            <Animated.View
              style={[
                styles.orbHalo,
                {
                  backgroundColor: colors.blueTint,
                  transform: [{ scale: orbScale.current }],
                },
              ]}
            />
          ) : (
            <View style={[styles.orbHalo, { backgroundColor: colors.blueTint }]} />
          )}

          {HAS_ANIMATED && ringRotate.current && !prefersReducedMotion ? (
            <Animated.View
              style={[
                styles.orbOuterRing,
                {
                  borderColor: colors.borderActive,
                  transform: [{ rotate: spinDeg }],
                },
              ]}
            />
          ) : (
            <View style={[styles.orbOuterRing, { borderColor: colors.borderActive }]} />
          )}

          {/* Official Precision Monolith L Liquid Glass Logo */}
          <Animated.View
            style={
              HAS_ANIMATED && orbFloat.current && !prefersReducedMotion
                ? { transform: [{ translateY: orbFloat.current }] }
                : undefined
            }
          >
            <LifeOSLogoMark size={92} testID="welcome-lifeos-logo" />
          </Animated.View>
        </View>

        {/* Floating Frosted Pill 3 (Bottom-Center): Finance */}
        <Animated.View
          style={[
            styles.floatWrap,
            styles.pillBottom,
            HAS_ANIMATED && pill3Y.current && !prefersReducedMotion
              ? { transform: [{ translateY: pill3Y.current }] }
              : undefined,
          ]}
        >
          <GlassSurface variant="pill" contentStyle={styles.pillInner}>
            <Wallet size={14} color={colors.accentTeal} strokeWidth={2.1} />
            <Text style={[styles.pillText, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              $1,020 monthly buffer
            </Text>
          </GlassSurface>
        </Animated.View>
      </View>

      <SamplePreviewBadge label="Personal Operating System" />

      {/* Editorial Copy */}
      <OnboardingSlideHeader
        eyebrow="LIFEOS STUDIO"
        eyebrowColor={colors.accentBlue}
        title="One calm operating system for your whole day."
        subtitle="Tasks, schedule, cash flow, and an intelligent Copilot that always asks before it acts — unified in one serene space."
        footer={
          onSignInPress ? (
            <Pressable
              onPress={onSignInPress}
              style={({ pressed }) => [styles.signInBtn, webPointer, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="Sign in to existing account"
            >
              <Text style={[styles.signInText, { fontFamily: fonts.regular, color: colors.textMuted }]}>
                Already have an account?{' '}
                <Text style={{ fontFamily: fonts.semiBold, color: colors.accentBlue }}>Sign in</Text>
              </Text>
            </Pressable>
          ) : null
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 18,
  },
  motionStage: {
    width: '100%',
    height: 276,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  orbWrap: {
    width: 146,
    height: 146,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbHalo: {
    position: 'absolute',
    width: 174,
    height: 174,
    borderRadius: 87,
  },
  orbOuterRing: {
    position: 'absolute',
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  orbGlassRing: {
    width: 102,
    height: 102,
    borderRadius: 51,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbCore: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatWrap: {
    position: 'absolute',
  },
  pillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  pillTopLeft: {
    top: 14,
    left: 2,
  },
  pillTopRight: {
    top: 38,
    right: 2,
  },
  pillBottom: {
    bottom: 8,
  },
  pillText: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  signInBtn: {
    marginTop: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  signInText: {
    fontSize: 13.5,
    lineHeight: 18,
  },
});
