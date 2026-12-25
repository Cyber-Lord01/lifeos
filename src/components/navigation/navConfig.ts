import React from 'react';
import { Tabs } from 'expo-router';
import { Calendar, CheckCircle2, Home, User, Wallet } from 'lucide-react-native';
import type { NavigationItem, PrimaryNavKey } from '../ui/Navigation';

export type BottomTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

export const TAB_ROUTE_NAMES = ['index', 'tasks', 'calendar', 'finance', 'profile'] as const;
export type TabRouteName = (typeof TAB_ROUTE_NAMES)[number];

export interface TabIconProps {
  size: number;
  color: string;
  strokeWidth?: number;
}

export interface TabItemMetadata {
  name: TabRouteName;
  navKey: PrimaryNavKey;
  label: string;
  icon: React.ComponentType<TabIconProps>;
}

export const TAB_ITEMS: readonly TabItemMetadata[] = Object.freeze([
  { name: 'index', navKey: 'home', label: 'Home', icon: Home },
  { name: 'tasks', navKey: 'tasks', label: 'Tasks', icon: CheckCircle2 },
  { name: 'calendar', navKey: 'calendar', label: 'Calendar', icon: Calendar },
  { name: 'finance', navKey: 'finance', label: 'Finance', icon: Wallet },
  { name: 'profile', navKey: 'profile', label: 'Profile', icon: User },
]);

export const ROUTE_TO_NAV_KEY: Readonly<Record<TabRouteName, PrimaryNavKey>> = Object.freeze({
  index: 'home',
  tasks: 'tasks',
  calendar: 'calendar',
  finance: 'finance',
  profile: 'profile',
});

export const NAV_KEY_TO_ROUTE: Readonly<Record<PrimaryNavKey, TabRouteName>> = Object.freeze({
  home: 'index',
  tasks: 'tasks',
  calendar: 'calendar',
  finance: 'finance',
  profile: 'profile',
});

export const DESKTOP_SIDEBAR_ITEMS: readonly NavigationItem[] = Object.freeze(
  TAB_ITEMS.map((item) => ({
    key: item.navKey,
    label: item.label,
  }))
);

export const MOBILE_DOCK_HEIGHT = 64;
export const MOBILE_DOCK_MIN_BOTTOM = 12;
export const FLOATING_CONTROL_GAP = 14;
export const DESKTOP_FLOATING_CONTROL_BOTTOM = 24;

/**
 * Resolve Expo Router tab route name into the unified design-system PrimaryNavKey.
 */
export function routeNameToNavKey(routeName: string): PrimaryNavKey {
  if (Object.prototype.hasOwnProperty.call(ROUTE_TO_NAV_KEY, routeName)) {
    return ROUTE_TO_NAV_KEY[routeName as TabRouteName];
  }
  return 'home';
}

/**
 * Resolve design-system PrimaryNavKey back to the Expo Router route name.
 */
export function navKeyToRouteName(navKey: PrimaryNavKey): TabRouteName {
  return NAV_KEY_TO_ROUTE[navKey] ?? 'index';
}

/**
 * Find tab metadata for a given Expo Router route name.
 */
export function getTabMetadata(routeName: string): TabItemMetadata {
  return TAB_ITEMS.find((item) => item.name === routeName) ?? TAB_ITEMS[0];
}

/**
 * Safe-area bottom offset for the mobile floating dock.
 */
export function getMobileDockBottom(insetsBottom: number): number {
  return Math.max(insetsBottom, MOBILE_DOCK_MIN_BOTTOM);
}

/**
 * Coordinated bottom position for floating controls (Copilot pill on mobile,
 * Tasks FAB on mobile & desktop) so they clear the dock without colliding.
 */
export function getFloatingControlBottom(insetsBottom: number, isDesktop: boolean): number {
  if (isDesktop) {
    return DESKTOP_FLOATING_CONTROL_BOTTOM;
  }
  return MOBILE_DOCK_HEIGHT + getMobileDockBottom(insetsBottom) + FLOATING_CONTROL_GAP;
}

/**
 * Emit React Navigation `tabPress` with cancellation support and navigate
 * only when the tab is not already focused and the event was not prevented.
 */
export function emitTabPressAndNavigate(
  navigation: BottomTabBarProps['navigation'],
  route: { key: string; name: string },
  isFocused: boolean
): boolean {
  const event = navigation.emit({
    type: 'tabPress',
    target: route.key,
    canPreventDefault: true,
  });

  if (!isFocused && !event.defaultPrevented) {
    navigation.navigate(route.name);
    return true;
  }

  return false;
}

/**
 * Emit React Navigation `tabLongPress` for mobile tab ergonomics.
 */
export function emitTabLongPress(
  navigation: BottomTabBarProps['navigation'],
  route: { key: string }
): void {
  navigation.emit({
    type: 'tabLongPress',
    target: route.key,
  });
}
