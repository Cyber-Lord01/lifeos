import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Sparkles, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { generateDailyBriefing } from '../../utils/intelligenceEngine';

export interface MorningBriefingCardProps {
  onAskCopilot: (prompt: string) => void;
}

/**
 * Clean, dismissible Stage 7.0 Daily Briefing card on Home.
 * Synthesizes real Tasks, Calendar, and (when authorized) Finance signals.
 */
export const MorningBriefingCard: React.FC<MorningBriefingCardProps> = ({
  onAskCopilot,
}) => {
  const { colors, fonts, shadows } = useTheme();
  const {
    tasks,
    events,
    bills,
    currentSpending,
    budgetLimit,
    aiPermissions,
  } = useLifeOS();
  const [dismissed, setDismissed] = useState(false);

  const briefing = useMemo(
    () =>
      generateDailyBriefing({
        tasks,
        events,
        bills,
        currentSpending,
        budgetLimit,
        allowFinanceContext: Boolean(aiPermissions?.allow_finance_context),
      }),
    [tasks, events, bills, currentSpending, budgetLimit, aiPermissions?.allow_finance_context]
  );

  if (dismissed) return null;

  return (
    <View
      testID="morning-briefing-card"
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.badgeRow}>
          <Sparkles size={13.5} color={colors.accentBlue} strokeWidth={2.2} />
          <Text
            style={[
              styles.periodLabel,
              { fontFamily: fonts.semiBold, color: colors.accentBlue },
            ]}
          >
            {briefing.periodLabel}
          </Text>
        </View>
        <Pressable
          testID="morning-briefing-dismiss"
          onPress={() => setDismissed(true)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Dismiss daily briefing"
        >
          <X size={15} color={colors.textMuted} strokeWidth={2} />
        </Pressable>
      </View>

      <Text
        style={[
          styles.headline,
          { fontFamily: fonts.semiBold, color: colors.textPrimary },
        ]}
      >
        {briefing.headline}
      </Text>

      <View style={styles.highlightsList}>
        {briefing.highlights.map((h) => {
          const dotColor =
            h.tone === 'warning'
              ? colors.danger
              : h.tone === 'positive'
                ? colors.success
                : colors.accentBlue;
          return (
            <View key={h.id} style={styles.highlightRow}>
              <View style={[styles.dot, { backgroundColor: dotColor }]} />
              <Text
                style={[
                  styles.highlightText,
                  { fontFamily: fonts.regular, color: colors.textSecondary },
                ]}
              >
                {h.text}
              </Text>
            </View>
          );
        })}
      </View>

      <Pressable
        testID="morning-briefing-copilot-btn"
        onPress={() => onAskCopilot(briefing.copilotPrompt)}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.ctaRow,
          {
            backgroundColor: colors.surfaceSecondary,
            opacity: pressed ? 0.78 : 1,
          },
        ]}
      >
        <Text
          style={[
            styles.ctaText,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          Plan my day with Copilot
        </Text>
        <ArrowRight size={14} color={colors.textPrimary} strokeWidth={2.3} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    marginBottom: 16,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  periodLabel: {
    fontSize: 12,
    letterSpacing: 0.2,
  },
  headline: {
    fontSize: 15.5,
    lineHeight: 21,
    letterSpacing: -0.2,
  },
  highlightsList: {
    gap: 6,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  highlightText: {
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    marginTop: 2,
  },
  ctaText: {
    fontSize: 13,
  },
});
