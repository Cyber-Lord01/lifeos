import React, { useEffect } from 'react';
import { View, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import {
  useFonts,
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_600SemiBold,
  DMSans_700Bold,
} from '@expo-google-fonts/dm-sans';
import { LifeOSProvider, useLifeOS } from '../context/LifeOSContext';
import { Colors } from '../constants/theme';
import { injectWebInputStyles } from '../utils/webInputStyles';

// Keep splash screen visible while loading resources
SplashScreen.preventAutoHideAsync().catch(() => {});

export const unstable_settings = {
  initialRouteName: '(onboarding)',
};

function RootNavigationGuard() {
  const {
    isAuthenticated,
    isLoading,
    isOnboardingCompleted,
    isGuestAuthAllowed,
  } = useLifeOS();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inOnboardingGroup = segments[0] === '(onboarding)';

    // State A — First-time guest
    // Not authenticated, onboarding incomplete -> Destination: /(onboarding)/welcome
    if (!isAuthenticated && !isOnboardingCompleted) {
      if (inAuthGroup) {
        // Distinguish intentional navigation (e.g. tapped Sign In from onboarding)
        // from accidental authentication route on cold launch
        if (!isGuestAuthAllowed) {
          router.replace('/(onboarding)/welcome');
        }
      } else if (!inOnboardingGroup) {
        router.replace('/(onboarding)/welcome');
      }
      return;
    }

    // State B — Returning guest
    // Not authenticated, onboarding complete -> Destination: /(auth)/login
    if (!isAuthenticated && isOnboardingCompleted) {
      if (!inAuthGroup) {
        router.replace('/(auth)/login');
      }
      return;
    }

    // State C — Authenticated user with incomplete onboarding
    // Authenticated, onboarding incomplete -> Destination: /(onboarding)/welcome
    if (isAuthenticated && !isOnboardingCompleted) {
      if (!inOnboardingGroup) {
        router.replace('/(onboarding)/welcome');
      }
      return;
    }

    // State D — Authenticated user with completed onboarding
    // Authenticated, onboarding complete -> Destination: /(tabs)
    if (isAuthenticated && isOnboardingCompleted) {
      if (inAuthGroup || inOnboardingGroup) {
        router.replace('/(tabs)');
      }
      return;
    }
  }, [isAuthenticated, isLoading, isOnboardingCompleted, isGuestAuthAllowed, segments, router]);

  if (isLoading) {
    return (
      <View style={styles.splashContainer}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(onboarding)" options={{ headerShown: false }} />
      <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="copilot"
        options={{
          presentation: 'modal',
          animation: 'slide_from_bottom',
          headerShown: false,
        }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
  });

  useEffect(() => {
    if (Platform.OS === 'web') {
      injectWebInputStyles();
    }
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <LifeOSProvider>
        <RootNavigationGuard />
        <StatusBar style="dark" />
      </LifeOSProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splashContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
