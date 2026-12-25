import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { ModuleAccentKey } from '../../constants/designTokens';
import { OnboardingSpacing } from '../../constants/onboardingTheme';
import { useTheme } from '../../context/ThemeContext';

interface OnboardingSubNavProps {
  onBack: () => void;
  badgeLabel: string;
  stepIndicator?: string;
  moduleAccent?: ModuleAccentKey;
}

export const OnboardingSubNav: React.FC<OnboardingSubNavProps> = ({
  onBack,
  badgeLabel,
  stepIndicator,
  moduleAccent = 'home',
}) => {
  const { colors, fonts, typography, radii, getModuleAccent } = useTheme();
  const accent = getModuleAccent(moduleAccent);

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
        <ChevronLeft size={20} color={colors.textSecondary} strokeWidth={2.4} />
        <Text
          style={[
            styles.backLabel,
            {
              fontFamily: fonts.medium,
              color: colors.textSecondary,
            },
          ]}
        >
          Back
        </Text>
      </Pressable>

      {/* Center Sub-Badge with module semantic accent */}
      <View
        style={[
          styles.centerBadge,
          {
            borderRadius: radii.pill,
            backgroundColor: accent.tint,
            borderColor: accent.border,
          },
        ]}
      >
        <View style={[styles.pulseDot, { backgroundColor: accent.primary }]} />
        <Text
          style={[
            styles.badgeText,
            {
              fontFamily: fonts.semiBold,
              color: accent.primary,
            },
          ]}
        >
          {badgeLabel}
        </Text>
      </View>

      {/* Right Step Counter Slot */}
      <View style={styles.rightSlot}>
        {stepIndicator ? (
          <Text
            style={[
              styles.stepText,
              typography.tabular,
              {
                fontFamily: fonts.medium,
                color: colors.textMuted,
              },
            ]}
          >
            {stepIndicator}
          </Text>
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
    fontSize: 14,
  },
  centerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  rightSlot: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  stepText: {
    fontSize: 12,
  },
  buttonPressed: {
    opacity: 0.65,
  },
});
