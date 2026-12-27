import React, { useState } from 'react';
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
import { LinearGradient } from 'expo-linear-gradient';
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
  hoverBackgroundColor: string;
  borderColor: string;
  hoverBorderColor: string;
  borderWidth: number;
  textColor: string;
}

const SAFE_ABSOLUTE_FILL: ViewStyle = StyleSheet?.absoluteFill ?? {
  position: 'absolute',
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};

function resolveButtonVisuals(
  colors: ThemeColors,
  variant: ButtonVariant,
  tone: PrimaryButtonTone,
  isDark: boolean
): VariantVisuals {
  const table: Record<ButtonVariant, VariantVisuals> = {
    primary:
      tone === 'blue'
        ? {
            backgroundColor: colors.accentBlue,
            pressedBackgroundColor: isDark ? '#2563EB' : '#1D4ED8',
            hoverBackgroundColor: isDark ? '#60A5FA' : '#3B82F6',
            borderColor: colors.accentBlue,
            hoverBorderColor: isDark ? '#60A5FA' : '#3B82F6',
            borderWidth: 1,
            textColor: colors.onAccentBlue,
          }
        : {
            backgroundColor: colors.accentCyan,
            pressedBackgroundColor: isDark ? '#D5D9E2' : '#090A0C',
            hoverBackgroundColor: isDark ? '#E6E9EF' : '#262930',
            borderColor: colors.accentCyan,
            hoverBorderColor: isDark ? '#E6E9EF' : '#262930',
            borderWidth: 1,
            textColor: colors.onAccentCyan,
          },
    secondary: {
      backgroundColor: colors.surfaceSecondary,
      pressedBackgroundColor: colors.surfaceTertiary,
      hoverBackgroundColor: colors.surfaceTertiary,
      borderColor: colors.borderSubtle,
      hoverBorderColor: colors.borderActive,
      borderWidth: 1,
      textColor: colors.textPrimary,
    },
    destructive: {
      backgroundColor: colors.danger,
      pressedBackgroundColor: isDark ? '#EF4444' : '#B91C1C',
      hoverBackgroundColor: isDark ? '#FCA5A5' : '#EF4444',
      borderColor: colors.danger,
      hoverBorderColor: isDark ? '#FCA5A5' : '#EF4444',
      borderWidth: 1,
      textColor: colors.onDanger,
    },
    ghost: {
      backgroundColor: 'transparent',
      pressedBackgroundColor: colors.surfaceTertiary,
      hoverBackgroundColor: colors.surfaceSecondary,
      borderColor: 'transparent',
      hoverBorderColor: colors.borderSubtle,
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
 * destructive, and ghost variants with >= 44px default touch target, subtle gradient
 * depth on primary CTAs, desktop Web hover feedback, and loading state.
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
  const { colors, radii, fonts, shadows, isDark } = useTheme();
  const [hovered, setHovered] = useState(false);

  const isDisabled = disabled || loading;
  const visuals = resolveButtonVisuals(colors, variant, tone, isDark);
  const sizeMetrics = SIZE_STYLES[size];
  const PressableComp = (RN as { Pressable?: React.ComponentType<any> }).Pressable;
  const isWebHover = Platform.OS === 'web' && hovered && !isDisabled;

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
    borderRadius: radii.pill,
    borderWidth: visuals.borderWidth,
    borderColor: isWebHover ? visuals.hoverBorderColor : visuals.borderColor,
    backgroundColor: isWebHover ? visuals.hoverBackgroundColor : visuals.backgroundColor,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    opacity: isDisabled ? 0.52 : 1,
    alignSelf: fullWidth ? 'stretch' : 'auto',
    ...(variant === 'primary' ? shadows.subtle : {}),
    ...(Platform.OS === 'web'
      ? ({
          cursor: isDisabled ? 'not-allowed' : 'pointer',
          transitionProperty: 'border-color, background-color, transform, opacity, box-shadow',
          transitionDuration: '160ms',
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          ...(isWebHover ? { transform: [{ translateY: -1 }] } : {}),
        } as ViewStyle)
      : {}),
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
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={({ pressed }: { pressed: boolean }) => [
          baseContainerStyle,
          pressed &&
            !isDisabled && {
              backgroundColor: visuals.pressedBackgroundColor,
              transform: [{ scale: 0.975 }],
            },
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
  specularSheen: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
  },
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
