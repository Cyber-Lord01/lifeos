import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OnboardingSpacing } from '../../constants/onboardingTheme';
import { useTheme } from '../../context/ThemeContext';

interface OnboardingHeaderProps {
  onSkip?: () => void;
  showSkip?: boolean;
}

export const OnboardingHeader: React.FC<OnboardingHeaderProps> = ({
  onSkip,
  showSkip = true,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, fonts, isDesktop } = useTheme();

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: Math.max(insets.top, 12),
          backgroundColor: colors.surfaceFloating,
          borderBottomColor: colors.borderSubtle,
        },
      ]}
    >
      <View
        style={[
          styles.contentRow,
          isDesktop ? styles.contentRowDesktop : undefined,
        ]}
      >
        {/* Brand Symbol & Name */}
        <View style={styles.brandGroup}>
          <View style={[styles.brandDotGlow, { backgroundColor: colors.cyanTint }]}>
            <View style={[styles.brandDot, { backgroundColor: colors.accentCyan }]} />
          </View>
          <Text
            style={[
              styles.brandText,
              {
                fontFamily: fonts.bold,
                color: colors.textPrimary,
              },
            ]}
          >
            LIFEOS
          </Text>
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
            <Text
              style={[
                styles.skipText,
                {
                  fontFamily: fonts.medium,
                  color: colors.textSecondary,
                },
              ]}
            >
              Skip
            </Text>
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
    borderBottomWidth: 1,
    zIndex: 50,
  },
  contentRow: {
    width: '100%',
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: OnboardingSpacing.gutter,
  },
  contentRowDesktop: {
    maxWidth: 680,
    alignSelf: 'center',
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: OnboardingSpacing.sm,
  },
  brandDotGlow: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  brandText: {
    fontSize: 13,
    letterSpacing: 1.5,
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
    fontSize: 14,
  },
  buttonPressed: {
    opacity: 0.65,
  },
});
