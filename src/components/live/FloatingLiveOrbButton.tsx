import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import * as ExpoRouter from 'expo-router';
import * as SafeAreaContext from 'react-native-safe-area-context';
import { Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { getFloatingControlBottom } from '../navigation/navConfig';
import { LiveVoiceOrb } from './LiveVoiceOrb';

interface FloatingLiveOrbButtonProps {
  onPress?: () => void;
}

const HAS_ANIMATED = Boolean(
  Animated && typeof Animated.Value === 'function' && Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Hovering, continuously bobbing Live AI orb trigger on the Home screen.
 * Signals visually that tapping it opens the hands-free LifeOS Live voice experience.
 */
export const FloatingLiveOrbButton: React.FC<FloatingLiveOrbButtonProps> = ({
  onPress,
}) => {
  const router = typeof ExpoRouter.useRouter === 'function' ? ExpoRouter.useRouter() : null;
  const insets =
    typeof SafeAreaContext.useSafeAreaInsets === 'function'
      ? SafeAreaContext.useSafeAreaInsets()
      : { top: 0, bottom: 0, left: 0, right: 0 };
  const { isDesktop, isDark, colors, fonts, shadows, prefersReducedMotion } = useTheme();

  const hoverY = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;
  const ringPulse = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;

  useEffect(() => {
    if (!HAS_ANIMATED || !hoverY || !ringPulse || prefersReducedMotion) {
      return;
    }

    const bobLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(hoverY, {
          toValue: -6,
          duration: 1700,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(hoverY, {
          toValue: 3,
          duration: 1700,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(ringPulse, {
          toValue: 1,
          duration: 2000,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(ringPulse, {
          toValue: 0,
          duration: 120,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    bobLoop.start();
    pulseLoop.start();

    return () => {
      bobLoop.stop();
      pulseLoop.stop();
    };
  }, [hoverY, ringPulse, prefersReducedMotion]);

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else if (router) {
      router.push('/live' as never);
    }
  };

  const bottom = isDesktop ? 24 : getFloatingControlBottom(insets.bottom, false);
  const positionStyle: ViewStyle = isDesktop
    ? { bottom, right: 112 }
    : { bottom, left: Spacing.lg };

  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(20px) saturate(180%)',
          WebkitBackdropFilter: 'blur(20px) saturate(180%)',
          cursor: 'pointer',
        } as unknown as ViewStyle)
      : undefined;

  const ringScale =
    HAS_ANIMATED && ringPulse && !prefersReducedMotion
      ? ringPulse.interpolate({
          inputRange: [0, 1],
          outputRange: [0.95, 1.38],
        })
      : 1;

  const ringOpacity =
    HAS_ANIMATED && ringPulse && !prefersReducedMotion
      ? ringPulse.interpolate({
          inputRange: [0, 0.3, 1],
          outputRange: [0.08, 0.45, 0],
        })
      : 0.2;

  const content = (
    <Pressable
      testID="floating-live-orb-button"
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel="Start LifeOS Live Voice AI"
      hitSlop={8}
      style={({ pressed }) => [
        isDesktop ? styles.desktopPill : styles.mobileOrbContainer,
        shadows.floating,
        {
          backgroundColor: isDark
            ? 'rgba(13, 22, 38, 0.86)'
            : 'rgba(246, 250, 255, 0.92)',
          borderColor: 'rgba(56, 189, 248, 0.45)',
        },
        webGlass,
        pressed && styles.pressed,
      ]}
    >
      {!isDesktop && HAS_ANIMATED ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.mobilePulseRing,
            {
              opacity: ringOpacity,
              transform: [{ scale: ringScale }],
            },
          ]}
        />
      ) : null}

      <View style={styles.orbWrap}>
        <LiveVoiceOrb
          testID="floating-live-orb-graphic"
          size={isDesktop ? 26 : 38}
          state="idle"
          reducedMotion={prefersReducedMotion}
        />
      </View>

      {isDesktop ? (
        <View style={styles.desktopTextRow}>
          <View style={styles.liveDot} />
          <Text
            style={[
              styles.desktopLabel,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Live AI
          </Text>
        </View>
      ) : (
        <View style={styles.mobileLiveBadge}>
          <View style={styles.liveDot} />
          <Text style={[styles.mobileLiveLabel, { fontFamily: fonts.bold }]}>LIVE</Text>
        </View>
      )}
    </Pressable>
  );

  if (HAS_ANIMATED && hoverY && !prefersReducedMotion) {
    return (
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.hostPosition,
          positionStyle,
          { transform: [{ translateY: hoverY }] },
        ]}
      >
        {content}
      </Animated.View>
    );
  }

  return (
    <View pointerEvents="box-none" style={[styles.hostPosition, positionStyle]}>
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  hostPosition: {
    position: 'absolute',
    zIndex: 62,
  },
  mobileOrbContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.25,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  mobilePulseRing: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.55)',
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
  },
  orbWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileLiveBadge: {
    position: 'absolute',
    bottom: -7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
    backgroundColor: '#0B1628',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.65)',
  },
  mobileLiveLabel: {
    fontSize: 8.5,
    letterSpacing: 0.6,
    color: '#E0F2FE',
  },
  desktopPill: {
    height: 40,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 20,
    borderWidth: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  desktopTextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  desktopLabel: {
    fontSize: 13,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#38BDF8',
  },
  pressed: {
    opacity: 0.86,
    transform: [{ scale: 0.93 }],
  },
});
