import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Moon,
  Plus,
  Sun,
  Sunrise,
} from 'lucide-react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { SpotlightAnchor } from '../../components/learning/SpotlightAnchor';
import { TasksTopBar } from '../../components/tasks/TasksTopBar';
import { TasksSearchBar } from '../../components/tasks/TasksSearchBar';
import { DailyMomentumCard } from '../../components/tasks/DailyMomentumCard';
import { TasksFilterTabs, TaskFilterTab } from '../../components/tasks/TasksFilterTabs';
import { TaskItemCard } from '../../components/tasks/TaskItemCard';
import { TaskEditorModal } from '../../components/tasks/TaskEditorModal';
import {
  AnimatedChevron,
  AnimatedDisclosure,
  FloatingUndoToast,
  SpringEntrance,
} from '../../components/ui/MotionPrimitives';
import { Spacing } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { getFloatingControlBottom } from '../../components/navigation/navConfig';
import { LifeDomain, Task, TaskPriority } from '../../types';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TAB_ORDER: readonly TaskFilterTab[] = ['today', 'upcoming', 'completed'];

interface RitualGroupCardProps {
  testID: string;
  title: string;
  badgeText: string;
  badgeAllDone?: boolean;
  icon: React.ReactNode;
  tasks: Task[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onToggleTask: (id: string) => void;
  onPressEdit: (task: Task) => void;
  onDeleteTask: (id: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onCompletedToast: (task: Task) => void;
}

const RitualGroupCard: React.FC<RitualGroupCardProps> = ({
  testID,
  title,
  badgeText,
  badgeAllDone = false,
  icon,
  tasks,
  collapsed,
  onToggleCollapse,
  onToggleTask,
  onPressEdit,
  onDeleteTask,
  onToggleSubtask,
  onCompletedToast,
}) => {
  const { colors, fonts, radii, shadows, typography } = useTheme();
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => Number(a.completed) - Number(b.completed)),
    [tasks]
  );

