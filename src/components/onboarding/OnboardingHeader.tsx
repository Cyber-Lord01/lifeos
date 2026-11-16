import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../../constants/theme';
import { OnboardingSpacing, OnboardingColors } from '../../constants/onboardingTheme';

interface OnboardingHeaderProps {
  onSkip?: () => void;
  showSkip?: boolean;
}

export const OnboardingHeader: React.FC<OnboardingHeaderProps> = ({
  onSkip,
  showSkip = true,
}) => {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 12) }]}>
      <View style={styles.contentRow}>
        {/* Brand Symbol & Name */}
        <View style={styles.brandGroup}>
          <View style={styles.brandDotGlow}>
            <View style={styles.brandDot} />
          </View>
          <Text style={styles.brandText}>LIFEOS</Text>
        </View>

        {/* Skip Button */}
        {showSkip ? (
          <Pressable
            onPress={onSkip}
            style={({ pressed }) => [
              styles.skipButton,
              pressed && styles.buttonPressed,
            ]}
            hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
          >
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        ) : (
          <View style={styles.skipPlaceholder} />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    backgroundColor: 'rgba(248, 250, 252, 0.94)',
    borderBottomWidth: 1,
    borderBottomColor: OnboardingColors.borderSubtle,
    zIndex: 50,
  },
  contentRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: OnboardingSpacing.gutter,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: OnboardingSpacing.sm,
  },
  brandDotGlow: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(59, 130, 246, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: OnboardingColors.primaryBlue,
  },
  brandText: {
    fontFamily: Fonts.bold,
    fontSize: 13,
    letterSpacing: 1.5,
    color: OnboardingColors.primaryText,
  },
  skipButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  skipPlaceholder: {
    width: 44,
    height: 44,
  },
  skipText: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    color: OnboardingColors.secondaryText,
  },
  buttonPressed: {
    opacity: 0.6,
  },
});
