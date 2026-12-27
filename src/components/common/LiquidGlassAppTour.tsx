import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckSquare,
  Compass,
  PlusCircle,
  Search,
  Sparkles,
  Wallet,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

export const APP_TOUR_STORAGE_KEY = '@lifeos/app_tour_seen_v1';

let OptionalBlurView: React.ComponentType<{
  intensity?: number;
  tint?: 'light' | 'dark' | 'default';
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}> | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const blurMod = require('expo-blur');
  if (blurMod && typeof blurMod.BlurView === 'function') {
    OptionalBlurView = blurMod.BlurView;
  }
} catch {
  OptionalBlurView = null;
}

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

type SpotlightZone = 'bottom-nav' | 'top-card' | 'tasks-tab' | 'calendar-tab' | 'finance-tab' | 'copilot-pill' | 'top-bar';

interface TourStep {
  id: string;
  title: string;
  description: string;
  zone: SpotlightZone;
  pointer: 'up' | 'down';
  icon: 'compass' | 'check' | 'plus' | 'calendar' | 'wallet' | 'sparkles' | 'search';
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'nav',
    title: 'Navigate Your Workspace',
    description:
      'Tap the icons at the bottom anytime to switch between Home, Tasks, Calendar, Finance, and Profile.',
    zone: 'bottom-nav',
    pointer: 'down',
    icon: 'compass',
  },
  {
    id: 'overview',
    title: "Today's Overview",
    description:
      'See your daily progress, priority tasks, upcoming events, and spending summary right here on Home.',
    zone: 'top-card',
    pointer: 'up',
    icon: 'check',
  },
  {
    id: 'create-task',
    title: 'Create New Tasks',
    description:
      'Open the Tasks tab and tap + to add tasks with due dates, time of day, priorities, and checklists.',
    zone: 'tasks-tab',
    pointer: 'down',
    icon: 'plus',
  },
  {
    id: 'calendar',
    title: 'Plan Your Schedule',
    description:
      'Use the Calendar tab to view your Day or Week, add events, and schedule distraction-free focus blocks.',
    zone: 'calendar-tab',
    pointer: 'down',
    icon: 'calendar',
  },
  {
    id: 'finance',
    title: 'Track Money & Bills',
    description:
      'Use the Finance tab to log expenses, track monthly budgets, and mark bills or subscriptions paid.',
    zone: 'finance-tab',
    pointer: 'down',
    icon: 'wallet',
  },
  {
    id: 'copilot',
    title: 'Ask LifeOS Copilot AI',
    description:
      'Tap the floating Copilot button to chat with AI — ask it to plan your week, create tasks, or organize your day.',
    zone: 'copilot-pill',
    pointer: 'down',
    icon: 'sparkles',
  },
  {
    id: 'search-profile',
    title: 'Quick Search & Settings',
    description:
      'Tap Search at the top to find anything instantly, or visit Profile to switch themes and replay this tour anytime.',
    zone: 'top-bar',
    pointer: 'up',
    icon: 'search',
  },
];

