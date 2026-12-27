import React, { useEffect, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);

interface OnboardingProgressIndicatorProps {
  currentStep: number; // 1-indexed
  totalSteps: number;
  onSelectStep?: (step: number) => void;
}

interface AnimatedPillProps {
  step: number;
  isActive: boolean;
  isDone: boolean;
  activeColor: string;
  doneColor: string;
  idleColor: string;
  prefersReducedMotion: boolean;
  onPress?: () => void;
}

const AnimatedProgressPill: React.FC<AnimatedPillProps> = ({
  step,
  isActive,
  isDone,
  activeColor,
  doneColor,
  idleColor,
  prefersReducedMotion,
  onPress,
}) => {
  const widthAnim = useRef(HAS_ANIMATED ? new Animated.Value(isActive ? 30 : 8) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !widthAnim.current) return;
    const target = isActive ? 30 : 8;
    if (prefersReducedMotion) {
      widthAnim.current.setValue(target);
      return;
    }
    Animated.spring(widthAnim.current, {
      toValue: target,
      stiffness: 280,
      damping: 24,
      mass: 0.85,
      useNativeDriver: false,
    }).start();
  }, [isActive, prefersReducedMotion]);

  const bgColor = isActive ? activeColor : isDone ? doneColor : idleColor;
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' && onPress ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const pillNode =
    HAS_ANIMATED && widthAnim.current ? (
      <Animated.View
        style={[
          styles.dot,
          {
            width: widthAnim.current,
            backgroundColor: bgColor,
          },
        ]}
      />
    ) : (
      <View
        style={[
          styles.dot,
          isActive && styles.dotActive,
          {
            backgroundColor: bgColor,
          },
        ]}
      />
    );

  if (!onPress) {
    return pillNode;
  }

  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={webPointer}
      accessibilityRole="button"
      accessibilityLabel={`Go to onboarding step ${step}`}
      accessibilityState={{ selected: isActive }}
    >
      {pillNode}
    </Pressable>
  );
};

/**
 * Animated expanding-pill progress indicator for LifeOS Onboarding.
 */
export const OnboardingProgressIndicator: React.FC<OnboardingProgressIndicatorProps> = ({
  currentStep,
  totalSteps,
  onSelectStep,
}) => {
  const { colors, prefersReducedMotion } = useTheme();

  return (
    <View
      testID="onboarding-progress-indicator"
      style={styles.row}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: totalSteps, now: currentStep }}
    >
      {Array.from({ length: totalSteps }, (_, idx) => {
        const step = idx + 1;
        return (
          <AnimatedProgressPill
            key={step}
            step={step}
            isActive={step === currentStep}
            isDone={step < currentStep}
            activeColor={colors.accentCyan}
            doneColor={colors.accentBlue}
            idleColor={colors.borderActive}
            prefersReducedMotion={prefersReducedMotion}
            onPress={onSelectStep ? () => onSelectStep(step) : undefined}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  dot: {
    width: 8,
    height: 7,
    borderRadius: 3.5,
  },
  dotActive: {
    width: 30,
  },
});