  return (
    <View
      testID={testID}
      style={[
        styles.ritualCard,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.card,
        },
      ]}
    >
      <Pressable
        onPress={onToggleCollapse}
        style={({ pressed }) => [
          styles.ritualHeader,
          webPointer,
          pressed && { opacity: 0.78 },
        ]}
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        accessibilityLabel={`${title}, ${badgeText}. Tap to ${collapsed ? 'expand' : 'collapse'}.`}
      >
        <View style={styles.ritualHeaderLeft}>
          <View
            style={[
              styles.ritualIconBadge,
              { backgroundColor: colors.surfaceSecondary },
            ]}
          >
            {icon}
          </View>
          <Text
            style={[
              styles.ritualTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {title}
          </Text>
        </View>

        <View style={styles.ritualHeaderRight}>
          <View
            style={[
              styles.ritualCountPill,
              {
                backgroundColor: colors.surfaceSecondary,
                borderRadius: radii.pill,
              },
            ]}
          >
            <Text
              style={[
                styles.ritualCountText,
                typography.tabular,
                {
                  fontFamily: fonts.medium,
                  color: badgeAllDone ? colors.success : colors.textSecondary,
                },
              ]}
            >
              {badgeText}
            </Text>
          </View>
          <AnimatedChevron open={!collapsed} style={styles.ritualChevron}>
            <ChevronDown size={16} color={colors.textMuted} strokeWidth={2} />
          </AnimatedChevron>
        </View>
      </Pressable>

      <AnimatedDisclosure open={!collapsed}>
        <View style={[styles.ritualDivider, { backgroundColor: colors.borderSubtle }]} />
        <View style={styles.ritualRows}>
          {sortedTasks.map((task, idx) => (
            <TaskItemCard
              key={task.id}
              task={task}
              onToggle={onToggleTask}
              onPressEdit={onPressEdit}
              onDelete={onDeleteTask}
              onToggleSubtask={onToggleSubtask}
              onCompletedToast={onCompletedToast}
              isLast={idx === sortedTasks.length - 1}
            />
          ))}
        </View>
      </AnimatedDisclosure>
    </View>
  );
};

export default function TasksScreen() {
  const insets = useSafeAreaInsets();
  const { colors, fonts, radii, shadows, isDark, isDesktop, prefersReducedMotion } = useTheme();
  const fabBottom = getFloatingControlBottom(insets.bottom, isDesktop);

  const {
    tasks,
    toggleTask,
    addTask,
    updateTask,
    deleteTask,
    toggleSubtask,
  } = useLifeOS();

  const [activeTab, setActiveTab] = useState<TaskFilterTab>('today');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedDomain, setSelectedDomain] = useState<LifeDomain | 'all'>('all');
  const [selectedPriority, setSelectedPriority] = useState<TaskPriority | 'all'>('all');

  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  // Floating Undo toast state
  const [toastTask, setToastTask] = useState<{ id: string; title: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Directional tab slide animation
  const prevTabIndexRef = useRef(0);
  const tabSlideX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const tabOpacity = useRef(HAS_ANIMATED ? new Animated.Value(1) : null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleSelectTab = (nextTab: TaskFilterTab) => {
    if (nextTab === activeTab) return;
    const prevIdx = prevTabIndexRef.current;
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    prevTabIndexRef.current = nextIdx;
    setActiveTab(nextTab);

    if (HAS_ANIMATED && tabSlideX.current && tabOpacity.current && !prefersReducedMotion) {
      const direction = nextIdx >= prevIdx ? 1 : -1;
      tabSlideX.current.setValue(direction * 18);
      tabOpacity.current.setValue(0.35);
      Animated.parallel([
        Animated.spring(tabSlideX.current, {
          toValue: 0,
          stiffness: 280,
          damping: 26,
          mass: 0.85,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(tabOpacity.current, {
          toValue: 1,
          duration: 180,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    }
  };

  const handleTaskCompletedToast = (task: Task) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastTask({ id: task.id, title: task.title });
    toastTimerRef.current = setTimeout(() => {
      setToastTask(null);
    }, 3600);
  };

  const handleUndoToast = () => {
    if (!toastTask) return;
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toggleTask(toastTask.id);
    setToastTask(null);
  };

  const editingTask = useMemo(
    () => (editingTaskId ? tasks.find((t) => t.id === editingTaskId) || null : null),
    [tasks, editingTaskId]
  );

  const openNewTaskModal = () => {
    setEditingTaskId(null);
    setEditorVisible(true);
  };

  const openEditTaskModal = (task: Task) => {
    setEditingTaskId(task.id);
    setEditorVisible(true);
  };

  const toggleSectionCollapse = (key: string) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Apply search & domain/priority filters without mutating state
  const matchesSearchAndFilters = (task: Task) => {
    if (selectedDomain !== 'all' && task.domain !== selectedDomain) {
      return false;
    }
    if (selectedPriority !== 'all' && task.priority !== selectedPriority) {
      return false;
    }
    if (searchQuery.trim().length > 0) {
      const q = searchQuery.toLowerCase().trim();
      const haystack = `${task.title} ${task.projectTag || ''} ${task.domain} ${task.dueLabel || ''} ${task.priority}`.toLowerCase();
      return haystack.includes(q);
    }
    return true;
  };

  const hasSearchOrSubFilter =
    searchQuery.trim().length > 0 ||
    selectedDomain !== 'all' ||
    selectedPriority !== 'all';

  // Today sections (preserves Stage 5.2E bucket & ritual invariants)
  const morningTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.scheduleBucket !== 'upcoming' &&
          t.scheduleBucket !== 'someday' &&
          t.ritualTime === 'morning' &&
          (hasSearchOrSubFilter ? true : t.showOnTodayView || !t.completed) &&
          matchesSearchAndFilters(t)
      ),
    [tasks, searchQuery, selectedDomain, selectedPriority, hasSearchOrSubFilter]
  );

  const afternoonTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.scheduleBucket !== 'upcoming' &&
          t.scheduleBucket !== 'someday' &&
          (t.ritualTime === 'afternoon' || t.ritualTime === 'anytime') &&
          matchesSearchAndFilters(t)
      ),
    [tasks, searchQuery, selectedDomain, selectedPriority]
  );

  const eveningTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.scheduleBucket !== 'upcoming' &&
          t.scheduleBucket !== 'someday' &&
          t.ritualTime === 'evening' &&
          matchesSearchAndFilters(t)
      ),
    [tasks, searchQuery, selectedDomain, selectedPriority]
  );

  // Upcoming view tasks (scheduled upcoming or someday tasks)
  const upcomingViewTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (t.scheduleBucket === 'upcoming' || t.scheduleBucket === 'someday') &&
          !t.completed &&
          matchesSearchAndFilters(t)
      ),
    [tasks, searchQuery, selectedDomain, selectedPriority]
  );

  // Completed view tasks (all completed tasks)
  const completedViewTasks = useMemo(
    () => tasks.filter((t) => t.completed && matchesSearchAndFilters(t)),
    [tasks, searchQuery, selectedDomain, selectedPriority]
  );

  // Section status badges
  const morningPendingCount = morningTasks.filter((t) => !t.completed).length;
  const afternoonPendingCount = afternoonTasks.filter((t) => !t.completed).length;
  const eveningPendingCount = eveningTasks.filter((t) => !t.completed).length;

  const isEmptyState =
    (activeTab === 'today' &&
      morningTasks.length === 0 &&
      afternoonTasks.length === 0 &&
      eveningTasks.length === 0) ||
    (activeTab === 'upcoming' && upcomingViewTasks.length === 0) ||
    (activeTab === 'completed' && completedViewTasks.length === 0);

  const resetAllFilters = () => {
    setSearchQuery('');
    setSelectedDomain('all');
    setSelectedPriority('all');
    setShowAdvancedFilters(false);
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const tabContent = (
    <View style={styles.sectionsStack}>
      {/* TODAY TAB: Morning, Afternoon, Evening sculpted ritual cards */}
      {activeTab === 'today' ? (
        <>
          {morningTasks.length > 0 ? (
            <SpringEntrance delayMs={120} offsetY={16}>
              <SpotlightAnchor id="tasks-section-morning">
                <RitualGroupCard
                  testID="tasks-section-morning"
                  title="Morning"
                  badgeText={
                    morningPendingCount === 0
                      ? 'All done'
                      : `${morningPendingCount} left`
                  }
                  badgeAllDone={morningPendingCount === 0}
                  icon={<Sunrise size={15} color={colors.textPrimary} strokeWidth={2} />}
                  tasks={morningTasks}
                  collapsed={Boolean(collapsedSections.morning)}
                  onToggleCollapse={() => toggleSectionCollapse('morning')}
                  onToggleTask={toggleTask}
                  onPressEdit={openEditTaskModal}
                  onDeleteTask={deleteTask}
                  onToggleSubtask={toggleSubtask}
                  onCompletedToast={handleTaskCompletedToast}
                />
              </SpotlightAnchor>
            </SpringEntrance>
          ) : null}

          {afternoonTasks.length > 0 ? (
            <SpringEntrance delayMs={170} offsetY={16}>
              <SpotlightAnchor id="tasks-section-afternoon">
                <RitualGroupCard
                  testID="tasks-section-afternoon"
                  title="Afternoon"
                  badgeText={
                    afternoonPendingCount === 0
                      ? 'All done'
                      : `${afternoonPendingCount} left`
                  }
                  badgeAllDone={afternoonPendingCount === 0}
                  icon={<Sun size={15} color={colors.accentBlue} strokeWidth={2} />}
                  tasks={afternoonTasks}
                  collapsed={Boolean(collapsedSections.afternoon)}
                  onToggleCollapse={() => toggleSectionCollapse('afternoon')}
                  onToggleTask={toggleTask}
                  onPressEdit={openEditTaskModal}
                  onDeleteTask={deleteTask}
                  onToggleSubtask={toggleSubtask}
                  onCompletedToast={handleTaskCompletedToast}
                />
              </SpotlightAnchor>
            </SpringEntrance>
          ) : null}

          {eveningTasks.length > 0 ? (
            <SpringEntrance delayMs={220} offsetY={16}>
              <RitualGroupCard
                testID="tasks-section-evening"
                title="Evening"
                badgeText={
                  eveningPendingCount === 0
                    ? 'All done'
                    : `${eveningPendingCount} left`
                }
                badgeAllDone={eveningPendingCount === 0}
                icon={<Moon size={15} color={colors.textSecondary} strokeWidth={2} />}
                tasks={eveningTasks}
                collapsed={Boolean(collapsedSections.evening)}
                onToggleCollapse={() => toggleSectionCollapse('evening')}
                onToggleTask={toggleTask}
                onPressEdit={openEditTaskModal}
                onDeleteTask={deleteTask}
                onToggleSubtask={toggleSubtask}
                onCompletedToast={handleTaskCompletedToast}
              />
            </SpringEntrance>
          ) : null}
        </>
      ) : null}

      {/* UPCOMING TAB */}
      {activeTab === 'upcoming' && upcomingViewTasks.length > 0 ? (
        <RitualGroupCard
          testID="tasks-section-upcoming"
          title="Upcoming"
          badgeText={`${upcomingViewTasks.length} scheduled`}
          icon={<CalendarClock size={15} color={colors.accentBlue} strokeWidth={2} />}
          tasks={upcomingViewTasks}
          collapsed={Boolean(collapsedSections.upcoming)}
          onToggleCollapse={() => toggleSectionCollapse('upcoming')}
          onToggleTask={toggleTask}
          onPressEdit={openEditTaskModal}
          onDeleteTask={deleteTask}
          onToggleSubtask={toggleSubtask}
          onCompletedToast={handleTaskCompletedToast}
        />
      ) : null}

      {/* COMPLETED TAB */}
      {activeTab === 'completed' && completedViewTasks.length > 0 ? (
        <RitualGroupCard
          testID="tasks-section-completed"
          title="Completed"
          badgeText={`${completedViewTasks.length} done`}
          badgeAllDone
          icon={<CheckCircle2 size={15} color={colors.success} strokeWidth={2} />}
          tasks={completedViewTasks}
          collapsed={Boolean(collapsedSections.completed)}
          onToggleCollapse={() => toggleSectionCollapse('completed')}
          onToggleTask={toggleTask}
          onPressEdit={openEditTaskModal}
          onDeleteTask={deleteTask}
          onToggleSubtask={toggleSubtask}
          onCompletedToast={handleTaskCompletedToast}
        />
      ) : null}

      {/* Empty State */}
      {isEmptyState ? (
        <SpotlightAnchor id="tasks-empty-state">
          <View
            testID="tasks-empty-state"
            style={[
              styles.emptyStateCard,
              shadows.subtle,
              {
                backgroundColor: colors.surfacePrimary,
                borderColor: colors.borderSubtle,
                borderRadius: radii.card,
              },
            ]}
          >
            <Text
              style={[
                styles.emptyStateTitle,
                { fontFamily: fonts.semiBold, color: colors.textPrimary },
              ]}
            >
              All clear here
            </Text>
            <Text
              style={[
                styles.emptyStateSubtitle,
                { fontFamily: fonts.regular, color: colors.textSecondary },
              ]}
            >
              {hasSearchOrSubFilter
                ? 'No tasks match your current search or filters.'
                : 'Nothing scheduled in this view yet.'}
            </Text>
            {hasSearchOrSubFilter ? (
              <Pressable
                onPress={resetAllFilters}
                style={({ pressed }) => [
                  styles.resetButton,
                  {
                    backgroundColor: colors.accentCyan,
                    borderRadius: radii.pill,
                  },
                  webPointer,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Reset filters"
              >
                <Text
                  style={[
                    styles.resetButtonText,
                    { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                  ]}
                >
                  Reset filters
                </Text>
              </Pressable>
            ) : null}
          </View>
        </SpotlightAnchor>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.backgroundPrimary }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScreenContainer themed contentContainerStyle={styles.scrollContent}>
        {/* 1. Compact Apple Studio Floating Header Pill */}
        <SpringEntrance delayMs={0} offsetY={12}>
          <SpotlightAnchor id="tasks-top-bar">
            <TasksTopBar
              searchOpen={searchOpen}
              hasActiveFilter={hasSearchOrSubFilter}
              onToggleSearch={() => setSearchOpen((prev) => !prev)}
              onAddTask={openNewTaskModal}
            />
          </SpotlightAnchor>
        </SpringEntrance>

        {/* 2. Smooth Expandable Search & Filter Bar */}
        <AnimatedDisclosure open={searchOpen || hasSearchOrSubFilter}>
          <TasksSearchBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            showAdvancedFilters={showAdvancedFilters}
            onToggleAdvancedFilters={() => setShowAdvancedFilters((prev) => !prev)}
            selectedDomain={selectedDomain}
            onSelectDomain={setSelectedDomain}
            selectedPriority={selectedPriority}
            onSelectPriority={setSelectedPriority}
          />
        </AnimatedDisclosure>

        {/* 3. Slim 5-Segment Daily Momentum Strip */}
        <SpringEntrance delayMs={45} offsetY={12}>
          <DailyMomentumCard />
        </SpringEntrance>

        {/* 4. Spring Sliding Segmented Filter Control */}
        <SpringEntrance delayMs={85} offsetY={12}>
          <TasksFilterTabs activeTab={activeTab} onSelectTab={handleSelectTab} />
        </SpringEntrance>

        {/* 5. Directional Animated Tab Content */}
        {HAS_ANIMATED && tabSlideX.current && tabOpacity.current && !prefersReducedMotion ? (
          <Animated.View
            style={{
              opacity: tabOpacity.current,
              transform: [{ translateX: tabSlideX.current }],
            }}
          >
            {tabContent}
          </Animated.View>
        ) : (
          tabContent
        )}
      </ScreenContainer>

      {/* Compact Circular Charcoal + FAB on Mobile (Desktop uses header New task pill) */}
      {!isDesktop ? (
        <View style={[styles.fabContainer, { bottom: fabBottom }]}>
          <SpotlightAnchor id="tasks-add-fab">
            <Pressable
              testID="tasks-add-fab"
              onPress={openNewTaskModal}
              style={({ pressed }) => [
                styles.fabButton,
                shadows.floating,
                {
                  backgroundColor: colors.accentCyan,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Create New Task"
              hitSlop={8}
            >
              <Plus size={22} color={colors.onAccentCyan} strokeWidth={2.4} />
            </Pressable>
          </SpotlightAnchor>
        </View>
      ) : null}

      {/* Floating Copilot Trigger on Bottom-Right */}
      <FloatingCopilotPill />

      {/* Dark Floating Undo Toast */}
      <FloatingUndoToast
        testID="tasks-undo-toast"
        visible={Boolean(toastTask)}
        message={toastTask ? `Completed "${toastTask.title}"` : ''}
        onUndo={handleUndoToast}
        bottomOffset={fabBottom + 60}
      />

      {/* Sculpted Apple Studio Task Editor Modal */}
      <TaskEditorModal
        visible={editorVisible}
        editingTask={editingTask}
        onClose={() => setEditorVisible(false)}
        onSaveNew={addTask}
        onUpdateExisting={updateTask}
        onDeleteTask={deleteTask}
        onToggleSubtask={toggleSubtask}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 84,
  },
  sectionsStack: {
    gap: 16,
  },
  ritualCard: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  ritualHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  ritualHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ritualIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ritualTitle: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  ritualHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ritualCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  ritualCountText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  ritualChevron: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ritualDivider: {
    height: 1,
    marginHorizontal: 16,
  },
  ritualRows: {
    paddingVertical: 2,
  },
  emptyStateCard: {
    padding: 28,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  emptyStateTitle: {
    fontSize: 15.5,
    lineHeight: 21,
  },
  emptyStateSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  resetButton: {
    marginTop: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  resetButtonText: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  fabContainer: {
    position: 'absolute',
    left: 18,
    zIndex: 40,
  },
  fabButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.94 }],
  },
});
