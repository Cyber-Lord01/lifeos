import React from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import * as RN from 'react-native';
import { ThemeColors } from '../../constants/designTokens';
import { useTheme } from '../../context/ThemeContext';

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';
export type PrimaryButtonTone = 'cyan' | 'blue';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  tone?: PrimaryButtonTone;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

interface VariantVisuals {
  backgroundColor: string;
  pressedBackgroundColor: string;
  borderColor: string;
  borderWidth: number;
  textColor: string;
}

function resolveButtonVisuals(
  colors: ThemeColors,
  variant: ButtonVariant,
  tone: PrimaryButtonTone
): VariantVisuals {
  const table: Record<ButtonVariant, VariantVisuals> = {
    primary:
      tone === 'blue'
        ? {
            backgroundColor: colors.accentBlue,
            pressedBackgroundColor: '#3176EB',
            borderColor: colors.accentBlue,
            borderWidth: 1,
            textColor: colors.onAccentBlue,
          }
        : {
            backgroundColor: colors.accentCyan,
            pressedBackgroundColor: '#25BFE0',
            borderColor: colors.accentCyan,
            borderWidth: 1,
            textColor: colors.onAccentCyan,
          },
    secondary: {
      backgroundColor: colors.surfaceSecondary,
      pressedBackgroundColor: colors.surfaceTertiary,
      borderColor: colors.borderSubtle,
      borderWidth: 1,
      textColor: colors.textPrimary,
    },
    destructive: {
      backgroundColor: colors.danger,
      pressedBackgroundColor: '#D95661',
      borderColor: colors.danger,
      borderWidth: 1,
      textColor: colors.onDanger,
    },
    ghost: {
      backgroundColor: 'transparent',
      pressedBackgroundColor: colors.surfaceTertiary,
      borderColor: 'transparent',
      borderWidth: 1,
      textColor: colors.textSecondary,
    },
  };
  return table[variant];
}

const SIZE_STYLES: Record<ButtonSize, { minHeight: number; paddingHorizontal: number; fontSize: number }> = {
  sm: { minHeight: 38, paddingHorizontal: 14, fontSize: 13 },
  md: { minHeight: 44, paddingHorizontal: 18, fontSize: 14 },
  lg: { minHeight: 50, paddingHorizontal: 22, fontSize: 15 },
};

/**
 * Reusable Obsidian Intelligence action button supporting primary, secondary,
 * destructive, and ghost variants with >= 44px default touch target and loading state.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  tone = 'cyan',
  disabled = false,
  loading = false,
  fullWidth = false,
  leftIcon,
  rightIcon,
  style,
  textStyle,
  testID,
  accessibilityLabel,
}: ButtonProps) {
  const { colors, radii, fonts, shadows } = useTheme();
  const isDisabled = disabled || loading;
  const visuals = resolveButtonVisuals(colors, variant, tone);
  const sizeMetrics = SIZE_STYLES[size];
  const PressableComp = (RN as { Pressable?: React.ComponentType<any> }).Pressable;

  const content = (
    <View style={styles.contentRow}>
      {loading ? (
        <ActivityIndicator size="small" color={visuals.textColor} style={styles.spinner} />
      ) : (
        leftIcon && <View style={styles.iconSlot}>{leftIcon}</View>
      )}
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          {
            color: visuals.textColor,
            fontFamily: fonts.semiBold,
            fontSize: sizeMetrics.fontSize,
          },
          textStyle,
        ]}
      >
        {label}
      </Text>
      {!loading && rightIcon ? <View style={styles.iconSlot}>{rightIcon}</View> : null}
    </View>
  );

  const baseContainerStyle: ViewStyle = {
    minHeight: sizeMetrics.minHeight,
    paddingHorizontal: sizeMetrics.paddingHorizontal,
    borderRadius: radii.md,
    borderWidth: visuals.borderWidth,
    borderColor: visuals.borderColor,
    backgroundColor: visuals.backgroundColor,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: isDisabled ? 0.52 : 1,
    alignSelf: fullWidth ? 'stretch' : 'auto',
    ...(variant === 'primary' ? shadows.subtle : {}),
    ...(Platform.OS === 'web' ? ({ cursor: isDisabled ? 'not-allowed' : 'pointer' } as ViewStyle) : {}),
  };

  if (PressableComp) {
    return (
      <PressableComp
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        disabled={isDisabled}
        onPress={onPress}
        style={({ pressed }: { pressed: boolean }) => [
          baseContainerStyle,
          pressed && !isDisabled && { backgroundColor: visuals.pressedBackgroundColor },
          style,
        ]}
      >
        {content}
      </PressableComp>
    );
  }

  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      activeOpacity={0.82}
      onPress={onPress}
      style={[baseContainerStyle, style]}
    >
      {content}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinner: {
    marginRight: 2,
  },
  label: {
    fontWeight: '600',
    letterSpacing: -0.1,
  },
});
