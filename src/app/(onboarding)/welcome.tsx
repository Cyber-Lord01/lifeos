import React, { useRef, useState } from 'react';
import {
  Animated,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { OnboardingHeader } from '../../components/onboarding/OnboardingHeader';
import { OnboardingProgressIndicator } from '../../components/onboarding/OnboardingProgressIndicator';
import { OnboardingPrimaryButton } from '../../components/onboarding/OnboardingPrimaryButton';
import { WelcomeScreen } from '../../components/onboarding/screens/WelcomeScreen';
import { TasksScreen } from '../../components/onboarding/screens/TasksScreen';
import { CalendarScreen } from '../../components/onboarding/screens/CalendarScreen';
import { FinancesScreen } from '../../components/onboarding/screens/FinancesScreen';
import { CopilotScreen } from '../../components/onboarding/screens/CopilotScreen';

export default function OnboardingMainScreen() {
  const router = useRouter();
  const searchParams = useLocalSearchParams<{ step?: string }>();
  const initialStep = searchParams?.step
    ? Math.min(Math.max(parseInt(searchParams.step, 10) || 1, 1), 5)
    : 1;
  const insets = useSafeAreaInsets();
  const { completeOnboarding, isAuthenticated, allowGuestAuth } = useLifeOS();
  const { colors, radii, space, shadows, isDesktop, motionDuration } = useTheme();

  const [currentStep, setCurrentStep] = useState<number>(initialStep);
  const scrollRef = useRef<ScrollView>(null);

  // Transition animation for smooth step changes
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const slideAnim = useRef(new Animated.Value(0)).current;

  const navigateToStep = (nextStep: number, direction: 'forward' | 'backward') => {
    const outDuration = motionDuration(120);
    const inDuration = motionDuration(180);

    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: outDuration,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: direction === 'forward' ? -20 : 20,
        duration: outDuration,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setCurrentStep(nextStep);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      slideAnim.setValue(direction === 'forward' ? 20 : -20);

      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: inDuration,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: inDuration,
          useNativeDriver: true,
        }),
      ]).start();
    });
  };

  const handleNext = () => {
    if (currentStep < 5) {
      navigateToStep(currentStep + 1, 'forward');
    } else {
      handleComplete();
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      navigateToStep(currentStep - 1, 'backward');
    }
  };

  const handleComplete = async () => {
    await completeOnboarding();
    if (isAuthenticated) {
      router.replace('/(tabs)');
    } else {
      router.replace('/(auth)/login');
    }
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

  return (
    <View style={[styles.root, { backgroundColor: colors.backgroundPrimary }]}>
      {/* Background Ambient Radial Glow Accents */}
      <View
        style={[styles.ambientGlowTop, { backgroundColor: colors.cyanTint }]}
        pointerEvents="none"
      />
      <View
        style={[styles.ambientGlowBottom, { backgroundColor: colors.violetTint }]}
        pointerEvents="none"
      />

      {/* Sticky Onboarding Header */}
      <OnboardingHeader onSkip={handleSkip} showSkip={true} />

      {/* Scrollable Screen Content */}
      <ScrollView
        ref={scrollRef}
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 120 },
          isDesktop ? styles.scrollContentDesktop : undefined,
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[
            styles.slideFrame,
            isDesktop
              ? [
                  shadows.elevated,
                  {
                    maxWidth: 640,
                    backgroundColor: colors.surfacePrimary,
                    borderWidth: 1,
                    borderColor: colors.borderSubtle,
                    borderRadius: radii.dialog,
                    paddingVertical: space.space5,
                    marginVertical: space.space5,
                  },
                ]
              : undefined,
          ]}
        >
          <Animated.View
            style={[
              styles.animatedContainer,
              {
                opacity: fadeAnim,
                transform: [{ translateX: slideAnim }],
              },
            ]}
          >
            {currentStep === 1 && <WelcomeScreen onSignInPress={handleSignIn} />}
            {currentStep === 2 && <TasksScreen onBack={handleBack} />}
            {currentStep === 3 && <CalendarScreen onBack={handleBack} />}
            {currentStep === 4 && <FinancesScreen onBack={handleBack} />}
            {currentStep === 5 && <CopilotScreen onBack={handleBack} />}
          </Animated.View>
        </View>
      </ScrollView>

      {/* Sticky Bottom Action Footer */}
      <View
        style={[
          styles.footer,
          {
            paddingBottom: Math.max(insets.bottom, 16),
            backgroundColor: colors.surfaceFloating,
            borderTopColor: colors.borderSubtle,
            shadowColor: colors.shadowColor,
          },
        ]}
      >
        <View style={[styles.footerInner, isDesktop ? styles.footerInnerDesktop : undefined]}>
          {/* 5-Dot Progress Indicator */}
          <OnboardingProgressIndicator currentStep={currentStep} totalSteps={5} />

          {/* Primary CTA Button */}
          <OnboardingPrimaryButton
            label={currentStep === 5 ? 'Get Started' : 'Continue'}
            onPress={handleNext}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
  },
  ambientGlowTop: {
    position: 'absolute',
    top: -120,
    alignSelf: 'center',
    width: 380,
    height: 380,
    borderRadius: 190,
    opacity: 0.75,
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -80,
    right: -80,
    width: 320,
    height: 320,
    borderRadius: 160,
    opacity: 0.7,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 4,
  },
  scrollContentDesktop: {
    paddingHorizontal: 24,
    justifyContent: 'center',
  },
  slideFrame: {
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
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    zIndex: 50,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 8,
  },
  footerInner: {
    width: '100%',
    gap: 12,
    alignSelf: 'center',
  },
  footerInnerDesktop: {
    maxWidth: 640,
  },
});
