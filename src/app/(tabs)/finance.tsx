import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { Typography, Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export default function FinanceScreen() {
  const { currentSpending, budgetLimit } = useLifeOS();

  return (
    <>
      <ScreenContainer>
        <View style={styles.header}>
          <Text style={Typography.headlineLg}>Financial Rhythm</Text>
          <Text style={Typography.bodyMd}>
            ${currentSpending.toLocaleString()} of ${budgetLimit.toLocaleString()} limit
          </Text>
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
