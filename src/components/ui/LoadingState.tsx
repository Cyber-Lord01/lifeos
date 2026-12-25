import React from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export interface LoadingStateProps {
  variant?: 'skeleton' | 'spinner';
  label?: string;
  rows?: number;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const SKELETON_WIDTHS: readonly `${number}%`[] = ['100%', '84%', '68%', '92%', '76%'];

/**
 * Section 10 LoadingState component supporting skeleton placeholders and calm spinner view.
 */
export function LoadingState({
  variant = 'skeleton',
  label,
  rows = 3,
  compact = false,
  style,
  testID,
}: LoadingStateProps) {
  const { colors, elevation, typography, radii, space } = useTheme();

  if (variant === 'spinner') {
    return (
      <View
        testID={testID}
        accessibilityRole="progressbar"
        accessibilityLabel={label ?? 'Loading'}
        style={[
          styles.spinnerContainer,
          { paddingVertical: compact ? space.space4 : space.space8 },
          style,
        ]}
      >
        <ActivityIndicator size="small" color={colors.accentCyan} />
        {label ? (
          <Text style={[typography.bodySmall, { marginTop: space.space2, color: colors.textMuted }]}>
            {label}
          </Text>
        ) : null}
      </View>
    );
  }

  const rowCount = Math.max(1, Math.min(8, rows));

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? 'Loading content'}
      style={[
        elevation.standard,
        {
          padding: compact ? space.space3 : space.space4,
          borderRadius: radii.lg,
          gap: space.space3,
        },
        style,
      ]}
    >
      {Array.from({ length: rowCount }).map((_, index) => {
        const width = SKELETON_WIDTHS[index % SKELETON_WIDTHS.length];
        return (
          <View
            key={index}
            style={[
              styles.skeletonLine,
              {
                width,
                height: index === 0 ? 16 : 12,
                borderRadius: radii.xs,
                backgroundColor: colors.surfaceTertiary,
              },
            ]}
          />
        );
      })}
      {label ? (
        <Text style={[typography.caption, { color: colors.textMuted }]}>{label}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  spinnerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonLine: {
    opacity: 0.72,
  },
});
