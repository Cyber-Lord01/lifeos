import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, Fonts } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export const TasksHeaderSection: React.FC = () => {
  const { activeTasksCount, completedTasksCount } = useLifeOS();

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <Text style={styles.headline}>Your Tasks</Text>
        <Text style={styles.countsText}>
          {activeTasksCount} active · {completedTasksCount} completed
        </Text>
      </View>
      <Text style={styles.subtitle}>
        Harmonise your rituals and commitments with quiet flow.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 4,
    gap: 4,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  headline: {
    fontFamily: Fonts.semiBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.2,
    color: Colors.onSurface,
  },
  countsText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
    color: Colors.secondary,
  },
  subtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.1,
    color: Colors.onSurfaceVariant,
  },
});
