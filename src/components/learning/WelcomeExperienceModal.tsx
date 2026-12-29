import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import * as SafeAreaContext from 'react-native-safe-area-context';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Home,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLearning } from '../../context/LearningContext';
import { LifeOSLogoMark } from '../common/LifeOSLogoMark';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const CAPABILITIES = [
  {
    id: 'cap-home',
    title: 'Daily Overview',
    description: 'Focus count, morning briefing, and priority tasks on one calm screen.',
    icon: Home,
  },
  {
    id: 'cap-tasks',
    title: 'Tasks & Calendar',
    description: 'Routines with alarm chimes plus conflict-aware Day, Week, and Month views.',
    icon: Calendar,
  },
  {
    id: 'cap-finance',
    title: 'Finance & Bills',
    description: 'Track spending, income, weekly pace, budgets, and recurring bills.',
    icon: Wallet,
  },
  {
    id: 'cap-copilot',
    title: 'AI Copilot',
    description: 'Plans with you and always asks for confirmation before changing records.',
    icon: Sparkles,
  },
] as const;

export const WelcomeExperienceModal: React.FC = () => {
  const { colors, fonts, isDark, prefersReducedMotion, motionDuration } = useTheme();
  const {
    welcomeVisible,
    dismissWelcome,
    startFromWelcome,
    openHelpCentre,
  } = useLearning();

  const insets =
    typeof SafeAreaContext.useSafeAreaInsets === 'function'
      ? SafeAreaContext.useSafeAreaInsets()
      : { top: 0, bottom: 0, left: 0, right: 0 };

  const [step, setStep] = useState<1 | 2>(1);
  const scaleAnim = useRef(HAS_ANIMATED ? new Animated.Value(0.95) : null);
  const opacityAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (welcomeVisible) {
      setStep(1);
    }
  }, [welcomeVisible]);

  useEffect(() => {
    if (!welcomeVisible || !HAS_ANIMATED || !scaleAnim.current || !opacityAnim.current) {
      return;
    }
    if (prefersReducedMotion) {
      scaleAnim.current.setValue(1);
      opacityAnim.current.setValue(1);
      return;
    }
    scaleAnim.current.setValue(0.95);
    opacityAnim.current.setValue(0);
    Animated.parallel([
      Animated.timing(opacityAnim.current, {
        toValue: 1,
        duration: motionDuration(220),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(scaleAnim.current, {
        toValue: 1,
        stiffness: 260,
        damping: 24,
        mass: 0.85,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  }, [welcomeVisible, step, prefersReducedMotion, motionDuration]);

  if (!welcomeVisible) return null;

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const glassFill = isDark ? 'rgba(21, 23, 27, 0.90)' : 'rgba(251, 251, 253, 0.92)';
  const glassBorder = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.08)';
  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(28px) saturate(190%)',
          WebkitBackdropFilter: 'blur(28px) saturate(190%)',
          boxShadow: isDark
            ? '0 24px 64px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255,255,255,0.16)'
            : '0 24px 64px rgba(15, 23, 42, 0.22), inset 0 1px 0 rgba(255,255,255,0.98)',
        } as unknown as ViewStyle)
      : undefined;

  const cardInner = (
    <View
      testID="welcome-experience-modal"
      style={[
        styles.card,
        {
          backgroundColor: glassFill,
          borderColor: glassBorder,
        },
        webGlass,
      ]}
    >
      {/* Top Row: Step pill + Skip/Close */}
      <View style={styles.topRow}>
        <View
          style={[
            styles.stepBadge,
            { backgroundColor: colors.blueTint },
          ]}
        >
          <Text
            style={[
              styles.stepBadgeText,
              { fontFamily: fonts.semiBold, color: colors.accentBlue },
            ]}
          >
            {step === 1 ? 'Welcome · 1 of 2' : 'Get Started · 2 of 2'}
          </Text>
        </View>

        <Pressable
          testID="welcome-skip-btn"
          onPress={() => dismissWelcome(true)}
          accessibilityRole="button"
          accessibilityLabel="Skip welcome introduction"
          hitSlop={10}
          style={({ pressed }) => [
            styles.skipBtn,
            { backgroundColor: colors.surfaceSecondary },
            webPointer,
            pressed && styles.pressed,
          ]}
        >
          <Text
            style={[
              styles.skipText,
              { fontFamily: fonts.medium, color: colors.textSecondary },
            ]}
          >
            Skip
          </Text>
          <X size={14} color={colors.textSecondary} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollBody}
      >
        {step === 1 ? (
          <>
            <View style={styles.heroCenter}>
              <View style={styles.logoWrap}>
                <LifeOSLogoMark size={54} />
              </View>
              <Text
                style={[
                  styles.title,
                  { fontFamily: fonts.bold, color: colors.textPrimary },
                ]}
              >
                Welcome to LifeOS
              </Text>
              <Text
                style={[
                  styles.subtitle,
                  { fontFamily: fonts.regular, color: colors.textSecondary },
                ]}
              >
                Everything you need to plan your day, protect your time, and stay on top of money — in one calm workspace.
              </Text>
            </View>

            <View style={styles.capGrid}>
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <View
                    key={cap.id}
                    style={[
                      styles.capCard,
                      {
                        backgroundColor: colors.surfaceSecondary,
                        borderColor: colors.borderSubtle,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.capIconWrap,
                        { backgroundColor: colors.blueTint },
                      ]}
                    >
                      <Icon size={16} color={colors.accentBlue} strokeWidth={2.1} />
                    </View>
                    <View style={styles.capTextCol}>
                      <Text
                        style={[
                          styles.capTitle,
                          { fontFamily: fonts.semiBold, color: colors.textPrimary },
                        ]}
                      >
                        {cap.title}
                      </Text>
                      <Text
                        style={[
                          styles.capDesc,
                          { fontFamily: fonts.regular, color: colors.textSecondary },
                        ]}
                      >
                        {cap.description}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </>
        ) : (
          <View style={styles.choiceBody}>
            <View style={styles.heroCenter}>
              <Text
                style={[
                  styles.title,
                  { fontFamily: fonts.bold, color: colors.textPrimary },
                ]}
              >
                How would you like to start?
              </Text>
              <Text
                style={[
                  styles.subtitle,
                  { fontFamily: fonts.regular, color: colors.textSecondary },
                ]}
              >
                Practice steps run in an isolated sandbox — nothing fake is ever saved to your account. You can reopen guides anytime from the ? button.
              </Text>
            </View>

            <Pressable
              testID="welcome-start-walkthrough-btn"
              onPress={() => startFromWelcome('dashboard')}
              accessibilityRole="button"
              accessibilityLabel="Start interactive walkthrough"
              style={({ pressed }) => [
                styles.optionCard,
                {
                  backgroundColor: colors.blueTint,
                  borderColor: colors.accentBlue,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.optionIcon, { backgroundColor: colors.accentBlue }]}>
                <CheckCircle2 size={18} color="#FFFFFF" strokeWidth={2.2} />
              </View>
              <View style={styles.capTextCol}>
                <Text
                  style={[
                    styles.optionTitle,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  Start Interactive Walkthrough
                </Text>
                <Text
                  style={[
                    styles.capDesc,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  Begin with a 2-minute hands-on Home Dashboard guide.
                </Text>
              </View>
              <ArrowRight size={17} color={colors.accentBlue} strokeWidth={2.2} />
            </Pressable>

            <Pressable
              testID="welcome-open-guides-btn"
              onPress={() => openHelpCentre({ tab: 'guides' })}
              accessibilityRole="button"
              accessibilityLabel="Browse module guides"
              style={({ pressed }) => [
                styles.optionCard,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.optionIcon,
                  { backgroundColor: colors.surfacePrimary },
                ]}
              >
                <BookOpen size={18} color={colors.textPrimary} strokeWidth={2.1} />
              </View>
              <View style={styles.capTextCol}>
                <Text
                  style={[
                    styles.optionTitle,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  Browse Module Guides
                </Text>
                <Text
                  style={[
                    styles.capDesc,
                    { fontFamily: fonts.regular, color: colors.textSecondary },
                  ]}
                >
                  Pick Tasks, Calendar, Finance, Copilot, or FAQs right away.
                </Text>
              </View>
              <ArrowRight size={17} color={colors.textMuted} strokeWidth={2.1} />
            </Pressable>
          </View>
        )}
      </ScrollView>

      {/* Footer CTAs */}
      <View style={[styles.footer, { borderTopColor: colors.borderSubtle }]}>
        {step === 1 ? (
          <Pressable
            testID="welcome-continue-btn"
            onPress={() => setStep(2)}
            accessibilityRole="button"
            accessibilityLabel="Continue"
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: colors.accentCyan },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <Text
              style={[
                styles.primaryBtnText,
                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
              ]}
            >
              Continue
            </Text>
            <ArrowRight size={16} color={colors.onAccentCyan} strokeWidth={2.3} />
          </Pressable>
        ) : (
          <View style={styles.footerRow}>
            <Pressable
              onPress={() => setStep(1)}
              accessibilityRole="button"
              accessibilityLabel="Back to overview"
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.secondaryBtnText,
                  { fontFamily: fonts.medium, color: colors.textPrimary },
                ]}
              >
                Back
              </Text>
            </Pressable>
            <Pressable
              testID="welcome-explore-app-btn"
              onPress={() => dismissWelcome(false)}
              accessibilityRole="button"
              accessibilityLabel="Go straight to app"
              style={({ pressed }) => [
                styles.primaryBtn,
                { flex: 1, backgroundColor: colors.accentCyan },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.primaryBtnText,
                  { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                ]}
              >
                Go Straight to App
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );

  return (
    <View
      style={[
        styles.backdrop,
        {
          backgroundColor: colors.overlayBackdrop,
          paddingTop: Math.max(insets.top, 16),
          paddingBottom: Math.max(insets.bottom, 16),
          paddingLeft: Math.max(insets.left, 16),
          paddingRight: Math.max(insets.right, 16),
        },
      ]}
    >
      {HAS_ANIMATED && scaleAnim.current && opacityAnim.current && !prefersReducedMotion ? (
        <Animated.View
          style={[
            styles.animWrap,
            {
              opacity: opacityAnim.current,
              transform: [{ scale: scaleAnim.current }],
            },
          ]}
        >
          {cardInner}
        </Animated.View>
      ) : (
        <View style={styles.animWrap}>{cardInner}</View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 9990,
    elevation: 9990,
    alignItems: 'center',
    justifyContent: 'center',
  },
  animWrap: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '92%',
  },
  card: {
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 8,
  },
  stepBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  stepBadgeText: {
    fontSize: 11.5,
  },
  skipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  skipText: {
    fontSize: 12.5,
  },
  scrollBody: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 16,
  },
  heroCenter: {
    alignItems: 'center',
    gap: 8,
  },
  logoWrap: {
    marginBottom: 4,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 360,
  },
  capGrid: {
    gap: 10,
  },
  capCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  capIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  capTextCol: {
    flex: 1,
    gap: 2,
  },
  capTitle: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  capDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  choiceBody: {
    gap: 14,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  optionIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  footer: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 999,
    paddingHorizontal: 18,
  },
  primaryBtnText: {
    fontSize: 14.5,
  },
  secondaryBtn: {
    height: 46,
    borderRadius: 999,
    paddingHorizontal: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
});
