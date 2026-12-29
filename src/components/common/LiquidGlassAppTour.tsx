import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import * as ExpoRouter from 'expo-router';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  PlusCircle,
  Sliders,
  Sparkles,
  Wallet,
  Zap,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

export const APP_TOUR_STORAGE_KEY = '@lifeos/app_tour_seen_v1';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface TourStep {
  id: string;
  route: string;
  targetTestId: string;
  title: string;
  description: string;
  icon: 'zap' | 'sparkles' | 'plus' | 'calendar' | 'wallet' | 'sliders';
  padding?: number;
  borderRadius?: number;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'home-quick-actions',
    route: '/(tabs)',
    targetTestId: 'home-quick-actions-row',
    title: 'Quick Actions',
    description:
      'Jump straight into creating a task, scheduling an event, or logging an expense with a single tap.',
    icon: 'zap',
    padding: 8,
    borderRadius: 18,
  },
  {
    id: 'home-copilot',
    route: '/(tabs)',
    targetTestId: 'floating-copilot-pill',
    title: 'Ask LifeOS Copilot',
    description:
      'Tap this floating button anytime to chat with AI — plan your day, create tasks, or organize your schedule.',
    icon: 'sparkles',
    padding: 8,
    borderRadius: 32,
  },
  {
    id: 'tasks-add',
    route: '/(tabs)/tasks',
    targetTestId: 'tasks-add-fab',
    title: 'Create Tasks & Alarms',
    description:
      'Tap + to add tasks with priorities, subtasks, and an alarm chime reminder so you never miss a deadline.',
    icon: 'plus',
    padding: 8,
    borderRadius: 32,
  },
  {
    id: 'calendar-schedule',
    route: '/(tabs)/calendar',
    targetTestId: 'calendar-day-schedule-card',
    title: 'Plan Your Schedule',
    description:
      'View your Day, Week, or Month schedule, add events, and keep your time organized in one place.',
    icon: 'calendar',
    padding: 8,
    borderRadius: 24,
  },
  {
    id: 'finance-overview',
    route: '/(tabs)/finance',
    targetTestId: 'finance-paginated-insight-card',
    title: 'Track Money & Bills',
    description:
      'Monitor your monthly spending, search transactions, and mark upcoming bills or subscriptions paid.',
    icon: 'wallet',
    padding: 8,
    borderRadius: 24,
  },
  {
    id: 'profile-preferences',
    route: '/(tabs)/profile',
    targetTestId: 'profile-currency-card',
    title: 'Customize Your Workspace',
    description:
      'Choose your local currency, switch between Light and Dark themes, or replay this tour anytime.',
    icon: 'sliders',
    padding: 8,
    borderRadius: 22,
  },
];

function renderStepIcon(icon: TourStep['icon'], color: string) {
  switch (icon) {
    case 'zap':
      return <Zap size={16} color={color} strokeWidth={2.2} />;
    case 'sparkles':
      return <Sparkles size={16} color={color} strokeWidth={2.2} />;
    case 'plus':
      return <PlusCircle size={16} color={color} strokeWidth={2.2} />;
    case 'calendar':
      return <Calendar size={16} color={color} strokeWidth={2.2} />;
    case 'wallet':
      return <Wallet size={16} color={color} strokeWidth={2.2} />;
    case 'sliders':
      return <Sliders size={16} color={color} strokeWidth={2.2} />;
  }
}

export interface LiquidGlassAppTourProps {
  visible: boolean;
  onComplete: () => void;
}

