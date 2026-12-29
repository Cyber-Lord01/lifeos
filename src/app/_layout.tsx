import React, { useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Platform } from 'react-native';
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
import { LearningProvider } from '../context/LearningContext';
import { LearningSystemHost } from '../components/learning/LearningSystemHost';
import { ThemeProvider } from '../context/ThemeContext';
import { getApiConfigurationStatus } from '../constants/api';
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
    const firstSegment = segments[0] as string;
    const inPublicLegalRoute = firstSegment === 'privacy' || firstSegment === 'terms';

    if (inPublicLegalRoute) return;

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

  const firstSegment = segments[0] as string;
  const inPublicLegalRoute = firstSegment === 'privacy' || firstSegment === 'terms';
  const inLiveRoute = firstSegment === 'live';
  const showLearningSystem =
    isAuthenticated && isOnboardingCompleted && !inPublicLegalRoute && !inLiveRoute;

  return (
    <View style={{ flex: 1 }}>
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
        <Stack.Screen
          name="live"
          options={{
            presentation: 'fullScreenModal',
            animation: 'fade',
            headerShown: false,
          }}
        />
        <Stack.Screen name="privacy" options={{ headerShown: false }} />
        <Stack.Screen name="terms" options={{ headerShown: false }} />
      </Stack>
      {showLearningSystem ? <LearningSystemHost /> : null}
    </View>
  );
}

/**
 * Controlled blocking screen rendered when release API configuration fails validation.
 * Avoids exposing environment variable names, URLs, credentials, or internal paths.
 */
export function ConfigurationErrorScreen() {
  return (
    <View style={styles.configErrorContainer} testID="api-config-error-screen">
      <View style={styles.configErrorCard}>
        <Text style={styles.configErrorBadge}>CONFIGURATION ERROR</Text>
        <Text style={styles.configErrorTitle}>Unable to Connect Safely</Text>
        <Text style={styles.configErrorBody}>
          LifeOS is not configured with a valid secure server connection for this release build.
        </Text>
        <Text style={styles.configErrorHint}>
          Network requests are blocked to protect your data. Please install an updated release or contact support.
        </Text>
      </View>
    </View>
  );
}

export default function RootLayout() {
  const apiConfigStatus = useMemo(() => getApiConfigurationStatus(), []);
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
    if (!apiConfigStatus.isValid || fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [apiConfigStatus.isValid, fontsLoaded, fontError]);

  if (!apiConfigStatus.isValid) {
    return (
      <SafeAreaProvider>
        <ThemeProvider>
          <ConfigurationErrorScreen />
          <StatusBar style="dark" />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  }

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <LifeOSProvider>
          <LearningProvider>
            <RootNavigationGuard />
          </LearningProvider>
          <StatusBar style="dark" />
        </LifeOSProvider>
      </ThemeProvider>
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
  configErrorContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  configErrorCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  configErrorBadge: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    color: Colors.error,
    marginBottom: 8,
  },
  configErrorTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.onSurface,
    marginBottom: 10,
  },
  configErrorBody: {
    fontSize: 15,
    lineHeight: 22,
    color: Colors.onSurface,
    marginBottom: 10,
  },
  configErrorHint: {
    fontSize: 13,
    lineHeight: 20,
    color: Colors.onSurfaceVariant,
  },
});
