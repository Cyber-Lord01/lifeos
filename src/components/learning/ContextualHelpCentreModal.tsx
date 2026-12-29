import React, { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import * as SafeAreaContext from 'react-native-safe-area-context';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Home,
  Play,
  RotateCcw,
  Sparkles,
  User,
  Wallet,
  X,
  Zap,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { HelpCentreTab, useLearning } from '../../context/LearningContext';
import {
  APP_OVERVIEW_ITEMS,
  CONTEXTUAL_COPILOT_QUESTIONS,
  LEARNING_FAQS,
  TUTORIAL_MODULES,
  TutorialModuleDefinition,
  getTutorialModuleById,
} from '../../data/learningContent';

function renderModuleIcon(icon: TutorialModuleDefinition['icon'], color: string) {
  switch (icon) {
    case 'home':
      return <Home size={16} color={color} strokeWidth={2.1} />;
    case 'zap':
      return <Zap size={16} color={color} strokeWidth={2.1} />;
    case 'tasks':
      return <CheckCircle2 size={16} color={color} strokeWidth={2.1} />;
    case 'calendar':
      return <Calendar size={16} color={color} strokeWidth={2.1} />;
    case 'finance':
      return <Wallet size={16} color={color} strokeWidth={2.1} />;
    case 'copilot':
      return <Sparkles size={16} color={color} strokeWidth={2.1} />;
    case 'profile':
      return <User size={16} color={color} strokeWidth={2.1} />;
  }
}

export const ContextualHelpCentreModal: React.FC = () => {
  const { colors, fonts, isDark } = useTheme();
  const {
    progress,
    currentModule,
    helpCentreVisible,
    helpCentreInitialTab,
    completedCount,
    totalCount,
    completionPercentage,
    closeHelpCentre,
    startTutorial,
    replayTutorial,
    openWelcome,
    askCopilotQuestion,
  } = useLearning();

  const insets =
    typeof SafeAreaContext.useSafeAreaInsets === 'function'
      ? SafeAreaContext.useSafeAreaInsets()
      : { top: 0, bottom: 0, left: 0, right: 0 };

  const [activeTab, setActiveTab] = useState<HelpCentreTab>(helpCentreInitialTab);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(LEARNING_FAQS[0]?.id ?? null);

  useEffect(() => {
    if (helpCentreVisible) {
      setActiveTab(helpCentreInitialTab);
    }
  }, [helpCentreVisible, helpCentreInitialTab]);

  if (!helpCentreVisible) return null;

  const currentModDef = getTutorialModuleById(currentModule);
  const currentModProgress = progress.modules[currentModule];
  const currentModActionLabel =
    currentModProgress?.status === 'completed'
      ? 'Replay'
      : currentModProgress?.currentStepIndex > 0
        ? `Resume (Step ${currentModProgress.currentStepIndex + 1})`
        : 'Start Guide';

  const contextualQuestions = CONTEXTUAL_COPILOT_QUESTIONS[currentModule] ?? [];
  const universalQuestions = [
    { id: 'u-1', label: 'How do I create a task?', prompt: 'How do I create a task?' },
    { id: 'u-2', label: 'How do I schedule an event?', prompt: 'How do I schedule an event?' },
    { id: 'u-3', label: 'How do I track expenses?', prompt: 'How do I track expenses?' },
    { id: 'u-4', label: 'How do I organise my day?', prompt: 'How do I organise my day?' },
    {
      id: 'u-5',
      label: 'What does this dashboard information mean?',
      prompt: 'What does this dashboard information mean?',
    },
  ];
  const mergedQuestions = [
    ...contextualQuestions,
    ...universalQuestions.filter((u) => !contextualQuestions.some((c) => c.prompt === u.prompt)),
  ];

  const glassFill = isDark ? 'rgba(21, 23, 27, 0.94)' : 'rgba(251, 251, 253, 0.95)';
  const glassBorder = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.08)';
  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(28px) saturate(190%)',
          WebkitBackdropFilter: 'blur(28px) saturate(190%)',
          boxShadow: isDark
            ? '0 24px 64px rgba(0, 0, 0, 0.56), inset 0 1px 0 rgba(255,255,255,0.16)'
            : '0 24px 64px rgba(15, 23, 42, 0.22), inset 0 1px 0 rgba(255,255,255,0.98)',
        } as unknown as ViewStyle)
      : undefined;
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="contextual-help-centre-modal"
      style={[
        styles.overlayRoot,
        {
          paddingTop: Math.max(insets.top, 20),
          paddingBottom: Math.max(insets.bottom, 16),
          paddingHorizontal: 14,
        },
      ]}
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlayBackdrop }]}
        onPress={closeHelpCentre}
        accessibilityLabel="Close Help Centre"
      />

      <View
        style={[
          styles.sheet,
          { backgroundColor: glassFill, borderColor: glassBorder },
          webGlass,
        ]}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={[styles.headerIcon, { backgroundColor: colors.blueTint }]}>
              <HelpCircle size={18} color={colors.accentBlue} strokeWidth={2.2} />
            </View>
            <View>
              <Text style={[styles.title, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
                Learning Centre
              </Text>
              <Text style={[styles.subtitle, { fontFamily: fonts.regular, color: colors.textMuted }]}>
                {completedCount} of {totalCount} guides completed · {completionPercentage}%
              </Text>
            </View>
          </View>
          <Pressable
            testID="help-centre-close-btn"
            onPress={closeHelpCentre}
            accessibilityRole="button"
            accessibilityLabel="Close Learning Centre"
            hitSlop={10}
            style={({ pressed }) => [
              styles.closeBtn,
              { backgroundColor: colors.surfaceSecondary },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <X size={16} color={colors.textSecondary} strokeWidth={2.2} />
          </Pressable>
        </View>

        {/* Contextual Banner matching active screen */}
        <View
          testID="help-centre-contextual-banner"
          style={[
            styles.contextBanner,
            { backgroundColor: colors.blueTint, borderColor: colors.accentBlue },
          ]}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.contextEyebrow, { fontFamily: fonts.semiBold, color: colors.accentBlue }]}>
              Current Screen · {currentModDef.title}
            </Text>
            <Text style={[styles.contextDesc, { fontFamily: fonts.regular, color: colors.textPrimary }]}>
              {currentModDef.summary}
            </Text>
          </View>
          <Pressable
            testID="help-centre-contextual-start-btn"
            onPress={() =>
              currentModProgress?.status === 'completed'
                ? replayTutorial(currentModule)
                : startTutorial(currentModule, { resume: true })
            }
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.contextCta,
              { backgroundColor: colors.accentBlue },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.contextCtaText, { fontFamily: fonts.semiBold }]}>
              {currentModActionLabel}
            </Text>
          </Pressable>
        </View>

        {/* Segmented Tabs */}
        <View style={[styles.tabsRow, { backgroundColor: colors.surfaceSecondary }]}>
          {(
            [
              { id: 'guides', label: 'Guides', testID: 'help-centre-tab-guides' },
              { id: 'faq', label: 'FAQ', testID: 'help-centre-tab-faq' },
              { id: 'copilot', label: 'Ask Copilot', testID: 'help-centre-tab-copilot' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                testID={tab.testID}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[
                  styles.tabBtn,
                  active && {
                    backgroundColor: colors.surfacePrimary,
                    borderColor: colors.borderSubtle,
                    borderWidth: 1,
                  },
                  webPointer,
                ]}
              >
                <Text
                  style={[
                    styles.tabLabel,
                    {
                      fontFamily: active ? fonts.semiBold : fonts.medium,
                      color: active ? colors.textPrimary : colors.textSecondary,
                    },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Body */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {activeTab === 'guides' ? (
            <View style={styles.sectionStack}>
              {/* Progress Bar */}
              <View
                style={[
                  styles.progressTrack,
                  { backgroundColor: colors.surfaceSecondary },
                ]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${completionPercentage}%`,
                      backgroundColor: colors.accentBlue,
                    },
                  ]}
                />
              </View>

              {/* App Overview Accordion */}
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.borderSubtle,
                  },
                ]}
              >
                <Pressable
                  onPress={() => setOverviewOpen((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: overviewOpen }}
                  style={[styles.overviewHeader, webPointer]}
                >
                  <Text
                    style={[
                      styles.cardTitle,
                      { fontFamily: fonts.semiBold, color: colors.textPrimary },
                    ]}
                  >
                    App Overview (Getting Started)
                  </Text>
                  {overviewOpen ? (
                    <ChevronUp size={16} color={colors.textMuted} strokeWidth={2.2} />
                  ) : (
                    <ChevronDown size={16} color={colors.textMuted} strokeWidth={2.2} />
                  )}
                </Pressable>
                {overviewOpen ? (
                  <View style={styles.overviewList}>
                    {APP_OVERVIEW_ITEMS.map((item) => (
                      <View key={item.id} style={styles.overviewItem}>
                        <Text
                          style={[
                            styles.overviewItemTitle,
                            { fontFamily: fonts.semiBold, color: colors.textPrimary },
                          ]}
                        >
                          {item.title}
                        </Text>
                        <Text
                          style={[
                            styles.overviewItemDesc,
                            { fontFamily: fonts.regular, color: colors.textSecondary },
                          ]}
                        >
                          {item.description}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>

              {/* All 7 Module Guides */}
              {TUTORIAL_MODULES.map((mod) => {
                const modState = progress.modules[mod.id];
                const status = modState?.status ?? 'not_started';
                const stepIdx = modState?.currentStepIndex ?? 0;

                let statusLabel = 'Not started';
                let statusColor = colors.textMuted;
                let actionText = 'Start';
                if (status === 'completed') {
                  statusLabel = 'Completed';
                  statusColor = colors.success;
                  actionText = 'Replay';
                } else if (status === 'skipped') {
                  statusLabel = `Skipped · Step ${stepIdx + 1}`;
                  statusColor = colors.warning;
                  actionText = 'Resume';
                } else if (status === 'in_progress') {
                  statusLabel = `In progress · Step ${stepIdx + 1}`;
                  statusColor = colors.accentBlue;
                  actionText = 'Resume';
                }

                return (
                  <Pressable
                    key={mod.id}
                    testID={`help-centre-guide-${mod.id}`}
                    onPress={() =>
                      status === 'completed'
                        ? replayTutorial(mod.id)
                        : startTutorial(mod.id, { resume: true })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`${mod.title}, ${statusLabel}. Tap to ${actionText}.`}
                    style={({ pressed }) => [
                      styles.guideRow,
                      {
                        backgroundColor: colors.surfaceSecondary,
                        borderColor:
                          mod.id === currentModule ? colors.accentBlue : colors.borderSubtle,
                      },
                      webPointer,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.guideIconWrap,
                        { backgroundColor: colors.surfacePrimary },
                      ]}
                    >
                      {renderModuleIcon(
                        mod.icon,
                        status === 'completed' ? colors.success : colors.accentBlue
                      )}
                    </View>
                    <View style={styles.guideTextCol}>
                      <Text
                        style={[
                          styles.cardTitle,
                          { fontFamily: fonts.semiBold, color: colors.textPrimary },
                        ]}
                      >
                        {mod.title}
                      </Text>
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.guideSummary,
                          { fontFamily: fonts.regular, color: colors.textSecondary },
                        ]}
                      >
                        {mod.summary}
                      </Text>
                      <Text
                        style={[
                          styles.guideStatus,
                          { fontFamily: fonts.medium, color: statusColor },
                        ]}
                      >
                        {statusLabel} · {mod.estimatedMinutes}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.guideActionPill,
                        { backgroundColor: colors.surfacePrimary },
                      ]}
                    >
                      {status === 'completed' ? (
                        <RotateCcw size={12} color={colors.textPrimary} strokeWidth={2.2} />
                      ) : (
                        <Play size={12} color={colors.accentBlue} strokeWidth={2.2} />
                      )}
                      <Text
                        style={[
                          styles.guideActionText,
                          { fontFamily: fonts.semiBold, color: colors.textPrimary },
                        ]}
                      >
                        {actionText}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}

              {/* Replay Introduction */}
              <Pressable
                testID="help-centre-replay-intro-btn"
                onPress={openWelcome}
                accessibilityRole="button"
                accessibilityLabel="Replay Welcome Introduction"
                style={({ pressed }) => [
                  styles.replayIntroBtn,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.borderSubtle,
                  },
                  webPointer,
                  pressed && styles.pressed,
                ]}
              >
                <RotateCcw size={15} color={colors.accentBlue} strokeWidth={2.2} />
                <Text
                  style={[
                    styles.cardTitle,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  Replay Welcome Introduction
                </Text>
              </Pressable>
            </View>
          ) : null}

          {activeTab === 'faq' ? (
            <View style={styles.sectionStack}>
              {LEARNING_FAQS.map((faq) => {
                const expanded = expandedFaqId === faq.id;
                return (
                  <Pressable
                    key={faq.id}
                    testID={`help-centre-faq-${faq.id}`}
                    onPress={() => setExpandedFaqId(expanded ? null : faq.id)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    style={[
                      styles.card,
                      {
                        backgroundColor: colors.surfaceSecondary,
                        borderColor: colors.borderSubtle,
                      },
                      webPointer,
                    ]}
                  >
                    <View style={styles.overviewHeader}>
                      <Text
                        style={[
                          styles.cardTitle,
                          { flex: 1, fontFamily: fonts.semiBold, color: colors.textPrimary },
                        ]}
                      >
                        {faq.question}
                      </Text>
                      {expanded ? (
                        <ChevronUp size={16} color={colors.textMuted} strokeWidth={2.2} />
                      ) : (
                        <ChevronDown size={16} color={colors.textMuted} strokeWidth={2.2} />
                      )}
                    </View>
                    {expanded ? (
                      <Text
                        style={[
                          styles.faqAnswer,
                          { fontFamily: fonts.regular, color: colors.textSecondary },
                        ]}
                      >
                        {faq.answer}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {activeTab === 'copilot' ? (
            <View style={styles.sectionStack}>
              <Text
                style={[
                  styles.guideSummary,
                  { fontFamily: fonts.regular, color: colors.textSecondary },
                ]}
              >
                Tap any question below to ask LifeOS Copilot for step-by-step guidance. All existing privacy and confirmation rules still apply.
              </Text>
              {mergedQuestions.map((q) => (
                <Pressable
                  key={q.id}
                  testID={`help-centre-copilot-q-${q.id}`}
                  onPress={() => askCopilotQuestion(q.prompt)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.copilotQuestionRow,
                    {
                      backgroundColor: colors.surfaceSecondary,
                      borderColor: colors.borderSubtle,
                    },
                    webPointer,
                    pressed && styles.pressed,
                  ]}
                >
                  <Sparkles size={15} color={colors.accentBlue} strokeWidth={2.2} />
                  <Text
                    style={[
                      styles.cardTitle,
                      { flex: 1, fontFamily: fonts.medium, color: colors.textPrimary },
                    ]}
                  >
                    {q.label}
                  </Text>
                  <ArrowRight size={15} color={colors.textMuted} strokeWidth={2.2} />
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFill,
    zIndex: 9992,
    elevation: 9992,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '88%',
    borderRadius: 26,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    lineHeight: 22,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextBanner: {
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  contextEyebrow: {
    fontSize: 11.5,
  },
  contextDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  contextCta: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  contextCtaText: {
    fontSize: 12,
    color: '#FFFFFF',
  },
  tabsRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 4,
    borderRadius: 999,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 12.5,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  sectionStack: {
    gap: 10,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 8,
  },
  overviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  overviewList: {
    gap: 8,
    paddingTop: 4,
  },
  overviewItem: {
    gap: 2,
  },
  overviewItemTitle: {
    fontSize: 12.5,
  },
  overviewItemDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  cardTitle: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  guideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  guideIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideTextCol: {
    flex: 1,
    gap: 2,
  },
  guideSummary: {
    fontSize: 12,
    lineHeight: 16,
  },
  guideStatus: {
    fontSize: 11,
    marginTop: 2,
  },
  guideActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  guideActionText: {
    fontSize: 11.5,
  },
  replayIntroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 2,
  },
  faqAnswer: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  copilotQuestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
});
