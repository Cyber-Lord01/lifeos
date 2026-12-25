import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { getFloatingControlBottom } from '../navigation/navConfig';

interface FloatingCopilotPillProps {
  onPress?: () => void;
}

export const FloatingCopilotPill: React.FC<FloatingCopilotPillProps> = ({ onPress }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDesktop, colors, fonts, radii, layout, shadows } = useTheme();

  if (isDesktop) {
    return null;
  }

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else {
      router.push('/copilot' as any);
    }
  };

  const bottomPosition = getFloatingControlBottom(insets.bottom, false);

  return (
    <Pressable
      testID="floating-copilot-pill"
      onPress={handlePress}
      style={({ pressed }) => [
        shadows.intelligenceGlow,
        styles.pill,
        {
          bottom: bottomPosition,
          minHeight: layout.mobile.minTouchTarget,
          borderRadius: radii.pill,
          backgroundColor: colors.surfaceSecondary,
          borderColor: colors.borderActive,
        },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel="Open LifeOS Copilot AI Assistant"
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Sparkles size={17} color={colors.accentCyan} strokeWidth={2.2} />
      <Text
        numberOfLines={1}
        style={[
          styles.labelText,
          {
            fontFamily: fonts.semiBold,
            color: colors.textPrimary,
          },
        ]}
      >
        Copilot
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    right: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    zIndex: 60,
  },
  labelText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.96 }],
  },
});
