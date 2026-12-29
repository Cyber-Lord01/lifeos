import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { ChevronLeft, HelpCircle, PanelLeft, SquarePen } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.loop === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CopilotTopBarProps {
  onBackPress: () => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  onProfilePress?: () => void;
  onNewChatPress?: () => void;
  onHelpPress?: () => void;
  contextSubtitle?: string;
}

/**
 * Minimal transparent Apple Studio top bar for AI Copilot.
 * Left: Back + ChatGPT-style Sidebar toggle, Center: LifeOS + breathing dot, Right: Help + New Chat.
 */
export const CopilotTopBar: React.FC<CopilotTopBarProps> = ({
  onBackPress,
  onToggleSidebar,
  isSidebarOpen = false,
  onNewChatPress,
  onProfilePress,
  onHelpPress,
  contextSubtitle = 'Synced',
}) => {
  const { colors, fonts, shadows, prefersReducedMotion } = useTheme();
  const pulseAnim = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !pulseAnim.current || prefersReducedMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim.current, {
          toValue: 1.45,
          duration: 1100,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulseAnim.current, {
          toValue: 1,
          duration: 1100,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [prefersReducedMotion]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <SpotlightAnchor id="copilot-top-bar">
      <View testID="copilot-top-bar" style={styles.container}>
        {/* Left: Back + Sidebar Toggle */}
        <View style={styles.leftCluster}>
          <Pressable
            onPress={onBackPress}
            style={({ pressed }) => [
              styles.circleBtn,
              shadows.subtle,
              {
                backgroundColor: colors.surfacePrimary,
                borderColor: colors.borderSubtle,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back to previous screen"
          >
            <ChevronLeft size={19} color={colors.textPrimary} strokeWidth={2.2} />
          </Pressable>

          {onToggleSidebar ? (
            <Pressable
              testID="copilot-sidebar-toggle-btn"
              onPress={onToggleSidebar}
              style={({ pressed }) => [
                styles.circleBtn,
                shadows.subtle,
                {
                  backgroundColor: isSidebarOpen
                    ? colors.surfaceSecondary
                    : colors.surfacePrimary,
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ expanded: isSidebarOpen }}
              accessibilityLabel={isSidebarOpen ? 'Hide chat history sidebar' : 'Show chat history sidebar'}
            >
              <PanelLeft size={17} color={colors.textPrimary} strokeWidth={2} />
            </Pressable>
          ) : null}
        </View>

        {/* Center: LifeOS + Live Breathing Green Dot */}
        <View style={styles.centerCol}>
          <View style={styles.titleRow}>
            <View style={styles.dotHost}>
              {HAS_ANIMATED && pulseAnim.current && !prefersReducedMotion ? (
                <Animated.View
                  style={[
                    styles.dotHalo,
                    {
                      backgroundColor: colors.success,
                      transform: [{ scale: pulseAnim.current }],
                      opacity: pulseAnim.current.interpolate({
                        inputRange: [1, 1.45],
                        outputRange: [0.35, 0],
                      }),
                    },
                  ]}
                />
              ) : null}
              <View style={[styles.liveDot, { backgroundColor: colors.success }]} />
            </View>
            <Text
              style={[
                styles.title,
                { fontFamily: fonts.semiBold, color: colors.textPrimary },
              ]}
            >
              LifeOS Copilot
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.subtitle,
              { fontFamily: fonts.medium, color: colors.textMuted },
            ]}
          >
            {contextSubtitle}
          </Text>
        </View>

        {/* Right: Help + New Chat Buttons */}
        <View style={styles.leftCluster}>
          {onHelpPress ? (
            <Pressable
              testID="copilot-help-btn"
              onPress={onHelpPress}
              style={({ pressed }) => [
                styles.circleBtn,
                shadows.subtle,
                {
                  backgroundColor: colors.surfacePrimary,
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Open Copilot Learning Guide"
            >
              <HelpCircle size={17} color={colors.accentBlue} strokeWidth={2.1} />
            </Pressable>
          ) : null}

          <Pressable
            testID="copilot-new-chat-btn"
            onPress={onNewChatPress ?? onProfilePress}
            style={({ pressed }) => [
              styles.circleBtn,
              shadows.subtle,
              {
                backgroundColor: colors.surfacePrimary,
                borderColor: colors.borderSubtle,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={onNewChatPress ? 'Start a new chat' : 'Open profile'}
          >
            <SquarePen size={16.5} color={colors.textPrimary} strokeWidth={2} />
          </Pressable>
        </View>
      </View>
    </SpotlightAnchor>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  leftCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerCol: {
    alignItems: 'center',
    gap: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dotHost: {
    width: 12,
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotHalo: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  title: {
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.25,
  },
  subtitle: {
    fontSize: 11,
    lineHeight: 14,
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.92 }],
  },
});
