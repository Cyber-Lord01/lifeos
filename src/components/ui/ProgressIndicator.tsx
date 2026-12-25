import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { ThemeColors } from '../../constants/designTokens';
import { useTheme } from '../../context/ThemeContext';

export type ProgressTone = 'cyan' | 'teal' | 'violet' | 'success' | 'warning' | 'danger';

function resolveProgressColor(colors: ThemeColors, tone: ProgressTone): string {
  const map: Record<ProgressTone, string> = {
    cyan: colors.accentCyan,
    teal: colors.accentTeal,
    violet: colors.accentViolet,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  };
  return map[tone];
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

export interface LinearProgressProps {
  progress: number; // 0..1
  tone?: ProgressTone;
  height?: number;
  label?: string;
  showPercentage?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Horizontal theme-aware progress bar with tabular percentage readout.
 */
export function LinearProgress({
  progress,
  tone = 'teal',
  height = 8,
  label,
  showPercentage = false,
  style,
  testID,
}: LinearProgressProps) {
  const { colors, typography, radii } = useTheme();
  const clamped = clampProgress(progress);
  const pct = Math.round(clamped * 100);
  const fillColor = resolveProgressColor(colors, tone);

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      style={[styles.linearContainer, style]}
    >
      {label || showPercentage ? (
        <View style={styles.headerRow}>
          {label ? <Text style={typography.bodySmall}>{label}</Text> : <View />}
          {showPercentage ? (
            <Text style={[typography.bodySmall, typography.tabular, { color: colors.textPrimary }]}>
              {pct}%
            </Text>
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.track,
          {
            height,
            borderRadius: radii.pill,
            backgroundColor: colors.surfaceTertiary,
          },
        ]}
      >
        <View
          style={{
            width: `${pct}%`,
            height: '100%',
            borderRadius: radii.pill,
            backgroundColor: fillColor,
          }}
        />
      </View>
    </View>
  );
}

export interface CircularProgressProps {
  progress: number; // 0..1
  size?: number;
  strokeWidth?: number;
  tone?: ProgressTone;
  centerLabel?: string;
  caption?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Circular SVG progress ring with Obsidian track and tabular numeric center label.
 */
export function CircularProgress({
  progress,
  size = 64,
  strokeWidth = 6,
  tone = 'cyan',
  centerLabel,
  caption,
  style,
  testID,
}: CircularProgressProps) {
  const { colors, typography, fonts } = useTheme();
  const clamped = clampProgress(progress);
  const pct = Math.round(clamped * 100);
  const radius = Math.max(1, (size - strokeWidth) / 2);
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - clamped);
  const fillColor = resolveProgressColor(colors, tone);

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      style={[styles.circularWrapper, style]}
    >
      <View style={[styles.ringContainer, { width: size, height: size }]}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={colors.surfaceTertiary}
            strokeWidth={strokeWidth}
            fill="transparent"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={fillColor}
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
            fill="transparent"
          />
        </Svg>
        <View style={styles.ringCenter}>
          <Text
            style={[
              typography.bodySmall,
              typography.tabular,
              { color: colors.textPrimary, fontFamily: fonts.semiBold },
            ]}
          >
            {centerLabel ?? `${pct}%`}
          </Text>
        </View>
      </View>
      {caption ? <Text style={[typography.caption, { marginTop: 6 }]}>{caption}</Text> : null}
    </View>
  );
}

const SAFE_ABSOLUTE_FILL: ViewStyle = StyleSheet?.absoluteFill ?? {
  position: 'absolute',
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};

const styles = StyleSheet.create({
  linearContainer: {
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  circularWrapper: {
    alignItems: 'center',
  },
  ringContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    ...SAFE_ABSOLUTE_FILL,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
