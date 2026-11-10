import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { Typography, Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export default function ProfileScreen() {
  const { user } = useLifeOS();

  return (
    <ScreenContainer>
      <View style={styles.header}>
        <Text style={Typography.headlineLg}>Profile & Settings</Text>
        <Text style={Typography.bodyMd}>{user.name} · {user.tier}</Text>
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
