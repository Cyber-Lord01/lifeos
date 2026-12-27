import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  Search,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react-native';
import { BorderRadius, Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeColors } from '../../constants/designTokens';
import {
  AIActivityItem,
  AIActivityStatus,
  AIOperationLifecycleStatus,
  AIOperationTrace,
  isSafeHttpUrl,
} from '../../utils/aiActivityTrace';

export interface AIThinkingTraceProps {
  trace: AIOperationTrace;
  defaultExpanded?: boolean;
  statusOnly?: boolean;
  testID?: string;
}

type ManualExpandMode = 'none' | 'expanded' | 'collapsed';

function isSettledAutoCollapseStatus(status: AIOperationLifecycleStatus): boolean {
  return status === 'completed' || status === 'awaiting_confirmation';
}

function getHeaderAccentPalette(
  status: AIOperationLifecycleStatus,
  colors: ThemeColors
): {
  accent: string;
  borderColor: string;
  chipBg: string;
  textColor: string;
} {
  switch (status) {
    case 'awaiting_confirmation':
      return {
        accent: colors.warning,
        borderColor: colors.borderSubtle,
        chipBg: colors.warningTint,
        textColor: colors.textSecondary,
      };
    case 'failed':
      return {
        accent: colors.danger,
        borderColor: colors.danger,
        chipBg: colors.dangerTint,
        textColor: colors.danger,
      };
    case 'cancelled':
      return {
        accent: colors.textMuted,
        borderColor: colors.borderSubtle,
        chipBg: colors.surfaceSecondary,
        textColor: colors.textMuted,
      };
    case 'completed':
      return {
        accent: colors.success,
        borderColor: colors.borderSubtle,
        chipBg: colors.successTint,
        textColor: colors.textSecondary,
      };
    case 'active':
    default:
      return {
        accent: colors.accentBlue,
        borderColor: colors.borderSubtle,
        chipBg: colors.blueTint,
        textColor: colors.textSecondary,
      };
  }
}

function getStatusBadgeLabel(status: AIActivityStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
    case 'pending':
    default:
      return 'Pending';
  }
}

function renderStatusMarker(
  status: AIActivityStatus,
  styles: ReturnType<typeof createStyles>,
  colors: ThemeColors
): React.ReactNode {
  switch (status) {
    case 'active':
      return (
        <View style={[styles.stepDotWrap, styles.stepDotActive]} testID="ai-step-status-active">
          <View style={styles.stepDotInnerActive} />
        </View>
      );
    case 'completed':
      return (
        <View style={[styles.stepDotWrap, styles.stepDotCompleted]} testID="ai-step-status-completed">
          <Check size={10} color={colors.success} strokeWidth={2.6} />
        </View>
      );
    case 'failed':
      return (
        <View style={[styles.stepDotWrap, styles.stepDotFailed]} testID="ai-step-status-failed">
          <AlertCircle size={11} color={colors.danger} strokeWidth={2.4} />
        </View>
      );
    case 'cancelled':
      return (
        <View style={[styles.stepDotWrap, styles.stepDotCancelled]} testID="ai-step-status-cancelled">
          <X size={10} color={colors.textMuted} strokeWidth={2.4} />
        </View>
      );
    case 'pending':
    default:
      return (
        <View style={[styles.stepDotWrap, styles.stepDotPending]} testID="ai-step-status-pending">
          <View style={styles.stepDotInnerPending} />
        </View>
      );
  }
}

function renderHeaderIcon(status: AIOperationLifecycleStatus, accent: string): React.ReactNode {
  switch (status) {
    case 'awaiting_confirmation':
      return <Clock size={13} color={accent} strokeWidth={2.2} />;
    case 'failed':
      return <AlertCircle size={13} color={accent} strokeWidth={2.2} />;
    case 'cancelled':
      return <X size={13} color={accent} strokeWidth={2.2} />;
    case 'completed':
      return <CheckCircle2 size={13} color={accent} strokeWidth={2.2} />;
    case 'active':
    default:
      return <Sparkles size={13} color={accent} strokeWidth={2.2} />;
  }
}

/**
 * Reusable expandable AI thinking & activity trace supporting Steps, Reasoning summaries,
 * Search sources, and Tool/Action execution presentations using LifeOS dark cyber/glass tokens.
 */
