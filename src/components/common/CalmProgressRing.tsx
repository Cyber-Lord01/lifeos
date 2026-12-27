import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { CircularProgress, ProgressTone } from '../ui/ProgressIndicator';

interface CalmProgressRingProps {
  progress: number; // 0 to 100
  completedCount?: number;
  totalCount?: number;
  size?: number;
  strokeWidth?: number;
  tone?: ProgressTone;
  color?: string;
  trackColor?: string;
}

/**
 * Glowing SVG progress ring for Daily Focus momentum, built on top of CircularProgress
 * with Obsidian Dark / Light parity and tabular numeric counters.
 */
export const CalmProgressRing: React.FC<CalmProgressRingProps> = ({
  progress,
  completedCount,
  totalCount,
  size = 86,
  strokeWidth = 6,
  tone = 'cyan',
}) => {
  const { colors, fonts, typography } = useTheme();
  const clamped = Math.min(Math.max(Number.isFinite(progress) ? progress : 0, 0), 100);

  const centerContent =
    typeof completedCount === 'number' && typeof totalCount === 'number' ? (
      <View style={styles.centerLabel}>
        <Text
          style={[
            styles.counterPrimary,
            typography.tabular,
            { color: colors.textPrimary, fontFamily: fonts.bold },
          ]}
        >
          {completedCount}
          <Text
            style={[
              styles.counterSecondary,
              typography.tabular,
              { color: colors.textMuted, fontFamily: fonts.medium },
            ]}
          >
            /{totalCount}
          </Text>
        </Text>
        <Text
          style={[
            styles.doneCaption,
            { color: colors.accentCyan, fontFamily: fonts.semiBold },
          ]}
        >
          DONE
        </Text>
      </View>
    ) : (
      <Text
        style={[
          styles.percentageText,
          typography.tabular,
          { color: colors.textPrimary, fontFamily: fonts.bold },
        ]}
      >
        {Math.round(clamped)}%
      </Text>
    );

  return (
    <CircularProgress
      testID="daily-focus-progress-ring"
      progress={clamped / 100}
      size={size}
      strokeWidth={strokeWidth}
      tone={tone}
      glow
      centerContent={centerContent}
    />
  );
};

const styles = StyleSheet.create({
  centerLabel: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterPrimary: {
    fontSize: 20,
    lineHeight: 22,
    letterSpacing: -0.4,
  },
  counterSecondary: {
    fontSize: 12,
    lineHeight: 16,
  },
  doneCaption: {
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  percentageText: {
    fontSize: 16,
  },
});
