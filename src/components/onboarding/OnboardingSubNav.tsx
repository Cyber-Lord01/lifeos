import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { Fonts } from '../../constants/theme';
import { OnboardingSpacing, OnboardingColors, OnboardingRadius } from '../../constants/onboardingTheme';

interface OnboardingSubNavProps {
  onBack: () => void;
  badgeLabel: string;
  stepIndicator?: string;
}

export const OnboardingSubNav: React.FC<OnboardingSubNavProps> = ({
  onBack,
  badgeLabel,
  stepIndicator,
}) => {
  return (
    <View style={styles.container}>
      {/* Back Button with comfortable 44px touch area */}
      <Pressable
        onPress={onBack}
        style={({ pressed }) => [
          styles.backButton,
          pressed && styles.buttonPressed,
        ]}
        hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
        accessibilityRole="button"
        accessibilityLabel="Go back to previous screen"
      >
        <ChevronLeft size={20} color={OnboardingColors.secondaryText} strokeWidth={2.4} />
        <Text style={styles.backLabel}>Back</Text>
      </Pressable>

      {/* Center Sub-Badge with relaxed padding */}
      <View style={styles.centerBadge}>
        <View style={styles.pulseDot} />
        <Text style={styles.badgeText}>{badgeLabel}</Text>
      </View>

      {/* Right Step Counter Slot */}
      <View style={styles.rightSlot}>
        {stepIndicator ? (
          <Text style={styles.stepText}>{stepIndicator}</Text>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: OnboardingSpacing.sm,
    marginBottom: OnboardingSpacing.sm,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'flex-start',
  },
  backLabel: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    color: OnboardingColors.secondaryText,
  },
  centerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: OnboardingRadius.full,
    backgroundColor: OnboardingColors.secondarySurface,
    borderWidth: 1,
    borderColor: 'rgba(191, 219, 254, 0.75)',
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: OnboardingColors.primaryBlue,
  },
  badgeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: OnboardingColors.primaryBlueDark,
  },
  rightSlot: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  stepText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    color: OnboardingColors.mutedText,
  },
  buttonPressed: {
    opacity: 0.6,
  },
});
