import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Bell, Pencil, User } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';

interface ProfileTopBarProps {
  onEditProfilePress?: () => void;
  onNotificationsPress?: () => void;
}

/**
 * Compact Apple Studio floating header pill for Profile & Settings.
 */
export const ProfileTopBar: React.FC<ProfileTopBarProps> = ({
  onEditProfilePress,
  onNotificationsPress,
}) => {
  const { user, unreadNotificationsCount, markNotificationsRead } = useLifeOS();
  const { colors, fonts, radii, shadows } = useTheme();

  const handleBellPress = () => {
    markNotificationsRead();
    onNotificationsPress?.();
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="profile-top-bar"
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
      <View style={styles.leftGroup}>
        <View style={[styles.iconCircle, { backgroundColor: colors.accentCyan }]}>
          <User size={16} color={colors.onAccentCyan} strokeWidth={2.2} />
        </View>
        <View style={styles.titleCol}>
          <Text
            numberOfLines={1}
            style={[styles.title, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
          >
            Profile
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.subtitle, { fontFamily: fonts.regular, color: colors.textMuted }]}
          >
            {user.tier || 'LifeOS Studio'}
          </Text>
        </View>
      </View>

      <View style={styles.rightGroup}>
        <Pressable
          onPress={handleBellPress}
          style={({ pressed }) => [
            styles.iconBtn,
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
            <View style={[styles.unreadDot, { backgroundColor: colors.accentBlue }]} />
          ) : null}
        </Pressable>

        {onEditProfilePress ? (
          <Pressable
            onPress={onEditProfilePress}
            style={({ pressed }) => [
              styles.editPill,
              {
                backgroundColor: colors.accentCyan,
                borderRadius: radii.pill,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Edit Profile, ${user.name}`}
            hitSlop={6}
          >
            <Pencil size={12.5} color={colors.onAccentCyan} strokeWidth={2.2} />
            <Text
              style={[
                styles.editPillText,
                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
              ]}
            >
              Edit
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  pillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderWidth: 1,
    marginBottom: 14,
    gap: 8,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  rightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
  },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  editPillText: {
    fontSize: 12,
    lineHeight: 15,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.95 }],
  },
});
