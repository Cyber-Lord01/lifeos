import React from 'react';
import { Pressable, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { Colors, Typography, BorderRadius, Spacing } from '../../constants/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface FloatingCopilotPillProps {
  onPress?: () => void;
}

export const FloatingCopilotPill: React.FC<FloatingCopilotPillProps> = ({ onPress }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else {
      router.push('/copilot' as any);
    }
  };

  const bottomPosition = Spacing.bottomDockOffset + insets.bottom + 12;

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        styles.pill,
        { bottom: bottomPosition },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel="Open LifeOS AI Companion"
    >
      <Sparkles size={18} color={Colors.primary} />
      <Text style={[Typography.labelMd, styles.labelText]}>Copilot</Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    right: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.base,
    paddingVertical: 10,
    backgroundColor: Colors.tertiaryFixed,
    borderRadius: BorderRadius.full,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 6,
    zIndex: 99,
  },
  labelText: {
    fontWeight: '600',
    color: Colors.onTertiaryFixed,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.96 }],
  },
});
