import React from 'react';
import { View, StyleSheet } from 'react-native';

interface OnboardingProgressIndicatorProps {
  currentStep: number; // 1 to 5
  totalSteps?: number;
}

export const OnboardingProgressIndicator: React.FC<OnboardingProgressIndicatorProps> = ({
  currentStep,
  totalSteps = 5,
}) => {
  return (
    <View
      style={styles.container}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: totalSteps, now: currentStep }}
      accessibilityLabel={`Step ${currentStep} of ${totalSteps}`}
    >
      {Array.from({ length: totalSteps }, (_, i) => {
        const stepNum = i + 1;
        const isActive = stepNum === currentStep;
        const isFinalActive = isActive && stepNum === 5;

        return (
          <View
            key={`dot-${stepNum}`}
            style={[
              styles.dot,
              isActive && styles.activeDot,
              isFinalActive && styles.finalActivePill,
            ]}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#BFDBFE',
  },
  activeDot: {
    backgroundColor: '#3B82F6',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 6,
    elevation: 3,
  },
  finalActivePill: {
    width: 22,
    borderRadius: 4,
  },
});
