import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { useTheme } from '../../context/ThemeContext';
import {
  BottomTabBarProps,
  MOBILE_DOCK_HEIGHT,
  emitTabLongPress,
  emitTabPressAndNavigate,
  getMobileDockBottom,
  getTabMetadata,
  routeNameToNavKey,
} from './navConfig';

export type { BottomTabBarProps };

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const ACTIVE_PILL_WIDTH = 44;

interface DockTabItemProps {
  isFocused: boolean;
  label: string;
  index: number;
  total: number;
  accentColor: string;
  IconComponent: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
  onPress: () => void;
  onLongPress: () => void;
  onMeasure: (event: LayoutChangeEvent) => void;
  hasGlidingPill: boolean;
}

const DockTabItem: React.FC<DockTabItemProps> = ({
  isFocused,
  label,
  index,
  total,
  accentColor,
  IconComponent,
  onPress,
  onLongPress,
  onMeasure,
  hasGlidingPill,
}) => {
  const { colors, fonts, layout, prefersReducedMotion } = useTheme();
  const inactiveColor = colors.textMuted;
  const pressScale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const focusPop = useRef(HAS_ANIMATED ? new Animated.Value(isFocused ? 1 : 0) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !focusPop.current) return;
    if (prefersReducedMotion) {
      focusPop.current.setValue(isFocused ? 1 : 0);
      return;
    }
    Animated.spring(focusPop.current, {
      toValue: isFocused ? 1 : 0,
      stiffness: 340,
      damping: 20,
      mass: 0.75,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [isFocused, prefersReducedMotion]);

  const handlePressIn = () => {
    if (!HAS_ANIMATED || !pressScale.current || prefersReducedMotion) return;
    Animated.spring(pressScale.current, {
      toValue: 0.91,
      stiffness: 440,
      damping: 24,
      mass: 0.65,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const handlePressOut = () => {
    if (!HAS_ANIMATED || !pressScale.current || prefersReducedMotion) return;
    Animated.spring(pressScale.current, {
      toValue: 1,
      stiffness: 340,
      damping: 18,
      mass: 0.7,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const iconScale =
    HAS_ANIMATED && focusPop.current && !prefersReducedMotion
      ? focusPop.current.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 1.06],
        })
      : 1;

  const dotScale =
    HAS_ANIMATED && focusPop.current && !prefersReducedMotion
      ? focusPop.current.interpolate({
          inputRange: [0, 1],
          outputRange: [0.01, 1],
        })
      : isFocused
        ? 1
        : 0;

  return (
    <Pressable
      onLayout={onMeasure}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[
        styles.tabButton,
        {
          minHeight: Math.max(48, layout.mobile.minTouchTarget),
          minWidth: layout.mobile.minTouchTarget,
        },
        Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined,
      ]}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={`${label}, tab ${index + 1} of ${total}${isFocused ? ', active' : ''}`}
      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
    >
      {HAS_ANIMATED && pressScale.current && !prefersReducedMotion ? (
        <Animated.View
          style={[
            styles.tabInner,
            { transform: [{ scale: pressScale.current }] },
          ]}
        >
          <Animated.View
            style={[
              styles.iconPill,
              !hasGlidingPill && isFocused && { backgroundColor: colors.accentCyan },
              { transform: [{ scale: iconScale }] },
            ]}
          >
            <IconComponent
              size={19}
              color={isFocused ? colors.onAccentCyan : inactiveColor}
              strokeWidth={isFocused ? 2.2 : 1.85}
            />
          </Animated.View>

          <Text
            style={[
              styles.tabLabel,
              {
                fontFamily: isFocused ? fonts.semiBold : fonts.medium,
                color: isFocused ? colors.textPrimary : inactiveColor,
                fontWeight: isFocused ? '600' : '500',
              },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>

          <Animated.View
            style={[
              styles.activeDot,
              {
                backgroundColor: isFocused ? accentColor : 'transparent',
                opacity: focusPop.current ?? (isFocused ? 1 : 0),
                transform: [{ scale: dotScale }],
              },
            ]}
          />
        </Animated.View>
      ) : (
        <View style={styles.tabInner}>
          <View
            style={[
              styles.iconPill,
              isFocused && {
                backgroundColor: colors.accentCyan,
              },
            ]}
          >
            <IconComponent
              size={19}
              color={isFocused ? colors.onAccentCyan : inactiveColor}
              strokeWidth={isFocused ? 2.2 : 1.85}
            />
          </View>

          <Text
            style={[
              styles.tabLabel,
              {
                fontFamily: isFocused ? fonts.semiBold : fonts.medium,
                color: isFocused ? colors.textPrimary : inactiveColor,
                fontWeight: isFocused ? '600' : '500',
              },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>

          <View
            style={[
              styles.activeDot,
              { backgroundColor: isFocused ? accentColor : 'transparent' },
            ]}
          />
        </View>
      )}
    </Pressable>
  );
};

/**
 * Apple-style frosted floating pill bottom dock.
 * Features a gliding spring active pill that tracks tab selection fluidly,
 * tactile press-scale icons, subtle module indicator, and Expo Router semantics.
 */
export const FloatingBottomDock: React.FC<BottomTabBarProps> = ({
  state,
  descriptors,
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const {
    isDark,
    colors,
    radii,
    elevation,
    prefersReducedMotion,
    getModuleAccent,
  } = useTheme();

  const [tabLayouts, setTabLayouts] = useState<Record<number, { x: number; width: number }>>({});
  const indicatorX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const initializedRef = useRef(false);

  const activeTabLayout = tabLayouts[state.index];

  useEffect(() => {
    if (!activeTabLayout || !HAS_ANIMATED || !indicatorX.current) {
      return;
    }
    const targetX = activeTabLayout.x + (activeTabLayout.width - ACTIVE_PILL_WIDTH) / 2;
    if (!initializedRef.current || prefersReducedMotion) {
      indicatorX.current.setValue(targetX);
      initializedRef.current = true;
      return;
    }
    Animated.spring(indicatorX.current, {
      toValue: targetX,
      stiffness: 340,
      damping: 26,
      mass: 0.78,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [activeTabLayout, prefersReducedMotion]);

  const handleTabMeasure = (index: number) => (event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    setTabLayouts((prev) => {
      if (prev[index] && Math.abs(prev[index].x - x) < 0.5 && Math.abs(prev[index].width - width) < 0.5) {
        return prev;
      }
      return { ...prev, [index]: { x, width } };
    });
  };

  const bottomOffset = getMobileDockBottom(insets.bottom);
  const dockRadius = radii.pill;
  const fallbackSurfaceBackground =
    typeof Platform?.select === 'function'
      ? Platform.select({
          ios: isDark ? 'rgba(24, 26, 31, 0.80)' : 'rgba(255, 255, 255, 0.82)',
          android: isDark ? 'rgba(24, 26, 31, 0.94)' : 'rgba(255, 255, 255, 0.94)',
          default: colors.surfaceFloating,
        }) ?? colors.surfaceFloating
      : colors.surfaceFloating;

  const hasGlidingPill = Boolean(HAS_ANIMATED && activeTabLayout && indicatorX.current && !prefersReducedMotion);

  return (
    <View
      testID="mobile-bottom-dock"
      accessibilityRole="tablist"
      style={[styles.dockContainer, { bottom: bottomOffset }]}
      pointerEvents="box-none"
    >
      <View
        style={[
          elevation.floating,
          styles.dockShadowWrap,
          {
            borderRadius: dockRadius,
            borderColor: colors.borderSubtle,
            backgroundColor: 'transparent',
          },
        ]}
      >
        <BlurView
          intensity={Platform.OS === 'ios' ? 75 : 85}
          tint={isDark ? 'dark' : 'light'}
          style={[
            styles.blurSurface,
            {
              borderRadius: dockRadius,
              backgroundColor: fallbackSurfaceBackground,
            },
          ]}
        >
          <View style={styles.dockInner}>
            {hasGlidingPill && indicatorX.current ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.glidingActivePill,
                  {
                    backgroundColor: colors.accentCyan,
                    transform: [{ translateX: indicatorX.current }],
                  },
                ]}
              />
            ) : null}

            {state.routes.map((route, index) => {
              const isFocused = state.index === index;
              const tabConfig = getTabMetadata(route.name);
              const descriptorTitle = descriptors?.[route.key]?.options?.title;
              const label =
                typeof descriptorTitle === 'string' && descriptorTitle.length > 0
                  ? descriptorTitle
                  : tabConfig.label;

              const navKey = routeNameToNavKey(route.name);
              const accent = getModuleAccent(navKey);

              return (
                <DockTabItem
                  key={route.key}
                  isFocused={isFocused}
                  label={label}
                  index={index}
                  total={state.routes.length}
                  accentColor={accent.primary}
                  IconComponent={tabConfig.icon}
                  onMeasure={handleTabMeasure(index)}
                  hasGlidingPill={hasGlidingPill}
                  onPress={() => emitTabPressAndNavigate(navigation, route, isFocused)}
                  onLongPress={() => emitTabLongPress(navigation, route)}
                />
              );
            })}
          </View>
        </BlurView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  dockContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 50,
  },
  dockShadowWrap: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
  },
  blurSurface: {
    width: '100%',
    overflow: 'hidden',
  },
  dockInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    minHeight: MOBILE_DOCK_HEIGHT,
    paddingHorizontal: 8,
    paddingVertical: 6,
    position: 'relative',
  },
  glidingActivePill: {
    position: 'absolute',
    left: 0,
    top: 8,
    width: ACTIVE_PILL_WIDTH,
    height: 30,
    borderRadius: 9999,
    zIndex: 0,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  tabInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconPill: {
    width: ACTIVE_PILL_WIDTH,
    height: 30,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.1,
  },
  activeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 1,
  },
});
