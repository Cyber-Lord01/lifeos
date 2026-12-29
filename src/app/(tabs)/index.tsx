import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Plus } from 'lucide-react-native';
import { StatusBar } from 'expo-status-bar';
import * as ExpoRouter from 'expo-router';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { SpotlightAnchor } from '../../components/learning/SpotlightAnchor';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { FloatingLiveOrbButton } from '../../components/live/FloatingLiveOrbButton';
import { PaginatedInsightCard, InsightSlide } from '../../components/common/PaginatedInsightCard';
import { QuickSearchOverlay } from '../../components/common/QuickSearchOverlay';
import { LiquidGlassNotificationsSheet } from '../../components/common/LiquidGlassNotificationsSheet';
import { DashboardTopBar } from '../../components/dashboard/DashboardTopBar';
import { MorningBriefingCard } from '../../components/dashboard/MorningBriefingCard';
import { TodaysFocusCard } from '../../components/dashboard/TodaysFocusCard';
import { PriorityTasksSection } from '../../components/dashboard/PriorityTasksSection';
import { UpNextSection } from '../../components/dashboard/UpNextSection';
import { FinancialOverviewCard } from '../../components/dashboard/FinancialOverviewCard';
import {
  FloatingUndoToast,
  SlidingSegmentedControl,
  SpringEntrance,
} from '../../components/ui/MotionPrimitives';
import { Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { Task } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';
import { checkAndFireTaskAlarms } from '../../utils/taskReminderAlarm';

type ModuleTab = 'schedule' | 'spending';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const MODULE_OPTIONS = [
  { key: 'schedule' as const, label: 'Up next' },
  { key: 'spending' as const, label: 'Spending' },
];

export default function HomeDashboardScreen() {
  const router = ExpoRouter.useRouter();
  const { isDark, isDesktop, layout, colors, fonts, shadows, prefersReducedMotion } = useTheme();
  const {
    tasks,
    toggleTask,
    momentumPercentage,
    completedTasksCount,
    totalTasksCount,
    meetingsCount,
    currentSpending,
    budgetLimit,
  } = useLifeOS();

  const [moduleTab, setModuleTab] = useState<ModuleTab>('schedule');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [toast, setToast] = useState<{ visible: boolean; message: string; undo?: () => void }>({
    visible: false,
    message: '',
  });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabSlideX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const tabOpacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);
  const tabScale = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string, undo?: () => void) => {
    setToast({ visible: true, message, undo });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 3600);
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      checkAndFireTaskAlarms(tasks, (msg) => showToast(msg));
    }, 30000);
    return () => clearInterval(id);
  }, [tasks, showToast]);

  const handleModuleTabChange = useCallback(
    (next: ModuleTab) => {
      if (next === moduleTab) return;
      const dir = next === 'spending' ? 1 : -1;

      if (
        !HAS_ANIMATED ||
        !tabSlideX.current ||
        !tabOpacity.current ||
        !tabScale.current ||
        prefersReducedMotion
      ) {
        setModuleTab(next);
        return;
      }

      Animated.parallel([
        Animated.timing(tabSlideX.current, {
          toValue: dir * -32,
          duration: 110,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(tabOpacity.current, {
          toValue: 0,
          duration: 105,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(tabScale.current, {
          toValue: 0.965,
          duration: 110,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(() => {
        setModuleTab(next);
        tabSlideX.current!.setValue(dir * 42);
        tabScale.current!.setValue(0.965);
        Animated.parallel([
          Animated.spring(tabSlideX.current!, {
            toValue: 0,
            stiffness: 230,
            damping: 22,
            mass: 0.88,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.spring(tabScale.current!, {
            toValue: 1,
            stiffness: 230,
            damping: 22,
            mass: 0.88,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(tabOpacity.current!, {
            toValue: 1,
            duration: 230,
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]).start();
      });
    },
    [moduleTab, prefersReducedMotion]
  );

  const handleTaskCompleted = useCallback(
    (task: Task) => {
      showToast('Task completed', () => {
        toggleTask(task.id);
        setToast((prev) => ({ ...prev, visible: false }));
      });
    },
    [showToast, toggleTask]
  );

  const homeInsightSlides = useMemo<InsightSlide[]>(() => {
    const remainingBudget = Math.max(0, budgetLimit - currentSpending);
    const budgetPct = budgetLimit > 0 ? Math.round((remainingBudget / budgetLimit) * 100) : 100;
    return [
      {
        id: 'home-momentum',
        category: 'Daily Momentum',
        metricValue: `${momentumPercentage}%`,
        deltaLabel: `${completedTasksCount}/${totalTasksCount} done`,
        deltaTone: momentumPercentage >= 50 ? 'positive' : 'neutral',
        trendPoints: [0.35, 0.5, 0.45, 0.65, 0.72, 0.8, Math.max(0.25, momentumPercentage / 100)],
        headline:
          momentumPercentage >= 70
            ? 'Strong execution pace today'
            : 'Focus on your top priority next',
        summary: 'Knock out one high-priority task before your afternoon calendar block.',
        followUpLabel: 'Ask Copilot to organise my week',
        onPressFollowUp: () => router.push('/copilot' as any),
      },
      {
        id: 'home-schedule',
        category: 'Schedule Balance',
        metricValue: `${meetingsCount}`,
        deltaLabel: meetingsCount <= 3 ? 'Light load' : 'Busy day',
        deltaTone: meetingsCount <= 3 ? 'positive' : 'alert',
        trendPoints: [0.4, 0.6, 0.55, 0.45, 0.7, 0.5, Math.min(1, Math.max(0.25, meetingsCount / 5))],
        headline: 'Protected focus window available',
        summary: 'You have open space this afternoon to schedule a 90-minute deep work block.',
        followUpLabel: 'Schedule a focus session with Copilot',
        onPressFollowUp: () => router.push('/copilot' as any),
      },
      {
        id: 'home-budget',
        category: 'Monthly Pace',
        metricValue: formatCurrency(remainingBudget),
        deltaLabel: `${budgetPct}% left`,
        deltaTone: budgetPct >= 25 ? 'positive' : 'alert',
        trendPoints: [0.88, 0.82, 0.76, 0.7, 0.62, 0.55, Math.max(0.2, budgetPct / 100)],
        headline: budgetPct >= 25 ? 'Spending is comfortably on track' : 'Approaching monthly budget limit',
        summary: `${formatCurrency(currentSpending)} spent of your ${formatCurrency(budgetLimit)} monthly target.`,
        followUpLabel: 'Review spending & bills',
        onPressFollowUp: () => router.push('/(tabs)/finance' as any),
      },
    ];
  }, [momentumPercentage, completedTasksCount, totalTasksCount, meetingsCount, currentSpending, budgetLimit, router]);

  const moduleSwitcherCard = (
    <View
      testID="dashboard-module-switcher-card"
      style={[
        styles.moduleCard,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          overflow: 'hidden',
        },
      ]}
    >
      <View style={styles.moduleHeaderRow}>
        <SlidingSegmentedControl
          testID="dashboard-module-segmented"
          options={MODULE_OPTIONS}
          value={moduleTab}
          onChange={handleModuleTabChange}
        />
        <Text style={[styles.moduleMeta, { fontFamily: fonts.medium, color: colors.textMuted }]}>
          {moduleTab === 'schedule' ? 'Next 6 hrs' : 'October'}
        </Text>
      </View>

      {HAS_ANIMATED &&
      tabSlideX.current &&
      tabOpacity.current &&
      tabScale.current &&
      !prefersReducedMotion ? (
        <Animated.View
          style={{
            opacity: tabOpacity.current,
            transform: [
              { translateX: tabSlideX.current },
              { scale: tabScale.current },
            ],
          }}
        >
          {moduleTab === 'schedule' ? (
            <UpNextSection embedded />
          ) : (
            <FinancialOverviewCard embedded onNotify={(msg) => showToast(msg)} />
          )}
        </Animated.View>
      ) : moduleTab === 'schedule' ? (
        <UpNextSection embedded />
      ) : (
        <FinancialOverviewCard embedded onNotify={(msg) => showToast(msg)} />
      )}
    </View>
  );

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScreenContainer themed contentContainerStyle={styles.scrollContent}>
        {/* Card 1: Compact Apple Floating Header Pill */}
        <SpringEntrance delayMs={30}>
          <SpotlightAnchor id="dashboard-top-bar">
            <DashboardTopBar
              onNotificationsCleared={() => setNotificationsOpen(true)}
              onSearchPress={() => setSearchOpen(true)}
            />
          </SpotlightAnchor>
        </SpringEntrance>

        {/* Quick-Action Shortcuts Row */}
        <SpringEntrance delayMs={55}>
          <SpotlightAnchor id="home-quick-actions-row">
            <View
              testID="home-quick-actions-row"
              style={{
                flexDirection: 'row',
                gap: 10,
                marginBottom: 14,
              }}
            >
              {[
                { id: 'task', label: 'New Task', route: '/(tabs)/tasks' },
                { id: 'event', label: 'New Event', route: '/(tabs)/calendar' },
                { id: 'expense', label: 'Log Expense', route: '/(tabs)/finance' },
              ].map((item) => {
                const pill = (
                  <Pressable
                    key={item.id}
                    testID={`home-quick-action-${item.id}`}
                    onPress={() => router.push(item.route as never)}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                    style={({ pressed }) => ({
                      flex: item.id === 'task' ? undefined : 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 11,
                      paddingHorizontal: 10,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                      backgroundColor: colors.surfacePrimary,
                      opacity: pressed ? 0.78 : 1,
                    })}
                  >
                    <Plus size={14} color={colors.accentBlue} strokeWidth={2.4} />
                    <Text
                      numberOfLines={1}
                      style={{
                        fontFamily: fonts.semiBold,
                        fontSize: 12.5,
                        color: colors.textPrimary,
                      }}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
                return item.id === 'task' ? (
                  <SpotlightAnchor key={item.id} id="home-quick-action-task" style={{ flex: 1 }}>
                    {pill}
                  </SpotlightAnchor>
                ) : (
                  pill
                );
              })}
            </View>
          </SpotlightAnchor>
        </SpringEntrance>

        {isDesktop ? (
          <View
            testID="dashboard-desktop-bento-grid"
            style={[styles.bentoGrid, { gap: layout.desktop.cardSpacing }]}
          >
            <View testID="dashboard-bento-col-primary" style={styles.bentoPrimaryCol}>
              {/* Card 1: Sculpted Hero Today Card + Quiet Inline AI Insight */}
              <SpringEntrance delayMs={70}>
                <SpotlightAnchor id="todays-focus-hero-card">
                  <TodaysFocusCard
                    onSelectScheduleTile={() => handleModuleTabChange('schedule')}
                    onSelectSpendingTile={() => handleModuleTabChange('spending')}
                    onNotify={(msg) => showToast(msg)}
                  />
                </SpotlightAnchor>
              </SpringEntrance>

              {/* Card 2: Daily Morning Briefing Card */}
              <SpringEntrance delayMs={115}>
                <SpotlightAnchor id="morning-briefing-card">
                  <MorningBriefingCard
                    onAskCopilot={() => router.push('/copilot' as never)}
                  />
                </SpotlightAnchor>
              </SpringEntrance>

              {/* Card 4: Up Next / Spending Sliding Switcher */}
              <SpringEntrance delayMs={160}>
                <SpotlightAnchor id="dashboard-module-switcher-card">
                  {moduleSwitcherCard}
                </SpotlightAnchor>
              </SpringEntrance>

              {/* Card 5: Paginated AI Insight Carousel (#20) */}
              <SpringEntrance delayMs={210}>
                <PaginatedInsightCard
                  testID="home-paginated-insight-card"
                  slides={homeInsightSlides}
                />
              </SpringEntrance>
            </View>

            <View testID="dashboard-bento-col-secondary" style={styles.bentoSecondaryCol}>
              {/* Card 3: Priority Tasks with Downward Slide-Out to Completed */}
              <SpringEntrance delayMs={130}>
                <SpotlightAnchor id="dashboard-priority-tasks-section">
                  <PriorityTasksSection onTaskCompleted={handleTaskCompleted} />
                </SpotlightAnchor>
              </SpringEntrance>

              {/* Direct Spending Overview on Desktop alongside Schedule */}
              <SpringEntrance delayMs={210}>
                <FinancialOverviewCard onNotify={(msg) => showToast(msg)} />
              </SpringEntrance>
            </View>
          </View>
        ) : (
          <View testID="dashboard-mobile-stack">
            {/* Card 1: Hero Today Card + Inline AI Insight */}
            <SpringEntrance delayMs={70}>
              <SpotlightAnchor id="todays-focus-hero-card">
                <TodaysFocusCard
                  onSelectScheduleTile={() => handleModuleTabChange('schedule')}
                  onSelectSpendingTile={() => handleModuleTabChange('spending')}
                  onNotify={(msg) => showToast(msg)}
                />
              </SpotlightAnchor>
            </SpringEntrance>

            {/* Card 2: Daily Morning Briefing Card */}
            <SpringEntrance delayMs={115}>
              <SpotlightAnchor id="morning-briefing-card">
                <MorningBriefingCard
                  onAskCopilot={() => router.push('/copilot' as never)}
                />
              </SpotlightAnchor>
            </SpringEntrance>

            {/* Card 3: Priority Tasks with Downward Slide-Out to Completed */}
            <SpringEntrance delayMs={160}>
              <SpotlightAnchor id="dashboard-priority-tasks-section">
                <PriorityTasksSection onTaskCompleted={handleTaskCompleted} />
              </SpotlightAnchor>
            </SpringEntrance>

            {/* Card 4: Up Next / Spending Sliding Switcher */}
            <SpringEntrance delayMs={230}>
              <SpotlightAnchor id="dashboard-module-switcher-card">
                {moduleSwitcherCard}
              </SpotlightAnchor>
            </SpringEntrance>

            {/* Card 5: Paginated AI Insight Carousel (#20) */}
            <SpringEntrance delayMs={280}>
              <PaginatedInsightCard
                testID="home-paginated-insight-card"
                slides={homeInsightSlides}
              />
            </SpringEntrance>
          </View>
        )}
      </ScreenContainer>

      {/* Mobile Liquid Glass Quick Search Overlay (#18) */}
      <QuickSearchOverlay visible={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* Live Liquid Glass Notifications Center (Part 5 §15) */}
      <LiquidGlassNotificationsSheet
        visible={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        onNavigate={(route) => router.push(route as never)}
        onMarkAllRead={() => showToast('All notifications read')}
      />

      {/* Dark Floating Undo Toast */}
      <FloatingUndoToast
        testID="dashboard-undo-toast"
        visible={toast.visible}
        message={toast.message}
        onUndo={toast.undo}
        bottomOffset={isDesktop ? 28 : Spacing.bottomDockOffset + 16}
      />

      {/* Hovering Animated Live Voice AI Orb */}
      <FloatingLiveOrbButton />

      {/* Compact Circular Charcoal Copilot Trigger (auto-hidden on desktop) */}
      <FloatingCopilotPill />
    </>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 68,
  },
  bentoGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    width: '100%',
  },
  bentoPrimaryCol: {
    flex: 1.05,
    minWidth: 0,
  },
  bentoSecondaryCol: {
    flex: 0.95,
    minWidth: 0,
  },
  moduleCard: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
    marginBottom: 16,
  },
  moduleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 10,
  },
  moduleMeta: {
    fontSize: 12,
    lineHeight: 16,
  },
});
