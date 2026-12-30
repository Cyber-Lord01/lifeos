import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckCircle2, Check } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { LiveVoiceOrb } from '../live/LiveVoiceOrb';
import { ChatMessage } from '../../types';
import {
  PROGRESSIVE_REVEAL_INTERVAL_MS,
  computeProgressiveChunkSize,
  findSafeMarkdownRevealIndex,
} from '../../utils/chatStreaming';
import { MarkdownMessageText } from './MarkdownMessageText';
import { PendingTaskActionCard } from './PendingTaskActionCard';
import { AIThinkingTrace } from './AIThinkingTrace';
import { AIRecommendationCard } from './AIRecommendationCard';
import { AIApprovalCard } from './AIApprovalCard';
import { AITaskComposerCard } from './AITaskComposerCard';
import { LiquidGlassCardChip } from './LiquidGlassCardOverlay';
import { CopilotReplyActions } from './CopilotReplyActions';
import { SpringEntrance } from '../ui/MotionPrimitives';
import { AIOperationTrace } from '../../utils/aiActivityTrace';
import { AIApprovalAnswersMap } from '../../utils/aiCards';
import { AITaskComposerEditableFields } from '../../utils/aiTaskComposer';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CopilotMessageItemProps {
  message: ChatMessage;
  activityTrace?: AIOperationTrace | null;
  isStreaming?: boolean;
  isAssistantBusy?: boolean;
  isLatestAssistant?: boolean;
  useLiquidGlassPopup?: boolean;
  hasExtractedPlan?: boolean;
  onOpenCardPopup?: (messageId: string) => void;
  onRegenerate?: () => void;
  onSelectFollowUp?: (prompt: string) => void;
  onAskAgainPendingAction?: () => void;
  onStreamProgress?: (messageId: string, revealedLength: number) => void;
  onStreamComplete?: (messageId: string) => void;
  onApplyBentoAction: (actionId: string) => void;
  onCancelBentoAction: (actionId: string) => void;
  onConfirmPendingAction?: (messageId: string, actionId: string) => void;
  onCancelPendingAction?: (messageId: string, actionId: string) => void;
  onAcceptRecommendation?: (
    messageId: string,
    recommendationId: string,
    alternativeId?: string
  ) => void;
  onSelectRecommendationAlternative?: (
    messageId: string,
    recommendationId: string,
    alternativeId: string
  ) => void;
  onDismissRecommendation?: (messageId: string, recommendationId: string) => void;
  onSubmitApprovalAnswers?: (
    messageId: string,
    approvalId: string,
    answers: AIApprovalAnswersMap
  ) => void;
  onDismissApprovalPrompt?: (messageId: string, approvalId: string) => void;
  onUpdateTaskComposer?: (
    messageId: string,
    draftId: string,
    updates: Partial<AITaskComposerEditableFields>
  ) => void;
  onSubmitTaskComposer?: (messageId: string, draftId: string) => void;
  onCancelTaskComposer?: (messageId: string, draftId: string) => void;
}

