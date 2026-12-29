import React from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Bell, Search } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { formatGreetingDate } from '../../utils/dateUtils';
import { getUserInitials } from '../../utils/userUtils';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';

export interface DashboardTopBarProps {
  onNotificationsCleared?: () => void;
  onSearchPress?: () => void;
}

/**
 * Compact Apple-style floating top header pill unifying Greeting, Date, Today progress,
 * Profile avatar, Quick Search, and the single authoritative notification bell.
 */
export const DashboardTopBar: React.FC<DashboardTopBarProps> = ({
  onNotificationsCleared,
  onSearchPress,
}) => {
  const router = useRouter();
  const {
    user,
    completedTasksCount,
    totalTasksCount,
    unreadNotificationsCount,
    markNotificationsRead,
  } = useLifeOS();
  const { colors, fonts, radii, shadows, typography } = useTheme();

  const firstName = user.name.split(' ')[0] || 'Alex';
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const handleBellPress = () => {
    markNotificationsRead();
    onNotificationsCleared?.();
  };

  return (
    <View
      testID="dashboard-top-bar"
      style={[
        styles.pillCard,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.pill,
        },
      ]}
    >
      {/* Left: Profile Avatar + Greeting & Date */}
      <Pressable
        testID="dashboard-profile-button"
        onPress={() => router.push('/(tabs)/profile' as any)}
        style={({ pressed }) => [
          styles.leftRow,
          webPointer,
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Profile, ${user.name}`}
      >
        <View
          style={[
            styles.avatarCircle,
            { backgroundColor: colors.accentCyan },
          ]}
        >
          {user.avatarUrl ? (
            <Image source={{ uri: user.avatarUrl }} style={styles.avatarImage} />
          ) : (
            <Text
              style={[
                styles.avatarInitials,
                { fontFamily: fonts.bold, color: colors.onAccentCyan },
              ]}
            >
              {getUserInitials(user.name)}
            </Text>
          )}
        </View>

        <View style={styles.greetingCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.greetingName,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Good morning, {firstName}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.dateSubtitle,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {formatGreetingDate()}
          </Text>
        </View>
      </Pressable>

      {/* Right: Today Progress + Quick Search + Single Authoritative Notification Bell */}
      <View style={styles.rightRow}>
        <View style={styles.todayProgressCol}>
          <Text
            style={[
              styles.todayEyebrow,
              { fontFamily: fonts.semiBold, color: colors.textMuted },
            ]}
          >
            TODAY
          </Text>
          <Text
            style={[
              styles.todayCount,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {completedTasksCount} of {totalTasksCount} done
          </Text>
        </View>

        {onSearchPress ? (
          <SpotlightAnchor id="dashboard-search-button">
            <Pressable
              testID="dashboard-search-button"
              onPress={onSearchPress}
              style={({ pressed }) => [
                styles.bellButton,
                { backgroundColor: colors.surfaceSecondary },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Search LifeOS"
              hitSlop={8}
            >
              <Search size={15.5} color={colors.textPrimary} strokeWidth={2.1} />
            </Pressable>
          </SpotlightAnchor>
        ) : null}

        <SpotlightAnchor id="dashboard-notifications-button">
          <Pressable
            testID="dashboard-notifications-button"
            onPress={handleBellPress}
            style={({ pressed }) => [
              styles.bellButton,
              { backgroundColor: colors.surfaceSecondary },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              unreadNotificationsCount > 0
                ? `Notifications, ${unreadNotificationsCount} unread`
                : 'Notifications, no unread'
            }
            hitSlop={8}
          >
            <Bell size={16} color={colors.textPrimary} strokeWidth={2} />
            {unreadNotificationsCount > 0 ? (
              <View
                testID="dashboard-notifications-unread-dot"
                style={[styles.unreadDot, { backgroundColor: colors.accentBlue }]}
              />
            ) : null}
          </Pressable>
        </SpotlightAnchor>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  pillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    marginBottom: 16,
    gap: 10,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    fontSize: 12,
    letterSpacing: 0.2,
  },
  greetingCol: {
    flex: 1,
    minWidth: 0,
  },
  greetingName: {
    fontSize: 14,
    lineHeight: 19,
    letterSpacing: -0.2,
  },
  dateSubtitle: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  todayProgressCol: {
    alignItems: 'flex-end',
  },
  todayEyebrow: {
    fontSize: 9.5,
    lineHeight: 12,
    letterSpacing: 0.8,
  },
  todayCount: {
    fontSize: 12,
    lineHeight: 16,
  },
  bellButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.95 }],
  },
});