export const LiquidGlassAppTour: React.FC<LiquidGlassAppTourProps> = ({
  visible,
  onComplete,
}) => {
  const { colors, fonts, isDark } = useTheme();
  const router =
    typeof ExpoRouter.useRouter === 'function' ? ExpoRouter.useRouter() : null;
  const [stepIndex, setStepIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 390,
    height: 844,
  });
  const anim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (visible) {
      setStepIndex(0);
    }
  }, [visible]);

  const measureTarget = useCallback((step: TourStep) => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || typeof window === 'undefined') {
      return false;
    }
    setViewport({ width: window.innerWidth, height: window.innerHeight });

    const el = document.querySelector(
      `[data-testid="${step.targetTestId}"]`
    ) as HTMLElement | null;
    if (!el) return false;

    const raw = el.getBoundingClientRect();
    if (raw.width <= 0 || raw.height <= 0) return false;

    // If element is off-screen vertically, scroll it cleanly into view
    if (raw.top < 16 || raw.bottom > window.innerHeight - 16) {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {
        // ignore
      }
    }

    const pad = step.padding ?? 8;
    const x = Math.max(4, raw.left - pad);
    const y = Math.max(4, raw.top - pad);
    const width = Math.min(window.innerWidth - x - 4, raw.width + pad * 2);
    const height = Math.min(window.innerHeight - y - 4, raw.height + pad * 2);

    setSpotlight({ x, y, width, height });
    return true;
  }, []);

  useEffect(() => {
    if (!visible) return;
    const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
    setSpotlight(null);

    if (router && typeof router.push === 'function') {
      try {
        router.push(step.route as never);
      } catch {
        // ignore navigation errors in test environments
      }
    }

    if (HAS_ANIMATED && anim.current) {
      anim.current.setValue(0);
      Animated.spring(anim.current, {
        toValue: 1,
        stiffness: 280,
        damping: 24,
        mass: 0.85,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }

    if (Platform.OS !== 'web') return;

    let attempts = 0;
    const maxAttempts = 14;
    const interval = setInterval(() => {
      attempts += 1;
      const found = measureTarget(step);
      if (found && attempts >= 3) {
        clearInterval(interval);
      } else if (attempts >= maxAttempts) {
        clearInterval(interval);
      }
    }, 90);

    const handleResize = () => {
      measureTarget(step);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize);
    }

    return () => {
      clearInterval(interval);
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize);
      }
    };
  }, [visible, stepIndex, router, measureTarget]);

  if (!visible) return null;

  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= TOUR_STEPS.length - 1;

  const finishAndReturnHome = () => {
    if (router && typeof router.replace === 'function') {
      try {
        router.replace('/(tabs)' as never);
      } catch {
        // ignore
      }
    }
    onComplete();
  };

  const handleNext = () => {
    if (isLast) {
      finishAndReturnHome();
    } else {
      setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1));
    }
  };

  const handleBack = () => {
    if (!isFirst) {
      setStepIndex((i) => Math.max(i - 1, 0));
    }
  };

  const scrimColor = 'rgba(10, 12, 18, 0.58)';
  const glassFill = isDark
    ? 'rgba(20, 24, 34, 0.84)'
    : 'rgba(255, 255, 255, 0.88)';
  const glassBorder = isDark
    ? 'rgba(255, 255, 255, 0.24)'
    : 'rgba(255, 255, 255, 0.96)';

  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(24px) saturate(185%)',
          WebkitBackdropFilter: 'blur(24px) saturate(185%)',
          boxShadow: isDark
            ? '0 20px 50px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255,255,255,0.22)'
            : '0 20px 50px rgba(15, 23, 42, 0.24), inset 0 1px 0 rgba(255,255,255,0.96)',
        } as unknown as ViewStyle)
      : undefined;

  const webSpotlightRing: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          boxShadow: '0 0 0 3px rgba(255, 255, 255, 0.92), 0 0 24px rgba(59, 130, 246, 0.45)',
          cursor: 'pointer',
        } as unknown as ViewStyle)
      : undefined;

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  // Decide whether tooltip goes below or above the spotlight
  const placeBelow = spotlight
    ? viewport.height - (spotlight.y + spotlight.height) >= 220
    : true;

  const tooltipTop = spotlight
    ? placeBelow
      ? Math.min(viewport.height - 210, spotlight.y + spotlight.height + 14)
      : Math.max(24, spotlight.y - 204)
    : Math.max(120, viewport.height * 0.35);

  const bubbleMaxWidth = Math.min(360, viewport.width - 32);
  const bubbleLeft = Math.max(16, (viewport.width - bubbleMaxWidth) / 2);

  // Align pointer triangle horizontally to the spotlight center
  const targetCenterX = spotlight
    ? spotlight.x + spotlight.width / 2
    : viewport.width / 2;
  const arrowOffsetLeft = Math.max(
    22,
    Math.min(bubbleMaxWidth - 36, targetCenterX - bubbleLeft - 9)
  );

  const tooltipCard = (
    <View
      style={[
        styles.tooltipContainer,
        {
          top: tooltipTop,
          left: bubbleLeft,
          width: bubbleMaxWidth,
        },
      ]}
    >
      {spotlight && placeBelow ? (
        <View
          style={[
            styles.arrowUp,
            {
              marginLeft: arrowOffsetLeft,
              borderBottomColor: glassBorder,
            },
          ]}
        />
      ) : null}

      <View
        style={[
          styles.card,
          {
            backgroundColor: glassFill,
            borderColor: glassBorder,
          },
          webGlass,
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.iconBadge,
                { backgroundColor: colors.blueTint },
              ]}
            >
              {renderStepIcon(step.icon, colors.accentBlue)}
            </View>
            <Text
              style={[
                styles.title,
                { fontFamily: fonts.semiBold, color: colors.textPrimary },
              ]}
            >
              {step.title}
            </Text>
          </View>
          <Pressable
            onPress={finishAndReturnHome}
            testID="app-tour-skip-btn"
            accessibilityRole="button"
            accessibilityLabel="Skip tour"
            hitSlop={10}
            style={webPointer}
          >
            <Text
              style={[
                styles.skipText,
                { fontFamily: fonts.medium, color: colors.textMuted },
              ]}
            >
              Skip
            </Text>
          </Pressable>
        </View>

        <Text
          style={[
            styles.description,
            { fontFamily: fonts.regular, color: colors.textSecondary },
          ]}
        >
          {step.description}
        </Text>

        <View style={styles.footerRow}>
          <View style={styles.dotsRow}>
            {TOUR_STEPS.map((s, idx) => (
              <View
                key={s.id}
                style={[
                  styles.dot,
                  {
                    width: idx === stepIndex ? 18 : 6,
                    backgroundColor:
                      idx === stepIndex ? colors.textPrimary : colors.borderSubtle,
                  },
                ]}
              />
            ))}
          </View>

          <View style={styles.actionsRow}>
            {!isFirst ? (
              <Pressable
                onPress={handleBack}
                testID="app-tour-back-btn"
                accessibilityRole="button"
                accessibilityLabel="Previous tip"
                style={[
                  styles.backBtn,
                  {
                    borderColor: colors.borderSubtle,
                    backgroundColor: colors.surfaceSecondary,
                  },
                  webPointer,
                ]}
              >
                <ArrowLeft size={15} color={colors.textPrimary} strokeWidth={2.2} />
              </Pressable>
            ) : null}

            <Pressable
              onPress={handleNext}
              testID="app-tour-next-btn"
              accessibilityRole="button"
              accessibilityLabel={isLast ? 'Finish tour' : 'Next tip'}
              style={[
                styles.nextBtn,
                {
                  backgroundColor: isDark ? '#F5F6F8' : '#111214',
                },
                webPointer,
              ]}
            >
              {isLast ? (
                <>
                  <Text
                    style={[
                      styles.nextLabel,
                      {
                        fontFamily: fonts.semiBold,
                        color: isDark ? '#111214' : '#FFFFFF',
                      },
                    ]}
                  >
                    Done
                  </Text>
                  <Check
                    size={15}
                    color={isDark ? '#111214' : '#FFFFFF'}
                    strokeWidth={2.4}
                  />
                </>
              ) : (
                <>
                  <Text
                    style={[
                      styles.nextLabel,
                      {
                        fontFamily: fonts.semiBold,
                        color: isDark ? '#111214' : '#FFFFFF',
                      },
                    ]}
                  >
                    Next
                  </Text>
                  <ArrowRight
                    size={15}
                    color={isDark ? '#111214' : '#FFFFFF'}
                    strokeWidth={2.4}
                  />
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>

      {spotlight && !placeBelow ? (
        <View
          style={[
            styles.arrowDown,
            {
              marginLeft: arrowOffsetLeft,
              borderTopColor: glassBorder,
            },
          ]}
        />
      ) : null}
    </View>
  );

  return (
    <View
      testID="liquid-glass-app-tour"
      style={styles.overlayRoot}
      pointerEvents="box-none"
    >
      {/* 4-panel spotlight scrim: leaves the target element 100% sharp and unblurred */}
      {spotlight ? (
        <>
          {/* Top scrim */}
          <View
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: 0,
                left: 0,
                right: 0,
                height: Math.max(0, spotlight.y),
              },
            ]}
          />
          {/* Bottom scrim */}
          <View
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: spotlight.y + spotlight.height,
                left: 0,
                right: 0,
                bottom: 0,
              },
            ]}
          />
          {/* Left scrim */}
          <View
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: spotlight.y,
                left: 0,
                width: Math.max(0, spotlight.x),
                height: spotlight.height,
              },
            ]}
          />
          {/* Right scrim */}
          <View
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: spotlight.y,
                left: spotlight.x + spotlight.width,
                right: 0,
                height: spotlight.height,
              },
            ]}
          />

          {/* Crisp highlight ring — tapping the highlighted element also advances */}
          <Pressable
            onPress={handleNext}
            testID="app-tour-spotlight-target"
            accessibilityRole="button"
            accessibilityLabel={`Highlighted: ${step.title}. Tap to continue.`}
            style={[
              styles.spotlightRing,
              {
                top: spotlight.y,
                left: spotlight.x,
                width: spotlight.width,
                height: spotlight.height,
                borderRadius: step.borderRadius ?? 20,
              },
              webSpotlightRing,
            ]}
          />
        </>
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: scrimColor },
          ]}
        />
      )}

      {/* Animated Liquid Glass tooltip */}
      {HAS_ANIMATED && anim.current ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: anim.current,
              transform: [
                {
                  translateY: anim.current.interpolate({
                    inputRange: [0, 1],
                    outputRange: [8, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {tooltipCard}
        </Animated.View>
      ) : (
        tooltipCard
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    elevation: 9999,
  },
  scrimPanel: {
    position: 'absolute',
  },
  spotlightRing: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: 'transparent',
  },
  tooltipContainer: {
    position: 'absolute',
  },
  card: {
    borderRadius: 22,
    borderWidth: 1.25,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    letterSpacing: -0.2,
  },
  skipText: {
    fontSize: 13,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  description: {
    fontSize: 13.5,
    lineHeight: 20,
    marginBottom: 14,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
  },
  nextLabel: {
    fontSize: 13,
  },
  arrowUp: {
    width: 0,
    height: 0,
    borderLeftWidth: 9,
    borderRightWidth: 9,
    borderBottomWidth: 9,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginBottom: -1,
  },
  arrowDown: {
    width: 0,
    height: 0,
    borderLeftWidth: 9,
    borderRightWidth: 9,
    borderTopWidth: 9,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginTop: -1,
  },
});
