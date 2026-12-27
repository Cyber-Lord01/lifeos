import React, { useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, ChevronLeft, Sparkles } from 'lucide-react-native';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { OnboardingProgressIndicator } from '../../components/onboarding/OnboardingProgressIndicator';
import { OnboardingAmbientBackdrop } from '../../components/onboarding/OnboardingGlassPrimitives';
import type { AmbientHaloTone } from '../../components/ui/AmbientHalo';
import { WelcomeScreen } from '../../components/onboarding/screens/WelcomeScreen';
import { TasksScreen } from '../../components/onboarding/screens/TasksScreen';
import { CalendarScreen } from '../../components/onboarding/screens/CalendarScreen';
import { FinancesScreen } from '../../components/onboarding/screens/FinancesScreen';
import { CopilotScreen } from '../../components/onboarding/screens/CopilotScreen';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.timing === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);

const HAS_PAN_RESPONDER = Boolean(PanResponder && typeof PanResponder.create === 'function');
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const STEP_HALOS: Record<number, { primary: AmbientHaloTone; secondary: AmbientHaloTone }> = {
  1: { primary: 'blue', secondary: 'violet' },
  2: { primary: 'teal', secondary: 'blue' },
  3: { primary: 'blue', secondary: 'cyan' },
  4: { primary: 'teal', secondary: 'violet' },
  5: { primary: 'violet', secondary: 'blue' },
};

