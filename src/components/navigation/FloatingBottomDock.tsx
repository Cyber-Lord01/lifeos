import React from 'react';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { Home, CheckCircle2, Calendar, Wallet, User } from 'lucide-react-native';
import { Colors, Typography, Spacing } from '../../constants/theme';
import { Tabs } from 'expo-router';

export type BottomTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

interface TabItemConfig {
  name: string;
  label: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
}

const TABS: TabItemConfig[] = [
  { name: 'index', label: 'Home', icon: Home },
  { name: 'tasks', label: 'Tasks', icon: CheckCircle2 },
  { name: 'calendar', label: 'Calendar', icon: Calendar },
  { name: 'finance', label: 'Finance', icon: Wallet },
  { name: 'profile', label: 'Profile', icon: User },
];

export const FloatingBottomDock: React.FC<BottomTabBarProps> = ({
  state,
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, 12);

  return (
    <View
      style={[styles.dockContainer, { bottom: bottomOffset }]}
      pointerEvents="box-none"
    >
      <View style={styles.dockShadowWrap}>
        <BlurView
          intensity={Platform.OS === 'ios' ? 75 : 85}
          tint="light"
          style={styles.blurSurface}
        >
          <View style={styles.dockInner}>
            {state.routes.map((route, index) => {
              const isFocused = state.index === index;
              const tabConfig = TABS.find((t) => t.name === route.name) || {
                name: route.name,
                label: route.name,
                icon: Home,
              };

              const IconComponent = tabConfig.icon;
              const activeColor = Colors.primary;
              const inactiveColor = Colors.outline;

              const onPress = () => {
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });

                if (!isFocused && !event.defaultPrevented) {
                  navigation.navigate(route.name);
                }
              };

              const onLongPress = () => {
                navigation.emit({
                  type: 'tabLongPress',
                  target: route.key,
                });
              };

              return (
                <Pressable
                  key={route.key}
                  onPress={onPress}
                  onLongPress={onLongPress}
                  style={({ pressed }) => [
                    styles.tabButton,
                    pressed && styles.tabButtonPressed,
                  ]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isFocused }}
                  accessibilityLabel={`${tabConfig.label}, tab ${index + 1} of ${state.routes.length}${isFocused ? ', active' : ''}`}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <View
                    style={[
                      styles.iconWrapper,
                      isFocused && styles.iconWrapperActive,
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
                      isFocused ? styles.activeTabLabel : styles.inactiveTabLabel,
                    ]}
                    numberOfLines={1}
                  >
                    {tabConfig.label}
                  </Text>

                  {/* Stitch Active Indicator: Refined pill bar */}
                  <View
                    style={[
                      styles.activeIndicator,
                      { backgroundColor: isFocused ? Colors.primary : 'transparent' },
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
    borderRadius: 32,
    borderWidth: 1,
    borderColor: Platform.select({
      ios: 'rgba(255, 255, 255, 0.75)',
      default: 'rgba(225, 230, 238, 0.85)',
    }),
    shadowColor: '#1A212B',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 12,
  },
  blurSurface: {
    width: '100%',
    borderRadius: 32,
    overflow: 'hidden',
    backgroundColor: Platform.select({
      ios: 'rgba(255, 255, 255, 0.78)',
      android: 'rgba(255, 255, 255, 0.90)',
      default: 'rgba(255, 255, 255, 0.84)',
    }),
  },
  dockInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 64,
    paddingHorizontal: 8,
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    minWidth: 54,
    minHeight: 52,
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
  iconWrapperActive: {
    backgroundColor: 'rgba(72, 97, 90, 0.09)',
  },
  tabLabel: {
    fontSize: 10,
    marginTop: 2,
    letterSpacing: 0.2,
  },
  activeTabLabel: {
    fontFamily: Typography.labelSm.fontFamily,
    color: Colors.primary,
    fontWeight: '600',
  },
  inactiveTabLabel: {
    fontFamily: Typography.labelSm.fontFamily,
    color: Colors.outline,
    fontWeight: '400',
  },
  activeIndicator: {
    width: 14,
    height: 3,
    borderRadius: 1.5,
    marginTop: 2,
  },
});
