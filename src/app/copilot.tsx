import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Redirect } from 'expo-router';
import { AlertCircle, Clock, Shield, Sprout, X } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../constants/theme';
import { useLifeOS } from '../context/LifeOSContext';
import {
  deriveCopilotActivity,
  selectRelevantPendingAction,
} from '../utils/chatStreaming';
import { CopilotTopBar } from '../components/copilot/CopilotTopBar';
import { CopilotHeroSection } from '../components/copilot/CopilotHeroSection';
import { CopilotMessageItem } from '../components/copilot/CopilotMessageItem';
import { CopilotActivityIndicator } from '../components/copilot/CopilotActivityIndicator';
import { AIThinkingTrace } from '../components/copilot/AIThinkingTrace';
import { ProactiveInsightBanner } from '../components/copilot/ProactiveInsightBanner';
import { CopilotInputDock } from '../components/copilot/CopilotInputDock';
import { AIOperationTrace } from '../utils/aiActivityTrace';

export const NEAR_BOTTOM_THRESHOLD_PX = 80;

export default function CopilotModal() {
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);

  const {
    user,
    currentUser,
    aiPreferences,
    bills,
    chatMessages,
    chatOperationTraces,
    isAssistantThinking,
    assistantError,
    assistantErrorDetail,
    copilotSyncFeedback,
    sendChatMessage,
    clearAssistantError,
    requestOpenProfileModal,
    applyBentoAction,
    cancelBentoAction,
    confirmPendingAction,
    cancelPendingAction,
    acceptRecommendation,
    selectRecommendationAlternative,
    dismissRecommendation,
    submitApprovalAnswers,
    dismissApprovalPrompt,
    updateTaskComposerDraft,
    submitTaskComposerDraft,
    cancelTaskComposerDraft,
    payBill,
    isAuthenticated,
    isLoading,
  } = useLifeOS();

  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const seenMessageIdsRef = useRef<Set<string>>(
    new Set(chatMessages.map((m) => m.id))
  );

  const streamingMessage = useMemo(
    () =>
      streamingMessageId
        ? chatMessages.find((m) => m.id === streamingMessageId) ?? null
        : null,
    [chatMessages, streamingMessageId]
  );

  const relevantPendingAction = useMemo(
    () => selectRelevantPendingAction(chatMessages),
    [chatMessages]
  );

  const activityPresentation = useMemo(
    () =>
      deriveCopilotActivity({
        isThinking: isAssistantThinking,
        streamingMessage,
        latestPendingAction: relevantPendingAction,
      }),
    [isAssistantThinking, streamingMessage, relevantPendingAction]
  );

  const latestUserMessageId = useMemo(() => {
    for (let i = chatMessages.length - 1; i >= 0; i--) {
      if (chatMessages[i]?.sender === 'user') {
        return chatMessages[i].id;
      }
    }
    return null;
  }, [chatMessages]);

  const activityOperationKey = useMemo(() => {
    if (
      relevantPendingAction?.status === 'confirming' ||
      relevantPendingAction?.status === 'cancelling'
    ) {
      return `action:${relevantPendingAction.actionId}:${relevantPendingAction.status}`;
    }
    if (activityPresentation.stage === 'idle') {
      return 'idle';
    }
    return `turn:${latestUserMessageId ?? 'none'}`;
  }, [
    activityPresentation.stage,
    latestUserMessageId,
    relevantPendingAction?.actionId,
    relevantPendingAction?.status,
  ]);

  const {
    traceByMessageId,
    traceByOperationId,
    unattachedTracesByUserMessageId,
    activeOperationTrace,
  } = useMemo(() => {
    const safeTraces = Array.isArray(chatOperationTraces) ? chatOperationTraces : [];
    const byMsg = new Map<string, AIOperationTrace>();
    const byOp = new Map<string, AIOperationTrace>();
    const byAfterUser = new Map<string, AIOperationTrace[]>();
    let latestActive: AIOperationTrace | null = null;

    for (const trace of safeTraces) {
      byOp.set(trace.operationId, trace);
      if (trace.messageId) {
        byMsg.set(trace.messageId, trace);
      } else if (trace.afterUserMessageId) {
        const list = byAfterUser.get(trace.afterUserMessageId) ?? [];
        list.push(trace);
        byAfterUser.set(trace.afterUserMessageId, list);
      }
      if (trace.status === 'active') {
        latestActive = trace;
      }
    }

    return {
      traceByMessageId: byMsg,
      traceByOperationId: byOp,
      unattachedTracesByUserMessageId: byAfterUser,
      activeOperationTrace: latestActive,
    };
  }, [chatOperationTraces]);

  const isNearBottomRef = useRef<boolean>(true);
  const pendingForceScrollRef = useRef<boolean>(false);
  const lastScrollYRef = useRef<number>(0);
  const isUserDraggingRef = useRef<boolean>(false);
  const hasConversationActivityRef = useRef<boolean>(false);
  hasConversationActivityRef.current =
    chatMessages.length > 0 ||
    isAssistantThinking ||
    streamingMessageId !== null ||
    activityPresentation.stage !== 'idle';
  const lastMessageCountRef = useRef<number>(chatMessages.length);
  const lastMessageIdRef = useRef<string | null>(
    chatMessages.length > 0 ? chatMessages[chatMessages.length - 1].id : null
  );
  const lastContentHeightRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelScheduledScroll = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  }, []);

  const scheduleScrollToEnd = useCallback(
    (options?: { animated?: boolean; force?: boolean }) => {
      const force = Boolean(options?.force);
      if (force) {
        isUserDraggingRef.current = false;
        isNearBottomRef.current = true;
        pendingForceScrollRef.current = true;
      }

      if (!isNearBottomRef.current && !pendingForceScrollRef.current) {
        return;
      }

      cancelScheduledScroll();

      const animated = options?.animated ?? true;
      const runScroll = () => {
        rafIdRef.current = null;
        scrollTimerRef.current = null;
        if (!isNearBottomRef.current && !pendingForceScrollRef.current) {
          return;
        }
        pendingForceScrollRef.current = false;
        scrollRef.current?.scrollToEnd({ animated });
      };

      if (typeof requestAnimationFrame === 'function') {
        rafIdRef.current = requestAnimationFrame(runScroll);
      } else {
        scrollTimerRef.current = setTimeout(runScroll, 16);
      }
    },
    [cancelScheduledScroll]
  );

  const handleScrollBeginDrag = useCallback(() => {
    isUserDraggingRef.current = true;
    pendingForceScrollRef.current = false;
    cancelScheduledScroll();
  }, [cancelScheduledScroll]);

  const handleScrollEndDrag = useCallback(() => {
    isUserDraggingRef.current = false;
  }, []);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event?.nativeEvent?.contentOffset?.y ?? 0;
      const layoutHeight = event?.nativeEvent?.layoutMeasurement?.height ?? 0;
      const contentHeight = event?.nativeEvent?.contentSize?.height ?? 0;
      if (layoutHeight <= 0 || contentHeight <= 0) {
        return;
      }
      const scrolledUpward = offsetY < lastScrollYRef.current - 2;
      lastScrollYRef.current = offsetY;

      if (isUserDraggingRef.current && scrolledUpward) {
        isNearBottomRef.current = false;
        pendingForceScrollRef.current = false;
        cancelScheduledScroll();
        return;
      }

      const distanceFromBottom = contentHeight - (offsetY + layoutHeight);
      const nearBottom = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
      isNearBottomRef.current = nearBottom;
      if (!nearBottom) {
        pendingForceScrollRef.current = false;
        cancelScheduledScroll();
      }
    },
    [cancelScheduledScroll]
  );

  const handleContentSizeChange = useCallback(
    (_width: number, height: number) => {
      const prevHeight = lastContentHeightRef.current;
      lastContentHeightRef.current = height;
      const canFollow = isNearBottomRef.current || pendingForceScrollRef.current;
      const hasContentToFollow =
        hasConversationActivityRef.current || pendingForceScrollRef.current;
      if (
        canFollow &&
        hasContentToFollow &&
        (height > prevHeight || pendingForceScrollRef.current)
      ) {
        scheduleScrollToEnd({ animated: true });
      }
    },
    [scheduleScrollToEnd]
  );

  const handleStreamComplete = useCallback((completedId: string) => {
    setStreamingMessageId((current) => (current === completedId ? null : current));
  }, []);

  useEffect(() => {
    if (!isAuthenticated || chatMessages.length === 0) {
      seenMessageIdsRef.current.clear();
      setStreamingMessageId(null);
      return;
    }

    const latest = chatMessages[chatMessages.length - 1];
    for (let i = 0; i < chatMessages.length - 1; i++) {
      seenMessageIdsRef.current.add(chatMessages[i].id);
    }

    if (!seenMessageIdsRef.current.has(latest.id)) {
      seenMessageIdsRef.current.add(latest.id);
      if (
        latest.sender === 'assistant' &&
        latest.isEphemeral === true &&
        latest.text.trim().length > 0 &&
        !latest.highlightedSpan &&
        !latest.trailingText
      ) {
        setStreamingMessageId(latest.id);
      } else {
        setStreamingMessageId(null);
      }
    }
  }, [chatMessages, isAuthenticated]);

  useEffect(() => {
    if (
      isAssistantThinking ||
      relevantPendingAction?.status === 'confirming' ||
      relevantPendingAction?.status === 'cancelling'
    ) {
      setStreamingMessageId(null);
    }
  }, [isAssistantThinking, relevantPendingAction?.status]);

  useEffect(() => {
    const subscription =
      typeof AppState?.addEventListener === 'function'
        ? AppState.addEventListener('change', (nextState) => {
            if (nextState !== 'active') {
              setStreamingMessageId(null);
            }
          })
        : null;
    return () => {
      subscription?.remove?.();
    };
  }, []);

  useEffect(() => {
    const prevCount = lastMessageCountRef.current;
    const prevLastId = lastMessageIdRef.current;
    const latestMessage =
      chatMessages.length > 0 ? chatMessages[chatMessages.length - 1] : null;
    const latestId = latestMessage?.id ?? null;

    lastMessageCountRef.current = chatMessages.length;
    lastMessageIdRef.current = latestId;

    const newMessageArrived =
      chatMessages.length > prevCount ||
      (latestId !== null && latestId !== prevLastId);

    if (!newMessageArrived || !latestMessage) {
      return;
    }

    if (latestMessage.sender === 'user') {
      scheduleScrollToEnd({ animated: true, force: true });
      return;
    }

    if (isNearBottomRef.current || pendingForceScrollRef.current) {
      scheduleScrollToEnd({ animated: true });
    }
  }, [chatMessages, scheduleScrollToEnd]);

  useEffect(() => {
    return () => {
      cancelScheduledScroll();
      setStreamingMessageId(null);
    };
  }, [cancelScheduledScroll]);

  if (isLoading) {
    return null;
  }

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/login" />;
  }

  const rawName =
    currentUser?.full_name?.trim() && user.name === 'Alex Mercer'
      ? currentUser.full_name.trim()
      : user.name.trim();
  const firstName = rawName.split(/\s+/)[0] || 'Alex';
  const unpaidBills = bills.filter((b) => !b.isPaid);
  const primaryUtilityBill =
    unpaidBills.find((b) => b.isDueTomorrow) ||
    unpaidBills[0] ||
    bills[0];

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)' as any);
    }
  };

  const handleSendMessage = (queryText: string) => {
    if (isAssistantThinking || !queryText.trim()) return;
    scheduleScrollToEnd({ animated: true, force: true });
    void sendChatMessage(queryText);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* 1. Sticky Top App Bar */}
        <CopilotTopBar
          onBackPress={handleBack}
          onProfilePress={() => router.push('/(tabs)/profile' as any)}
        />

        {/* 2. Scrollable Conversational Stream */}
        <ScrollView
          ref={scrollRef}
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          onScroll={handleScroll}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScrollEndDrag={handleScrollEndDrag}
          onMomentumScrollEnd={handleScrollEndDrag}
          scrollEventThrottle={16}
          onContentSizeChange={handleContentSizeChange}
        >
          {/* Status Context Bar, Warm Greeting Hero Card & Suggested Prompts Carousel */}
          <CopilotHeroSection
            firstName={firstName}
            timezone={aiPreferences.timezone}
            onSelectPrompt={handleSendMessage}
          />

          {/* Chronological Conversation Stream */}
          <View style={styles.streamContainer}>
            {chatMessages.length === 0 && !isAssistantThinking && (
              <View
                style={styles.emptyStateCard}
                accessibilityRole="summary"
                testID="copilot-empty-state"
              >
                <View style={styles.emptyStateIconBadge}>
                  <Sprout size={18} color={Colors.primary} strokeWidth={2.1} />
                </View>
                <View style={styles.emptyStateContent}>
                  <Text style={styles.emptyStateTitle}>
                    Start a new conversation
                  </Text>
                  <Text style={styles.emptyStateDescription}>
                    Ask a question below or pick a prompt above. Conversations stay in your active session and are not saved on this device.
                  </Text>
                </View>
              </View>
            )}

            {chatMessages.map((msg) => {
              const attachedTrace =
                msg.sender === 'assistant'
                  ? traceByMessageId.get(msg.id) ??
                    (msg.operationId ? traceByOperationId.get(msg.operationId) : undefined) ??
                    null
                  : null;
              const unattachedTraces =
                msg.sender === 'user'
                  ? unattachedTracesByUserMessageId.get(msg.id) ?? []
                  : [];

              return (
                <React.Fragment key={msg.id}>
                  <CopilotMessageItem
                    message={msg}
                    activityTrace={attachedTrace}
                    isStreaming={msg.id === streamingMessageId}
                    isAssistantBusy={isAssistantThinking}
                    onStreamComplete={handleStreamComplete}
                    onApplyBentoAction={applyBentoAction}
                    onCancelBentoAction={cancelBentoAction}
                    onConfirmPendingAction={confirmPendingAction}
                    onCancelPendingAction={cancelPendingAction}
                    onAcceptRecommendation={acceptRecommendation}
                    onSelectRecommendationAlternative={selectRecommendationAlternative}
                    onDismissRecommendation={dismissRecommendation}
                    onSubmitApprovalAnswers={submitApprovalAnswers}
                    onDismissApprovalPrompt={dismissApprovalPrompt}
                    onUpdateTaskComposer={updateTaskComposerDraft}
                    onSubmitTaskComposer={submitTaskComposerDraft}
                    onCancelTaskComposer={cancelTaskComposerDraft}
                  />
                  {unattachedTraces.map((trace) => (
                    <AIThinkingTrace
                      key={trace.operationId}
                      trace={trace}
                      testID={`ai-thinking-trace-${trace.operationId}`}
                    />
                  ))}
                </React.Fragment>
              );
            })}

            {/* Animated 3x3 pixel-grid activity indicator (Thinking..., action states, etc.) */}
            {activityPresentation.stage !== 'idle' && (
              <CopilotActivityIndicator
                activity={
                  activityPresentation.label
                    ? activityPresentation
                    : { ...activityPresentation, label: 'Thinking...' }
                }
                operationKey={activityOperationKey}
                startedAtMs={
                  activeOperationTrace?.startedAtMs ??
                  (streamingMessage ? traceByMessageId.get(streamingMessage.id)?.startedAtMs : undefined)
                }
              />
            )}

            {/* Proactive Intelligence Hint Card */}
            {user.smartBillWarnings &&
              user.companionInsightFrequency !== 'Paused' && (
                <ProactiveInsightBanner
                  primaryBill={primaryUtilityBill}
                  onConfirmPreauthorize={payBill}
                />
              )}
          </View>
        </ScrollView>

        {/* Synchronization Status Banner */}
        {copilotSyncFeedback.shouldShowBanner && (
          <View
            testID="copilot-sync-banner"
            style={[
              styles.syncBanner,
              copilotSyncFeedback.bannerTone === 'error'
                ? styles.syncBannerError
                : styles.syncBannerWarning,
            ]}
          >
            <View style={styles.syncBannerHeaderRow}>
              <View style={styles.syncBannerTitleRow}>
                {copilotSyncFeedback.bannerTone === 'error' ? (
                  <AlertCircle size={15} color={Colors.error} strokeWidth={2.2} />
                ) : (
                  <Clock size={15} color={Colors.warning} strokeWidth={2.2} />
                )}
                <Text
                  testID="copilot-sync-banner-title"
                  style={[
                    styles.syncBannerTitle,
                    copilotSyncFeedback.bannerTone === 'error'
                      ? styles.syncBannerTitleError
                      : styles.syncBannerTitleWarning,
                  ]}
                  numberOfLines={1}
                >
                  {copilotSyncFeedback.bannerTitle}
                </Text>
              </View>
              <View style={styles.syncBannerBadgesRow}>
                {copilotSyncFeedback.tasks.status !== 'synced' && (
                  <View
                    testID="copilot-sync-domain-tasks"
                    style={[
                      styles.syncDomainPill,
                      copilotSyncFeedback.tasks.status === 'failed'
                        ? styles.syncDomainPillError
                        : styles.syncDomainPillWarning,
                    ]}
                  >
                    <Text
                      style={[
                        styles.syncDomainPillText,
                        copilotSyncFeedback.tasks.status === 'failed'
                          ? styles.syncDomainPillTextError
                          : styles.syncDomainPillTextWarning,
                      ]}
                    >
                      {`Tasks · ${
                        copilotSyncFeedback.tasks.status === 'failed'
                          ? 'Failed'
                          : copilotSyncFeedback.tasks.status === 'unknown'
                            ? 'Unverified'
                            : 'Pending'
                      }`}
                    </Text>
                  </View>
                )}
                {copilotSyncFeedback.calendar.status !== 'synced' && (
                  <View
                    testID="copilot-sync-domain-calendar"
                    style={[
                      styles.syncDomainPill,
                      copilotSyncFeedback.calendar.status === 'failed'
                        ? styles.syncDomainPillError
                        : styles.syncDomainPillWarning,
                    ]}
                  >
                    <Text
                      style={[
                        styles.syncDomainPillText,
                        copilotSyncFeedback.calendar.status === 'failed'
                          ? styles.syncDomainPillTextError
                          : styles.syncDomainPillTextWarning,
                      ]}
                    >
                      {`Calendar · ${
                        copilotSyncFeedback.calendar.status === 'failed'
                          ? 'Failed'
                          : copilotSyncFeedback.calendar.status === 'unknown'
                            ? 'Unverified'
                            : 'Pending'
                      }`}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            {copilotSyncFeedback.bannerMessage && (
              <Text
                testID="copilot-sync-banner-message"
                style={[
                  styles.syncBannerMessage,
                  copilotSyncFeedback.bannerTone === 'error'
                    ? styles.syncBannerMessageError
                    : styles.syncBannerMessageWarning,
                ]}
              >
                {copilotSyncFeedback.bannerMessage}
              </Text>
            )}
          </View>
        )}

        {/* Dismissible Error Banner */}
        {assistantError && (
          <View
            style={styles.errorBanner}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            testID="copilot-error-banner"
          >
            <View style={styles.errorBannerRow}>
              <AlertCircle size={17} color={Colors.error} strokeWidth={2.1} />
              <Text style={styles.errorBannerText}>{assistantError}</Text>
              <Pressable
                onPress={clearAssistantError}
                style={styles.errorDismissButton}
                accessibilityRole="button"
                accessibilityLabel="Dismiss AI error message"
                testID="copilot-dismiss-error-button"
                hitSlop={8}
              >
                <X size={16} color={Colors.error} strokeWidth={2.2} />
              </Pressable>
            </View>
            {assistantErrorDetail?.category === 'privacy_blocked' &&
              assistantErrorDetail?.canOpenPrivacySettings === true && (
                <Pressable
                  onPress={() => {
                    requestOpenProfileModal('local_ai_privacy');
                    router.push('/(tabs)/profile?openModal=local_ai_privacy' as any);
                  }}
                  style={styles.privacyActionButton}
                  accessibilityRole="button"
                  accessibilityLabel="Review AI privacy settings"
                  testID="copilot-review-privacy-button"
                >
                  <Shield size={13} color={Colors.error} strokeWidth={2.1} />
                  <Text style={styles.privacyActionButtonText}>
                    Review AI privacy settings
                  </Text>
                </Pressable>
              )}
          </View>
        )}

        {/* 3. Fixed Bottom Message Input Dock */}
        <CopilotInputDock
          onSendMessage={handleSendMessage}
          onQuickPlusPress={() =>
            handleSendMessage('Summarize today’s priorities.')
          }
          isThinking={isAssistantThinking}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background, // #F9F9FF
  },
  keyboardContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 28,
  },
  streamContainer: {
    paddingHorizontal: 14,
    gap: 20,
  },
  emptyStateCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: Colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.25)',
  },
  emptyStateIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyStateContent: {
    flex: 1,
    gap: 4,
  },
  emptyStateTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  emptyStateDescription: {
    fontFamily: FontFamily.regular,
    fontSize: 13,
    lineHeight: 19,
    color: Colors.secondary,
  },
  syncBanner: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 5,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  syncBannerWarning: {
    backgroundColor: Colors.warningContainer,
    borderColor: 'rgba(196, 138, 24, 0.28)',
  },
  syncBannerError: {
    backgroundColor: Colors.errorContainer,
    borderColor: 'rgba(186, 26, 26, 0.2)',
  },
  syncBannerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  syncBannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  syncBannerTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
  },
  syncBannerTitleWarning: {
    color: Colors.warning,
  },
  syncBannerTitleError: {
    color: Colors.error,
  },
  syncBannerBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  syncDomainPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  syncDomainPillWarning: {
    backgroundColor: 'rgba(196, 138, 24, 0.12)',
    borderColor: 'rgba(196, 138, 24, 0.28)',
  },
  syncDomainPillError: {
    backgroundColor: 'rgba(186, 26, 26, 0.1)',
    borderColor: 'rgba(186, 26, 26, 0.25)',
  },
  syncDomainPillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 14,
  },
  syncDomainPillTextWarning: {
    color: Colors.warning,
  },
  syncDomainPillTextError: {
    color: Colors.error,
  },
  syncBannerMessage: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  syncBannerMessageWarning: {
    color: Colors.onSurface,
  },
  syncBannerMessageError: {
    color: Colors.error,
  },
  errorBanner: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: Colors.errorContainer,
    borderWidth: 1,
    borderColor: 'rgba(186, 26, 26, 0.2)',
  },
  errorBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.error,
  },
  errorDismissButton: {
    padding: 4,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyActionButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 27,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(186, 26, 26, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(186, 26, 26, 0.25)',
  },
  privacyActionButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.error,
  },
});
