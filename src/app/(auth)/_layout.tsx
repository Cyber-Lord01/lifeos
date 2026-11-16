import React from 'react';
import { Stack } from 'expo-router';
import { useLifeOS } from '../../context/LifeOSContext';

export default function AuthLayout() {
  const { isLoading } = useLifeOS();

  if (isLoading) {
    return null;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        contentStyle: { backgroundColor: '#F9F9FF' },
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
    </Stack>
  );
}
