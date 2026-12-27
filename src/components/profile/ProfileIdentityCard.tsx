import React from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { UserProfile } from '../../types';

interface ProfileIdentityCardProps {
  user: UserProfile;
  onEditPress: () => void;
}

/**
 * Sculpted 26px Apple Studio Identity card with quiet 3-stat inset strip.
 */
export const ProfileIdentityCard: React.FC<ProfileIdentityCardProps> = ({
  user,
  onEditPress,
}) => {
  const { colors, fonts, radii, shadows, typography } = useTheme();

  const initials =
    user.name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'AM';

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="profile-identity-card"
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.card,
        },
      ]}
    >
      {/* Top Identity Row */}
      <Pressable
        onPress={onEditPress}
        style={({ pressed }) => [
          styles.identityRow,
          webPointer,
          pressed && { opacity: 0.82 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Edit profile for ${user.name}`}
      >
        <View
          style={[
            styles.avatarWrap,
            { backgroundColor: colors.accentCyan },
          ]}
        >
          {user.avatarUrl ? (
            <Image source={{ uri: user.avatarUrl }} style={styles.avatarImage} />
          ) : (
            <Text
              style={[
                styles.avatarInitials,
                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
              ]}
            >
              {initials}
            </Text>
          )}
        </View>

        <View style={styles.infoCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.userName,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {user.name}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.userEmail,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {user.email}
          </Text>
        </View>
      </Pressable>

      {/* Quiet 3-Stat Inset Strip */}
      <View style={styles.statsGrid}>
        <View style={[styles.statTile, { backgroundColor: colors.surfaceSecondary }]}>
          <Text
            style={[
              styles.statValue,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {user.rhythmStreakDays}d
          </Text>
          <Text style={[styles.statLabel, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            Streak
          </Text>
        </View>

        <View style={[styles.statTile, { backgroundColor: colors.surfaceSecondary }]}>
          <Text
            style={[
              styles.statValue,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {user.onTimeIntentPct}%
          </Text>
          <Text style={[styles.statLabel, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            On-time
          </Text>
        </View>

        <View style={[styles.statTile, { backgroundColor: colors.surfaceSecondary }]}>
          <Text
            style={[
              styles.statValue,
              typography.tabular,
              { fontFamily: fonts.semiBold, color: colors.accentBlue },
            ]}
          >
            {user.activeDomains.length}
          </Text>
          <Text style={[styles.statLabel, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            Domains
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 18,
    gap: 16,
    marginBottom: 16,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    fontSize: 18,
    lineHeight: 22,
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  userName: {
    fontSize: 18,
    lineHeight: 23,
    letterSpacing: -0.3,
  },
  userEmail: {
    fontSize: 13,
    lineHeight: 18,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  statTile: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontSize: 16,
    lineHeight: 21,
  },
  statLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
});
