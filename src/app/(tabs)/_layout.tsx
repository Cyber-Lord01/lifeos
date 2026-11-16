import React from 'react';
import { Tabs } from 'expo-router';
import { FloatingBottomDock } from '../../components/navigation/FloatingBottomDock';
import { useLifeOS } from '../../context/LifeOSContext';

export default function TabLayout() {
  const { isAuthenticated, isLoading } = useLifeOS();

  if (isLoading) {
    return null;
  }

  // Prevent rendering protected tab screens while root guard directs unauthenticated users
  if (!isAuthenticated) {
    return null;
  }

  return (
    <Tabs
      tabBar={(props) => <FloatingBottomDock {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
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
