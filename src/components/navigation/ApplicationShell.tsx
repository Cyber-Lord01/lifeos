import React from 'react';
import { Tabs } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { DesktopSidebar } from './DesktopSidebar';
import { FloatingBottomDock } from './FloatingBottomDock';

/**
 * Authoritative adaptive shell owning the single Expo Router `<Tabs>` instance.
 * Transitions smoothly between a left navigation rail (`>= 900px`) and a
 * floating bottom dock (`< 900px`) without remounting active tab screens.
 */
export function ApplicationShell() {
  const { isDesktop, prefersReducedMotion } = useTheme();

  return (
    <Tabs
      tabBar={(props) =>
        isDesktop ? <DesktopSidebar {...props} /> : <FloatingBottomDock {...props} />
      }
      screenOptions={{
        headerShown: false,
        animation: prefersReducedMotion ? 'none' : 'fade',
        tabBarPosition: isDesktop ? 'left' : 'bottom',
        tabBarStyle: isDesktop
          ? undefined
          : {
              position: 'absolute',
              backgroundColor: 'transparent',
              borderTopWidth: 0,
              elevation: 0,
            },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: 'Tasks',
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: 'Calendar',
        }}
      />
      <Tabs.Screen
        name="finance"
        options={{
          title: 'Finance',
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
        }}
      />
    </Tabs>
  );
}
