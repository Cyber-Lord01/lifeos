import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { SegmentedProgressBar } from '../ui/MotionPrimitives';

/**
 * Slim Apple Studio 5-segment momentum strip replacing the heavy hero box on Tasks.
 */
export const DailyMomentumCard: React.FC = () => {
  const { completedTasksCount, totalTasksCount, momentumPercentage } = useLifeOS();
  const { colors, fonts, typography } = useTheme();

  const allDone = totalTasksCount > 0 && completedTasksCount >= totalTasksCount;

  return (
    <View testID="tasks-momentum-strip" style={styles.container}>
      <View style={styles.headerRow}>
        <Text
          style={[
            styles.caption,
            typography.tabular,
            { fontFamily: fonts.medium, color: colors.textSecondary },
          ]}
        >
          {allDone
            ? 'All daily tasks completed'
            : `${completedTasksCount} of ${totalTasksCount} milestones complete`}
        </Text>
        <Text
          style={[
            styles.pctText,
            typography.tabular,
            {
              fontFamily: fonts.semiBold,
              color: allDone ? colors.success : colors.textPrimary,
            },
          ]}
        >
          {momentumPercentage}%
        </Text>
      </View>

      <SegmentedProgressBar
        testID="tasks-momentum-segmented-bar"
        completed={completedTasksCount}
        total={Math.max(1, totalTasksCount)}
        segments={5}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 6,
    marginBottom: 14,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  pctText: {
    fontSize: 12,
    lineHeight: 16,
  },
});
