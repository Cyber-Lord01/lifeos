import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

interface OnboardingPrimaryButtonProps {
  label: string;
  onPress: () => void;
  showIcon?: boolean;
  disabled?: boolean;
}

export const OnboardingPrimaryButton: React.FC<OnboardingPrimaryButtonProps> = ({
  label,
  onPress,
  showIcon = true,
  disabled = false,
}) => {
  const { colors, fonts, radii, shadows } = useTheme();

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        !disabled && shadows.intelligenceGlow,
        {
          borderRadius: radii.lg,
          backgroundColor: disabled ? colors.surfaceTertiary : colors.accentCyan,
        },
        pressed && !disabled && styles.buttonPressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text
        style={[
          styles.buttonText,
          {
            fontFamily: fonts.semiBold,
            color: disabled ? colors.textMuted : colors.onAccentCyan,
          },
        ]}
      >
        {label}
      </Text>
      {showIcon && (
        <ArrowRight
          size={20}
          color={disabled ? colors.textMuted : colors.onAccentCyan}
          strokeWidth={2.4}
        />
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  button: {
    width: '100%',
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonText: {
    fontSize: 16,
    letterSpacing: 0.2,
  },
  buttonPressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.9,
  },
});
