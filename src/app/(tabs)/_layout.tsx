import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import * as ExpoRouter from 'expo-router';
import { ApplicationShell } from '../../components/navigation/ApplicationShell';
import {
  APP_TOUR_STORAGE_KEY,
  LiquidGlassAppTour,
} from '../../components/common/LiquidGlassAppTour';
import { useLifeOS } from '../../context/LifeOSContext';

let OptionalAsyncStorage: {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
} | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('@react-native-async-storage/async-storage');
  OptionalAsyncStorage = mod?.default ?? mod ?? null;
} catch {
  OptionalAsyncStorage = null;
}

export default function TabLayout() {
  const { isAuthenticated, isLoading } = useLifeOS();
  const params: { replayTour?: string } =
    typeof ExpoRouter.useLocalSearchParams === 'function'
      ? (ExpoRouter.useLocalSearchParams() as { replayTour?: string })
      : {};
  const [tourVisible, setTourVisible] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || isLoading) return;
    let active = true;
    if (params?.replayTour === '1') {
      setTourVisible(true);
      return;
    }
    OptionalAsyncStorage?.getItem(APP_TOUR_STORAGE_KEY)
      .then((seen) => {
        if (active && !seen) {
          setTourVisible(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated, isLoading, params?.replayTour]);

  const handleCompleteTour = useCallback(() => {
    setTourVisible(false);
    OptionalAsyncStorage?.setItem(APP_TOUR_STORAGE_KEY, '1').catch(() => {});
  }, []);

  if (isLoading) {
    return null;
  }

  // Prevent rendering protected tab screens while root guard directs unauthenticated users
  if (!isAuthenticated) {
    return null;
  }

  return (
    <View style={{ flex: 1 }}>
      <ApplicationShell />
      <LiquidGlassAppTour visible={tourVisible} onComplete={handleCompleteTour} />
    </View>
  );
}
