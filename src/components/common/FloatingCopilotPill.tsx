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

  // 64px floating dock height + floating dock bottom offset + 14px clear buffer
  const dockBottom = Math.max(insets.bottom, 12);
  const bottomPosition = 64 + dockBottom + 14;

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        styles.pill,
        { bottom: bottomPosition },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel="Open LifeOS Copilot AI Assistant"
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Sparkles size={18} color={Colors.primary} strokeWidth={2.2} />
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
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.6)',
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 8,
    zIndex: 60,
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
