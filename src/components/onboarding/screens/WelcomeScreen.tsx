import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  Bot,
  CheckCircle2,
  CreditCard,
  LayoutDashboard,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react-native';
import { OnboardingRadius, OnboardingSpacing } from '../../../constants/onboardingTheme';
import { useTheme } from '../../../context/ThemeContext';

interface WelcomeScreenProps {
  onSignInPress: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onSignInPress }) => {
  const {
    colors,
    fonts,
    typography,
    radii,
    shadows,
    getModuleAccent,
    prefersReducedMotion,
  } = useTheme();

  const tasksAccent = getModuleAccent('tasks');
  const copilotAccent = getModuleAccent('copilot');

  // Floating animations for the 4 orbit pills
  const floatAnim1 = useRef(new Animated.Value(0)).current;
  const floatAnim2 = useRef(new Animated.Value(0)).current;
  const floatAnim3 = useRef(new Animated.Value(0)).current;
  const floatAnim4 = useRef(new Animated.Value(0)).current;

  // Pulse animation for core sphere
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (prefersReducedMotion) {
      floatAnim1.setValue(0);
      floatAnim2.setValue(0);
      floatAnim3.setValue(0);
      floatAnim4.setValue(0);
      pulseAnim.setValue(1);
      return;
    }

    const createFloatingLoop = (val: Animated.Value, duration: number, delay: number) => {
      return Animated.loop(
        Animated.sequence([
          Animated.timing(val, {
            toValue: 1,
            duration,
            delay,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: -1,
            duration,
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
  }, [floatAnim1, floatAnim2, floatAnim3, floatAnim4, pulseAnim, prefersReducedMotion]);

  const translateY1 = floatAnim1.interpolate({ inputRange: [-1, 1], outputRange: [-5, 5] });
  const translateY2 = floatAnim2.interpolate({ inputRange: [-1, 1], outputRange: [-6, 6] });
  const translateY3 = floatAnim3.interpolate({ inputRange: [-1, 1], outputRange: [-4, 4] });
  const translateY4 = floatAnim4.interpolate({ inputRange: [-1, 1], outputRange: [-5, 5] });

  const pillSurfaceStyle = [
    shadows.subtle,
    styles.floatingPill,
    {
      backgroundColor: colors.surfaceSecondary,
      borderColor: colors.borderSubtle,
      borderRadius: radii.pill,
    },
  ];

  return (
    <View style={styles.container}>
      {/* 1. Brand Identity & Category Badge */}
      <View
        style={[
          styles.highlightChip,
          {
            backgroundColor: colors.cyanTint,
            borderColor: colors.borderActive,
            borderRadius: radii.pill,
          },
        ]}
      >
        <Zap size={14} color={colors.accentCyan} strokeWidth={2.4} />
        <Text
          style={[
            styles.chipText,
            {
              fontFamily: fonts.semiBold,
              color: colors.accentCyan,
            },
          ]}
        >
          INTELLIGENT ARCHITECTURE
        </Text>
      </View>

      {/* 2. Main Headline */}
      <Text
        style={[
          styles.headline,
          {
            fontFamily: fonts.bold,
            color: colors.textPrimary,
          },
        ]}
      >
        Your Life.{'\n'}
        <Text style={{ color: colors.accentCyan }}>Better Organised.</Text>
      </Text>

      {/* 3. Supporting Description */}
      <Text
        style={[
          styles.paragraph,
          {
            fontFamily: fonts.regular,
            color: colors.textSecondary,
          },
        ]}
      >
        Meet LifeOS, your personal space to organise your tasks, manage your time,
        and take control of your everyday life.
      </Text>

      {/* 4. Main Visual: Ambient Orbit Gyroscope Stage */}
      <View style={styles.heroStage}>
        <View style={[styles.ambientGlowOuter, { backgroundColor: colors.cyanTint }]} />
        <View style={[styles.ambientGlowInner, { backgroundColor: colors.violetTint }]} />

        {/* Lightweight Constellation SVG */}
        <Svg style={StyleSheet.absoluteFill} fill="none">
          <Circle cx="15%" cy="22%" r="2" fill={colors.accentCyan} opacity={0.75} />
          <Circle cx="85%" cy="24%" r="1.5" fill={colors.accentViolet} opacity={0.7} />
          <Circle cx="78%" cy="78%" r="2" fill={colors.accentCyan} opacity={0.75} />
          <Circle cx="20%" cy="80%" r="1.5" fill={colors.textMuted} opacity={0.45} />
          <Path
            d="M 50 60 Q 180 120 310 85"
            stroke={colors.borderActive}
            strokeWidth="1"
            strokeDasharray="4 6"
            opacity={0.55}
          />
          <Path
            d="M 70 210 Q 190 180 320 205"
            stroke={colors.borderSubtle}
            strokeWidth="1"
            strokeDasharray="3 5"
            opacity={0.7}
          />
        </Svg>

        {/* Central Gyroscope & Glowing Nucleus Sphere */}
        <View style={styles.orbitCenter}>
          <View style={[styles.gyroscopeRing1, { borderColor: colors.borderActive }]} />
          <View style={[styles.gyroscopeRing2, { borderColor: colors.surfaceIntelligenceBorder }]} />

          <Animated.View
            style={[
              shadows.intelligenceGlow,
              styles.nucleusSphere,
              {
                backgroundColor: colors.surfaceSecondary,
                borderColor: colors.borderActive,
                transform: [{ scale: pulseAnim }],
              },
            ]}
          >
            <View
              style={[
                styles.innerCoreSource,
                {
                  backgroundColor: colors.accentCyan,
                  shadowColor: colors.accentCyan,
                },
              ]}
            >
              <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
                <Path
                  d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.26-8-12.356-8-5.096 0-5.096 8 0 8 5.096 0 7.261-8 12.356-8Z"
                  stroke={colors.onAccentCyan}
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
            ...pillSurfaceStyle,
            styles.pillTopLeft,
            { transform: [{ translateY: translateY1 }] },
          ]}
        >
          <View style={[styles.pillIconBox, { backgroundColor: colors.cyanTint }]}>
            <CheckCircle2 size={13} color={colors.accentCyan} strokeWidth={2.4} />
          </View>
          <Text style={[styles.pillTextTitle, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
            Roadmap
          </Text>
          <Text
            style={[
              styles.pillTextAccent,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.accentCyan },
            ]}
          >
            11:30 AM
          </Text>
        </Animated.View>

        {/* Floating Mini Pill 2: Right (Design Sprint) */}
        <Animated.View
          style={[
            ...pillSurfaceStyle,
            styles.pillRight,
            { transform: [{ translateY: translateY2 }] },
          ]}
        >
          <View style={[styles.pulseDotCyan, { backgroundColor: colors.accentCyan }]} />
          <Text style={[styles.pillTextTitle, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
            Design Sprint
          </Text>
          <Text
            style={[
              styles.pillTextMuted,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textSecondary },
            ]}
          >
            1h left
          </Text>
        </Animated.View>

        {/* Floating Mini Pill 3: Bottom-Left (Spending Telemetry) */}
        <Animated.View
          style={[
            ...pillSurfaceStyle,
            styles.pillBottomLeft,
            { transform: [{ translateY: translateY3 }] },
          ]}
        >
          <View style={[styles.pillIconBox, { backgroundColor: colors.blueTint }]}>
            <CreditCard size={13} color={colors.accentBlue} strokeWidth={2.4} />
          </View>
          <Text
            style={[
              styles.pillTextBold,
              typography.tabular,
              { fontFamily: fonts.bold, color: colors.textPrimary },
            ]}
          >
            $42.50
          </Text>
          <Text style={[styles.pillTextSuccess, { fontFamily: fonts.medium, color: tasksAccent.primary }]}>
            On track
          </Text>
        </Animated.View>

        {/* Floating Mini Pill 4: Bottom-Right (AI Copilot Status) */}
        <Animated.View
          style={[
            ...pillSurfaceStyle,
            styles.pillBottomRight,
            { transform: [{ translateY: translateY4 }] },
          ]}
        >
          <View style={[styles.pillIconBox, { backgroundColor: copilotAccent.tint }]}>
            <Sparkles size={13} color={copilotAccent.primary} strokeWidth={2.4} />
          </View>
          <Text style={[styles.pillTextTitle, { fontFamily: fonts.medium, color: colors.textPrimary }]}>
            Copilot Ready
          </Text>
          <View style={[styles.activeDotCyan, { backgroundColor: colors.accentCyan }]} />
        </Animated.View>
      </View>

      {/* 5. Feature Peek 3-Grid */}
      <View
        style={[
          styles.featureGrid,
          {
            backgroundColor: colors.backgroundSecondary,
            borderColor: colors.borderSubtle,
            borderRadius: radii.card,
          },
        ]}
      >
        <View
          style={[
            styles.featureCard,
            {
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.borderSubtle,
              borderRadius: radii.control,
            },
          ]}
        >
          <LayoutDashboard size={20} color={colors.accentCyan} strokeWidth={2} style={styles.featureIcon} />
          <Text style={[styles.featureTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            Unified
          </Text>
          <Text style={[styles.featureSub, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            All-in-one
          </Text>
        </View>

        <View
          style={[
            styles.featureCard,
            {
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.borderSubtle,
              borderRadius: radii.control,
            },
          ]}
        >
          <Bot size={20} color={copilotAccent.primary} strokeWidth={2} style={styles.featureIcon} />
          <Text style={[styles.featureTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            Proactive
          </Text>
          <Text style={[styles.featureSub, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            AI Co-pilot
          </Text>
        </View>

        <View
          style={[
            styles.featureCard,
            {
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.borderSubtle,
              borderRadius: radii.control,
            },
          ]}
        >
          <ShieldCheck size={20} color={tasksAccent.primary} strokeWidth={2} style={styles.featureIcon} />
          <Text style={[styles.featureTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
            Private
          </Text>
          <Text style={[styles.featureSub, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            On-device
          </Text>
        </View>
      </View>

      {/* 6. Secondary Account Prompt */}
      <View style={styles.accountRow}>
        <Text style={[styles.accountText, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
          Already have an account?
        </Text>
        <Pressable
          onPress={onSignInPress}
          hitSlop={{ top: 10, bottom: 10, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Sign In to existing account"
        >
          <Text style={[styles.signInLink, { fontFamily: fonts.semiBold, color: colors.accentCyan }]}>
            Sign In
          </Text>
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
    borderWidth: 1,
    marginBottom: OnboardingSpacing.md,
  },
  chipText: {
    fontSize: 11,
    letterSpacing: 1.1,
  },
  headline: {
    fontSize: 27,
    lineHeight: 35,
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: OnboardingSpacing.sm,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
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
  },
  ambientGlowInner: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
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
    transform: [{ rotate: '25deg' }],
  },
  gyroscopeRing2: {
    position: 'absolute',
    width: 130,
    height: 64,
    borderRadius: 64,
    borderWidth: 1.5,
    transform: [{ rotate: '-40deg' }],
  },
  nucleusSphere: {
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerCoreSource: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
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
    borderWidth: 1,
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
  pillIconBox: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillTextTitle: {
    fontSize: 12,
  },
  pillTextBold: {
    fontSize: 12,
  },
  pillTextAccent: {
    fontSize: 11,
  },
  pillTextMuted: {
    fontSize: 11,
  },
  pillTextSuccess: {
    fontSize: 11,
  },
  pulseDotCyan: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  activeDotCyan: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  featureGrid: {
    width: '100%',
    flexDirection: 'row',
    gap: OnboardingSpacing.sm,
    borderWidth: 1,
    padding: OnboardingSpacing.sm,
    marginBottom: OnboardingSpacing.lg,
  },
  featureCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderWidth: 1,
  },
  featureIcon: {
    marginBottom: 4,
  },
  featureTitle: {
    fontSize: 12,
  },
  featureSub: {
    fontSize: 10,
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
    fontSize: 13,
  },
  signInLink: {
    fontSize: 13,
    textDecorationLine: 'underline',
  },
});