const AIThinkingTraceComponent: React.FC<AIThinkingTraceProps> = ({
  trace,
  defaultExpanded,
  statusOnly = false,
  testID = 'ai-thinking-trace',
}) => {
  const { colors, fonts, isDark } = useTheme();
  const styles = useMemo(
    () => createStyles(colors, fonts, isDark),
    [colors, fonts, isDark]
  );

  const initialExpanded =
    typeof defaultExpanded === 'boolean'
      ? defaultExpanded
      : trace.status === 'active' ||
        trace.status === 'failed' ||
        trace.status === 'cancelled';

  const [expanded, setExpanded] = useState<boolean>(initialExpanded);
  const manualModeRef = useRef<ManualExpandMode>(
    typeof defaultExpanded === 'boolean'
      ? defaultExpanded
        ? 'expanded'
        : 'collapsed'
      : 'none'
  );
  const lastOpIdRef = useRef<string>(trace.operationId);
  const prevStatusRef = useRef<AIOperationLifecycleStatus>(trace.status);

  useEffect(() => {
    const opChanged = lastOpIdRef.current !== trace.operationId;
    const prevStatus = prevStatusRef.current;

    if (opChanged) {
      lastOpIdRef.current = trace.operationId;
      prevStatusRef.current = trace.status;
      manualModeRef.current =
        typeof defaultExpanded === 'boolean'
          ? defaultExpanded
            ? 'expanded'
            : 'collapsed'
          : 'none';
      setExpanded(
        typeof defaultExpanded === 'boolean'
          ? defaultExpanded
          : trace.status === 'active' ||
              trace.status === 'failed' ||
              trace.status === 'cancelled'
      );
      return;
    }

    prevStatusRef.current = trace.status;

    if (manualModeRef.current !== 'none') {
      return;
    }

    if (trace.status === 'active' && prevStatus !== 'active') {
      setExpanded(true);
    } else if (
      prevStatus === 'active' &&
      isSettledAutoCollapseStatus(trace.status)
    ) {
      setExpanded(false);
    }
  }, [trace.operationId, trace.status, trace.items.length, defaultExpanded]);

  const handleToggle = () => {
    setExpanded((prev) => {
      const next = !prev;
      manualModeRef.current = next ? 'expanded' : 'collapsed';
      return next;
    });
  };

  const palette = getHeaderAccentPalette(trace.status, colors);

  const headerTitle =
    trace.status === 'awaiting_confirmation'
      ? 'Waiting for your confirmation'
      : trace.status === 'completed'
        ? trace.summaryText || trace.statusLabel
        : trace.statusLabel;

  if (statusOnly) {
    return (
      <View testID={testID} style={styles.statusOnlyRow}>
        {renderHeaderIcon(trace.status, palette.accent)}
        <Text
          testID="ai-trace-header-label"
          style={[styles.statusOnlyText, { color: colors.textMuted }]}
          numberOfLines={1}
        >
          {headerTitle}
        </Text>
      </View>
    );
  }

  const stepItems = trace.items.filter((item) => item.type === 'step');
  const reasoningItems = trace.items.filter((item) => item.type === 'reasoning');
  const searchItems = trace.items.filter((item) => item.type === 'search');
  const toolItems = trace.items.filter((item) => item.type === 'tool');

  const handleOpenSource = (url: string) => {
    if (!isSafeHttpUrl(url)) return;
    if (typeof Linking?.openURL === 'function') {
      void Linking.openURL(url).catch(() => {
        // Ignore link-open failures cleanly
      });
    }
  };

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          borderColor: palette.borderColor,
        },
      ]}
    >
      <Pressable
        onPress={handleToggle}
        testID="ai-trace-toggle"
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${headerTitle}. ${
          expanded ? 'Collapse activity details' : 'Expand activity details'
        }`}
        style={({ pressed }) => [
          styles.headerRow,
          pressed && styles.headerPressed,
        ]}
        hitSlop={6}
      >
        <View style={styles.headerLeft}>
          <View
            style={[
              styles.headerIconBadge,
              {
                backgroundColor: palette.chipBg,
                borderColor: palette.borderColor,
              },
            ]}
          >
            {renderHeaderIcon(trace.status, palette.accent)}
          </View>
          <Text
            testID="ai-trace-header-label"
            style={[styles.headerText, { color: palette.textColor }]}
            numberOfLines={1}
          >
            {headerTitle}
          </Text>
        </View>

        <View style={styles.headerRight}>
          {trace.items.length > 0 ? (
            <View style={[styles.countChip, { backgroundColor: palette.chipBg }]}>
              <Text style={[styles.countChipText, { color: palette.textColor }]}>
                {trace.items.length}
              </Text>
            </View>
          ) : null}
          {expanded ? (
            <ChevronUp size={15} color={palette.textColor} strokeWidth={2} />
          ) : (
            <ChevronDown size={15} color={palette.textColor} strokeWidth={2} />
          )}
        </View>
      </Pressable>

      {expanded ? (
        <View testID="ai-trace-body" style={styles.body}>
          {trace.items.length === 0 ? (
            <Text testID="ai-trace-empty" style={styles.emptyText}>
              No detailed activity recorded for this request.
            </Text>
          ) : (
            <>
              {/* A. Steps vertical timeline */}
              {stepItems.length > 0 ? (
                <View testID="ai-trace-steps" style={styles.sectionBlock}>
                  <Text style={styles.sectionTitle}>ACTIVITY STEPS</Text>
                  <View style={styles.timelineList}>
                    {stepItems.map((item, idx) => {
                      const isLast = idx === stepItems.length - 1;
                      return (
                        <View
                          key={item.id}
                          testID={`ai-trace-item-${item.id}`}
                          style={styles.timelineRow}
                        >
                          <View style={styles.timelineRailCol}>
                            {renderStatusMarker(item.status, styles, colors)}
                            {!isLast ? <View style={styles.timelineConnector} /> : null}
                          </View>
                          <View style={styles.timelineContent}>
                            <View style={styles.itemTitleRow}>
                              <Text style={styles.itemTitle}>{item.title}</Text>
                              <Text style={styles.itemStatusMeta}>
                                {getStatusBadgeLabel(item.status)}
                              </Text>
                            </View>
                            {item.description ? (
                              <Text style={styles.itemDescription}>
                                {item.description}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* B. User-facing Reasoning / Summary */}
              {reasoningItems.length > 0 ? (
                <View testID="ai-trace-reasoning" style={styles.sectionBlock}>
                  <Text style={styles.sectionTitle}>SUMMARY</Text>
                  {reasoningItems.map((item) => (
                    <View
                      key={item.id}
                      testID={`ai-trace-item-${item.id}`}
                      style={styles.summaryCard}
                    >
                      <Text style={styles.itemTitle}>{item.title}</Text>
                      {item.description ? (
                        <Text style={styles.itemDescription}>
                          {item.description}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}

              {/* C. Search activity (rendered only when real search items exist) */}
              {searchItems.length > 0 ? (
                <View testID="ai-trace-search" style={styles.sectionBlock}>
                  <Text style={styles.sectionTitle}>SEARCH</Text>
                  {searchItems.map((item) => (
                    <View
                      key={item.id}
                      testID={`ai-trace-item-${item.id}`}
                      style={styles.detailCard}
                    >
                      <View style={styles.detailHeaderRow}>
                        <Search size={13} color={colors.accentBlue} strokeWidth={2.1} />
                        <Text style={styles.itemTitle}>
                          {item.metadata?.searchQuery
                            ? `Query: "${item.metadata.searchQuery}"`
                            : item.title}
                        </Text>
                        <Text style={styles.itemStatusMeta}>
                          {getStatusBadgeLabel(item.status)}
                        </Text>
                      </View>
                      {item.description ? (
                        <Text style={styles.itemDescription}>{item.description}</Text>
                      ) : null}
                      {item.sources && item.sources.length > 0 ? (
                        <View style={styles.sourcesList}>
                          {item.sources.map((src) => {
                            const clickable = isSafeHttpUrl(src.url);
                            if (clickable && src.url) {
                              return (
                                <Pressable
                                  key={src.id}
                                  testID={`ai-trace-source-link-${src.id}`}
                                  onPress={() => handleOpenSource(src.url!)}
                                  accessibilityRole="link"
                                  accessibilityLabel={`Open source ${src.title}`}
                                  style={styles.sourceRowPressable}
                                >
                                  <View style={styles.sourceTextWrap}>
                                    <Text style={styles.sourceTitle} numberOfLines={1}>
                                      {src.title}
                                    </Text>
                                    {src.domain ? (
                                      <Text style={styles.sourceDomain} numberOfLines={1}>
                                        {src.domain}
                                      </Text>
                                    ) : null}
                                  </View>
                                  <ExternalLink size={12} color={colors.accentBlue} strokeWidth={2} />
                                </Pressable>
                              );
                            }
                            return (
                              <View
                                key={src.id}
                                testID={`ai-trace-source-${src.id}`}
                                style={styles.sourceRowStatic}
                              >
                                <Text style={styles.sourceTitle} numberOfLines={1}>
                                  {src.title}
                                </Text>
                                {src.domain ? (
                                  <Text style={styles.sourceDomain} numberOfLines={1}>
                                    {src.domain}
                                  </Text>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}

              {/* D. Tool / Action execution (rendered only when actual tool/action items exist) */}
              {toolItems.length > 0 ? (
                <View testID="ai-trace-tools" style={styles.sectionBlock}>
                  <Text style={styles.sectionTitle}>TOOLS & ACTIONS</Text>
                  {toolItems.map((item) => {
                    const outcomeText =
                      item.metadata?.outcomeLabel || getStatusBadgeLabel(item.status);
                    return (
                      <View
                        key={item.id}
                        testID={`ai-trace-item-${item.id}`}
                        style={styles.detailCard}
                      >
                        <View style={styles.detailHeaderRow}>
                          {renderStatusMarker(item.status, styles, colors)}
                          <Text style={styles.itemTitle}>
                            {item.metadata?.toolName
                              ? `${item.title} (${item.metadata.toolName})`
                              : item.title}
                          </Text>
                          <View
                            testID={`ai-trace-outcome-${item.id}`}
                            style={[
                              styles.outcomePill,
                              item.status === 'completed'
                                ? styles.outcomeCompleted
                                : item.status === 'failed'
                                  ? styles.outcomeFailed
                                  : item.status === 'cancelled'
                                    ? styles.outcomeCancelled
                                    : styles.outcomePending,
                            ]}
                          >
                            <Text style={styles.outcomePillText}>{outcomeText}</Text>
                          </View>
                        </View>
                        {item.description ? (
                          <Text style={styles.itemDescription}>
                            {item.description}
                          </Text>
                        ) : null}
                        {item.metadata?.filesAccessed &&
                        item.metadata.filesAccessed.length > 0 ? (
                          <View style={styles.metaChipsRow}>
                            {item.metadata.filesAccessed.map((filePath) => (
                              <View key={filePath} style={styles.metaFileChip}>
                                <FileText size={11} color="#94A3B8" strokeWidth={2} />
                                <Text style={styles.metaFileText}>{filePath}</Text>
                              </View>
                            ))}
                          </View>
                        ) : null}
                        {item.metadata?.commandsExecuted &&
                        item.metadata.commandsExecuted.length > 0 ? (
                          <View style={styles.commandList}>
                            {item.metadata.commandsExecuted.map((cmd) => (
                              <View key={cmd} style={styles.commandRow}>
                                <Terminal size={11} color="#38BDF8" strokeWidth={2} />
                                <Text style={styles.commandText}>{cmd}</Text>
                              </View>
                            ))}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </>
          )}
        </View>
      ) : null}
    </View>
  );
};

export const AIThinkingTrace = React.memo(AIThinkingTraceComponent);

function createStyles(
  colors: ThemeColors,
  fonts: { regular: string; medium: string; semiBold: string; bold: string },
  isDark: boolean
) {
  return StyleSheet.create({
    statusOnlyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 2,
      paddingHorizontal: 2,
    },
    statusOnlyText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 17,
      letterSpacing: -0.1,
      flexShrink: 1,
    },
    container: {
      width: '100%',
      borderRadius: 16,
      backgroundColor: isDark
        ? 'rgba(255, 255, 255, 0.04)'
        : 'rgba(255, 255, 255, 0.62)',
      borderWidth: 1,
      overflow: 'hidden',
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    headerPressed: {
      opacity: 0.72,
    },
    headerLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minWidth: 0,
    },
    headerIconBadge: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 0,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    headerText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 17,
      flexShrink: 1,
    },
    headerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
    },
    countChip: {
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: 999,
    },
    countChipText: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      lineHeight: 14,
    },
    body: {
      paddingHorizontal: 12,
      paddingBottom: 12,
      paddingTop: 8,
      gap: 10,
      borderTopWidth: 1,
      borderTopColor: colors.borderSubtle,
    },
    emptyText: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
      paddingVertical: 4,
    },
    sectionBlock: {
      gap: 6,
    },
    sectionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      lineHeight: 14,
      letterSpacing: 0.7,
      color: colors.textMuted,
      marginTop: 2,
    },
    timelineList: {
      gap: 2,
    },
    timelineRow: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 9,
    },
    timelineRailCol: {
      width: 18,
      alignItems: 'center',
    },
    timelineConnector: {
      width: 1,
      flex: 1,
      minHeight: 10,
      backgroundColor: colors.borderActive,
      marginVertical: 2,
    },
    timelineContent: {
      flex: 1,
      paddingBottom: 6,
      gap: 2,
    },
    stepDotWrap: {
      width: 16,
      height: 16,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
    },
    stepDotActive: {
      borderColor: colors.accentBlue,
      backgroundColor: colors.blueTint,
    },
    stepDotInnerActive: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.accentBlue,
    },
    stepDotCompleted: {
      borderColor: colors.success,
      backgroundColor: colors.successTint,
    },
    stepDotFailed: {
      borderColor: colors.danger,
      backgroundColor: colors.dangerTint,
    },
    stepDotCancelled: {
      borderColor: colors.borderActive,
      backgroundColor: colors.surfaceSecondary,
    },
    stepDotPending: {
      borderColor: colors.borderActive,
      backgroundColor: colors.surfaceSecondary,
    },
    stepDotInnerPending: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: colors.textMuted,
    },
    itemTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    itemTitle: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.textPrimary,
      flexShrink: 1,
    },
    itemStatusMeta: {
      fontFamily: fonts.medium,
      fontSize: 10.5,
      lineHeight: 14,
      color: colors.textMuted,
      flexShrink: 0,
    },
    itemDescription: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: colors.textSecondary,
    },
    summaryCard: {
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: BorderRadius.md,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      gap: 3,
    },
    detailCard: {
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: BorderRadius.md,
      backgroundColor: colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      gap: 6,
    },
    detailHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      flexWrap: 'wrap',
    },
    sourcesList: {
      gap: 5,
      marginTop: 2,
    },
    sourceRowPressable: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingHorizontal: 9,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: colors.surfacePrimary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    sourceRowStatic: {
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 10,
      backgroundColor: colors.surfacePrimary,
    },
    sourceTextWrap: {
      flex: 1,
      minWidth: 0,
    },
    sourceTitle: {
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 15,
      color: colors.textPrimary,
    },
    sourceDomain: {
      fontFamily: fonts.regular,
      fontSize: 10.5,
      lineHeight: 13,
      color: colors.textMuted,
    },
    outcomePill: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 999,
      borderWidth: 1,
    },
    outcomeCompleted: {
      backgroundColor: colors.successTint,
      borderColor: colors.success,
    },
    outcomePending: {
      backgroundColor: colors.warningTint,
      borderColor: colors.warning,
    },
    outcomeFailed: {
      backgroundColor: colors.dangerTint,
      borderColor: colors.danger,
    },
    outcomeCancelled: {
      backgroundColor: colors.surfacePrimary,
      borderColor: colors.borderActive,
    },
    outcomePillText: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      lineHeight: 13,
      color: colors.textPrimary,
    },
    metaChipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 5,
    },
    metaFileChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 6,
      backgroundColor: colors.surfacePrimary,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    metaFileText: {
      fontFamily: fonts.regular,
      fontSize: 11,
      lineHeight: 14,
      color: colors.textSecondary,
    },
    commandList: {
      gap: 4,
    },
    commandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: 8,
      backgroundColor: isDark ? '#0E0F12' : '#15171B',
    },
    commandText: {
      fontFamily: fonts.regular,
      fontSize: 11,
      lineHeight: 15,
      color: '#E5E7EB',
      flexShrink: 1,
    },
  });
}
