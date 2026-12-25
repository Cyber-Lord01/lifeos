import React from 'react';
import {
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Bell, Infinity as InfinityIcon } from 'lucide-react-native';
import { ModuleAccentKey } from '../../constants/designTokens';
import { useTheme } from '../../context/ThemeContext';

export interface ScreenHeaderProps {
  title: string;
  overline?: string;
  subtitle?: string;
  moduleAccent?: ModuleAccentKey;
  showBrandEmblem?: boolean;
  leadingSlot?: React.ReactNode;
  notificationCount?: number;
  onNotificationPress?: () => void;
  notificationTestID?: string;
  avatarLabel?: string;
  avatarSlot?: React.ReactNode;
  onAvatarPress?: () => void;
  avatarTestID?: string;
  trailingAction?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Reusable theme-aware module header primitive supporting brand emblem or leading slot,
 * overline, screen title, subtitle, module accent styling, notification action, and
 * avatar/trailing actions without altering legacy screen headers.
 */
export function ScreenHeader({
  title,
  overline = 'LIFEOS',
  subtitle,
  moduleAccent = 'home',
  showBrandEmblem = true,
  leadingSlot,
  notificationCount = 0,
  onNotificationPress,
  notificationTestID,
  avatarLabel,
  avatarSlot,
  onAvatarPress,
  avatarTestID,
  trailingAction,
  style,
  testID,
}: ScreenHeaderProps) {
  const { colors, typography, fonts, radii, space, layout, getModuleAccent } = useTheme();
  const accent = getModuleAccent(moduleAccent);
  const unreadCount = Math.max(0, Math.floor(notificationCount));
  const touchMin = layout.mobile.minTouchTarget;

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          minHeight: 56,
          gap: space.space3,
        },
        style,
      ]}
    >
      <View style={[styles.leftCluster, { gap: space.space3 }]}>
        {leadingSlot ? (
          leadingSlot
        ) : showBrandEmblem ? (
          <View
            style={[
              styles.emblemBox,
              {
                backgroundColor: accent.tint,
                borderColor: accent.border,
                borderRadius: radii.control,
              },
            ]}
          >
            <InfinityIcon size={18} color={accent.primary} strokeWidth={2.2} />
          </View>
        ) : null}

        <View style={styles.titleBlock}>
          {overline ? (
            <Text
              numberOfLines={1}
              style={[
                typography.caption,
                {
                  color: accent.primary,
                  fontFamily: fonts.semiBold,
                  letterSpacing: 0.7,
                  textTransform: 'uppercase',
                },
              ]}
            >
              {overline}
            </Text>
          ) : null}
          <Text numberOfLines={1} style={[typography.h2, { color: colors.textPrimary }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={[typography.bodySmall, { marginTop: 2, color: colors.textSecondary }]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={[styles.rightCluster, { gap: space.space2 }]}>
        {trailingAction}

        {onNotificationPress ? (
          <TouchableOpacity
            testID={notificationTestID}
            onPress={onNotificationPress}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={
              unreadCount > 0
                ? `Notifications, ${unreadCount} unread`
                : 'Notifications, no unread'
            }
            style={[
              styles.iconButton,
              {
                minWidth: touchMin,
                minHeight: touchMin,
                borderRadius: radii.control,
                backgroundColor: colors.surfaceSecondary,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <Bell size={19} color={colors.textSecondary} strokeWidth={2} />
            {unreadCount > 0 ? (
              <View
                style={[
                  styles.unreadDot,
                  {
                    backgroundColor: accent.primary,
                    borderColor: colors.surfaceSecondary,
                  },
                ]}
              />
            ) : null}
          </TouchableOpacity>
        ) : null}

        {avatarSlot || avatarLabel || onAvatarPress ? (
          <TouchableOpacity
            testID={avatarTestID}
            onPress={onAvatarPress}
            disabled={!onAvatarPress}
            activeOpacity={0.8}
            accessibilityRole={onAvatarPress ? 'button' : 'image'}
            accessibilityLabel={avatarLabel ? `Profile, ${avatarLabel}` : 'Profile'}
            style={[
              styles.avatarButton,
              {
                minWidth: touchMin,
                minHeight: touchMin,
                borderRadius: radii.pill,
                backgroundColor: colors.surfaceSecondary,
                borderColor: accent.border,
              },
            ]}
          >
            {avatarSlot ?? (
              <Text
                numberOfLines={1}
                style={[
                  typography.label,
                  { color: accent.primary, fontFamily: fonts.semiBold },
                ]}
              >
                {(avatarLabel || 'U').slice(0, 2).toUpperCase()}
              </Text>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  leftCluster: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  emblemBox: {
    width: 38,
    height: 38,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconButton: {
    position: 'relative',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  avatarButton: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
});