export default function OnboardingMainScreen() {
  const router = useRouter();
  const searchParams = useLocalSearchParams<{ step?: string }>();
  const initialStep = searchParams?.step
    ? Math.min(Math.max(parseInt(searchParams.step, 10) || 1, 1), 5)
    : 1;
  const insets = useSafeAreaInsets();
  const { completeOnboarding, isAuthenticated, allowGuestAuth } = useLifeOS();
  const { colors, fonts, radii, shadows, isDesktop, motionDuration, prefersReducedMotion } =
    useTheme();

  const [currentStep, setCurrentStep] = useState<number>(initialStep);
  const currentStepRef = useRef<number>(initialStep);
  currentStepRef.current = currentStep;

  const isTransitioningRef = useRef(false);
  const scrollRef = useRef<ScrollView>(null);

  const fadeAnim = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const slideAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const scaleAnim = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  const navigateToStep = (nextStep: number, direction: 'forward' | 'backward') => {
    if (nextStep < 1 || nextStep > 5 || nextStep === currentStepRef.current) return;

    if (
      !HAS_ANIMATED ||
      prefersReducedMotion ||
      !fadeAnim.current ||
      !slideAnim.current ||
      !scaleAnim.current
    ) {
      setCurrentStep(nextStep);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      return;
    }

    if (isTransitioningRef.current) return;
    isTransitioningRef.current = true;

    const outDuration = motionDuration(150);
    const inDuration = motionDuration(280);
    const easeOutCubic =
      Easing && typeof Easing.out === 'function' && Easing.cubic
        ? Easing.out(Easing.cubic)
        : undefined;

    Animated.parallel([
      Animated.timing(fadeAnim.current, {
        toValue: 0,
        duration: outDuration,
        easing: easeOutCubic,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(slideAnim.current, {
        toValue: direction === 'forward' ? -34 : 34,
        duration: outDuration,
        easing: easeOutCubic,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(scaleAnim.current, {
        toValue: 0.965,
        duration: outDuration,
        easing: easeOutCubic,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(() => {
      setCurrentStep(nextStep);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      slideAnim.current!.setValue(direction === 'forward' ? 34 : -34);
      scaleAnim.current!.setValue(0.965);

      Animated.parallel([
        Animated.timing(fadeAnim.current!, {
          toValue: 1,
          duration: inDuration,
          easing: easeOutCubic,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(slideAnim.current!, {
          toValue: 0,
          stiffness: 230,
          damping: 24,
          mass: 0.9,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(scaleAnim.current!, {
          toValue: 1,
          stiffness: 230,
          damping: 24,
          mass: 0.9,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(() => {
        isTransitioningRef.current = false;
      });
    });
  };

  const handleComplete = async () => {
    await completeOnboarding();
    if (isAuthenticated) {
      router.replace('/(tabs)');
    } else {
      router.replace('/(auth)/login');
    }
  };

  const handleNext = () => {
    if (currentStepRef.current < 5) {
      navigateToStep(currentStepRef.current + 1, 'forward');
    } else {
      handleComplete();
    }
  };

  const handleBack = () => {
    if (currentStepRef.current > 1) {
      navigateToStep(currentStepRef.current - 1, 'backward');
    }
  };

  const handleSelectStep = (targetStep: number) => {
    if (targetStep === currentStepRef.current) return;
    navigateToStep(targetStep, targetStep > currentStepRef.current ? 'forward' : 'backward');
  };

  const handleSkip = async () => {
    await completeOnboarding();
    if (isAuthenticated) {
      router.replace('/(tabs)');
    } else {
      router.replace('/(auth)/login');
    }
  };

  const handleSignIn = () => {
    allowGuestAuth(true);
    router.push('/(auth)/login');
  };

  /**
   * Deliberate horizontal swipe gesture between onboarding screens.
   * Only activates when horizontal displacement clearly exceeds vertical scroll intent.
   */
  const panResponder = useMemo(() => {
    if (!HAS_PAN_RESPONDER) return null;
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        Math.abs(gesture.dx) > 22 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dx < -50 && currentStepRef.current < 5) {
          navigateToStep(currentStepRef.current + 1, 'forward');
        } else if (gesture.dx > 50 && currentStepRef.current > 1) {
          navigateToStep(currentStepRef.current - 1, 'backward');
        }
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefersReducedMotion]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const haloConfig = STEP_HALOS[currentStep] ?? STEP_HALOS[1];

  const slideBody = (
    <View style={styles.animatedContainer}>
      {currentStep === 1 && <WelcomeScreen onSignInPress={handleSignIn} />}
      {currentStep === 2 && <TasksScreen onBack={handleBack} />}
      {currentStep === 3 && <CalendarScreen onBack={handleBack} />}
      {currentStep === 4 && <FinancesScreen onBack={handleBack} />}
      {currentStep === 5 && <CopilotScreen onBack={handleBack} />}
    </View>
  );

  return (
    <View
      testID="onboarding-root"
      style={[
        styles.root,
        {
          backgroundColor: colors.backgroundPrimary,
          paddingTop: Math.max(insets.top, 12),
        },
      ]}
    >
      {/* Subtle Studio Ambient Lighting Layer */}
      <OnboardingAmbientBackdrop tone={haloConfig.primary} secondaryTone={haloConfig.secondary} />

      {/* Minimal Top Bar: Animated Pill Progress + Step Counter + Skip */}
      <View style={[styles.topBar, isDesktop && styles.centeredMax]}>
        <OnboardingProgressIndicator
          currentStep={currentStep}
          totalSteps={5}
          onSelectStep={handleSelectStep}
        />

        {currentStep < 5 ? (
          <Pressable
            testID="onboarding-skip-btn"
            onPress={handleSkip}
            style={({ pressed }) => [styles.skipBtn, webPointer, pressed && { opacity: 0.65 }]}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
            hitSlop={10}
          >
            <Text style={[styles.skipText, { fontFamily: fonts.semiBold, color: colors.textMuted }]}>
              Skip
            </Text>
          </Pressable>
        ) : (
          <View style={styles.skipSpacer} />
        )}
      </View>

      {/* Cinematic Motion Stage with Horizontal Swipe Support */}
      <ScrollView
        ref={scrollRef}
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 108 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        {...(panResponder ? panResponder.panHandlers : {})}
      >
        <View style={[styles.slideWrap, isDesktop && styles.centeredMax]}>
          {HAS_ANIMATED && fadeAnim.current && slideAnim.current && scaleAnim.current ? (
            <Animated.View
              style={{
                width: '100%',
                opacity: fadeAnim.current,
                transform: [{ translateX: slideAnim.current }, { scale: scaleAnim.current }],
              }}
            >
              {slideBody}
            </Animated.View>
          ) : (
            slideBody
          )}
        </View>
      </ScrollView>

      {/* Bottom-Pinned Minimal Matte CTA Dock */}
      <View
        pointerEvents="box-none"
        style={[
          styles.footer,
          {
            paddingBottom: Math.max(insets.bottom, 18),
          },
        ]}
      >
        <View style={[styles.footerInner, isDesktop && styles.centeredMax]}>
          {currentStep > 1 ? (
            <Pressable
              testID="onboarding-back-btn"
              onPress={handleBack}
              style={({ pressed }) => [
                styles.backCircle,
                shadows.subtle,
                {
                  backgroundColor: colors.surfacePrimary,
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Previous step"
              hitSlop={8}
            >
              <ChevronLeft size={20} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
          ) : null}

          <Pressable
            testID="onboarding-primary-cta"
            onPress={handleNext}
            style={({ pressed }) => [
              styles.primaryCta,
              shadows.floating,
              {
                backgroundColor: colors.accentCyan,
                borderRadius: radii.pill,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={currentStep === 5 ? 'Get Started' : 'Continue'}
          >
            {currentStep === 5 ? (
              <Sparkles size={16} color={colors.onAccentCyan} strokeWidth={2.2} />
            ) : null}
            <Text
              style={[
                styles.primaryCtaText,
                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
              ]}
            >
              {currentStep === 5 ? 'Get Started' : 'Continue'}
            </Text>
            <ArrowRight size={17} color={colors.onAccentCyan} strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  centeredMax: {
    maxWidth: 640,
    alignSelf: 'center',
    width: '100%',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingVertical: 10,
    zIndex: 4,
  },
  skipBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  skipText: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  skipSpacer: {
    width: 42,
  },
  scrollView: {
    flex: 1,
    zIndex: 2,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingTop: 4,
  },
  slideWrap: {
    width: '100%',
    alignSelf: 'center',
  },
  animatedContainer: {
    width: '100%',
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    zIndex: 5,
  },
  footerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  backCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryCta: {
    flex: 1,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryCtaText: {
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  pressed: {
    opacity: 0.86,
    transform: [{ scale: 0.97 }],
  },
});
