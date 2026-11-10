import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Image,
} from 'react-native';
import { Bell, Infinity as InfinityIcon } from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { getUserInitials } from '../../utils/userUtils';

interface CalendarTopBarProps {
  onNotificationPress?: () => void;
  onProfilePress?: () => void;
}

export const CalendarTopBar: React.FC<CalendarTopBarProps> = ({
  onNotificationPress,
  onProfilePress,
}) => {
  const { user, unreadNotificationsCount, markNotificationsRead } = useLifeOS();

  const handleBellPress = () => {
    markNotificationsRead();
    onNotificationPress?.();
  };

  return (
    <View style={styles.container}>
      <View style={styles.leftRow}>
        <View style={styles.emblemBox}>
          <InfinityIcon size={18} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.emblemSubtext}>LifeOS</Text>
        </View>
        <View style={styles.titleStack}>
          <Text style={styles.overlineText}>LIFEOS</Text>
          <Text style={styles.screenTitle}>Calendar</Text>
        </View>
      </View>

      <View style={styles.rightRow}>
        <Pressable
          onPress={handleBellPress}
          style={({ pressed }) => [
            styles.bellButton,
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
          <Bell size={20} color="#424846" strokeWidth={2} />
          {unreadNotificationsCount > 0 && <View style={styles.unreadDot} />}
        </Pressable>

        <Pressable
          onPress={onProfilePress}
          style={({ pressed }) => [
            styles.avatarButton,
            pressed && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Profile, ${user.name}`}
          hitSlop={8}
        >
          {user.avatarUrl ? (
            <Image source={{ uri: user.avatarUrl }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarInitials}>{getUserInitials(user.name)}</Text>
            </View>
          )}
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: 'rgba(250, 249, 254, 0.85)',
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emblemBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemSubtext: {
    fontFamily: FontFamily.bold,
    fontSize: 6.5,
    color: Colors.primary,
    marginTop: -2,
    letterSpacing: 0.2,
  },
  titleStack: {
    justifyContent: 'center',
  },
  overlineText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 1.0,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  screenTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 20,
    color: Colors.onSurface,
    letterSpacing: -0.2,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadDot: {
    position: 'absolute',
    top: 10,
    right: 11,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Colors.primary,
    borderWidth: 1.5,
    borderColor: Colors.background,
  },
  avatarButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.4)',
    backgroundColor: Colors.surfaceContainerHigh,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.secondaryContainer,
  },
  avatarInitials: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: Colors.onSecondaryContainer,
  },
  buttonPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.97 }],
  },
});