const CopilotMessageItemComponent: React.FC<CopilotMessageItemProps> = ({
  message,
  activityTrace = null,
  isStreaming = false,
  isAssistantBusy = false,
  isLatestAssistant = false,
  useLiquidGlassPopup = false,
  hasExtractedPlan = false,
  onOpenCardPopup,
  onRegenerate,
  onSelectFollowUp,
  onAskAgainPendingAction,
  onStreamProgress,
  onStreamComplete,
  onApplyBentoAction,
  onCancelBentoAction,
  onConfirmPendingAction,
  onCancelPendingAction,
  onAcceptRecommendation,
  onSelectRecommendationAlternative,
  onDismissRecommendation,
  onSubmitApprovalAnswers,
  onDismissApprovalPrompt,
  onUpdateTaskComposer,
  onSubmitTaskComposer,
  onCancelTaskComposer,
}) => {
  const { colors, fonts, shadows, isDark, prefersReducedMotion } = useTheme();
  const entranceAnim = useRef(
    HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0) : null
  );

  useEffect(() => {
    if (!HAS_ANIMATED || !entranceAnim.current || prefersReducedMotion) return;
    Animated.spring(entranceAnim.current, {
      toValue: 1,
      stiffness: 260,
      damping: 21,
      mass: 0.85,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [prefersReducedMotion]);

  const canStream =
    Boolean(isStreaming) &&
    message.sender === 'assistant' &&
    !message.highlightedSpan &&
    !message.trailingText &&
    message.text.length > 0;

  const [revealedLength, setRevealedLength] = useState<number>(() =>
    canStream
      ? findSafeMarkdownRevealIndex(
          message.text,
          0,
          computeProgressiveChunkSize(message.text.length)
        )
      : message.text.length
  );

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onProgressRef = useRef(onStreamProgress);
  onProgressRef.current = onStreamProgress;
  const onCompleteRef = useRef(onStreamComplete);
  onCompleteRef.current = onStreamComplete;

  useEffect(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!canStream) {
      setRevealedLength(message.text.length);
      return;
    }

    const totalLength = message.text.length;
    const stepSize = computeProgressiveChunkSize(totalLength);
    let currentOffset = findSafeMarkdownRevealIndex(message.text, 0, stepSize);
    setRevealedLength(currentOffset);

    let cancelled = false;

    const scheduleStep = () => {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (cancelled) return;

        if (currentOffset >= totalLength) {
          onCompleteRef.current?.(message.id);
          return;
        }

        const nextOffset = findSafeMarkdownRevealIndex(
          message.text,
          currentOffset,
          stepSize
        );
        currentOffset = nextOffset;
        setRevealedLength(nextOffset);
        onProgressRef.current?.(message.id, nextOffset);

        if (nextOffset >= totalLength) {
          onCompleteRef.current?.(message.id);
        } else {
          scheduleStep();
        }
      }, PROGRESSIVE_REVEAL_INTERVAL_MS);
    };

    scheduleStep();

    return () => {
      cancelled = true;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [canStream, message.id, message.text]);

  if (message.sender === 'user') {
    const userBubbleNode = (
      <View style={styles.userRowWrap}>
        <View
          style={[
            styles.userBubble,
            {
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              borderWidth: 1,
              borderColor: 'rgba(255, 255, 255, 0.09)',
              borderRadius: 20,
              borderBottomRightRadius: 6,
            },
          ]}
        >
          <Text
            style={[
              styles.userBubbleText,
              { fontFamily: fonts.regular, color: '#F8FAFC' },
            ]}
          >
            {message.text}
          </Text>
        </View>
        <Text
          style={[
            styles.userTimestamp,
            { fontFamily: fonts.regular, color: 'rgba(148, 163, 184, 0.62)' },
          ]}
        >
          {message.timestamp}
        </Text>
      </View>
    );

    if (!HAS_ANIMATED || !entranceAnim.current || prefersReducedMotion) {
      return userBubbleNode;
    }

    return (
      <Animated.View
        style={{
          opacity: entranceAnim.current,
          transform: [
            {
              translateY: entranceAnim.current.interpolate({
                inputRange: [0, 1],
                outputRange: [34, 0],
              }),
            },
            {
              scale: entranceAnim.current.interpolate({
                inputRange: [0, 1],
                outputRange: [0.88, 1],
              }),
            },
          ],
        }}
      >
        {userBubbleNode}
      </Animated.View>
    );
  }

  const bento = message.bentoAction;
  const safeRevealedLength = canStream
    ? Math.max(0, Math.min(message.text.length, revealedLength))
    : message.text.length;
  const isActivelyRevealing = canStream && safeRevealedLength < message.text.length;
  const showInteractiveCards = !isActivelyRevealing;
  const displayedText = isActivelyRevealing
    ? message.text.slice(0, safeRevealedLength)
    : message.text;

  const assistantBubbleNode = (
    <View style={styles.assistantRowWrap}>
      {/* Isoline Deep Obsidian Assistant Column */}
      <View style={styles.assistantCol}>
        <View style={styles.assistantHeaderRow}>
          <LiveVoiceOrb
            size={26}
            state={isActivelyRevealing ? 'speaking' : 'idle'}
            isDark
            compact
            reducedMotion={prefersReducedMotion}
            testID="copilot-message-mini-orb"
          />
          <Text
            style={[
              styles.assistantSenderLabel,
              { fontFamily: fonts.semiBold, color: '#F8FAFC' },
            ]}
          >
            LifeOS
          </Text>
          {isActivelyRevealing ? (
            <View
              style={styles.streamingQuietWrap}
              testID="copilot-streaming-badge"
            >
              <View
                style={[
                  styles.streamingBadgeDot,
                  { backgroundColor: '#818CF8' },
                ]}
              />
              <Text
                style={[
                  styles.streamingBadgeText,
                  { fontFamily: fonts.medium, color: 'rgba(203, 213, 225, 0.7)' },
                ]}
              >
                Responding
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.assistantEditorialBody}>
          {/* Main Body Text (Markdown-rendered directly on obsidian canvas) */}
          {message.highlightedSpan || message.trailingText ? (
            <Text
              style={[
                styles.assistantBodyText,
                { fontFamily: fonts.regular, color: '#F8FAFC' },
              ]}
            >
              {message.text}
              {message.highlightedSpan ? (
                <Text style={[styles.highlightedSpanText, { color: '#A5B4FC' }]}>
                  {message.highlightedSpan}
                </Text>
              ) : null}
              {message.trailingText || ''}
            </Text>
          ) : (
            <MarkdownMessageText text={displayedText} forceDark />
          )}

          {/* Optional Synced Pill Badge (revealed after text finishes streaming) */}
          {showInteractiveCards && message.syncedBadgeText ? (
            <SpringEntrance delayMs={40} offsetY={10}>
              <View style={styles.syncedPill}>
                <CheckCircle2
                  size={15}
                  color={Colors.primary}
                  strokeWidth={2.2}
                />
                <Text style={styles.syncedPillText}>
                  {message.syncedBadgeText}
                </Text>
              </View>
            </SpringEntrance>
          ) : null}

          {/* Liquid Glass Popup Mode: Compact inline Liquid Glass chip to reopen or view status */}
          {showInteractiveCards &&
          useLiquidGlassPopup &&
          onOpenCardPopup &&
          message.pendingAction?.status !== 'executed' &&
          message.pendingAction?.status !== 'cancelled' &&
          (message.pendingAction ||
            message.recommendation ||
            message.approvalPrompt ||
            message.taskComposer ||
            hasExtractedPlan) ? (
            <SpringEntrance delayMs={50} offsetY={12}>
              <LiquidGlassCardChip
                testID={`copilot-glass-chip-${message.id}`}
                label={
                  message.taskComposer
                    ? `Task Draft · ${message.taskComposer.title || 'New Task'}`
                    : message.pendingAction
                      ? message.pendingAction.proposedTask?.title ||
                        message.pendingAction.proposedCalendarEvent?.title ||
                        message.pendingAction.proposedCompletion?.title ||
                        'Action Confirmation'
                      : message.recommendation
                        ? message.recommendation.title || 'Recommendation'
                        : message.approvalPrompt
                          ? message.approvalPrompt.title || 'Quick Questions'
                          : 'Editable Step-by-Step Plan'
                }
                statusText={
                  message.taskComposer
                    ? message.taskComposer.status === 'submitted'
                      ? 'Submitted for confirmation'
                      : message.taskComposer.status === 'cancelled'
                        ? 'Draft cancelled'
                        : 'Tap to edit fields & create'
                    : message.pendingAction
                      ? message.pendingAction.status === 'expired'
                        ? 'Expired · Tap to ask again'
                        : 'Awaiting your confirmation'
                      : message.recommendation
                        ? message.recommendation.status === 'proposed'
                          ? 'Accepted'
                          : message.recommendation.status === 'dismissed'
                            ? 'Dismissed'
                            : 'Tap to review recommendation'
                        : message.approvalPrompt
                          ? message.approvalPrompt.status === 'submitted'
                            ? 'Answers submitted'
                            : 'Tap to answer questions'
                          : 'Tap to edit & run plan'
                }
                isCompleted={
                  message.recommendation?.status === 'proposed' ||
                  message.approvalPrompt?.status === 'submitted' ||
                  message.taskComposer?.status === 'submitted'
                }
                onPress={() => onOpenCardPopup(message.id)}
              />
            </SpringEntrance>
          ) : null}

          {/* Inline Mode OR Completed/Terminal Status Receipt in Chat History */}
          {showInteractiveCards &&
          message.pendingAction &&
          (!useLiquidGlassPopup ||
            message.pendingAction.status === 'executed' ||
            message.pendingAction.status === 'cancelled') ? (
            <SpringEntrance delayMs={60} offsetY={14}>
              <PendingTaskActionCard
                messageId={message.id}
                action={message.pendingAction}
                onConfirm={onConfirmPendingAction}
                onCancel={onCancelPendingAction}
                onAskAgain={onAskAgainPendingAction}
              />
            </SpringEntrance>
          ) : null}

          {showInteractiveCards &&
          message.recommendation &&
          (!useLiquidGlassPopup ||
            message.recommendation.status === 'proposed' ||
            message.recommendation.status === 'dismissed') ? (
            <SpringEntrance delayMs={60} offsetY={14}>
              <AIRecommendationCard
                messageId={message.id}
                recommendation={message.recommendation}
                isBusy={isAssistantBusy}
                onAccept={onAcceptRecommendation}
                onSelectAlternative={onSelectRecommendationAlternative}
                onDismiss={onDismissRecommendation}
              />
            </SpringEntrance>
          ) : null}

          {showInteractiveCards &&
          message.approvalPrompt &&
          (!useLiquidGlassPopup ||
            message.approvalPrompt.status === 'submitted' ||
            message.approvalPrompt.status === 'dismissed') ? (
            <SpringEntrance delayMs={60} offsetY={14}>
              <AIApprovalCard
                messageId={message.id}
                approvalPrompt={message.approvalPrompt}
                isBusy={isAssistantBusy}
                onSubmit={onSubmitApprovalAnswers}
                onDismiss={onDismissApprovalPrompt}
              />
            </SpringEntrance>
          ) : null}

          {showInteractiveCards &&
          message.taskComposer &&
          (!useLiquidGlassPopup ||
            (message.taskComposer.status === 'submitted' && !message.pendingAction) ||
            message.taskComposer.status === 'cancelled') ? (
            <SpringEntrance delayMs={60} offsetY={14}>
              <AITaskComposerCard
                messageId={message.id}
                composer={message.taskComposer}
                isBusy={isAssistantBusy}
                onUpdateDraft={onUpdateTaskComposer}
                onSubmitDraft={onSubmitTaskComposer}
                onCancelDraft={onCancelTaskComposer}
              />
            </SpringEntrance>
          ) : null}

          {/* Quiet Reply Action Bar + Contextual Follow-Up Chips (#03) */}
          {showInteractiveCards && message.text.trim().length > 0 ? (
            <CopilotReplyActions
              messageId={message.id}
              messageText={message.text}
              showFollowUps={
                isLatestAssistant &&
                message.pendingAction?.status !== 'executed' &&
                message.pendingAction?.status !== 'cancelled'
              }
              isBusy={isAssistantBusy}
              onRegenerate={onRegenerate}
              onSelectFollowUp={onSelectFollowUp}
            />
          ) : null}

          {/* Optional Interactive Proposed Adjustment Bento Mini-Card */}
          {showInteractiveCards && bento && !bento.cancelled ? (
            <SpringEntrance delayMs={60} offsetY={14}>
              <View style={styles.bentoCard}>
              {/* Bento Header */}
              <View style={styles.bentoHeaderRow}>
                <Text style={styles.bentoOverline}>
                  {bento.headerOverline || 'SMART ALIGNMENT'}
                </Text>
                <Text style={styles.bentoDateRight}>
                  {bento.headerRightLabel || 'Thu, Oct 26'}
                </Text>
              </View>

              {/* Bento Bullets */}
              {bento.bullets && bento.bullets.length > 0 ? (
                <View style={styles.bulletsStack}>
                  {bento.bullets.map((bullet, idx) => (
                    <View key={`${bento.id}-b-${idx}`} style={styles.bulletRow}>
                      <View
                        style={[
                          styles.bulletDot,
                          bullet.dotTone === 'primary'
                            ? styles.bulletDotPrimary
                            : styles.bulletDotSecondary,
                        ]}
                      />
                      <View style={styles.bulletTextCol}>
                        <Text style={styles.bulletTitle}>{bullet.title}</Text>
                        <Text style={styles.bulletSubtitle}>
                          {bullet.subtitle}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.bulletRow}>
                  <View style={[styles.bulletDot, styles.bulletDotPrimary]} />
                  <View style={styles.bulletTextCol}>
                    <Text style={styles.bulletTitle}>{bento.title}</Text>
                    <Text style={styles.bulletSubtitle}>
                      {bento.description}
                    </Text>
                  </View>
                </View>
              )}

              {/* Action Buttons Row */}
              <View style={styles.bentoActionsRow}>
                <Pressable
                  onPress={() => onApplyBentoAction(bento.id)}
                  disabled={Boolean(bento.applied)}
                  style={({ pressed }) => [
                    styles.bentoPrimaryBtn,
                    bento.applied && styles.bentoPrimaryBtnApplied,
                    pressed && !bento.applied && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    bento.applied
                      ? bento.appliedLabel || 'Applied to Calendar'
                      : bento.primaryActionLabel
                  }
                  hitSlop={8}
                >
                  {bento.applied && (
                    <Check size={14} color="#FFFFFF" strokeWidth={2.4} />
                  )}
                  <Text style={styles.bentoPrimaryBtnText}>
                    {bento.applied
                      ? bento.appliedLabel || 'Applied to Calendar'
                      : bento.primaryActionLabel}
                  </Text>
                </Pressable>

                {!bento.applied && (
                  <Pressable
                    onPress={() => onCancelBentoAction(bento.id)}
                    style={({ pressed }) => [
                      styles.bentoSecondaryBtn,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={bento.secondaryActionLabel}
                    hitSlop={8}
                  >
                    <Text style={styles.bentoSecondaryBtnText}>
                      {bento.secondaryActionLabel}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
            </SpringEntrance>
          ) : null}
        </View>

        <Text
          style={[
            styles.assistantTimestamp,
            { fontFamily: fonts.regular, color: colors.textMuted },
          ]}
        >
          {message.timestamp}
        </Text>
      </View>
    </View>
  );

  if (!HAS_ANIMATED || !entranceAnim.current || prefersReducedMotion) {
    return assistantBubbleNode;
  }

  return (
    <Animated.View
      style={{
        opacity: entranceAnim.current,
        transform: [
          {
            translateY: entranceAnim.current.interpolate({
              inputRange: [0, 1],
              outputRange: [18, 0],
            }),
          },
          {
            translateX: entranceAnim.current.interpolate({
              inputRange: [0, 1],
              outputRange: [-14, 0],
            }),
          },
          {
            scale: entranceAnim.current.interpolate({
              inputRange: [0, 1],
              outputRange: [0.93, 1],
            }),
          },
        ],
      }}
    >
      {assistantBubbleNode}
    </Animated.View>
  );
};

export const CopilotMessageItem = React.memo(
  CopilotMessageItemComponent,
  (prev, next) =>
    prev.message === next.message &&
    prev.activityTrace === next.activityTrace &&
    Boolean(prev.isStreaming) === Boolean(next.isStreaming) &&
    Boolean(prev.isAssistantBusy) === Boolean(next.isAssistantBusy) &&
    prev.onApplyBentoAction === next.onApplyBentoAction &&
    prev.onCancelBentoAction === next.onCancelBentoAction &&
    prev.onConfirmPendingAction === next.onConfirmPendingAction &&
    prev.onCancelPendingAction === next.onCancelPendingAction &&
    prev.onAcceptRecommendation === next.onAcceptRecommendation &&
    prev.onSelectRecommendationAlternative === next.onSelectRecommendationAlternative &&
    prev.onDismissRecommendation === next.onDismissRecommendation &&
    prev.onSubmitApprovalAnswers === next.onSubmitApprovalAnswers &&
    prev.onDismissApprovalPrompt === next.onDismissApprovalPrompt &&
    prev.onUpdateTaskComposer === next.onUpdateTaskComposer &&
    prev.onSubmitTaskComposer === next.onSubmitTaskComposer &&
    prev.onCancelTaskComposer === next.onCancelTaskComposer
);

const styles = StyleSheet.create({
  userRowWrap: {
    alignItems: 'flex-end',
    paddingLeft: 40,
    width: '100%',
  },
  userBubble: {
    backgroundColor: '#2C3039', // inverse-surface
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    maxWidth: '86%',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 1,
  },
  userBubbleText: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 24,
    color: '#EEF0FC', // inverse-on-surface
  },
  userTimestamp: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.outline,
    marginTop: 4,
    marginRight: 4,
  },
  assistantRowWrap: {
    width: '100%',
  },
  assistantHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
    paddingLeft: 2,
  },
  botAvatarCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Colors.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assistantSenderLabel: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  assistantCol: {
    width: '100%',
    minWidth: 0,
    gap: 8,
  },
  streamingQuietWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginLeft: 4,
  },
  assistantEditorialBody: {
    width: '100%',
    paddingHorizontal: 2,
    paddingVertical: 2,
    gap: 10,
  },
  assistantCard: {
    width: '100%',
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderRadius: 20,
    borderTopLeftRadius: 6,
    paddingHorizontal: 16,
    paddingVertical: 15,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.16)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 20,
    elevation: 2,
  },
  assistantBodyText: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.onSurface,
    textAlign: 'left',
  },
  highlightedSpanText: {
    fontFamily: FontFamily.medium,
    color: Colors.primary,
  },
  syncedPill: {
    marginTop: 10,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(191, 219, 254, 0.45)', // ice-blue/45
  },
  syncedPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSecondaryContainer,
  },
  bentoCard: {
    marginTop: 14,
    backgroundColor: Colors.surfaceContainerLow, // #F1F3FE
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  bentoHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(223, 226, 237, 0.7)',
  },
  bentoOverline: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.8,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  bentoDateRight: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
  },
  bulletsStack: {
    gap: 10,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bulletDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 5,
  },
  bulletDotPrimary: {
    backgroundColor: Colors.primary,
  },
  bulletDotSecondary: {
    backgroundColor: Colors.secondaryContainer,
  },
  bulletTextCol: {
    flex: 1,
  },
  bulletTitle: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  bulletSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
    marginTop: 1,
  },
  bentoActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
  },
  bentoPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: Colors.primary,
  },
  bentoPrimaryBtnApplied: {
    backgroundColor: Colors.secondary,
  },
  bentoPrimaryBtnText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  bentoSecondaryBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerHighest, // #DFE2ED
    alignItems: 'center',
    justifyContent: 'center',
  },
  bentoSecondaryBtnText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  assistantTimestamp: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.outline,
    marginLeft: 4,
  },
  streamingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginLeft: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(11, 18, 32, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(34, 211, 238, 0.35)',
  },
  streamingBadgeDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#22D3EE',
  },
  streamingBadgeText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 13,
    color: '#ECFEFF',
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
