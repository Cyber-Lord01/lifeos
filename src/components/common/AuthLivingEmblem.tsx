import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { LifeOSLogoMark } from './LifeOSLogoMark';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.loop === 'function' &&
    typeof Animated.timing === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Living LifeOS emblem for Auth headers (Sign In & Register).
 * Features the official Precision Monolith L Liquid Glass logo suspended inside
 * a gently breathing studio prism halo.
 */
export const AuthLivingEmblem: React.FC = () => {
  const { colors, prefersReducedMotion } = useTheme();

  const haloScale = useRef(HAS_ANIMATED ? new Animated.Value(0.94) : null);
  const floatY = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (
      !HAS_ANIMATED ||
      prefersReducedMotion ||
      !haloScale.current ||
      !floatY.current
    ) {
      return;
    }

    const breatheLoop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(haloScale.current, {
            toValue: 1.12,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(haloScale.current, {
            toValue: 0.94,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        Animated.sequence([
          Animated.timing(floatY.current, {
            toValue: -4,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(floatY.current, {
            toValue: 2,
            duration: 2100,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      ])
    );

    breatheLoop.start();
    return () => breatheLoop.stop();
  }, [prefersReducedMotion]);

  return (
    <View testID="auth-living-emblem" style={styles.wrap}>
      {HAS_ANIMATED && haloScale.current && !prefersReducedMotion ? (
        <Animated.View
          style={[
            styles.halo,
            {
              backgroundColor: colors.blueTint,
              transform: [{ scale: haloScale.current }],
            },
          ]}
        />
      ) : (
        <View style={[styles.halo, { backgroundColor: colors.blueTint }]} />
      )}

      <Animated.View
        style={
          HAS_ANIMATED && floatY.current && !prefersReducedMotion
            ? { transform: [{ translateY: floatY.current }] }
            : undefined
        }
      >
        <LifeOSLogoMark size={68} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    width: 92,
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  halo: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
  },
});
