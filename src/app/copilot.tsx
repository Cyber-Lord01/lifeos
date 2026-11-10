import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { ScreenContainer } from '../components/common/ScreenContainer';
import { Typography, Colors, Spacing } from '../constants/theme';
import { useLifeOS } from '../context/LifeOSContext';

export default function CopilotModal() {
  const router = useRouter();
  const { user } = useLifeOS();

  return (
    <ScreenContainer scrollable={false} hasBottomDock={false}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.backButton}
          accessibilityLabel="Back to previous screen"
        >
          <ArrowLeft size={22} color={Colors.onSurface} />
        </Pressable>
        <View style={styles.titleContainer}>
          <Text style={Typography.titleMd}>AI Companion</Text>
          <View style={styles.statusRow}>
            <View style={styles.statusDot} />
            <Text style={[Typography.labelSm, { color: Colors.primary }]}>Active & Aware</Text>
          </View>
        </View>
      </View>

      <View style={styles.content}>
        <Text style={Typography.headlineMd}>Good morning, {user.name.split(' ')[0]}.</Text>
        <Text style={[Typography.bodyMd, { marginTop: 8 }]}>
          Your peaceful AI Companion is ready to assist with scheduling, habits, and financial flow.
        </Text>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.xl,
    paddingTop: Spacing.sm,
  },
  backButton: {
    padding: Spacing.xs,
    marginRight: Spacing.md,
  },
  titleContainer: {
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
  },
  content: {
    flex: 1,
    paddingTop: Spacing.lg,
  },
});
