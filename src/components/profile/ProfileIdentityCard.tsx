import React from 'react';
import { View, Text, Pressable, Image, StyleSheet } from 'react-native';
import {
  Pencil,
  BadgeCheck,
  CircleDot,
  SlidersHorizontal,
  Flame,
  CheckCircle2,
  Sprout,
} from 'lucide-react-native';
import { Colors, Fonts, BorderRadius } from '../../constants/theme';
import { UserProfile } from '../../types';

interface ProfileIdentityCardProps {
  user: UserProfile;
  onEditPress: () => void;
}

export const ProfileIdentityCard: React.FC<ProfileIdentityCardProps> = ({
  user,
  onEditPress,
}) => {
  const initials =
    user.name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'AM';

  return (
    <View style={styles.card}>
      {/* Top Identity Row */}
      <View style={styles.topRow}>
        <View style={styles.leftIdentity}>
          {/* 64x64 Avatar + Floating Edit Badge */}
          <View style={styles.avatarContainer}>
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
            <Pressable
              onPress={onEditPress}
              style={({ pressed }) => [
                styles.editAvatarBadge,
                pressed && styles.pressedScale,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Edit profile photo and details"
              hitSlop={6}
            >
              <Pencil size={11} color={Colors.onPrimary} strokeWidth={2.4} />
            </Pressable>
          </View>

          {/* Name, Email & Tier Pill */}
          <View style={styles.infoColumn}>
            <View style={styles.nameRow}>
              <Text style={styles.userName} numberOfLines={1}>
                {user.name}
              </Text>
              <BadgeCheck
                size={16}
                color={Colors.primary}
                strokeWidth={2.2}
              />
            </View>

            <Text style={styles.userEmail} numberOfLines={1}>
              {user.email}
            </Text>

            <View style={styles.memberBadge}>
              <CircleDot
                size={11}
                color={Colors.primary}
                strokeWidth={2.4}
              />
              <Text style={styles.memberBadgeText}>{user.tier}</Text>
            </View>
          </View>
        </View>

        {/* Right Tune / Edit Profile Details Button */}
        <Pressable
          onPress={onEditPress}
          style={({ pressed }) => [
            styles.tuneButton,
            pressed && styles.pressedScale,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Edit Profile Details"
          hitSlop={8}
        >
          <SlidersHorizontal
            size={19}
            color={Colors.onSurfaceVariant}
            strokeWidth={2}
          />
        </Pressable>
      </View>

      {/* Quick Vitality Metrics Grid */}
      <View style={styles.metricsGrid}>
        {/* Metric 1: Rhythm Streak */}
        <View style={styles.metricTile}>
          <View style={styles.metricValueRow}>
            <Flame size={14} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.metricValueText}>
              {user.rhythmStreakDays}d
            </Text>
          </View>
          <Text style={styles.metricLabel}>Rhythm Streak</Text>
        </View>

        {/* Metric 2: On-Time Intent */}
        <View style={styles.metricTile}>
          <View style={styles.metricValueRow}>
            <CheckCircle2
              size={14}
              color={Colors.primary}
              strokeWidth={2.2}
            />
            <Text style={styles.metricValueText}>
              {user.onTimeIntentPct}%
            </Text>
          </View>
          <Text style={styles.metricLabel}>On-Time Intent</Text>
        </View>

        {/* Metric 3: Mind Score */}
        <View style={styles.metricTile}>
          <View style={styles.metricValueRow}>
            <Sprout size={14} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.metricValueText}>{user.mindScoreLabel}</Text>
          </View>
          <Text style={styles.metricLabel}>Mind Score</Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderRadius: 16,
    padding: 16,
    marginBottom: 22,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 20,
    elevation: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  leftIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  avatarContainer: {
    position: 'relative',
    width: 64,
    height: 64,
  },
  avatarImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.surfaceContainer,
  },
  avatarFallback: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontFamily: Fonts.bold,
    fontSize: 20,
    color: Colors.onPrimary,
  },
  editAvatarBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.primary, // #48615A
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
    elevation: 3,
  },
  infoColumn: {
    flex: 1,
    flexDirection: 'column',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 1,
  },
  userName: {
    fontFamily: Fonts.semiBold,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.1,
    color: Colors.onSurface,
    flexShrink: 1,
  },
  userEmail: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
    marginBottom: 6,
  },
  memberBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer, // #D5E7DC
  },
  memberBadgeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.3,
    color: Colors.onSecondaryContainer, // #58685F
  },
  tuneButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  metricTile: {
    flex: 1,
    backgroundColor: Colors.surfaceContainerLow, // #F1F3FE
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  metricValueText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    lineHeight: 18,
    color: Colors.onSurface,
  },
  metricLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.2,
    color: Colors.secondary,
  },
  pressedScale: {
    opacity: 0.8,
    transform: [{ scale: 0.94 }],
  },
});
