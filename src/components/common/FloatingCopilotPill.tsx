import React from 'react';
import { Platform, StyleSheet, ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { getFloatingControlBottom } from '../navigation/navConfig';
import { SpringPressable } from '../ui/MotionPrimitives';

interface FloatingCopilotPillProps {
  onPress?: () => void;
}

export const FloatingCopilotPill: React.FC<FloatingCopilotPillProps> = ({ onPress }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDesktop, colors, radii, layout, shadows } = useTheme();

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
  const buttonSize = Math.max(48, layout.mobile.minTouchTarget);

  return (
    <SpringPressable
      testID="floating-copilot-pill"
      onPress={handlePress}
      pressedScale={0.9}
      style={[
        styles.hostPosition,
        { bottom: bottomPosition },
      ]}
      contentStyle={[
        shadows.floating,
        styles.circleButton,
        {
          width: buttonSize,
          height: buttonSize,
          minWidth: buttonSize,
          minHeight: buttonSize,
          borderRadius: radii.pill,
          backgroundColor: colors.accentCyan,
        },
        Platform.OS === 'web'
          ? ({
              transitionProperty: 'transform, box-shadow',
              transitionDuration: '160ms',
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            } as ViewStyle)
          : undefined,
      ]}
      accessibilityRole="button"
      accessibilityLabel="Open LifeOS Copilot AI Assistant"
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Sparkles size={20} color={colors.onAccentCyan} strokeWidth={2.1} />
    </SpringPressable>
  );
};

const styles = StyleSheet.create({
  hostPosition: {
    position: 'absolute',
    right: Spacing.lg,
    zIndex: 60,
  },
  circleButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
