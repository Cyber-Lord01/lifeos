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

function triggerLightHaptic() {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(12);
    } catch {
      // Ignore vibration permission blocks
    }
  }
}

/**
 * Pure living, continuously morphing Live AI orb on the Home screen.
 * - No black LIVE pill: just the fluid Iridescent Liquid Chrome orb with lively float
 *   and dual expanding ripple rings so users immediately feel it is live and interactive.
 * - Symmetrical bottom-left on mobile; compact glass pill beside Help on desktop.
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
  const ring1 = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;
  const ring2 = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;

  useEffect(() => {
    if (!HAS_ANIMATED || !hoverY || !ring1 || !ring2 || prefersReducedMotion) {
      return;
    }

    const bobLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(hoverY, {
          toValue: -7,
          duration: 1450,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(hoverY, {
          toValue: 3,
          duration: 1450,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    const pulse1Loop = Animated.loop(
      Animated.sequence([
        Animated.timing(ring1, {
          toValue: 1,
          duration: 1850,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(ring1, {
          toValue: 0,
          duration: 60,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    const pulse2Timer = setTimeout(() => {
      const pulse2Loop = Animated.loop(
        Animated.sequence([
          Animated.timing(ring2, {
            toValue: 1,
            duration: 1850,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(ring2, {
            toValue: 0,
            duration: 60,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ])
      );
      pulse2Loop.start();
    }, 920);

    bobLoop.start();
    pulse1Loop.start();

    return () => {
      clearTimeout(pulse2Timer);
      bobLoop.stop();
      pulse1Loop.stop();
      ring2.stopAnimation();
    };
  }, [hoverY, ring1, ring2, prefersReducedMotion]);

  const handlePress = () => {
    triggerLightHaptic();
    if (onPress) {
      onPress();
    } else if (router) {
      router.push('/copilot?mode=live' as never);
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

  const ringBorderColor = isDark
    ? 'rgba(56, 189, 248, 0.58)'
    : 'rgba(29, 78, 216, 0.44)';

  const makeRingStyle = (val: Animated.Value | null) =>
    HAS_ANIMATED && val && !prefersReducedMotion
      ? {
          opacity: val.interpolate({
            inputRange: [0, 0.25, 1],
            outputRange: [0.05, 0.52, 0],
          }),
          transform: [
            {
              scale: val.interpolate({
                inputRange: [0, 1],
                outputRange: [0.82, 1.56],
              }),
            },
          ],
        }
      : { opacity: 0 };

  const content = (
    <Pressable
      testID="floating-live-orb-button"
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel="Start LifeOS Live Voice AI"
      hitSlop={10}
      style={({ pressed }) => [
        isDesktop ? styles.desktopPill : styles.mobilePureOrbButton,
        isDesktop && shadows.floating,
        isDesktop
          ? {
              backgroundColor: isDark
                ? 'rgba(20, 23, 29, 0.84)'
                : 'rgba(248, 250, 253, 0.88)',
              borderColor: isDark
                ? 'rgba(125, 211, 252, 0.34)'
                : 'rgba(29, 78, 216, 0.22)',
            }
          : undefined,
        isDesktop ? webGlass : Platform.OS === 'web' ? ({ cursor: 'pointer' } as unknown as ViewStyle) : undefined,
        pressed && styles.pressed,
      ]}
    >
      {!isDesktop && HAS_ANIMATED ? (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.rippleRing,
              { borderColor: ringBorderColor },
              makeRingStyle(ring1),
            ]}
          />
          <Animated.View
            pointerEvents="none"
            style={[
              styles.rippleRing,
              { borderColor: ringBorderColor },
              makeRingStyle(ring2),
            ]}
          />
        </>
      ) : null}

      <View style={styles.orbWrap}>
        <LiveVoiceOrb
          testID="floating-live-orb-graphic"
          size={isDesktop ? 28 : 54}
          state="listening"
          audioLevel={0.18}
          isDark={isDark}
          compact
          reducedMotion={prefersReducedMotion}
        />
      </View>

      {isDesktop ? (
        <Text
          style={[
            styles.desktopLabel,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          Live
        </Text>
      ) : null}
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
  mobilePureOrbButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  rippleRing: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
  },
  orbWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  desktopPill: {
    height: 40,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  desktopLabel: {
    fontSize: 13,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.91 }],
  },
});
