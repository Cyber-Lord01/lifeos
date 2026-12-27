import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Heart,
  ListChecks,
  SlidersHorizontal,
  Sparkles,
  Target,
  Wallet,
  X,
} from 'lucide-react-native';
import { BorderRadius, Colors, Fonts as FontFamily, Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeColors } from '../../constants/designTokens';
import {
  AIRecommendationCategory,
  AIRecommendationState,
  sanitizeSafeHttpUrl,
} from '../../utils/aiCards';

const DARK_TEXT_PRIMARY = '#F8FAFC';
const DARK_TEXT_SECONDARY = '#CBD5E1';
const DARK_TEXT_MUTED = '#94A3B8';

export interface AIRecommendationCardProps {
  messageId: string;
  recommendation: AIRecommendationState;
  isBusy?: boolean;
  onAccept?: (messageId: string, recommendationId: string, alternativeId?: string) => void;
  onSelectAlternative?: (
    messageId: string,
    recommendationId: string,
    alternativeId: string
  ) => void;
  onDismiss?: (messageId: string, recommendationId: string) => void;
}

function getCategoryMeta(category: AIRecommendationCategory): {
  defaultLabel: string;
  accent: string;
  Icon: React.ComponentType<{ size?: number; color?: string }>;
} {
  switch (category) {
    case 'calendar':
      return { defaultLabel: 'Calendar', accent: Colors.cyanBlue, Icon: Calendar };
    case 'finance':
      return { defaultLabel: 'Finance', accent: '#34D399', Icon: Wallet };
    case 'tasks':
      return { defaultLabel: 'Tasks', accent: '#60A5FA', Icon: ListChecks };
    case 'focus':
      return { defaultLabel: 'Focus', accent: '#A78BFA', Icon: Target };
    case 'wellness':
      return { defaultLabel: 'Wellness', accent: '#F472B6', Icon: Heart };
    case 'general':
    default:
      return { defaultLabel: 'Suggestion', accent: Colors.cyanBlue, Icon: Sparkles };
  }
}

