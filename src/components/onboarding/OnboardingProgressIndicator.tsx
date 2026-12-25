import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

interface OnboardingProgressIndicatorProps {
  currentStep: number; // 1 to 5
  totalSteps?: number;
}

export const OnboardingProgressIndicator: React.FC<OnboardingProgressIndicatorProps> = ({
  currentStep,
  totalSteps = 5,
}) => {
  const { colors, isDark } = useTheme();
  const inactiveColor = isDark ? colors.surfaceTertiary : colors.borderSubtle;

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
        const isFinalActive = isActive && stepNum === totalSteps;

        return (
          <View
            key={`dot-${stepNum}`}
            style={[
              styles.dot,
              { backgroundColor: isActive ? colors.accentCyan : inactiveColor },
              isActive && {
                shadowColor: colors.accentCyan,
                shadowOffset: { width: 0, height: 0 },
                shadowOpacity: 0.55,
                shadowRadius: 6,
                elevation: 3,
              },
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
  },
  finalActivePill: {
    width: 22,
    borderRadius: 4,
  },
});
