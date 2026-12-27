import React, { useEffect, useRef } from 'react';
import { Animated, DimensionValue, Platform, StyleProp, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface SkeletonLoaderProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Subtle Apple Studio Minimal pulsing skeleton placeholder for loading cards and rows.
 */
export const SkeletonLoader: React.FC<SkeletonLoaderProps> = ({
  width = '100%',
  height = 16,
  borderRadius = 10,
  style,
  testID = 'skeleton-loader',
}) => {
  const { colors, prefersReducedMotion } = useTheme();
  const opacity = useRef(HAS_ANIMATED ? new Animated.Value(0.45) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !opacity.current || prefersReducedMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity.current, {
          toValue: 0.9,
          duration: 750,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(opacity.current, {
          toValue: 0.45,
          duration: 750,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [prefersReducedMotion]);

  const baseStyle: ViewStyle = {
    width,
    height,
    borderRadius,
    backgroundColor: colors.surfaceSecondary,
  };

  if (!HAS_ANIMATED || !opacity.current || prefersReducedMotion) {
    return <View testID={testID} style={[baseStyle, style]} />;
  }

  return (
    <Animated.View
      testID={testID}
      style={[baseStyle, { opacity: opacity.current }, style]}
    />
  );
};
