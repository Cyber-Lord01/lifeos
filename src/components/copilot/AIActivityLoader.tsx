import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BorderRadius, Fonts as FontFamily, Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { formatElapsedDuration } from '../../utils/aiActivityTrace';

export { formatElapsedDuration };

export type AIActivityLoaderVariant = 'drive' | 'dots' | 'orbit';

export const PIXEL_GRID_ROWS = 3;
export const PIXEL_GRID_COLS = 3;
export const PIXEL_GRID_COUNT = PIXEL_GRID_ROWS * PIXEL_GRID_COLS;
export const ORBIT_PERIMETER_ORDER: readonly number[] = [0, 1, 2, 5, 8, 7, 6, 3];
export const CENTER_PIXEL_INDEX = 4;

export const INACTIVE_PIXEL_OPACITY = 0.22;
export const DRIVE_STEP_DELAY_MS = 90;
export const DRIVE_PULSE_DURATION_MS = 650;
export const DRIVE_RISE_DURATION_MS = 260;
export const DRIVE_FALL_DURATION_MS = 390;
export const DRIVE_MAX_DELAY_MS = 270;

export const ORBIT_CYCLE_DURATION_MS = 950;
export const ORBIT_STEP_DELAY_MS = 105;
export const ORBIT_RISE_DURATION_MS = 95;
export const ORBIT_FALL_DURATION_MS = 120;

export const TIMER_TICK_INTERVAL_MS = 100;

export const PIXEL_SIZE_PX = 4;
export const PIXEL_GAP_PX = 2;

export interface PixelSchedule {
  animated: boolean;
  delayMs: number;
  riseMs: number;
  fallMs: number;
  trailingDelayMs: number;
  cycleMs: number;
}

/**
 * Compute chevron wavefront delay `(column + abs(row - 1)) * 90` for the 3x3 grid.
 */
export function getChevronPixelDelayMs(index: number): number {
  const row = Math.floor(index / PIXEL_GRID_COLS);
  const col = index % PIXEL_GRID_COLS;
  return (col + Math.abs(row - 1)) * DRIVE_STEP_DELAY_MS;
}

/**
 * Compute per-pixel animation schedule for the given variant.
 * Shared cycle periods prevent wavefront phase drift across iterations.
 */
export function getPixelSchedule(
  index: number,
  variant: AIActivityLoaderVariant
): PixelSchedule {
  if (variant === 'orbit') {
    const stepIndex = ORBIT_PERIMETER_ORDER.indexOf(index);
    if (stepIndex === -1) {
      return {
        animated: false,
        delayMs: 0,
        riseMs: 0,
        fallMs: 0,
        trailingDelayMs: 0,
        cycleMs: ORBIT_CYCLE_DURATION_MS,
      };
    }
    const maxStepIndex = ORBIT_PERIMETER_ORDER.length - 1;
    const delayMs = stepIndex * ORBIT_STEP_DELAY_MS;
    const trailingDelayMs = (maxStepIndex - stepIndex) * ORBIT_STEP_DELAY_MS;
    return {
      animated: true,
      delayMs,
      riseMs: ORBIT_RISE_DURATION_MS,
      fallMs: ORBIT_FALL_DURATION_MS,
      trailingDelayMs,
      cycleMs: ORBIT_CYCLE_DURATION_MS,
    };
  }

  const delayMs = getChevronPixelDelayMs(index);
  const trailingDelayMs = DRIVE_MAX_DELAY_MS - delayMs;
  return {
    animated: true,
    delayMs,
    riseMs: DRIVE_RISE_DURATION_MS,
    fallMs: DRIVE_FALL_DURATION_MS,
    trailingDelayMs,
    cycleMs: DRIVE_PULSE_DURATION_MS + DRIVE_MAX_DELAY_MS,
  };
}

export function getPixelBorderRadius(variant: AIActivityLoaderVariant): number {
  return variant === 'dots' ? PIXEL_SIZE_PX / 2 : 1;
}

function hasNativeAnimatedDriver(): boolean {
  return (
    typeof Animated?.Value === 'function' &&
    typeof Animated?.loop === 'function' &&
    typeof Animated?.sequence === 'function' &&
    typeof Animated?.timing === 'function' &&
    typeof Animated?.View !== 'undefined'
  );
}

