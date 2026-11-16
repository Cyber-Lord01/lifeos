import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Animated,
  Easing,
} from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import {
  Zap,
  CheckCircle2,
  Sparkles,
  CreditCard,
  LayoutDashboard,
  Bot,
  ShieldCheck,
} from 'lucide-react-native';
import { Fonts } from '../../../constants/theme';
import { OnboardingSpacing, OnboardingColors, OnboardingRadius } from '../../../constants/onboardingTheme';

interface WelcomeScreenProps {
  onSignInPress: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onSignInPress }) => {
  // Floating animations for the 4 orbit pills
  const floatAnim1 = useRef(new Animated.Value(0)).current;
  const floatAnim2 = useRef(new Animated.Value(0)).current;
  const floatAnim3 = useRef(new Animated.Value(0)).current;
  const floatAnim4 = useRef(new Animated.Value(0)).current;

  // Pulse animation for core sphere
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const createFloatingLoop = (val: Animated.Value, duration: number, delay: number) => {
      return Animated.loop(
        Animated.sequence([
          Animated.timing(val, {
            toValue: 1,
            duration: duration,
            delay: delay,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: -1,
            duration: duration,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0,
            duration: duration * 0.8,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
    };

    const l1 = createFloatingLoop(floatAnim1, 2600, 0);
    const l2 = createFloatingLoop(floatAnim2, 2900, 350);
    const l3 = createFloatingLoop(floatAnim3, 2400, 700);
    const l4 = createFloatingLoop(floatAnim4, 2700, 200);

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.05,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    l1.start();
    l2.start();
    l3.start();
    l4.start();
    pulseLoop.start();

    return () => {
      l1.stop();
      l2.stop();
      l3.stop();
      l4.stop();
      pulseLoop.stop();
    };
  }, [floatAnim1, floatAnim2, floatAnim3, floatAnim4, pulseAnim]);

  const translateY1 = floatAnim1.interpolate({ inputRange: [-1, 1], outputRange: [-5, 5] });
  const translateY2 = floatAnim2.interpolate({ inputRange: [-1, 1], outputRange: [-6, 6] });
  const translateY3 = floatAnim3.interpolate({ inputRange: [-1, 1], outputRange: [-4, 4] });
  const translateY4 = floatAnim4.interpolate({ inputRange: [-1, 1], outputRange: [-5, 5] });

  return (
    <View style={styles.container}>
      {/* 1. Brand Identity & Category Badge */}
      <View style={styles.highlightChip}>
        <Zap size={14} color={OnboardingColors.primaryBlueDark} strokeWidth={2.4} />
        <Text style={styles.chipText}>INTELLIGENT ARCHITECTURE</Text>
      </View>

      {/* 2. Main Headline with comfortable line height */}
      <Text style={styles.headline}>
        Your Life.{'\n'}
        <Text style={styles.headlineHighlight}>Better Organised.</Text>
      </Text>

      {/* 3. Supporting Description with relaxed line height */}
      <Text style={styles.paragraph}>
        Meet LifeOS, your personal space to organise your tasks, manage your time,
        and take control of your everyday life.
      </Text>

      {/* 4. Main Visual: Ambient Orbit Gyroscope Stage (Proportionally Balanced) */}
      <View style={styles.heroStage}>
        {/* Soft Radial Ambient Glow Layers */}
        <View style={styles.ambientGlowOuter} />
        <View style={styles.ambientGlowInner} />

        {/* Lightweight Constellation SVG */}
        <Svg style={StyleSheet.absoluteFill} fill="none">
          <Circle cx="15%" cy="22%" r="2" fill={OnboardingColors.cyanAccent} opacity={0.65} />
          <Circle cx="85%" cy="24%" r="1.5" fill={OnboardingColors.brightBlue} opacity={0.6} />
          <Circle cx="78%" cy="78%" r="2" fill={OnboardingColors.cyanAccent} opacity={0.7} />
          <Circle cx="20%" cy="80%" r="1.5" fill={OnboardingColors.mutedText} opacity={0.35} />
          <Path
            d="M 50 60 Q 180 120 310 85"
            stroke={OnboardingColors.iceBlue}
            strokeWidth="1"
            strokeDasharray="4 6"
            opacity={0.65}
          />
          <Path
            d="M 70 210 Q 190 180 320 205"
            stroke={OnboardingColors.iceBlue}
            strokeWidth="1"
            strokeDasharray="3 5"
            opacity={0.55}
          />
        </Svg>

        {/* Central Gyroscope & Glowing Nucleus Sphere */}
        <View style={styles.orbitCenter}>
          <View style={styles.gyroscopeRing1} />
          <View style={styles.gyroscopeRing2} />

          {/* Glowing Nucleus */}
          <Animated.View
            style={[
              styles.nucleusSphere,
              { transform: [{ scale: pulseAnim }] },
            ]}
          >
            <View style={styles.innerCoreSource}>
              <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
                <Path
                  d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.26-8-12.356-8-5.096 0-5.096 8 0 8 5.096 0 7.261-8 12.356-8Z"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
          </Animated.View>
        </View>

        {/* Floating Mini Pill 1: Top-Left (Roadmap) */}
        <Animated.View
          style={[
            styles.floatingPill,
            styles.pillTopLeft,
            { transform: [{ translateY: translateY1 }] },
          ]}
        >
          <View style={styles.pillIconBoxBlue}>
            <CheckCircle2 size={13} color={OnboardingColors.primaryBlueDark} strokeWidth={2.4} />
          </View>
          <Text style={styles.pillTextTitle}>Roadmap</Text>
          <Text style={styles.pillTextAccent}>11:30 AM</Text>
        </Animated.View>

        {/* Floating Mini Pill 2: Right (Design Sprint) */}
        <Animated.View
          style={[
            styles.floatingPill,
            styles.pillRight,
            { transform: [{ translateY: translateY2 }] },
          ]}
        >
          <View style={styles.pulseDotCyan} />
          <Text style={styles.pillTextTitle}>Design Sprint</Text>
          <Text style={styles.pillTextMuted}>1h left</Text>
        </Animated.View>

        {/* Floating Mini Pill 3: Bottom-Left (Spending Telemetry) */}
        <Animated.View
          style={[
            styles.floatingPill,
            styles.pillBottomLeft,
            { transform: [{ translateY: translateY3 }] },
          ]}
        >
          <View style={styles.pillIconBoxBlue}>
            <CreditCard size={13} color={OnboardingColors.primaryBlueDark} strokeWidth={2.4} />
          </View>
          <Text style={styles.pillTextBold}>$42.50</Text>
          <Text style={styles.pillTextSuccess}>On track</Text>
        </Animated.View>

        {/* Floating Mini Pill 4: Bottom-Right (AI Copilot Status) */}
        <Animated.View
          style={[
            styles.floatingPill,
            styles.pillBottomRight,
            { transform: [{ translateY: translateY4 }] },
          ]}
        >
          <View style={styles.pillIconBoxSky}>
            <Sparkles size={13} color="#0284C7" strokeWidth={2.4} />
          </View>
          <Text style={styles.pillTextTitle}>Copilot Ready</Text>
          <View style={styles.activeDotCyan} />
        </Animated.View>
      </View>

      {/* 5. Feature Peek 3-Grid with clear 12px gaps */}
      <View style={styles.featureGrid}>
        <View style={styles.featureCard}>
          <LayoutDashboard size={20} color={OnboardingColors.primaryBlueDark} strokeWidth={2} style={styles.featureIcon} />
          <Text style={styles.featureTitle}>Unified</Text>
          <Text style={styles.featureSub}>All-in-one</Text>
        </View>

        <View style={styles.featureCard}>
          <Bot size={20} color="#0284C7" strokeWidth={2} style={styles.featureIcon} />
          <Text style={styles.featureTitle}>Proactive</Text>
          <Text style={styles.featureSub}>AI Co-pilot</Text>
        </View>

        <View style={styles.featureCard}>
          <ShieldCheck size={20} color="#0D9488" strokeWidth={2} style={styles.featureIcon} />
          <Text style={styles.featureTitle}>Private</Text>
          <Text style={styles.featureSub}>On-device</Text>
        </View>
      </View>

      {/* 6. Secondary Account Prompt */}
      <View style={styles.accountRow}>
        <Text style={styles.accountText}>Already have an account?</Text>
        <Pressable
          onPress={onSignInPress}
          hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Sign In to existing account"
        >
          <Text style={styles.signInLink}>Sign In</Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: OnboardingSpacing.gutter,
    paddingTop: OnboardingSpacing.sm,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: OnboardingRadius.full,
    backgroundColor: OnboardingColors.cardBackground,
    borderWidth: 1,
    borderColor: OnboardingColors.borderSubtle,
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
    marginBottom: OnboardingSpacing.md,
  },
  chipText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    letterSpacing: 1.1,
    color: OnboardingColors.primaryBlueDark,
  },
  headline: {
    fontFamily: Fonts.bold,
    fontSize: 27,
    lineHeight: 35,
    textAlign: 'center',
    color: OnboardingColors.primaryText,
    letterSpacing: -0.5,
    marginBottom: OnboardingSpacing.sm,
  },
  headlineHighlight: {
    color: OnboardingColors.primaryBlueDark,
  },
  paragraph: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
    color: OnboardingColors.secondaryText,
    maxWidth: 324,
    marginBottom: OnboardingSpacing.lg,
  },
  heroStage: {
    width: '100%',
    height: 250,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: OnboardingSpacing.lg,
  },
  ambientGlowOuter: {
    position: 'absolute',
    width: 230,
    height: 230,
    borderRadius: 115,
    backgroundColor: 'rgba(219, 234, 254, 0.6)',
  },
  ambientGlowInner: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(186, 230, 253, 0.4)',
  },
  orbitCenter: {
    width: 150,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  gyroscopeRing1: {
    position: 'absolute',
    width: 130,
    height: 64,
    borderRadius: 64,
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.45)',
    transform: [{ rotate: '25deg' }],
  },
  gyroscopeRing2: {
    position: 'absolute',
    width: 130,
    height: 64,
    borderRadius: 64,
    borderWidth: 1.5,
    borderColor: 'rgba(59, 130, 246, 0.4)',
    transform: [{ rotate: '-40deg' }],
  },
  nucleusSphere: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: OnboardingColors.primaryBlue,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 5,
  },
  innerCoreSource: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: OnboardingColors.primaryBlue,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: OnboardingColors.cyanAccent,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 10,
    elevation: 3,
  },
  floatingPill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: OnboardingRadius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.85)',
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  pillTopLeft: {
    top: 4,
    left: 4,
  },
  pillRight: {
    top: 76,
    right: 0,
  },
  pillBottomLeft: {
    bottom: 14,
    left: 4,
  },
  pillBottomRight: {
    bottom: 8,
    right: 8,
  },
  pillIconBoxBlue: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: OnboardingColors.secondarySurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillIconBoxSky: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#F0F9FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillTextTitle: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: OnboardingColors.primaryText,
  },
  pillTextBold: {
    fontFamily: Fonts.bold,
    fontSize: 12,
    color: OnboardingColors.primaryText,
  },
  pillTextAccent: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    color: OnboardingColors.primaryBlueDark,
  },
  pillTextMuted: {
    fontFamily: Fonts.regular,
    fontSize: 11,
    color: OnboardingColors.secondaryText,
  },
  pillTextSuccess: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: '#0284C7',
  },
  pulseDotCyan: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: OnboardingColors.cyanAccent,
  },
  activeDotCyan: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0284C7',
  },
  featureGrid: {
    width: '100%',
    flexDirection: 'row',
    gap: OnboardingSpacing.sm,
    backgroundColor: 'rgba(241, 245, 249, 0.75)',
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.8)',
    borderRadius: OnboardingRadius.lg,
    padding: OnboardingSpacing.sm,
    marginBottom: OnboardingSpacing.lg,
  },
  featureCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: OnboardingColors.cardBackground,
    borderRadius: OnboardingRadius.md,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.65)',
    shadowColor: OnboardingColors.primaryText,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  featureIcon: {
    marginBottom: 4,
  },
  featureTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: OnboardingColors.primaryText,
  },
  featureSub: {
    fontFamily: Fonts.regular,
    fontSize: 10,
    color: OnboardingColors.mutedText,
    marginTop: 1,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: OnboardingSpacing.xs,
    marginBottom: OnboardingSpacing.md,
  },
  accountText: {
    fontFamily: Fonts.regular,
    fontSize: 13,
    color: OnboardingColors.secondaryText,
  },
  signInLink: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: OnboardingColors.primaryBlueDark,
    textDecorationLine: 'underline',
  },
});
