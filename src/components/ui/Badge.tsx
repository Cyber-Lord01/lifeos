import React from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { ThemeColors } from '../../constants/designTokens';
import { useTheme } from '../../context/ThemeContext';

export type BadgeTone =
  | 'cyan'
  | 'teal'
  | 'violet'
  | 'blue'
  | 'success'
  | 'warning'
  | 'danger'
  | 'neutral';

export type BadgeSize = 'sm' | 'md';

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  size?: BadgeSize;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}

function resolveBadgePalette(
  colors: ThemeColors,
  tone: BadgeTone
): { bg: string; border: string; fg: string } {
  const map: Record<BadgeTone, { bg: string; border: string; fg: string }> = {
    cyan: { bg: colors.cyanTint, border: colors.accentCyan, fg: colors.accentCyan },
    teal: { bg: colors.tealTint, border: colors.accentTeal, fg: colors.accentTeal },
    violet: { bg: colors.violetTint, border: colors.accentViolet, fg: colors.accentViolet },
    blue: { bg: colors.blueTint, border: colors.accentBlue, fg: colors.accentBlue },
    success: { bg: colors.successTint, border: colors.success, fg: colors.success },
    warning: { bg: colors.warningTint, border: colors.warning, fg: colors.warning },
    danger: { bg: colors.dangerTint, border: colors.danger, fg: colors.danger },
    neutral: {
      bg: colors.surfaceSecondary,
      border: colors.borderSubtle,
      fg: colors.textSecondary,
    },
  };
  return map[tone];
}

/**
 * Semantic status pill badge paired with label text and optional icon.
 */
export function Badge({
  label,
  tone = 'neutral',
  size = 'md',
  icon,
  style,
  textStyle,
  testID,
}: BadgeProps) {
  const { colors, fonts, radii } = useTheme();
  const palette = resolveBadgePalette(colors, tone);
  const isSmall = size === 'sm';

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderRadius: radii.pill,
          paddingHorizontal: isSmall ? 8 : 10,
          paddingVertical: isSmall ? 3 : 5,
        },
        style,
      ]}
    >
      {icon ? <View style={styles.iconSlot}>{icon}</View> : null}
      <Text
        numberOfLines={1}
        style={[
          styles.text,
          {
            color: palette.fg,
            fontFamily: fonts.medium,
            fontSize: isSmall ? 10 : 11,
          },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
    gap: 5,
  },
  iconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontWeight: '500',
    letterSpacing: 0.1,
  },
});
