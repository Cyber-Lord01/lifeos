import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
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

/**
 * Refined floating translucent mobile bottom dock aligned with Adaptive Intelligence tokens.
 * Consumes ThemeContext for Dark/Light surfaces, BlurView tinting, module accents, and DM Sans.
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
    fonts,
    radii,
    elevation,
    layout,
    getModuleAccent,
  } = useTheme();

  const bottomOffset = getMobileDockBottom(insets.bottom);
  const dockRadius = radii.xxl;
  const fallbackSurfaceBackground =
    typeof Platform?.select === 'function'
      ? Platform.select({
          ios: isDark ? 'rgba(13, 18, 32, 0.78)' : 'rgba(255, 255, 255, 0.82)',
          android: isDark ? 'rgba(13, 18, 32, 0.92)' : 'rgba(255, 255, 255, 0.94)',
          default: colors.surfaceFloating,
        }) ?? colors.surfaceFloating
      : colors.surfaceFloating;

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
              const IconComponent = tabConfig.icon;
              const activeColor = accent.primary;
              const inactiveColor = colors.textMuted;

              const onPress = () => {
                emitTabPressAndNavigate(navigation, route, isFocused);
              };

              const onLongPress = () => {
                emitTabLongPress(navigation, route);
              };

              return (
                <Pressable
                  key={route.key}
                  onPress={onPress}
                  onLongPress={onLongPress}
                  style={({ pressed }) => [
                    styles.tabButton,
                    { minHeight: Math.max(52, layout.mobile.minTouchTarget) },
                    pressed && styles.tabButtonPressed,
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isFocused }}
                  accessibilityLabel={`${label}, tab ${index + 1} of ${state.routes.length}${isFocused ? ', active' : ''}`}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <View
                    style={[
                      styles.iconWrapper,
                      isFocused && { backgroundColor: accent.tint },
                    ]}
                  >
                    <IconComponent
                      size={21}
                      color={isFocused ? activeColor : inactiveColor}
                      strokeWidth={isFocused ? 2.3 : 1.8}
                    />
                  </View>

                  <Text
                    style={[
                      styles.tabLabel,
                      {
                        fontFamily: isFocused ? fonts.semiBold : fonts.medium,
                        color: isFocused ? activeColor : inactiveColor,
                        fontWeight: isFocused ? '600' : '500',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>

                  <View
                    style={[
                      styles.activeIndicator,
                      { backgroundColor: isFocused ? activeColor : 'transparent' },
                    ]}
                  />
                </Pressable>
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
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  dockShadowWrap: {
    width: '92%',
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
    height: MOBILE_DOCK_HEIGHT,
    paddingHorizontal: 8,
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    minWidth: 54,
    paddingVertical: 2,
  },
  tabButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.95 }],
  },
  iconWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 38,
    height: 26,
    borderRadius: 13,
  },
  tabLabel: {
    fontSize: 10,
    marginTop: 2,
    letterSpacing: 0.2,
  },
  activeIndicator: {
    width: 14,
    height: 3,
    borderRadius: 1.5,
    marginTop: 2,
  },
});
