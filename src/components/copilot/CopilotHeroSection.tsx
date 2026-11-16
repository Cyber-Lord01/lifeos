import React, { useEffect, useState } from 'react';
import {
  AppState,
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import {
  Calendar,
  Sparkles,
  GanttChart,
  Utensils,
  CreditCard,
  Hourglass,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import {
  SUGGESTED_COMPANION_PROMPTS,
  AssistantQuickPrompt,
  buildCopilotHeroPresentation,
} from '../../services/assistantService';

interface CopilotHeroSectionProps {
  firstName: string;
  timezone?: string | null;
  now?: Date;
  refreshIntervalMs?: number;
  onSelectPrompt: (query: string) => void;
}

export const CopilotHeroSection: React.FC<CopilotHeroSectionProps> = ({
  firstName,
  timezone,
  now,
  refreshIntervalMs = 30000,
  onSelectPrompt,
}) => {
  const [, setClockTick] = useState(0);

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

  const hero = buildCopilotHeroPresentation({
    firstName,
    timezone,
    now: now ?? new Date(),
  });

  const renderPromptIcon = (iconName: AssistantQuickPrompt['iconName']) => {
    switch (iconName) {
      case 'timeline':
        return <GanttChart size={15} color={Colors.primary} strokeWidth={2.1} />;
      case 'restaurant':
        return <Utensils size={15} color={Colors.primary} strokeWidth={2.1} />;
      case 'card':
        return <CreditCard size={15} color={Colors.primary} strokeWidth={2.1} />;
      case 'hourglass':
      default:
        return <Hourglass size={15} color={Colors.primary} strokeWidth={2.1} />;
    }
  };

  return (
    <View style={styles.container}>
      {/* 1. Status Context Bar */}
      <View style={styles.statusRow}>
        <View style={styles.statusLeft}>
          <View style={styles.pulseWrap}>
            <View style={styles.pulseOuter} />
            <View style={styles.pulseInner} />
          </View>
          <Text style={styles.statusLabel}>ACTIVE & AWARE</Text>
        </View>

        <View style={styles.contextPill} testID="copilot-context-pill">
          <Calendar size={13} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.contextPillText} testID="copilot-context-pill-text">
            {hero.contextPillText}
          </Text>
        </View>
      </View>

      {/* 2. Warm Companion Greeting Hero Card */}
      <View style={styles.heroCard} testID="copilot-hero-card">
        <View style={styles.heroAmbientGlow} />
        <View style={styles.heroContentRow}>
          <View style={styles.heroIconBox}>
            <Sparkles size={22} color={Colors.primary} strokeWidth={2.1} />
          </View>

          <View style={styles.heroTextCol}>
            <Text style={styles.heroGreeting} testID="copilot-hero-greeting">
              {hero.greetingText}
            </Text>
            <Text style={styles.heroSubtitle} testID="copilot-hero-subtitle">
              {hero.subtitleText}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Suggested Action Prompts Carousel */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.promptsScroll}
      >
        {SUGGESTED_COMPANION_PROMPTS.map((prompt) => (
          <Pressable
            key={prompt.id}
            onPress={() => onSelectPrompt(prompt.query)}
            style={({ pressed }) => [
              styles.promptChip,
              pressed && styles.chipPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={prompt.label}
          >
            {renderPromptIcon(prompt.iconName)}
            <Text style={styles.promptChipText}>{prompt.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingTop: 12,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pulseWrap: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseOuter: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(82, 98, 90, 0.25)',
  },
  pulseInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  statusLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.8,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  contextPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerHigh, // #E5E8F3
  },
  contextPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  heroCard: {
    marginHorizontal: 20,
    marginBottom: 20,
    padding: 20,
    borderRadius: 24,
    backgroundColor: '#ECEEF8', // soft blend of tertiary-fixed/60 & surface-container-low
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.22)',
  },
  heroAmbientGlow: {
    position: 'absolute',
    right: -24,
    bottom: -24,
    width: 128,
    height: 128,
    borderRadius: 64,
    backgroundColor: 'rgba(205, 233, 223, 0.45)', // primary-fixed/30
  },
  heroContentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  heroIconBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  heroTextCol: {
    flex: 1,
  },
  heroGreeting: {
    fontFamily: FontFamily.semiBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: Colors.onSurface,
    marginBottom: 4,
  },
  heroSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurfaceVariant,
  },
  promptsScroll: {
    paddingHorizontal: 20,
    gap: 10,
    paddingBottom: 4,
    marginBottom: 24,
  },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.2)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
  },
  promptChipText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  chipPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
});
