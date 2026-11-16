import React, { useState, useRef } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Animated,
  Dimensions,
  Platform,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLifeOS } from '../../context/LifeOSContext';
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
  const initialStep = searchParams?.step ? Math.min(Math.max(parseInt(searchParams.step, 10) || 1, 1), 5) : 1;
  const insets = useSafeAreaInsets();
  const { completeOnboarding, isAuthenticated, allowGuestAuth } = useLifeOS();

  const [currentStep, setCurrentStep] = useState<number>(initialStep);
  const scrollRef = useRef<ScrollView>(null);

  // Transition animation for smooth step changes
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const slideAnim = useRef(new Animated.Value(0)).current;

  const navigateToStep = (nextStep: number, direction: 'forward' | 'backward') => {
    // Animate out
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 120,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: direction === 'forward' ? -20 : 20,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setCurrentStep(nextStep);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      slideAnim.setValue(direction === 'forward' ? 20 : -20);

      // Animate in
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 180,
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
    <View style={styles.root}>
      {/* Background Ambient Radial Glow Accents */}
      <View style={styles.ambientGlowTop} pointerEvents="none" />
      <View style={styles.ambientGlowBottom} pointerEvents="none" />

      {/* Sticky Onboarding Header */}
      <OnboardingHeader onSkip={handleSkip} showSkip={true} />

      {/* Scrollable Screen Content */}
      <ScrollView
        ref={scrollRef}
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 110 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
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
      </ScrollView>

      {/* Sticky Bottom Action Footer */}
      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        {/* 5-Dot Progress Indicator */}
        <OnboardingProgressIndicator
          currentStep={currentStep}
          totalSteps={5}
        />

        {/* Primary CTA Button */}
        <OnboardingPrimaryButton
          label={currentStep === 5 ? 'Get Started' : 'Continue'}
          onPress={handleNext}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    position: 'relative',
  },
  ambientGlowTop: {
    position: 'absolute',
    top: -120,
    alignSelf: 'center',
    width: 380,
    height: 380,
    borderRadius: 190,
    backgroundColor: 'rgba(219, 234, 254, 0.45)',
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -80,
    right: -80,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: 'rgba(186, 230, 253, 0.35)',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 4,
  },
  animatedContainer: {
    width: '100%',
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(226, 232, 240, 0.8)',
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 12,
    zIndex: 50,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 8,
  },
});
