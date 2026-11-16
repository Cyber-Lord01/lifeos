import React from 'react';
import { Stack } from 'expo-router';
import { useLifeOS } from '../../context/LifeOSContext';

export default function OnboardingLayout() {
  const { isLoading } = useLifeOS();

  if (isLoading) {
    return null;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        contentStyle: { backgroundColor: '#F8FAFC' },
      }}
    >
      <Stack.Screen name="welcome" />
    </Stack>
  );
}
