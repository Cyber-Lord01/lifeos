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
import { ChevronDown, Menu, X } from 'lucide-react-native';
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
  onToggleVoiceMode?: () => void;
  isVoiceMode?: boolean;
  contextSubtitle?: string;
}

/**
 * Exact 3-item Deep Obsidian Isoline top bar:
 * Left: Menu (≡) History Sidebar · Center: "LifeOS · LIVE ∨" glass pill · Right: Close (×) Back to Home.
 * (Legacy 4-button Apple Studio bar preserved in comments below for reference.)
 */
export const CopilotTopBar: React.FC<CopilotTopBarProps> = ({
  onBackPress,
  onToggleSidebar,
  isSidebarOpen = false,
  onToggleVoiceMode,
  isVoiceMode = false,
}) => {
  const { fonts, prefersReducedMotion } = useTheme();
  const pulseAnim = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !pulseAnim.current || prefersReducedMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim.current, {
          toValue: 1.5,
          duration: 1000,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulseAnim.current, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [prefersReducedMotion]);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          cursor: 'pointer',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
        } as unknown as ViewStyle)
      : undefined;

  return (
    <SpotlightAnchor id="copilot-top-bar">
      <View testID="copilot-top-bar" style={styles.container}>
        {/* Left: Minimal History Menu (≡) */}
        <Pressable
          testID="copilot-sidebar-toggle-btn"
          onPress={onToggleSidebar}
          disabled={!onToggleSidebar}
          style={({ pressed }) => [
            styles.circleBtn,
            isSidebarOpen && styles.circleBtnActive,
            webPointer,
            pressed && styles.pressed,
          ]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ expanded: isSidebarOpen }}
          accessibilityLabel={
            isSidebarOpen ? 'Hide chat history sidebar' : 'Show chat history sidebar'
          }
        >
          <Menu size={18} color="#E2E8F0" strokeWidth={2} />
        </Pressable>

        {/* Center: Isoline "LifeOS  LIVE ∨" Glass Pill */}
        <Pressable
          testID="copilot-live-mode-pill"
          onPress={onToggleVoiceMode}
          disabled={!onToggleVoiceMode}
          accessibilityRole="button"
          accessibilityLabel={isVoiceMode ? 'Switch to conversation view' : 'Start LifeOS Live Voice'}
          style={({ pressed }) => [
            styles.centerPill,
            isVoiceMode && styles.centerPillActive,
            webPointer,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.title, { fontFamily: fonts.semiBold }]}>LifeOS</Text>
          <View style={[styles.liveBadge, isVoiceMode && styles.liveBadgeActive]}>
            <View style={styles.dotHost}>
              {HAS_ANIMATED && pulseAnim.current && !prefersReducedMotion ? (
                <Animated.View
                  style={[
                    styles.dotHalo,
                    {
                      transform: [{ scale: pulseAnim.current }],
                      opacity: pulseAnim.current.interpolate({
                        inputRange: [1, 1.5],
                        outputRange: [0.55, 0],
                      }),
                    },
                  ]}
                />
              ) : null}
              <View style={styles.liveDot} />
            </View>
            <Text style={[styles.liveText, { fontFamily: fonts.bold }]}>LIVE</Text>
          </View>
          <ChevronDown size={13} color="rgba(226, 232, 240, 0.58)" strokeWidth={2.2} />
        </Pressable>

        {/* Right: Clean Close / Back to Home (×) */}
        <Pressable
          testID="copilot-close-back-btn"
          onPress={onBackPress}
          style={({ pressed }) => [styles.circleBtn, webPointer, pressed && styles.pressed]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back to previous screen"
        >
          <X size={18} color="#E2E8F0" strokeWidth={2.1} />
        </Pressable>

        {/* Legacy Copilot Top Bar (preserved commented out for reference):
            - Left cluster had ChevronLeft + PanelLeft
            - Center showed "LifeOS Copilot" + contextSubtitle
            - Right cluster had HelpCircle (copilot-help-btn) + SquarePen (New Chat)
        */}
      </View>
    </SpotlightAnchor>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: 'transparent',
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    borderColor: 'rgba(129, 140, 248, 0.45)',
  },
  centerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 11,
    height: 38,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  centerPillActive: {
    backgroundColor: 'rgba(91, 90, 247, 0.22)',
    borderColor: 'rgba(129, 140, 248, 0.5)',
  },
  title: {
    fontSize: 14,
    color: '#F8FAFC',
    letterSpacing: 0.15,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  liveBadgeActive: {
    backgroundColor: '#5B5AF7',
  },
  dotHost: {
    width: 8,
    height: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotHalo: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#A5B4FC',
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#FFFFFF',
  },
  liveText: {
    fontSize: 9.5,
    letterSpacing: 0.75,
    color: '#E2E8F0',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.94 }],
  },
});
