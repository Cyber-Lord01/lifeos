import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { Typography, Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export default function TasksScreen() {
  const { tasks } = useLifeOS();

  return (
    <ScreenContainer>
      <View style={styles.header}>
        <Text style={Typography.headlineLg}>Your Tasks</Text>
        <Text style={Typography.bodyMd}>
          {tasks.filter(t => !t.completed).length} active · {tasks.filter(t => t.completed).length} completed
        </Text>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    marginBottom: Spacing.xl,
    marginTop: Spacing.sm,
  },
});
