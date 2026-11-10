import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { GlassCard } from '../../components/common/GlassCard';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { CalmProgressRing } from '../../components/common/CalmProgressRing';
import { Typography, Colors, Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export default function HomeDashboardScreen() {
  const { user, completedTasksCount, totalTasksCount, momentumPercentage } = useLifeOS();

  return (
    <>
      <ScreenContainer>
        {/* Foundation Header */}
        <View style={styles.header}>
          <Text style={Typography.bodySm}>Thursday, Oct 24</Text>
          <Text style={Typography.displayLg}>Good morning, {user.name.split(' ')[0]}.</Text>
        </View>

        {/* Foundation Focus Card */}
        <GlassCard style={styles.focusCard}>
          <View style={styles.focusRow}>
            <View style={styles.focusTextContainer}>
              <Text style={Typography.titleMd}>Today's Focus</Text>
              <Text style={Typography.bodyMd}>Steady momentum</Text>
              <Text style={[Typography.bodySm, { color: Colors.primary, marginTop: 4 }]}>
                {completedTasksCount} of {totalTasksCount} rituals completed
              </Text>
            </View>
            <CalmProgressRing progress={momentumPercentage} size={72} strokeWidth={6} />
          </View>
        </GlassCard>
      </ScreenContainer>

      {/* Floating Copilot Trigger */}
      <FloatingCopilotPill />
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    marginBottom: Spacing.xl,
    marginTop: Spacing.sm,
  },
  focusCard: {
    marginBottom: Spacing.lg,
  },
  focusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  focusTextContainer: {
    flex: 1,
    paddingRight: Spacing.md,
  },
});
