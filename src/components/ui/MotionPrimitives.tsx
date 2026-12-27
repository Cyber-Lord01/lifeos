import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

function createAnimatedValue(initial: number): Animated.Value | null {
  return HAS_ANIMATED ? new Animated.Value(initial) : null;
}

function parseNumericDirection(prev: string, next: string): 1 | -1 {
  const prevNum = Number(prev.replace(/[^0-9.-]/g, ''));
  const nextNum = Number(next.replace(/[^0-9.-]/g, ''));
  if (!Number.isNaN(prevNum) && !Number.isNaN(nextNum) && prevNum !== nextNum) {
    return nextNum > prevNum ? 1 : -1;
  }
  return 1;
}

/**
 * Tactile spring press wrapper matching best_ui.mp4 micro-interactions.
 * Scales smoothly to `pressedScale` on press-in and springs back on release.
 */
export interface SpringPressableProps extends Omit<PressableProps, 'style' | 'children'> {
  children: React.ReactNode;
  pressedScale?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

export function SpringPressable({
  children,
  pressedScale = 0.965,
  disabled,
  onPressIn,
  onPressOut,
  style,
  contentStyle,
  ...rest
}: SpringPressableProps) {
  const { prefersReducedMotion } = useTheme();
  const scaleAnim = useRef<Animated.Value | null>(createAnimatedValue(1));

  const handlePressIn: PressableProps['onPressIn'] = (event) => {
    if (!disabled && HAS_ANIMATED && scaleAnim.current && !prefersReducedMotion) {
      Animated.spring(scaleAnim.current, {
        toValue: pressedScale,
        stiffness: 440,
        damping: 26,
        mass: 0.7,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }
    onPressIn?.(event);
  };

  const handlePressOut: PressableProps['onPressOut'] = (event) => {
    if (HAS_ANIMATED && scaleAnim.current && !prefersReducedMotion) {
      Animated.spring(scaleAnim.current, {
        toValue: 1,
        stiffness: 340,
        damping: 20,
        mass: 0.75,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }
    onPressOut?.(event);
  };

  const webCursor: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({ cursor: disabled ? 'not-allowed' : 'pointer' } as ViewStyle)
      : undefined;

  if (!HAS_ANIMATED || !scaleAnim.current || prefersReducedMotion) {
    return (
      <Pressable
        disabled={disabled}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={[webCursor, style, contentStyle]}
        {...rest}
      >
        {children}
      </Pressable>
    );
  }

  return (
    <Pressable
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[webCursor, style]}
      {...rest}
    >
      <Animated.View
        style={[
          contentStyle,
          { transform: [{ scale: scaleAnim.current }] },
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Smooth spring-rotated chevron wrapper (0deg <-> 180deg) instead of abrupt snap.
 */
export interface AnimatedChevronProps {
  open: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function AnimatedChevron({ open, children, style }: AnimatedChevronProps) {
  const { prefersReducedMotion } = useTheme();
  const rotAnim = useRef<Animated.Value | null>(createAnimatedValue(open ? 1 : 0));

  useEffect(() => {
    if (!rotAnim.current) return;
    if (prefersReducedMotion) {
      rotAnim.current.setValue(open ? 1 : 0);
      return;
    }
    Animated.spring(rotAnim.current, {
      toValue: open ? 1 : 0,
      stiffness: 320,
      damping: 24,
      mass: 0.8,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [open, prefersReducedMotion]);

  if (!HAS_ANIMATED || !rotAnim.current || prefersReducedMotion) {
    return (
      <View
        style={[
          style,
          { transform: [{ rotate: open ? '180deg' : '0deg' }] },
        ]}
      >
        {children}
      </View>
    );
  }

  const rotate = rotAnim.current.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  return (
    <Animated.View style={[style, { transform: [{ rotate }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Staggered spring entrance wrapper modeled after Apple / best_ui.mp4 motion.
 * Respects reduced-motion preferences and degrades cleanly in Node test runner mocks.
 */
export interface SpringEntranceProps {
  children: React.ReactNode;
  delayMs?: number;
  offsetY?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SpringEntrance({
  children,
  delayMs = 0,
  offsetY = 16,
  style,
  testID,
}: SpringEntranceProps) {
  const { prefersReducedMotion } = useTheme();
  const animRef = useRef<Animated.Value | null>(
    createAnimatedValue(prefersReducedMotion || !HAS_ANIMATED ? 1 : 0)
  );

  useEffect(() => {
    const anim = animRef.current;
    if (!anim || prefersReducedMotion) {
      return;
    }
    const timer = setTimeout(() => {
      Animated.spring(anim, {
        toValue: 1,
        stiffness: 260,
        damping: 24,
        mass: 0.82,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }, delayMs);

    return () => clearTimeout(timer);
  }, [delayMs, prefersReducedMotion]);

  if (!HAS_ANIMATED || !animRef.current || prefersReducedMotion) {
    return (
      <View testID={testID} style={style}>
        {children}
      </View>
    );
  }

  const translateY = animRef.current.interpolate({
    inputRange: [0, 1],
    outputRange: [offsetY, 0],
  });
  const scale = animRef.current.interpolate({
    inputRange: [0, 1],
    outputRange: [0.978, 1],
  });

  return (
    <Animated.View
      testID={testID}
      style={[
        style,
        {
          opacity: animRef.current,
          transform: [{ translateY }, { scale }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Pill-shaped sliding segmented control (like best_ui.mp4 00:06 & 00:18).
 * Glides an active matte pill smoothly between options with spring physics.
 */
export interface SegmentedOption<T extends string> {
  key: T;
  label: string;
}

export interface SlidingSegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SlidingSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
  testID,
}: SlidingSegmentedControlProps<T>) {
  const { colors, fonts, shadows, prefersReducedMotion } = useTheme();
  const [layouts, setLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const pillX = useRef<Animated.Value | null>(createAnimatedValue(0));
  const pillW = useRef<Animated.Value | null>(createAnimatedValue(0));
  const initializedRef = useRef(false);

  const activeLayout = layouts[value];

  useEffect(() => {
    if (!activeLayout || !pillX.current || !pillW.current) {
      return;
    }
    if (!initializedRef.current || prefersReducedMotion) {
      pillX.current.setValue(activeLayout.x);
      pillW.current.setValue(activeLayout.width);
      initializedRef.current = true;
      return;
    }
    Animated.parallel([
      Animated.spring(pillX.current, {
        toValue: activeLayout.x,
        stiffness: 340,
        damping: 27,
        mass: 0.78,
        useNativeDriver: false,
      }),
      Animated.spring(pillW.current, {
        toValue: activeLayout.width,
        stiffness: 340,
        damping: 27,
        mass: 0.78,
        useNativeDriver: false,
      }),
    ]).start();
  }, [activeLayout, prefersReducedMotion]);

  const handleOptionLayout = (key: string) => (event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    setLayouts((prev) => {
      if (prev[key] && Math.abs(prev[key].x - x) < 0.5 && Math.abs(prev[key].width - width) < 0.5) {
        return prev;
      }
      return { ...prev, [key]: { x, width } };
    });
  };

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.segTrack,
        { backgroundColor: colors.surfaceSecondary },
        style,
      ]}
    >
      {HAS_ANIMATED && activeLayout && pillX.current && pillW.current ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.segPill,
            shadows.subtle,
            {
              backgroundColor: colors.surfacePrimary,
              width: pillW.current,
              transform: [{ translateX: pillX.current }],
            },
          ]}
        />
      ) : null}

      {options.map((opt) => {
        const isActive = opt.key === value;
        return (
          <Pressable
            key={opt.key}
            testID={testID ? `${testID}-${opt.key}` : undefined}
            onLayout={handleOptionLayout(opt.key)}
            onPress={() => onChange(opt.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            style={({ pressed }) => [
              styles.segBtn,
              !activeLayout && isActive
                ? { backgroundColor: colors.surfacePrimary, borderRadius: 9999 }
                : null,
              pressed && { opacity: 0.78 },
              Platform.OS === 'web'
                ? ({
                    cursor: 'pointer',
                    transitionProperty: 'opacity',
                    transitionDuration: '120ms',
                  } as ViewStyle)
                : undefined,
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                fontFamily: fonts.semiBold,
                fontSize: 13,
                lineHeight: 17,
                color: isActive ? colors.textPrimary : colors.textSecondary,
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Smooth height-interpolated inline accordion drawer (modeled on best_ui.mp4 00:16-00:17).
 * Animates both opening AND closing smoothly without abrupt snaps or layout jumps.
 */
export interface AnimatedDisclosureProps {
  open: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function AnimatedDisclosure({
  open,
  children,
  style,
  testID,
}: AnimatedDisclosureProps) {
  const { prefersReducedMotion } = useTheme();
  const [mounted, setMounted] = useState(open);
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const progress = useRef<Animated.Value | null>(createAnimatedValue(open ? 1 : 0));

  useEffect(() => {
    if (!HAS_ANIMATED || !progress.current || prefersReducedMotion) {
      setMounted(open);
      progress.current?.setValue(open ? 1 : 0);
      return;
    }

    if (open) {
      setMounted(true);
      Animated.spring(progress.current, {
        toValue: 1,
        stiffness: 290,
        damping: 26,
        mass: 0.8,
        useNativeDriver: false,
      }).start();
    } else if (mounted) {
      Animated.timing(progress.current, {
        toValue: 0,
        duration: 210,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false);
        }
      });
    }
  }, [open, prefersReducedMotion, mounted]);

  if (!mounted) {
    return null;
  }

  if (!HAS_ANIMATED || !progress.current || prefersReducedMotion) {
    return (
      <View testID={testID} style={style}>
        {children}
      </View>
    );
  }

  const handleMeasure = (event: LayoutChangeEvent) => {
    const nextHeight = event.nativeEvent.layout.height;
    if (nextHeight > 0 && Math.abs(nextHeight - measuredHeight) > 1) {
      setMeasuredHeight(nextHeight);
    }
  };

  const translateY = progress.current.interpolate({
    inputRange: [0, 1],
    outputRange: [-6, 0],
  });

  const animatedHeightStyle: ViewStyle | Record<string, unknown> =
    measuredHeight > 0
      ? {
          maxHeight: progress.current.interpolate({
            inputRange: [0, 1],
            outputRange: [0, measuredHeight + 8],
          }),
          overflow: 'hidden',
        }
      : { overflow: 'hidden' };

  return (
    <Animated.View
      testID={testID}
      style={[
        style,
        animatedHeightStyle as ViewStyle,
        {
          opacity: progress.current,
          transform: [{ translateY }],
        },
      ]}
    >
      <View onLayout={handleMeasure}>{children}</View>
    </Animated.View>
  );
}

/**
 * 5-segment horizontal Apple progress bar (Royal Blue while active, Emerald when complete).
 */
export interface SegmentedProgressBarProps {
  completed: number;
  total: number;
  segments?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SegmentedProgressBar({
  completed,
  total,
  segments = 5,
  style,
  testID,
}: SegmentedProgressBarProps) {
  const { colors, prefersReducedMotion } = useTheme();
  const safeTotal = Math.max(1, total);
  const ratio = Math.max(0, Math.min(1, completed / safeTotal));
  const filledCount = Math.round(ratio * segments);
  const allDone = completed >= total && total > 0;
  const fillColor = allDone ? colors.success : colors.accentBlue;

  const animsRef = useRef<Array<Animated.Value | null>>(
    Array.from({ length: segments }, (_, i) => createAnimatedValue(i < filledCount ? 1 : 0))
  );

  useEffect(() => {
    animsRef.current.forEach((anim, idx) => {
      if (!anim) return;
      const target = idx < filledCount ? 1 : 0;
      if (prefersReducedMotion) {
        anim.setValue(target);
        return;
      }
      Animated.spring(anim, {
        toValue: target,
        stiffness: 260,
        damping: 22,
        delay: idx * 32,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    });
  }, [filledCount, prefersReducedMotion]);

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
      style={[styles.segBarRow, style]}
    >
      {Array.from({ length: segments }, (_, idx) => {
        const anim = animsRef.current[idx];
        const isFilled = idx < filledCount;
        return (
          <View
            key={idx}
            style={[styles.segBarTrack, { backgroundColor: colors.surfaceSecondary }]}
          >
            {HAS_ANIMATED && anim && !prefersReducedMotion ? (
              <Animated.View
                style={[
                  styles.segBarFill,
                  {
                    backgroundColor: fillColor,
                    transform: [{ scaleX: anim }],
                  },
                ]}
              />
            ) : (
              <View
                style={[
                  styles.segBarFill,
                  {
                    backgroundColor: fillColor,
                    opacity: isFilled ? 1 : 0,
                  },
                ]}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

/**
 * Dual-layer cross-sliding rolling odometer metric (modeled on best_ui.mp4 00:06 & 00:18).
 * Previous value glides out while the new value simultaneously springs in with directional awareness.
 */
export interface OdometerCounterProps {
  value: string;
  color?: string;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}

export function OdometerCounter({
  value,
  color,
  textStyle,
  testID,
}: OdometerCounterProps) {
  const { colors, fonts, typography, prefersReducedMotion } = useTheme();
  const [currentValue, setCurrentValue] = useState(value);
  const [exitingValue, setExitingValue] = useState<string | null>(null);
  const directionRef = useRef<1 | -1>(1);
  const anim = useRef<Animated.Value | null>(createAnimatedValue(1));

  useEffect(() => {
    if (value === currentValue) {
      return;
    }
    if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
      setCurrentValue(value);
      setExitingValue(null);
      return;
    }

    directionRef.current = parseNumericDirection(currentValue, value);
    setExitingValue(currentValue);
    setCurrentValue(value);
    anim.current.setValue(0);

    Animated.spring(anim.current, {
      toValue: 1,
      stiffness: 300,
      damping: 25,
      mass: 0.78,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start(({ finished }) => {
      if (finished) {
        setExitingValue(null);
      }
    });
  }, [value, currentValue, prefersReducedMotion]);

  const resolvedColor = color ?? colors.textPrimary;

  if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
    return (
      <Text
        testID={testID}
        style={[
          styles.odometerText,
          typography.tabular,
          { fontFamily: fonts.bold, color: resolvedColor },
          textStyle,
        ]}
      >
        {value}
      </Text>
    );
  }

  const dir = directionRef.current;
  const enterTranslateY = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [dir * 20, 0],
  });
  const enterScale = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });
  const exitTranslateY = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -dir * 20],
  });
  const exitOpacity = anim.current.interpolate({
    inputRange: [0, 0.75, 1],
    outputRange: [1, 0.15, 0],
  });
  const exitScale = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.94],
  });

  return (
    <View style={styles.odometerWrap}>
      {exitingValue !== null ? (
        <Animated.Text
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.odometerText,
            styles.odometerExiting,
            typography.tabular,
            {
              fontFamily: fonts.bold,
              color: resolvedColor,
              opacity: exitOpacity,
              transform: [{ translateY: exitTranslateY }, { scale: exitScale }],
            },
            textStyle,
          ]}
        >
          {exitingValue}
        </Animated.Text>
      ) : null}

      <Animated.Text
        testID={testID}
        style={[
          styles.odometerText,
          typography.tabular,
          {
            fontFamily: fonts.bold,
            color: resolvedColor,
            opacity: anim.current,
            transform: [{ translateY: enterTranslateY }, { scale: enterScale }],
          },
          textStyle,
        ]}
      >
        {currentValue}
      </Animated.Text>
    </View>
  );
}

/**
 * Compact dark floating Undo toast (modeled on best_ui.mp4 00:22).
 * Smoothly springs IN on show and smoothly glides DOWN & fades out on dismiss.
 */
export interface FloatingUndoToastProps {
  visible: boolean;
  message: string;
  onUndo?: () => void;
  bottomOffset?: number;
  testID?: string;
}

export function FloatingUndoToast({
  visible,
  message,
  onUndo,
  bottomOffset = 104,
  testID,
}: FloatingUndoToastProps) {
  const { fonts, isDark, shadows, prefersReducedMotion } = useTheme();
  const [rendered, setRendered] = useState(visible);
  const [displayMessage, setDisplayMessage] = useState(message);
  const anim = useRef<Animated.Value | null>(createAnimatedValue(visible ? 1 : 0));

  useEffect(() => {
    if (message) {
      setDisplayMessage(message);
    }
  }, [message]);

  useEffect(() => {
    if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
      setRendered(visible);
      anim.current?.setValue(visible ? 1 : 0);
      return;
    }

    if (visible) {
      setRendered(true);
      Animated.spring(anim.current, {
        toValue: 1,
        stiffness: 320,
        damping: 25,
        mass: 0.8,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    } else if (rendered) {
      Animated.timing(anim.current, {
        toValue: 0,
        duration: 190,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (finished) {
          setRendered(false);
        }
      });
    }
  }, [visible, prefersReducedMotion, rendered]);

  if (!rendered) {
    return null;
  }

  const toastBg = isDark ? '#262930' : '#141518';
  const content = (
    <View style={[styles.toastPill, shadows.floating, { backgroundColor: toastBg }]}>
      <Text style={[styles.toastMessage, { fontFamily: fonts.medium }]} numberOfLines={1}>
        {displayMessage}
      </Text>
      {onUndo ? (
        <Pressable
          testID={testID ? `${testID}-undo` : undefined}
          onPress={onUndo}
          style={({ pressed }) => [
            styles.toastUndoBtn,
            pressed && { opacity: 0.78, transform: [{ scale: 0.96 }] },
            Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Undo action"
        >
          <Text style={[styles.toastUndoText, { fontFamily: fonts.semiBold }]}>Undo</Text>
        </Pressable>
      ) : null}
    </View>
  );

  if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
    return (
      <View
        testID={testID}
        pointerEvents="box-none"
        style={[styles.toastHost, { bottom: bottomOffset }]}
      >
        {content}
      </View>
    );
  }

  const translateY = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [24, 0],
  });
  const scale = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [0.95, 1],
  });

  return (
    <Animated.View
      testID={testID}
      pointerEvents="box-none"
      style={[
        styles.toastHost,
        {
          bottom: bottomOffset,
          opacity: anim.current,
          transform: [{ translateY }, { scale }],
        },
      ]}
    >
      {content}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  segTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 9999,
    padding: 3,
    position: 'relative',
    alignSelf: 'flex-start',
  },
  segPill: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 0,
    borderRadius: 9999,
  },
  segBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    zIndex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: '100%',
  },
  segBarTrack: {
    flex: 1,
    height: 5,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  segBarFill: {
    width: '100%',
    height: '100%',
    borderRadius: 9999,
  },
  odometerWrap: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  odometerExiting: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
  odometerText: {
    fontSize: 64,
    lineHeight: 70,
    letterSpacing: -2.4,
    textAlign: 'center',
  },
  toastHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 90,
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 9999,
    paddingVertical: 9,
    paddingLeft: 18,
    paddingRight: 12,
  },
  toastMessage: {
    color: '#F8FAFC',
    fontSize: 13,
    lineHeight: 18,
  },
  toastUndoBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  toastUndoText: {
    color: '#FFFFFF',
    fontSize: 12,
    lineHeight: 15,
  },
});