interface ElapsedTimerProps {
  active: boolean;
  resetKey: string | number;
  startedAtMs?: number;
  textColor: string;
  testID?: string;
}

/**
 * Isolated leaf timer component so 100ms updates never trigger parent or grid re-renders.
 */
const ElapsedTimer: React.FC<ElapsedTimerProps> = ({
  active,
  resetKey,
  startedAtMs,
  textColor,
  testID = 'copilot-activity-timer',
}) => {
  const initialAnchorMs = startedAtMs ?? Date.now();
  const startTimeRef = useRef<number>(initialAnchorMs);
  const lastResetKeyRef = useRef<string | number>(resetKey);
  const lastStartedAtMsRef = useRef<number | undefined>(startedAtMs);
  const [elapsedMs, setElapsedMs] = useState<number>(() =>
    startedAtMs !== undefined ? Math.max(0, Date.now() - initialAnchorMs) : 0
  );

  // Re-anchor timing state on operation change or startedAtMs update without
  // tearing down and recreating the active interval unnecessarily.
  useEffect(() => {
    const keyChanged = lastResetKeyRef.current !== resetKey;
    const startedAtChanged =
      startedAtMs !== undefined && lastStartedAtMsRef.current !== startedAtMs;

    if (keyChanged || startedAtChanged) {
      lastResetKeyRef.current = resetKey;
      lastStartedAtMsRef.current = startedAtMs;
      const nextAnchor = startedAtMs ?? Date.now();
      startTimeRef.current = nextAnchor;
      setElapsedMs(
        startedAtMs !== undefined ? Math.max(0, Date.now() - nextAnchor) : 0
      );
    }
  }, [resetKey, startedAtMs]);

  useEffect(() => {
    if (!active) {
      return;
    }

    const intervalId = setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startTimeRef.current));
    }, TIMER_TICK_INTERVAL_MS);
    (intervalId as unknown as { unref?: () => void })?.unref?.();

    return () => {
      clearInterval(intervalId);
    };
  }, [active, resetKey]);

  return (
    <View
      style={styles.timerChip}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text
        testID={testID}
        style={[styles.timerText, { color: textColor }]}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {formatElapsedDuration(elapsedMs)}
      </Text>
    </View>
  );
};

export interface AIActivityLoaderProps {
  variant?: AIActivityLoaderVariant;
  label: string;
  isAnimating?: boolean;
  showTimer?: boolean;
  operationKey?: string | number;
  startedAtMs?: number;
  accentColor?: string;
  borderColor?: string;
  badgeBg?: string;
  textColor?: string;
  accessibilityRole?: 'progressbar' | 'text';
  testID?: string;
  labelTestID?: string;
  timerTestID?: string;
  gridTestID?: string;
  reduceMotionOverride?: boolean;
}

interface PixelGridMatrixProps {
  variant: AIActivityLoaderVariant;
  shouldAnimatePixels: boolean;
  pixelValues: Array<Animated.Value | null>;
  accentColor: string;
  borderColor: string;
  badgeBg: string;
  gridTestID: string;
}