function renderStepIcon(icon: TourStep['icon'], color: string) {
  switch (icon) {
    case 'compass':
      return <Compass size={16} color={color} strokeWidth={2.2} />;
    case 'check':
      return <CheckSquare size={16} color={color} strokeWidth={2.2} />;
    case 'plus':
      return <PlusCircle size={16} color={color} strokeWidth={2.2} />;
    case 'calendar':
      return <Calendar size={16} color={color} strokeWidth={2.2} />;
    case 'wallet':
      return <Wallet size={16} color={color} strokeWidth={2.2} />;
    case 'sparkles':
      return <Sparkles size={16} color={color} strokeWidth={2.2} />;
    case 'search':
      return <Search size={16} color={color} strokeWidth={2.2} />;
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
  const [stepIndex, setStepIndex] = useState(0);
  const anim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (visible) {
      setStepIndex(0);
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || !HAS_ANIMATED || !anim.current) return;
    anim.current.setValue(0);
    Animated.spring(anim.current, {
      toValue: 1,
      stiffness: 280,
      damping: 24,
      mass: 0.85,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [visible, stepIndex]);

  if (!visible) return null;

  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const isLast = stepIndex >= TOUR_STEPS.length - 1;

  const handleNext = () => {
    if (isLast) {
      onComplete();
    } else {
      setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1));
    }
  };

  const glassFill = isDark
    ? 'rgba(20, 24, 34, 0.72)'
    : 'rgba(255, 255, 255, 0.72)';
  const glassBorder = isDark
    ? 'rgba(255, 255, 255, 0.24)'
    : 'rgba(255, 255, 255, 0.92)';
  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(28px) saturate(195%) brightness(1.04)',
          WebkitBackdropFilter: 'blur(28px) saturate(195%) brightness(1.04)',
          boxShadow: isDark
            ? '0 20px 50px rgba(0, 0, 0, 0.55), inset 0 1.5px 0 rgba(255,255,255,0.28)'
            : '0 20px 50px rgba(15, 23, 42, 0.22), inset 0 1.5px 0 rgba(255,255,255,0.96)',
        } as unknown as ViewStyle)
      : undefined;

  const webBackdrop: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(3px)',
          WebkitBackdropFilter: 'blur(3px)',
        } as unknown as ViewStyle)
      : undefined;

  // Position tooltip cleanly near the spotlighted area
  const positionStyle: ViewStyle =
    step.zone === 'top-bar'
      ? { justifyContent: 'flex-start', paddingTop: 76 }
      : step.zone === 'top-card'
        ? { justifyContent: 'flex-start', paddingTop: 185 }
        : step.zone === 'copilot-pill'
          ? { justifyContent: 'flex-end', paddingBottom: 156 }
          : { justifyContent: 'flex-end', paddingBottom: 108 };

  const pointerAlignStyle: ViewStyle =
    step.zone === 'top-bar' || step.zone === 'copilot-pill'
      ? { alignSelf: 'flex-end', marginRight: 28 }
      : step.zone === 'tasks-tab'
        ? { alignSelf: 'flex-start', marginLeft: '24%' }
        : step.zone === 'calendar-tab'
          ? { alignSelf: 'center' }
          : step.zone === 'finance-tab'
            ? { alignSelf: 'flex-end', marginRight: '24%' }
            : { alignSelf: 'center' };

  const bubbleContent = (
    <View style={styles.bubbleWrap}>
      {step.pointer === 'up' ? (
        <View
          style={[
            styles.arrowUp,
            pointerAlignStyle,
            { borderBottomColor: glassBorder },
          ]}
        />
      ) : null}

      <View
        testID="lifeos-app-tour-card"
        style={[
          styles.glassCard,
          {
            backgroundColor: glassFill,
            borderColor: glassBorder,
          },
          webGlass,
        ]}
      >
        {OptionalBlurView && Platform.OS !== 'web' ? (
          <OptionalBlurView
            intensity={isDark ? 60 : 70}
            tint={isDark ? 'dark' : 'light'}
            style={styles.absoluteFill}
          />
        ) : null}

        {/* Top Row: Icon + Title + Step Counter */}
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.iconBadge,
                {
                  backgroundColor: isDark
                    ? 'rgba(59, 130, 246, 0.22)'
                    : 'rgba(37, 99, 235, 0.12)',
                },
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
            testID="lifeos-app-tour-skip"
            onPress={onComplete}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Skip app tour"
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

        {/* Description */}
        <Text
          style={[
            styles.description,
            { fontFamily: fonts.regular, color: colors.textSecondary },
          ]}
        >
          {step.description}
        </Text>

        {/* Footer: Progress Dots + Next Button (matches reference) */}
        <View style={styles.footerRow}>
          <View style={styles.dotsRow}>
            {TOUR_STEPS.map((s, idx) => {
              const active = idx === stepIndex;
              return (
                <View
                  key={s.id}
                  style={[
                    styles.dot,
                    active ? styles.dotActive : null,
                    {
                      backgroundColor: active
                        ? colors.textPrimary
                        : isDark
                          ? 'rgba(255,255,255,0.28)'
                          : 'rgba(17,18,20,0.2)',
                    },
                  ]}
                />
              );
            })}
          </View>

          <Pressable
            testID="lifeos-app-tour-next"
            onPress={handleNext}
            accessibilityRole="button"
            accessibilityLabel={isLast ? 'Finish tour' : 'Next tip'}
            style={({ pressed }) => [
              styles.nextBtn,
              {
                backgroundColor: colors.textPrimary,
                opacity: pressed ? 0.82 : 1,
                transform: [{ scale: pressed ? 0.95 : 1 }],
              },
            ]}
          >
            {isLast ? (
              <Check size={16} color={colors.surfacePrimary} strokeWidth={2.6} />
            ) : (
              <ArrowRight size={16} color={colors.surfacePrimary} strokeWidth={2.5} />
            )}
          </Pressable>
        </View>
      </View>

      {step.pointer === 'down' ? (
        <View
          style={[
            styles.arrowDown,
            pointerAlignStyle,
            { borderTopColor: glassBorder },
          ]}
        />
      ) : null}
    </View>
  );

  const animatedStyle =
    HAS_ANIMATED && anim.current
      ? {
          opacity: anim.current,
          transform: [
            {
              translateY: anim.current.interpolate({
                inputRange: [0, 1],
                outputRange: [12, 0],
              }),
            },
            {
              scale: anim.current.interpolate({
                inputRange: [0, 1],
                outputRange: [0.96, 1],
              }),
            },
          ],
        }
      : undefined;

  return (
    <View style={styles.root} pointerEvents="box-none" testID="lifeos-app-tour">
      <Pressable
        onPress={handleNext}
        style={[styles.backdrop, webBackdrop]}
        accessibilityRole="button"
        accessibilityLabel="Next tour step"
      />
      <View style={[styles.positioner, positionStyle]} pointerEvents="box-none">
        {HAS_ANIMATED && animatedStyle ? (
          <Animated.View style={[styles.animWrap, animatedStyle]}>
            {bubbleContent}
          </Animated.View>
        ) : (
          <View style={styles.animWrap}>{bubbleContent}</View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 90,
  },
  absoluteFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(10, 14, 22, 0.52)',
  },
  positioner: {
    flex: 1,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  animWrap: {
    width: '100%',
    maxWidth: 420,
  },
  bubbleWrap: {
    width: '100%',
  },
  glassCard: {
    borderRadius: 24,
    borderWidth: 1.4,
    padding: 18,
    gap: 10,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  skipText: {
    fontSize: 13,
    lineHeight: 17,
  },
  description: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dotActive: {
    width: 18,
  },
  nextBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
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
