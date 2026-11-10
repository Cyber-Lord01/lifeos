import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Bell } from 'lucide-react-native';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { formatGreetingDate } from '../../utils/dateUtils';

export const GreetingHeader: React.FC = () => {
  const {
    user,
    completedTasksCount,
    totalTasksCount,
    unreadNotificationsCount,
    markNotificationsRead,
  } = useLifeOS();

  const firstName = user.name.split(' ')[0] || 'Alex';
  const remainingCount = Math.max(totalTasksCount - completedTasksCount, 0);

  const getSubtitleText = () => {
    if (remainingCount === 0) {
      return 'All priorities completed • Relaxed afternoon ahead';
    }
    if (remainingCount === 1) {
      return '1 priority on track • Clear afternoon ahead';
    }
    return `${remainingCount} priorities on track • Clear afternoon ahead`;
  };

  return (
    <View style={styles.section}>
      {/* Top Row: Date & Sync Badge */}
      <View style={styles.topRow}>
        <Text style={styles.dateText}>{formatGreetingDate()}</Text>
        <View style={styles.syncPill}>
          <View style={styles.syncDot} />
          <Text style={styles.syncLabel}>All synced</Text>
        </View>
      </View>

      {/* Bottom Row: Greeting & Inbox Button */}
      <View style={styles.bottomRow}>
        <View style={styles.greetingTextCol}>
          <Text style={styles.greetingTitle}>Good morning, {firstName}.</Text>
          <Text style={styles.greetingSubtitle}>{getSubtitleText()}</Text>
        </View>

        <View style={styles.inboxBtnWrapper}>
          <Pressable
            onPress={markNotificationsRead}
            style={({ pressed }) => [
              styles.inboxButton,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Inbox updates"
            hitSlop={6}
          >
            <Bell size={19} color={Colors.onSurface} strokeWidth={2} />
          </Pressable>
          {unreadNotificationsCount > 0 && <View style={styles.unreadDot} />}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginBottom: Spacing.lg,
    paddingTop: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  dateText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
    letterSpacing: 0.2,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(213, 231, 220, 0.5)',
  },
  syncDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
  },
  syncLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
    letterSpacing: 0.3,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  greetingTextCol: {
    flex: 1,
    paddingRight: Spacing.md,
  },
  greetingTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 26,
    lineHeight: 33,
    letterSpacing: -0.4,
    color: Colors.onSurface,
    marginBottom: 2,
  },
  greetingSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.onSurfaceVariant,
  },
  inboxBtnWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inboxButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  unreadDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.error,
    borderWidth: 2,
    borderColor: Colors.background,
  },
  pressed: {
    transform: [{ scale: 0.94 }],
  },
});
