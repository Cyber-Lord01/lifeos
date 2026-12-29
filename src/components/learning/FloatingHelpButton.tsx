import React from 'react';
import { Platform, Pressable, StyleSheet, Text, ViewStyle } from 'react-native';
import * as SafeAreaContext from 'react-native-safe-area-context';
import { HelpCircle } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLearning } from '../../context/LearningContext';
import { Spacing } from '../../constants/theme';
import { getFloatingControlBottom } from '../navigation/navConfig';

/**
 * Contextual Help Centre entry button.
 * - Mobile: compact 42px Liquid Glass circle positioned cleanly above FloatingCopilotPill.
 * - Desktop: sleek bottom-right Liquid Glass "Help" pill.
 * - Hidden during welcome, active tutorials, Help Centre modal, and on /copilot (which uses its top bar button).
 */
export const FloatingHelpButton: React.FC = () => {
  const { colors, fonts, shadows, isDark, isDesktop } = useTheme();
  const {
    currentModule,
    welcomeVisible,
    helpCentreVisible,
    progress,
    completionBanner,
    openHelpCentre,
  } = useLearning();

  const insets =
    typeof SafeAreaContext.useSafeAreaInsets === 'function'
      ? SafeAreaContext.useSafeAreaInsets()
      : { top: 0, bottom: 0, left: 0, right: 0 };

  if (
    welcomeVisible ||
    helpCentreVisible ||
    progress.activeTutorialId ||
    completionBanner ||
    currentModule === 'copilot'
  ) {
    return null;
  }

  const glassFill = isDark ? 'rgba(24, 26, 31, 0.86)' : 'rgba(251, 251, 253, 0.90)';
  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(20px) saturate(180%)',
          WebkitBackdropFilter: 'blur(20px) saturate(180%)',
          cursor: 'pointer',
        } as unknown as ViewStyle)
      : undefined;

  const bottom = isDesktop
    ? 24
    : getFloatingControlBottom(insets.bottom, false) + 58;
  const right = isDesktop ? 24 : Spacing.lg + 3;

  return (
    <Pressable
      testID="floating-help-centre-btn"
      onPress={() => openHelpCentre({ tab: 'guides' })}
      accessibilityRole="button"
      accessibilityLabel="Open Contextual Help Centre and Guides"
      hitSlop={8}
      style={({ pressed }) => [
        styles.base,
        isDesktop ? styles.desktopPill : styles.mobileCircle,
        shadows.subtle,
        {
          bottom,
          right,
          backgroundColor: glassFill,
          borderColor: colors.borderActive,
        },
        webGlass,
        pressed && styles.pressed,
      ]}
    >
      <HelpCircle size={isDesktop ? 16 : 19} color={colors.accentBlue} strokeWidth={2.2} />
      {isDesktop ? (
        <Text
          style={[
            styles.desktopLabel,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          Help
        </Text>
      ) : null}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  base: {
    position: 'absolute',
    zIndex: 55,
    elevation: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  desktopPill: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    gap: 6,
  },
  desktopLabel: {
    fontSize: 13,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.94 }],
  },
});
