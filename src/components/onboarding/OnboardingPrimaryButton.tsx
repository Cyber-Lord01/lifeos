import React from 'react';
import { Text, StyleSheet, Pressable } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import { Fonts } from '../../constants/theme';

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
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        pressed && styles.buttonPressed,
        disabled && styles.buttonDisabled,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={styles.buttonText}>{label}</Text>
      {showIcon && <ArrowRight size={20} color="#FFFFFF" strokeWidth={2.4} />}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  button: {
    width: '100%',
    height: 50,
    borderRadius: 25,
    backgroundColor: '#3B82F6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 4,
  },
  buttonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  buttonPressed: {
    backgroundColor: '#2563EB',
    transform: [{ scale: 0.98 }],
    opacity: 0.95,
  },
  buttonDisabled: {
    backgroundColor: '#94A3B8',
    shadowOpacity: 0,
    elevation: 0,
  },
});
