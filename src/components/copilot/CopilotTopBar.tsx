import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Image,
} from 'react-native';
import { ChevronLeft, Infinity as InfinityIcon } from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

interface CopilotTopBarProps {
  onBackPress: () => void;
  onProfilePress?: () => void;
}

export const CopilotTopBar: React.FC<CopilotTopBarProps> = ({
  onBackPress,
  onProfilePress,
}) => {
  const { user } = useLifeOS();

  return (
    <View style={styles.container}>
      <View style={styles.leftRow}>
        <Pressable
          onPress={onBackPress}
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.buttonPressed,
          ]}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Go back to previous screen"
        >
          <ChevronLeft size={22} color={Colors.onSurface} strokeWidth={2.2} />
        </Pressable>

        <View style={styles.emblemBox}>
          <InfinityIcon size={16} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.emblemSubtext}>LifeOS</Text>
        </View>

        <Text style={styles.screenTitle}>Ai Companion Chat</Text>
      </View>

      <Pressable
        onPress={onProfilePress}
        style={({ pressed }) => [
          styles.avatarButton,
          pressed && styles.buttonPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`User Profile, ${user.name}`}
        hitSlop={8}
      >
        {user.avatarUrl ? (
          <Image source={{ uri: user.avatarUrl }} style={styles.avatarImage} />
        ) : (
          <View style={styles.avatarFallback}>
            <Text style={styles.avatarInitials}>
              {user.name
                .split(' ')
                .map((n) => n[0])
                .join('') || 'AM'}
            </Text>
          </View>
        )}
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: 'rgba(249, 249, 255, 0.88)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(223, 226, 237, 0.35)',
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -8,
  },
  emblemBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: Colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemSubtext: {
    fontFamily: FontFamily.bold,
    fontSize: 5.5,
    color: Colors.primary,
    marginTop: -2,
    letterSpacing: 0.2,
  },
  screenTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
    marginLeft: 2,
  },
  avatarButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: Colors.surfaceContainerHighest,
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
    fontSize: 11,
    color: Colors.onSecondaryContainer,
  },
  buttonPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.96 }],
  },
});
