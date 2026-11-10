import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { Typography, Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export default function CalendarScreen() {
  const { events } = useLifeOS();

  return (
    <>
      <ScreenContainer>
        <View style={styles.header}>
          <Text style={Typography.headlineLg}>Calendar & Schedule</Text>
          <Text style={Typography.bodyMd}>{events.length} commitments today</Text>
        </View>
      </ScreenContainer>
      <FloatingCopilotPill />
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    marginBottom: Spacing.xl,
    marginTop: Spacing.sm,
  },
});