export const AIRecommendationCard: React.FC<AIRecommendationCardProps> = ({
  messageId,
  recommendation,
  isBusy = false,
  onAccept,
  onSelectAlternative,
  onDismiss,
}) => {
  const { colors, fonts, radii } = useTheme();
  const styles = useMemo(
    () => createStyles(colors, fonts, radii),
    [colors, fonts, radii]
  );
  const [alternativesExpanded, setAlternativesExpanded] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    if (AccessibilityInfo && typeof AccessibilityInfo.isReduceMotionEnabled === 'function') {
      AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (mounted) {
            setReducedMotion(Boolean(enabled));
          }
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      fadeAnim.setValue(1);
      return;
    }
    const anim = Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [fadeAnim, reducedMotion]);

  if (recommendation.status === 'dismissed') {
    return (
      <View
        testID={`ai-recommendation-dismissed-${recommendation.id}`}
        style={styles.dismissedContainer}
      >
        <View style={styles.dismissedRow}>
          <X size={13} color={DARK_TEXT_MUTED} />
          <Text style={styles.dismissedText}>Recommendation dismissed</Text>
        </View>
      </View>
    );
  }

  const { defaultLabel, accent, Icon: CategoryIcon } = getCategoryMeta(recommendation.category);
  const categoryLabel = recommendation.categoryLabel ?? defaultLabel;
  const hasConfidence =
    typeof recommendation.confidence === 'number' &&
    Number.isFinite(recommendation.confidence) &&
    Number.isInteger(recommendation.confidence) &&
    recommendation.confidence >= 0 &&
    recommendation.confidence <= 100;
  const safeRefUrl = sanitizeSafeHttpUrl(recommendation.referenceUrl);

  const isSubmitting = recommendation.status === 'submitting';
  const isProposed = recommendation.status === 'proposed';
  const isError = recommendation.status === 'error';
  const actionsDisabled = isSubmitting || isProposed || isBusy;

  const selectedAlternative = recommendation.selectedAlternativeId
    ? recommendation.alternatives.find((alt) => alt.id === recommendation.selectedAlternativeId)
    : undefined;

  const primaryLabel =
    recommendation.primaryActionLabel ??
    (selectedAlternative?.actionLabel
      ? selectedAlternative.actionLabel
      : recommendation.actionMode === 'configure'
        ? 'Configure'
        : 'Accept');

  const statusBadge = (() => {
    if (isSubmitting) {
      return {
        label: 'Sending to Copilot...',
        color: Colors.cyanBlue,
        bg: 'rgba(56, 189, 248, 0.14)',
      };
    }
    if (isProposed) {
      return {
        label: 'Queued for confirmation',
        color: '#34D399',
        bg: 'rgba(52, 211, 153, 0.14)',
      };
    }
    if (isError) {
      return {
        label: 'Needs attention',
        color: '#FCA5A5',
        bg: 'rgba(239, 68, 68, 0.16)',
      };
    }
    return {
      label: 'Proposed suggestion',
      color: DARK_TEXT_SECONDARY,
      bg: 'rgba(148, 163, 184, 0.12)',
    };
  })();

  const handleOpenReference = () => {
    if (!safeRefUrl) return;
    Linking.openURL(safeRefUrl).catch(() => {});
  };

  return (
    <Animated.View
      testID={`ai-recommendation-card-${recommendation.id}`}
      style={[styles.card, { opacity: fadeAnim }]}
    >
      <View style={styles.headerRow}>
        <View style={[styles.categoryPill, { borderColor: `${accent}44` }]}>
          <CategoryIcon size={13} color={accent} />
          <Text style={[styles.categoryText, { color: accent }]}>{categoryLabel}</Text>
        </View>

        <View style={styles.headerRight}>
          <View style={[styles.statusBadge, { backgroundColor: statusBadge.bg }]}>
            <Text style={[styles.statusBadgeText, { color: statusBadge.color }]}>
              {statusBadge.label}
            </Text>
          </View>
          {hasConfidence && (
            <View
              testID={`ai-recommendation-confidence-${recommendation.id}`}
              style={styles.confidenceWrap}
            >
              <Text style={styles.confidenceLabel}>{recommendation.confidence}%</Text>
              <View style={styles.confidenceTrack}>
                <View
                  style={[
                    styles.confidenceFill,
                    {
                      width: `${Math.max(4, Math.min(100, recommendation.confidence ?? 0))}%`,
                      backgroundColor: accent,
                    },
                  ]}
                />
              </View>
            </View>
          )}
        </View>
      </View>

      <Text style={styles.titleText}>{recommendation.title}</Text>
      {recommendation.recommendation !== recommendation.title && (
        <Text style={styles.bodyText}>{recommendation.recommendation}</Text>
      )}

      {recommendation.rationale && (
        <Text style={styles.rationaleText}>{recommendation.rationale}</Text>
      )}

      {recommendation.expectedImpact && (
        <View style={styles.impactBox}>
          <Text style={styles.impactLabel}>Expected impact: </Text>
          <Text style={styles.impactValue}>{recommendation.expectedImpact}</Text>
        </View>
      )}

      {selectedAlternative && (
        <View
          testID={`ai-recommendation-selected-alt-${recommendation.id}`}
          style={styles.selectedAltBanner}
        >
          <Check size={13} color={Colors.cyanBlue} />
          <Text style={styles.selectedAltText}>Selected option: {selectedAlternative.title}</Text>
        </View>
      )}

      {recommendation.signals.length > 0 && (
        <View
          testID={`ai-recommendation-signals-${recommendation.id}`}
          style={styles.signalsContainer}
        >
          <Text style={styles.sectionMiniLabel}>Supporting signals</Text>
          <View style={styles.signalChipsWrap}>
            {recommendation.signals.map((signal) => (
              <View key={signal.id} style={styles.signalChip}>
                <Text style={styles.signalLabel}>{signal.label}</Text>
                {signal.value ? <Text style={styles.signalValue}> · {signal.value}</Text> : null}
              </View>
            ))}
          </View>
        </View>
      )}

      {safeRefUrl && (
        <Pressable
          testID={`ai-recommendation-ref-${recommendation.id}`}
          onPress={handleOpenReference}
          accessibilityRole="link"
          style={styles.referenceLinkRow}
        >
          <ExternalLink size={12} color={Colors.cyanBlue} />
          <Text style={styles.referenceLinkText} numberOfLines={1}>
            {safeRefUrl}
          </Text>
        </Pressable>
      )}

      {alternativesExpanded && recommendation.alternatives.length > 0 && (
        <View
          testID={`ai-recommendation-alternatives-drawer-${recommendation.id}`}
          style={styles.alternativesDrawer}
        >
          <Text style={styles.sectionMiniLabel}>Alternative options</Text>
          {recommendation.alternatives.map((alt) => {
            const isSelected = recommendation.selectedAlternativeId === alt.id;
            return (
              <Pressable
                key={alt.id}
                testID={`ai-recommendation-alt-${alt.id}`}
                disabled={actionsDisabled}
                onPress={() => onSelectAlternative?.(messageId, recommendation.id, alt.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected, disabled: actionsDisabled }}
                style={[styles.alternativeItem, isSelected && styles.alternativeItemSelected]}
              >
                <View style={styles.alternativeHeader}>
                  <Text
                    style={[styles.alternativeTitle, isSelected && styles.alternativeTitleSelected]}
                  >
                    {alt.title}
                  </Text>
                  {isSelected && <Check size={14} color={Colors.cyanBlue} />}
                </View>
                {alt.summary ? <Text style={styles.alternativeSummary}>{alt.summary}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      )}

      {isProposed && (
        <View testID={`ai-recommendation-proposed-${recommendation.id}`} style={styles.proposedNotice}>
          <CheckCircle2 size={14} color="#34D399" />
          <Text style={styles.proposedNoticeText}>
            Sent to Copilot. Review any resulting confirmation card before changes are applied.
          </Text>
        </View>
      )}

      {isError && recommendation.errorMessage && (
        <View testID={`ai-recommendation-error-${recommendation.id}`} style={styles.errorRow}>
          <AlertCircle size={14} color="#FCA5A5" />
          <Text style={styles.errorText}>{recommendation.errorMessage}</Text>
        </View>
      )}

      {!isProposed && (
        <View style={styles.actionsRow}>
          <Pressable
            testID={`ai-recommendation-accept-${recommendation.id}`}
            disabled={actionsDisabled}
            onPress={() =>
              onAccept?.(messageId, recommendation.id, recommendation.selectedAlternativeId)
            }
            accessibilityRole="button"
            accessibilityState={{ disabled: actionsDisabled }}
            style={[styles.primaryButton, actionsDisabled && styles.buttonDisabled]}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={Colors.deepNavy} />
            ) : recommendation.actionMode === 'configure' ? (
              <SlidersHorizontal size={14} color={Colors.deepNavy} />
            ) : (
              <Check size={14} color={Colors.deepNavy} />
            )}
            <Text style={styles.primaryButtonText}>{primaryLabel}</Text>
          </Pressable>

          {recommendation.alternatives.length > 0 && (
            <Pressable
              testID={`ai-recommendation-toggle-alts-${recommendation.id}`}
              disabled={isSubmitting}
              onPress={() => setAlternativesExpanded((prev) => !prev)}
              accessibilityRole="button"
              accessibilityState={{ expanded: alternativesExpanded }}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>
                {alternativesExpanded
                  ? 'Hide alternatives'
                  : recommendation.secondaryActionLabel ?? 'View alternatives'}
              </Text>
              {alternativesExpanded ? (
                <ChevronUp size={14} color={DARK_TEXT_SECONDARY} />
              ) : (
                <ChevronDown size={14} color={DARK_TEXT_SECONDARY} />
              )}
            </Pressable>
          )}

          <Pressable
            testID={`ai-recommendation-dismiss-${recommendation.id}`}
            disabled={isSubmitting}
            onPress={() => onDismiss?.(messageId, recommendation.id)}
            accessibilityRole="button"
            style={styles.dismissButton}
          >
            <Text style={styles.dismissButtonText}>Dismiss</Text>
          </Pressable>
        </View>
      )}
    </Animated.View>
  );
};

function createStyles(
  colors: ThemeColors,
  fonts: { regular: string; medium: string; semiBold: string; bold: string },
  radii: { pill: number; md: number; lg: number }
) {
  return StyleSheet.create({
    card: {
      marginTop: Spacing.sm,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfacePrimary,
      padding: 16,
      gap: 9,
    },
    dismissedContainer: {
      marginTop: Spacing.sm,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceSecondary,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    dismissedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    dismissedText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: colors.textMuted,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
    },
    categoryPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderWidth: 1,
      borderRadius: radii.pill,
      paddingHorizontal: 9,
      paddingVertical: 3,
      backgroundColor: colors.surfaceSecondary,
    },
    categoryText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      letterSpacing: 0.2,
    },
    headerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    statusBadge: {
      borderRadius: radii.pill,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    statusBadgeText: {
      fontFamily: fonts.medium,
      fontSize: 11,
    },
    confidenceWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    confidenceLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      color: colors.textSecondary,
    },
    confidenceTrack: {
      width: 34,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.surfaceSecondary,
      overflow: 'hidden',
    },
    confidenceFill: {
      height: 4,
      borderRadius: 2,
    },
    titleText: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      lineHeight: 21,
      color: colors.textPrimary,
      marginTop: 2,
    },
    bodyText: {
      fontFamily: fonts.regular,
      fontSize: 13.5,
      lineHeight: 19,
      color: colors.textSecondary,
    },
    rationaleText: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: colors.textMuted,
    },
    impactBox: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      borderRadius: 12,
      backgroundColor: colors.blueTint,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    impactLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      color: colors.accentBlue,
    },
    impactValue: {
      fontFamily: fonts.regular,
      fontSize: 12,
      color: colors.textPrimary,
    },
    selectedAltBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.borderActive,
      backgroundColor: colors.blueTint,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    selectedAltText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      color: colors.accentBlue,
    },
    signalsContainer: {
      gap: 5,
      marginTop: 2,
    },
    sectionMiniLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: colors.textMuted,
    },
    signalChipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    signalChip: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    signalLabel: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: colors.textSecondary,
    },
    signalValue: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      color: colors.accentBlue,
    },
    referenceLinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 2,
    },
    referenceLinkText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: colors.accentBlue,
    },
    alternativesDrawer: {
      marginTop: 4,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.borderSubtle,
      gap: 6,
    },
    alternativeItem: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceSecondary,
      paddingHorizontal: 11,
      paddingVertical: 9,
      gap: 2,
    },
    alternativeItemSelected: {
      borderColor: colors.accentBlue,
      backgroundColor: colors.blueTint,
    },
    alternativeHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    alternativeTitle: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 13,
      color: colors.textPrimary,
    },
    alternativeTitleSelected: {
      color: colors.accentBlue,
    },
    alternativeSummary: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
    },
    proposedNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      borderRadius: 12,
      backgroundColor: colors.successTint,
      borderWidth: 1,
      borderColor: colors.success,
      paddingHorizontal: 10,
      paddingVertical: 8,
      marginTop: 4,
    },
    proposedNoticeText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 17,
      color: colors.success,
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: 12,
      backgroundColor: colors.dangerTint,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    errorText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      color: colors.danger,
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,
    },
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: radii.pill,
      backgroundColor: colors.accentCyan,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    buttonDisabled: {
      opacity: 0.55,
    },
    primaryButtonText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.onAccentCyan,
    },
    secondaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceSecondary,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    secondaryButtonText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.textPrimary,
    },
    dismissButton: {
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    dismissButtonText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.textMuted,
    },
  });
}
