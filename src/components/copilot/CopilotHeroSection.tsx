import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import {
  Calendar,
  CreditCard,
  GanttChart,
  Hourglass,
  Sparkles,
  Utensils,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import {
  AssistantQuickPrompt,
  SUGGESTED_COMPANION_PROMPTS,
  buildCopilotHeroPresentation,
} from '../../services/assistantService';
import { SpringEntrance } from '../ui/MotionPrimitives';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.loop === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CopilotHeroSectionProps {
  firstName: string;
  timezone?: string | null;
  now?: Date;
  refreshIntervalMs?: number;
  onSelectPrompt: (query: string) => void;
}

const PROMPT_SUBTITLES: Record<AssistantQuickPrompt['iconName'], string> = {
  timeline: 'Balance focus & meetings',
  restaurant: 'Find an open midday slot',
  card: 'Review upcoming payments',
  hourglass: 'Protect deep work blocks',
  check: 'Prioritize pending tasks',
  wallet: 'Check budget & cash flow',
};

/**
 * Centered Apple Studio AI Welcome Canvas.
 * - Breathing living AI orb + bold centered greeting + quiet context pill
 * - Spacious 2x2 prompt cards with expressive launch-up spring when tapped
 * - Preserves all Stage 4.4A/4.4B testIDs
 */
export const CopilotHeroSection: React.FC<CopilotHeroSectionProps> = ({
  firstName,
  timezone,
  now,
  refreshIntervalMs = 30000,
  onSelectPrompt,
}) => {
  const { colors, fonts, radii, shadows, prefersReducedMotion } = useTheme();
  const [, setClockTick] = useState(0);
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  const orbScale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const orbFloat = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const launchAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const launchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (now !== undefined) {
      return;
    }

    const timer = setInterval(() => {
      setClockTick((tick) => tick + 1);
    }, refreshIntervalMs);

    const appStateSubscription =
      typeof AppState?.addEventListener === 'function'
        ? AppState.addEventListener('change', (nextState) => {
            if (nextState === 'active') {
              setClockTick((tick) => tick + 1);
            }
          })
        : null;

    return () => {
      clearInterval(timer);
      appStateSubscription?.remove?.();
    };
  }, [now, refreshIntervalMs]);

  useEffect(() => {
    if (!HAS_ANIMATED || !orbScale.current || !orbFloat.current || prefersReducedMotion) {
      return;
    }
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(orbScale.current, {
            toValue: 1.12,
            duration: 1600,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(orbScale.current, {
            toValue: 0.94,
            duration: 1600,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
        Animated.sequence([
          Animated.timing(orbFloat.current, {
            toValue: -4,
            duration: 1600,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(orbFloat.current, {
            toValue: 0,
            duration: 1600,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      ])
    );
    loop.start();
    return () => {
      loop.stop();
      if (launchTimerRef.current) clearTimeout(launchTimerRef.current);
    };
  }, [prefersReducedMotion]);

  const hero = buildCopilotHeroPresentation({
    firstName,
    timezone,
    now: now ?? new Date(),
  });

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const renderPromptIcon = (iconName: AssistantQuickPrompt['iconName']) => {
    switch (iconName) {
      case 'timeline':
        return <GanttChart size={16} color={colors.textPrimary} strokeWidth={2} />;
      case 'restaurant':
        return <Utensils size={16} color={colors.textPrimary} strokeWidth={2} />;
      case 'card':
        return <CreditCard size={16} color={colors.textPrimary} strokeWidth={2} />;
      case 'hourglass':
      default:
        return <Hourglass size={16} color={colors.textPrimary} strokeWidth={2} />;
    }
  };

  const handleCardPress = (prompt: AssistantQuickPrompt) => {
    if (launchingId) return;
    if (!HAS_ANIMATED || !launchAnim.current || prefersReducedMotion) {
      onSelectPrompt(prompt.query);
      return;
    }
    setLaunchingId(prompt.id);
    launchAnim.current.setValue(0);
    Animated.timing(launchAnim.current, {
      toValue: 1,
      duration: 210,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();

    launchTimerRef.current = setTimeout(() => {
      setLaunchingId(null);
      onSelectPrompt(prompt.query);
    }, 200);
  };

  const prompts = SUGGESTED_COMPANION_PROMPTS.slice(0, 4);

  return (
    <SpotlightAnchor id="copilot-hero-card">
      <View testID="copilot-hero-card" style={styles.container}>
      {/* Living Breathing AI Orb */}
      <SpringEntrance delayMs={0} offsetY={16}>
        <View style={styles.orbWrap}>
          {HAS_ANIMATED && orbScale.current && !prefersReducedMotion ? (
            <Animated.View
              style={[
                styles.orbHalo,
                {
                  backgroundColor: colors.blueTint,
                  transform: [{ scale: orbScale.current }],
                },
              ]}
            />
          ) : (
            <View style={[styles.orbHalo, { backgroundColor: colors.blueTint }]} />
          )}

          <View style={[styles.orbRing, { borderColor: colors.borderActive }]} />

          {HAS_ANIMATED && orbFloat.current && !prefersReducedMotion ? (
            <Animated.View
              style={[
                styles.orbCore,
                shadows.floating,
                {
                  backgroundColor: colors.accentCyan,
                  transform: [{ translateY: orbFloat.current }],
                },
              ]}
            >
              <Sparkles size={24} color={colors.onAccentCyan} strokeWidth={2.1} />
            </Animated.View>
          ) : (
            <View
              style={[
                styles.orbCore,
                shadows.floating,
                { backgroundColor: colors.accentCyan },
              ]}
            >
              <Sparkles size={24} color={colors.onAccentCyan} strokeWidth={2.1} />
            </View>
          )}
        </View>
      </SpringEntrance>

      {/* Centered Bold Greeting & Subtitle */}
      <SpringEntrance delayMs={55} offsetY={14} style={styles.centeredTextBlock}>
        <Text
          testID="copilot-hero-greeting"
          style={[
            styles.heroGreeting,
            { fontFamily: fonts.bold, color: colors.textPrimary },
          ]}
        >
          {hero.greetingText}
        </Text>
        <Text
          testID="copilot-hero-subtitle"
          style={[
            styles.heroSubtitle,
            { fontFamily: fonts.regular, color: colors.textSecondary },
          ]}
        >
          {hero.subtitleText}
        </Text>

        {/* Subtle Context Pill */}
        <View
          testID="copilot-context-pill"
          style={[
            styles.contextPill,
            {
              backgroundColor: colors.surfacePrimary,
              borderColor: colors.borderSubtle,
              borderRadius: radii.pill,
            },
          ]}
        >
          <Calendar size={12} color={colors.accentBlue} strokeWidth={2} />
          <Text
            testID="copilot-context-pill-text"
            style={[
              styles.contextPillText,
              { fontFamily: fonts.medium, color: colors.textSecondary },
            ]}
          >
            {hero.contextPillText}
          </Text>
        </View>
      </SpringEntrance>

      {/* Spacious Balanced 2x2 Prompt Cards */}
      <View style={styles.promptGrid}>
        {prompts.map((prompt, idx) => {
          const isLaunching = launchingId === prompt.id;
          const isOtherDimmed = launchingId !== null && !isLaunching;

          const cardInner = (
            <Pressable
              onPress={() => handleCardPress(prompt)}
              style={({ pressed }) => [
                styles.promptCard,
                shadows.subtle,
                {
                  backgroundColor: colors.surfacePrimary,
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                pressed && styles.cardPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={prompt.label}
            >
              <View
                style={[
                  styles.promptIconBadge,
                  { backgroundColor: colors.surfaceSecondary },
                ]}
              >
                {renderPromptIcon(prompt.iconName)}
              </View>
              <View style={styles.promptTextCol}>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.promptCardTitle,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  {prompt.label}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.promptCardSub,
                    { fontFamily: fonts.regular, color: colors.textMuted },
                  ]}
                >
                  {PROMPT_SUBTITLES[prompt.iconName] || 'Ask Copilot'}
                </Text>
              </View>
            </Pressable>
          );

          return (
            <SpringEntrance
              key={prompt.id}
              delayMs={110 + idx * 55}
              offsetY={20}
              style={styles.promptCell}
            >
              {HAS_ANIMATED && launchAnim.current && launchingId !== null ? (
                <Animated.View
                  style={{
                    opacity: launchAnim.current.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 0],
                    }),
                    transform: [
                      {
                        translateY: launchAnim.current.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, isLaunching ? -34 : 12],
                        }),
                      },
                      {
                        scale: launchAnim.current.interpolate({
                          inputRange: [0, 1],
                          outputRange: [1, isLaunching ? 1.04 : 0.92],
                        }),
                      },
                    ],
                  }}
                >
                  {cardInner}
                </Animated.View>
              ) : (
                <View style={isOtherDimmed ? { opacity: 0.35 } : undefined}>{cardInner}</View>
              )}
            </SpringEntrance>
          );
        })}
      </View>
    </View>
    </SpotlightAnchor>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 14,
    gap: 16,
  },
  orbWrap: {
    width: 78,
    height: 78,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbHalo: {
    position: 'absolute',
    width: 86,
    height: 86,
    borderRadius: 43,
  },
  orbRing: {
    position: 'absolute',
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 1,
  },
  orbCore: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centeredTextBlock: {
    alignItems: 'center',
    gap: 8,
  },
  heroGreeting: {
    fontSize: 26,
    lineHeight: 31,
    letterSpacing: -0.6,
    textAlign: 'center',
  },
  heroSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 300,
  },
  contextPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderWidth: 1,
    marginTop: 2,
  },
  contextPillText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  promptGrid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 6,
  },
  promptCell: {
    width: '48.3%',
    flexGrow: 1,
  },
  promptCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 15,
    minHeight: 108,
    justifyContent: 'space-between',
    gap: 12,
  },
  promptIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptTextCol: {
    gap: 3,
  },
  promptCardTitle: {
    fontSize: 13.5,
    lineHeight: 17.5,
    letterSpacing: -0.15,
  },
  promptCardSub: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  cardPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.95 }],
  },
});
