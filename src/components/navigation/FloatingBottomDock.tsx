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

  return (
    <View style={[styles.dockContainer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <BlurView
        intensity={Platform.OS === 'ios' ? 80 : 100}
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
                style={styles.tabButton}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                accessibilityLabel={`${tabConfig.label}, tab ${index + 1} of ${state.routes.length}${isFocused ? ', active' : ''}`}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <View style={styles.iconWrapper}>
                  <IconComponent
                    size={22}
                    color={isFocused ? activeColor : inactiveColor}
                    strokeWidth={isFocused ? 2.2 : 1.8}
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

                {/* Stitch Active Indicator Dot */}
                <View
                  style={[
                    styles.activeDot,
                    { backgroundColor: isFocused ? Colors.primary : 'transparent' },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </BlurView>
    </View>
  );
};

const styles = StyleSheet.create({
  dockContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  blurSurface: {
    width: '100%',
    backgroundColor: Platform.OS === 'android' ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.88)',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05,
    shadowRadius: 20,
    elevation: 8,
  },
  dockInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 64,
    paddingHorizontal: Spacing.sm,
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 58,
    minHeight: 48,
    paddingVertical: 4,
  },
  iconWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 24,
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
  activeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 3,
  },
});