const PixelGridMatrix = React.memo<PixelGridMatrixProps>(({
  variant,
  shouldAnimatePixels,
  pixelValues,
  accentColor,
  borderColor,
  badgeBg,
  gridTestID,
}) => {
  const animatedAvailable = hasNativeAnimatedDriver();
  const pixelRadius = getPixelBorderRadius(variant);
  const AnimView = animatedAvailable ? Animated.View : View;

  const rows: React.ReactNode[] = [];
  for (let r = 0; r < PIXEL_GRID_ROWS; r++) {
    const cols: React.ReactNode[] = [];
    for (let c = 0; c < PIXEL_GRID_COLS; c++) {
      const index = r * PIXEL_GRID_COLS + c;
      const schedule = getPixelSchedule(index, variant);
      const animVal = pixelValues[index];

      const useAnimatedView = shouldAnimatePixels && schedule.animated && animVal;
      if (useAnimatedView) {
        cols.push(
          <AnimView
            key={`px-${index}`}
            testID={`pixel-grid-cell-${index}`}
            style={[
              styles.pixelCell,
              {
                borderRadius: pixelRadius,
                backgroundColor: accentColor,
                opacity: animVal,
              },
            ]}
          />
        );
      } else {
        cols.push(
          <View
            key={`px-${index}`}
            testID={`pixel-grid-cell-${index}`}
            style={[
              styles.pixelCell,
              {
                borderRadius: pixelRadius,
                backgroundColor: accentColor,
                opacity: INACTIVE_PIXEL_OPACITY,
              },
            ]}
          />
        );
      }
    }
    rows.push(
      <View key={`row-${r}`} style={styles.gridRow}>
        {cols}
      </View>
    );
  }

  return (
    <View
      testID={gridTestID}
      style={[
        styles.gridWell,
        {
          backgroundColor: badgeBg,
          borderColor,
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.gridMatrix}>{rows}</View>
    </View>
  );
});

/**
 * Reusable native React Native 3x3 pixel-grid AI activity loader (`drive`, `dots`, `orbit`)
 * with shimmering contextual status text, live 100ms elapsed timer, and reduced-motion support.
 */
export const AIActivityLoader: React.FC<AIActivityLoaderProps> = ({
  variant = 'drive',
  label,
  isAnimating = true,
  showTimer = true,
  operationKey = 'default',
  startedAtMs,
  accentColor,
  borderColor,
  badgeBg,
  textColor,
  accessibilityRole,
  testID = 'copilot-activity-indicator',
  labelTestID = 'copilot-activity-label',
  timerTestID = 'copilot-activity-timer',
  gridTestID = 'pixel-grid-matrix',
  reduceMotionOverride,
}) => {
  const { colors, fonts, isDark } = useTheme();
  const resolvedAccent = accentColor ?? colors.accentBlue;
  const resolvedBorder = borderColor ?? colors.borderSubtle;
  const resolvedBadgeBg =
    badgeBg ?? (isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.04)');
  const resolvedText = textColor ?? colors.textSecondary;

  const animatedAvailable = hasNativeAnimatedDriver();
  const [systemReduceMotion, setSystemReduceMotion] = useState<boolean>(false);

  const pixelValuesRef = useRef<Array<Animated.Value | null> | null>(null);
  if (pixelValuesRef.current === null) {
    pixelValuesRef.current = Array.from({ length: PIXEL_GRID_COUNT }, () =>
      animatedAvailable ? new Animated.Value(INACTIVE_PIXEL_OPACITY) : null
    );
  }
  const shimmerValueRef = useRef<Animated.Value | null>(
    animatedAvailable ? new Animated.Value(1) : null
  );

  useEffect(() => {
    if (typeof reduceMotionOverride === 'boolean') {
      return;
    }

    let mounted = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      void AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (mounted) {
            setSystemReduceMotion(Boolean(enabled));
          }
        })
        .catch(() => {
          // Ignore environments without AccessibilityInfo query support
        });
    }

    const subscription =
      typeof AccessibilityInfo?.addEventListener === 'function'
        ? AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
            if (mounted) {
              setSystemReduceMotion(Boolean(enabled));
            }
          })
        : null;

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, [reduceMotionOverride]);

  const reduceMotion =
    typeof reduceMotionOverride === 'boolean'
      ? reduceMotionOverride
      : systemReduceMotion;
  const shouldAnimatePixels =
    animatedAvailable && Boolean(isAnimating) && !reduceMotion;

  useEffect(() => {
    const pixelValues = pixelValuesRef.current || [];
    const shimmerVal = shimmerValueRef.current;

    if (!shouldAnimatePixels) {
      pixelValues.forEach((val) => val?.setValue(INACTIVE_PIXEL_OPACITY));
      shimmerVal?.setValue(1);
      return;
    }

    const easeInOut =
      typeof Easing?.inOut === 'function' && typeof Easing?.sin === 'function'
        ? Easing.inOut(Easing.sin)
        : undefined;

    const loops: Animated.CompositeAnimation[] = [];

    for (let index = 0; index < PIXEL_GRID_COUNT; index++) {
      const pixelVal = pixelValues[index];
      const schedule = getPixelSchedule(index, variant);
      if (!pixelVal || !schedule.animated) {
        pixelVal?.setValue(INACTIVE_PIXEL_OPACITY);
        continue;
      }

      pixelVal.setValue(INACTIVE_PIXEL_OPACITY);
      const steps: Animated.CompositeAnimation[] = [];
      if (schedule.delayMs > 0) {
        steps.push(Animated.delay(schedule.delayMs));
      }
      steps.push(
        Animated.timing(pixelVal, {
          toValue: 1,
          duration: schedule.riseMs,
          ...(easeInOut ? { easing: easeInOut } : {}),
          useNativeDriver: true,
        }),
        Animated.timing(pixelVal, {
          toValue: INACTIVE_PIXEL_OPACITY,
          duration: schedule.fallMs,
          ...(easeInOut ? { easing: easeInOut } : {}),
          useNativeDriver: true,
        })
      );
      if (schedule.trailingDelayMs > 0) {
        steps.push(Animated.delay(schedule.trailingDelayMs));
      }

      const loop = Animated.loop(Animated.sequence(steps));
      loop.start();
      loops.push(loop);
    }

    if (shimmerVal) {
      shimmerVal.setValue(0.55);
      const shimmerLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(shimmerVal, {
            toValue: 1,
            duration: 1050,
            ...(easeInOut ? { easing: easeInOut } : {}),
            useNativeDriver: true,
          }),
          Animated.timing(shimmerVal, {
            toValue: 0.55,
            duration: 1050,
            ...(easeInOut ? { easing: easeInOut } : {}),
            useNativeDriver: true,
          }),
        ])
      );
      shimmerLoop.start();
      loops.push(shimmerLoop);
    }

    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [shouldAnimatePixels, variant]);

  const pixelValues = pixelValuesRef.current || [];
  const AnimView = animatedAvailable ? Animated.View : View;

  const labelContent = (
    <Text
      style={[
        styles.labelText,
        { fontFamily: fonts.medium, color: resolvedText },
      ]}
      testID={labelTestID}
      numberOfLines={1}
    >
      {label}
    </Text>
  );

  return (
    <View
      style={styles.wrapper}
      testID={testID}
      accessibilityRole={accessibilityRole ?? (isAnimating ? 'progressbar' : 'text')}
      accessibilityLiveRegion="polite"
      accessibilityLabel={label}
    >
      <View
        style={[
          styles.inlineRow,
          {
            backgroundColor: isDark
              ? 'rgba(255, 255, 255, 0.04)'
              : 'rgba(255, 255, 255, 0.65)',
            borderColor: resolvedBorder,
          },
        ]}
      >
        <PixelGridMatrix
          variant={variant}
          shouldAnimatePixels={shouldAnimatePixels}
          pixelValues={pixelValues}
          accentColor={resolvedAccent}
          borderColor={resolvedBorder}
          badgeBg={resolvedBadgeBg}
          gridTestID={gridTestID}
        />
        {shouldAnimatePixels && shimmerValueRef.current ? (
          <AnimView
            style={[
              styles.labelWrap,
              { opacity: shimmerValueRef.current },
            ]}
          >
            {labelContent}
          </AnimView>
        ) : (
          <View style={styles.labelWrap}>{labelContent}</View>
        )}
        {showTimer ? (
          <ElapsedTimer
            active={Boolean(isAnimating)}
            resetKey={operationKey}
            startedAtMs={startedAtMs}
            textColor={colors.textMuted}
            testID={timerTestID}
          />
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    alignItems: 'flex-start',
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    gap: Spacing.sm,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  gridWell: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  gridMatrix: {
    gap: PIXEL_GAP_PX,
  },
  gridRow: {
    flexDirection: 'row',
    gap: PIXEL_GAP_PX,
  },
  pixelCell: {
    width: PIXEL_SIZE_PX,
    height: PIXEL_SIZE_PX,
  },
  labelWrap: {
    flexShrink: 1,
    minWidth: 0,
  },
  labelText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: -0.1,
  },
  timerChip: {
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: BorderRadius.sm,
    flexShrink: 0,
  },
  timerText: {
    fontFamily: FontFamily.medium,
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: 0.1,
    fontVariant: ['tabular-nums'],
  },
});
