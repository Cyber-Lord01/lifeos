import React from 'react';
import { View, Text, Pressable, Image, StyleSheet } from 'react-native';
import { Bell, Infinity as InfinityIcon } from 'lucide-react-native';
import { Colors, Fonts } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { getUserInitials } from '../../utils/userUtils';

interface ProfileTopBarProps {
  onEditProfilePress?: () => void;
  onNotificationsPress?: () => void;
}

export const ProfileTopBar: React.FC<ProfileTopBarProps> = ({
  onEditProfilePress,
  onNotificationsPress,
}) => {
  const { user, unreadNotificationsCount, markNotificationsRead } = useLifeOS();

  const handleBellPress = () => {
    markNotificationsRead();
    onNotificationsPress?.();
  };

  const initials = getUserInitials(user.name);

  return (
    <View style={styles.container}>
      {/* Left: Brand Emblem & Title */}
      <View style={styles.leftRow}>
        <View style={styles.logoEmblem}>
          <InfinityIcon size={16} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.emblemSubtext}>LifeOS</Text>
        </View>
        <View style={styles.brandTextCol}>
          <Text style={styles.brandSubtitle}>LIFEOS</Text>
          <Text style={styles.screenTitle}>Profile</Text>
        </View>
      </View>

      {/* Right: Notification Bell & User Avatar */}
      <View style={styles.rightRow}>
        <Pressable
          onPress={handleBellPress}
          style={({ pressed }) => [
            styles.iconButton,
            pressed && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            unreadNotificationsCount > 0
              ? `Notifications, ${unreadNotificationsCount} unread`
              : 'Notifications, no unread'
          }
          hitSlop={10}
        >
          <Bell size={21} color={Colors.onSurfaceVariant} strokeWidth={1.9} />
          {unreadNotificationsCount > 0 && <View style={styles.unreadDot} />}
        </Pressable>

        <Pressable
          onPress={onEditProfilePress}
          style={({ pressed }) => [
            styles.avatarWrapper,
            pressed && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Edit Profile, ${user.name}`}
          hitSlop={8}
        >
          {user.avatarUrl ? (
            <Image
              source={{ uri: user.avatarUrl }}
              style={styles.avatarImage}
            />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
          )}
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoEmblem: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#EFF1F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemSubtext: {
    fontFamily: Fonts.semiBold,
    fontSize: 6.5,
    lineHeight: 8,
    color: Colors.primary,
    marginTop: 1,
  },
  brandTextCol: {
    flexDirection: 'column',
  },
  brandSubtitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.8,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  screenTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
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
    backgroundColor: Colors.primary,
  },
  avatarWrapper: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: Colors.surfaceContainerHighest,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceContainer,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primaryContainer,
  },
  avatarInitials: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: Colors.onPrimary,
  },
  buttonPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.96 }],
  },
});
