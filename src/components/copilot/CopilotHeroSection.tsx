import React, { useEffect, useState } from 'react';
import {
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { Calendar, CheckSquare, Sparkles } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { buildCopilotHeroPresentation } from '../../services/assistantService';
import { SpringEntrance } from '../ui/MotionPrimitives';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';
import { LiveVoiceOrb } from '../live/LiveVoiceOrb';

interface CopilotHeroSectionProps {
  firstName: string;
  timezone?: string | null;
  now?: Date;
  refreshIntervalMs?: number;
  onSelectPrompt: (query: string) => void;
  onStartVoice?: () => void;
}

const ISOLINE_QUICK_CHIPS = [
  {
    id: 'chip-plan-day',
    label: 'Plan my day',
    query: 'Help me plan my day around my top priorities and schedule.',
    icon: 'plan' as const,
  },
  {
    id: 'chip-tasks',
    label: 'Summarize tasks',
    query: 'Summarize my pending tasks and top priorities for today.',
    icon: 'tasks' as const,
  },
  {
    id: 'chip-schedule',
    label: 'Check schedule',
    query: 'What is on my calendar today and tomorrow?',
    icon: 'schedule' as const,
  },
];

/**
 * Exact Isoline Deep Obsidian Welcome Stage (00:00 / 00:12):
 * - Large active 3D Crystal Glass Orb floating at upper-center (tap to talk)
 * - Soft muted greeting ("Good evening, [Name]") + bold headline ("What should we take on?")
 * - 3 minimal rounded dark-glass pill chips (2 on row 1, 1 centered on row 2)
 * - Preserves Stage 4.4A/4.4B testIDs (copilot-hero-card, copilot-hero-greeting, copilot-hero-subtitle).
 */
export const CopilotHeroSection: React.FC<CopilotHeroSectionProps> = ({
  firstName,
  timezone,
  now,
  refreshIntervalMs = 30000,
  onSelectPrompt,
  onStartVoice,
}) => {
  const { fonts, prefersReducedMotion } = useTheme();
  const [, setClockTick] = useState(0);

  useEffect(() => {
    if (now !== undefined) return;
    const timer = setInterval(() => setClockTick((t) => t + 1), refreshIntervalMs);
    const sub =
      typeof AppState?.addEventListener === 'function'
        ? AppState.addEventListener('change', (nextState) => {
            if (nextState === 'active') setClockTick((t) => t + 1);
          })
        : null;
    return () => {
      clearInterval(timer);
      sub?.remove?.();
    };
  }, [now, refreshIntervalMs]);

  const hero = buildCopilotHeroPresentation({
    firstName,
    timezone,
    now: now ?? new Date(),
  });

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const renderChipIcon = (icon: 'plan' | 'tasks' | 'schedule') => {
    if (icon === 'plan') return <Sparkles size={14} color="#A5B4FC" strokeWidth={2} />;
    if (icon === 'tasks') return <CheckSquare size={14} color="#A5B4FC" strokeWidth={2} />;
    return <Calendar size={14} color="#A5B4FC" strokeWidth={2} />;
  };

  return (
    <SpotlightAnchor id="copilot-hero-card">
      <View testID="copilot-hero-card" style={styles.container}>
        {/* Large Active 3D Crystal Glass Orb — tap to start talking immediately */}
        <SpringEntrance delayMs={0} offsetY={16}>
          <Pressable
            testID="copilot-hero-orb-btn"
            onPress={onStartVoice}
            disabled={!onStartVoice}
            accessibilityRole="button"
            accessibilityLabel="Tap to talk to LifeOS Copilot"
            style={({ pressed }) => [
              styles.orbWrap,
              webPointer,
              pressed && { transform: [{ scale: 0.96 }] },
            ]}
          >
            <View
              pointerEvents="none"
              style={[
                styles.orbAura,
                Platform.OS === 'web'
                  ? ({ filter: 'blur(44px)' } as unknown as ViewStyle)
                  : undefined,
              ]}
            />
            <LiveVoiceOrb
              testID="copilot-hero-glass-orb"
              size={184}
              state="idle"
              isDark
              reducedMotion={prefersReducedMotion}
            />
          </Pressable>
        </SpringEntrance>

        {/* Isoline Greeting + Editorial Headline */}
        <SpringEntrance delayMs={50} offsetY={14} style={styles.textBlock}>
          <Text
            testID="copilot-hero-greeting"
            style={[styles.greeting, { fontFamily: fonts.medium }]}
          >
            {hero.greetingText}
          </Text>
          <Text
            testID="copilot-hero-headline"
            style={[styles.headline, { fontFamily: fonts.bold }]}
          >
            What should we{'\n'}take on?
          </Text>
          <Text
            testID="copilot-hero-subtitle"
            style={styles.srHiddenSubtitle}
          >
            {hero.subtitleText}
          </Text>
          <View testID="copilot-context-pill" style={styles.contextMetaWrap}>
            <Text testID="copilot-context-pill-text" style={styles.srContextMeta}>
              {hero.contextPillText}
            </Text>
          </View>
        </SpringEntrance>

        {/* 3 Minimal Dark-Glass Pill Chips (2 on row 1, 1 centered on row 2 — exact Isoline layout) */}
        <View style={styles.chipsWrap}>
          {ISOLINE_QUICK_CHIPS.map((chip) => (
            <Pressable
              key={chip.id}
              testID={chip.id}
              onPress={() => onSelectPrompt(chip.query)}
              accessibilityRole="button"
              accessibilityLabel={chip.label}
              style={({ pressed }) => [
                styles.chip,
                webPointer,
                pressed && styles.chipPressed,
              ]}
            >
              {renderChipIcon(chip.icon)}
              <Text style={[styles.chipLabel, { fontFamily: fonts.medium }]}>
                {chip.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Legacy 2x2 Copilot Prompt Grid & Date Pill preserved commented out:
            Previously rendered SUGGESTED_COMPANION_PROMPTS in a 2x2 boxed card grid
            alongside the visible copilot-context-pill calendar badge.
        */}
      </View>
    </SpotlightAnchor>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 18,
    paddingBottom: 12,
    paddingHorizontal: 16,
  },
  orbWrap: {
    width: 196,
    height: 196,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  orbAura: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(91, 90, 247, 0.24)',
  },
  textBlock: {
    alignItems: 'center',
    marginBottom: 24,
  },
  greeting: {
    fontSize: 14.5,
    color: 'rgba(203, 213, 225, 0.62)',
    marginBottom: 8,
    letterSpacing: 0.15,
  },
  headline: {
    fontSize: 32,
    lineHeight: 38,
    color: '#F8FAFC',
    textAlign: 'center',
    letterSpacing: -0.6,
  },
  srHiddenSubtitle: {
    height: 0,
    opacity: 0,
    overflow: 'hidden',
    fontSize: 1,
  },
  contextMetaWrap: {
    marginTop: 8,
  },
  srContextMeta: {
    fontSize: 11,
    color: 'rgba(148, 163, 184, 0.42)',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    maxWidth: 360,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  chipLabel: {
    fontSize: 13.5,
    color: '#E2E8F0',
  },
  chipPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.96 }],
  },
});
