import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Colors, Fonts } from '../../constants/theme';

interface CalmProgressRingProps {
  progress: number; // 0 to 100
  completedCount?: number;
  totalCount?: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  trackColor?: string;
}

export const CalmProgressRing: React.FC<CalmProgressRingProps> = ({
  progress,
  completedCount,
  totalCount,
  size = 80,
  strokeWidth = 5,
  color = Colors.primary,
  trackColor = Colors.tertiaryFixed,
}) => {
  // Match Stitch viewBox="0 0 72 72", cx="36", cy="36", r="30"
  const viewBoxSize = 72;
  const center = 36;
  const radius = 30;
  const circumference = 2 * Math.PI * radius; // ~188.495
  const clamped = Math.min(Math.max(progress, 0), 100);
  const strokeDashoffset = circumference - (circumference * clamped) / 100;

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        style={styles.svg}
      >
        {/* Background Track Circle */}
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          strokeOpacity={0.8}
          fill="none"
        />
        {/* Active Progress Circle */}
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          transform={`rotate(-90 ${center} ${center})`}
        />
      </Svg>

      <View style={styles.centerLabel}>
        {typeof completedCount === 'number' && typeof totalCount === 'number' ? (
          <>
            <Text style={styles.counterPrimary}>
              {completedCount}
              <Text style={styles.counterSecondary}>/{totalCount}</Text>
            </Text>
            <Text style={styles.doneCaption}>DONE</Text>
          </>
        ) : (
          <Text style={styles.percentageText}>{clamped}%</Text>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  svg: {
    position: 'absolute',
  },
  centerLabel: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterPrimary: {
    fontFamily: Fonts.semiBold,
    fontSize: 20,
    lineHeight: 22,
    color: Colors.onSurface,
    letterSpacing: -0.4,
  },
  counterSecondary: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  doneCaption: {
    fontFamily: Fonts.semiBold,
    fontSize: 9,
    lineHeight: 12,
    color: Colors.secondary,
    letterSpacing: 0.7,
    marginTop: 1,
  },
  percentageText: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    color: Colors.onSurface,
  },
});
