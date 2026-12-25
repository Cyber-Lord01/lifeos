import React, { useState, useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sunrise, Sun, Moon, Plus, CalendarClock, CheckCircle2 } from 'lucide-react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { TasksTopBar } from '../../components/tasks/TasksTopBar';
import { TasksHeaderSection } from '../../components/tasks/TasksHeaderSection';
import { TasksSearchBar } from '../../components/tasks/TasksSearchBar';
import { DailyMomentumCard } from '../../components/tasks/DailyMomentumCard';
import { TasksFilterTabs, TaskFilterTab } from '../../components/tasks/TasksFilterTabs';
import { TaskItemCard } from '../../components/tasks/TaskItemCard';
import { MindfulInspirationBanner } from '../../components/tasks/MindfulInspirationBanner';
import { TaskEditorModal } from '../../components/tasks/TaskEditorModal';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { useTheme } from '../../context/ThemeContext';
import { getFloatingControlBottom } from '../../components/navigation/navConfig';
import { Task, LifeDomain, TaskPriority } from '../../types';

export default function TasksScreen() {
  const insets = useSafeAreaInsets();
  const { isDesktop } = useTheme();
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
  const [searchQuery, setSearchQuery] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedDomain, setSelectedDomain] = useState<LifeDomain | 'all'>('all');
  const [selectedPriority, setSelectedPriority] = useState<TaskPriority | 'all'>('all');

  const [editorVisible, setEditorVisible] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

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

  // Today sections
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

  return (
    <View style={styles.root}>
      <ScreenContainer contentContainerStyle={styles.scrollContent}>
        {/* 1. Top Application Bar */}
        <TasksTopBar />

        {/* 2. Header Title & Subtitle Info */}
        <TasksHeaderSection />

        {/* 3. Search & Filter Controls */}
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

        {/* 4. Progress Summary Card (Daily Momentum) */}
        <DailyMomentumCard />

        {/* 5. Filter Pill Switcher (Today / Upcoming / Completed) */}
        <TasksFilterTabs activeTab={activeTab} onSelectTab={setActiveTab} />

        {/* 6. Task Lists & Ritual Sections */}
        {activeTab === 'today' && (
          <>
            {/* SECTION: Morning (Completed Ritual) */}
            {morningTasks.length > 0 && (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleGroup}>
                    <Sunrise size={16} color={Colors.secondary} strokeWidth={2} />
                    <Text style={styles.sectionHeaderMuted}>MORNING</Text>
                  </View>
                  <Text
                    style={
                      morningPendingCount === 0
                        ? styles.sectionBadgeMuted
                        : styles.sectionBadgePrimary
                    }
                  >
                    {morningPendingCount === 0
                      ? 'All completed'
                      : `${morningPendingCount} Pending`}
                  </Text>
                </View>

                <View style={styles.cardsStack}>
                  {morningTasks.map((task) => (
                    <TaskItemCard
                      key={task.id}
                      task={task}
                      onToggle={toggleTask}
                      onPressEdit={openEditTaskModal}
                      isMorningRitualVariant={true}
                    />
                  ))}
                </View>
              </View>
            )}

            {/* SECTION: Afternoon Priority */}
            {afternoonTasks.length > 0 && (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleGroup}>
                    <Sun size={16} color={Colors.primary} strokeWidth={2.2} />
                    <Text style={styles.sectionHeaderDark}>AFTERNOON PRIORITY</Text>
                  </View>
                  <Text
                    style={
                      afternoonPendingCount === 0
                        ? styles.sectionBadgeMuted
                        : styles.sectionBadgePrimary
                    }
                  >
                    {afternoonPendingCount === 0
                      ? 'All completed'
                      : `${afternoonPendingCount} Pending`}
                  </Text>
                </View>

                <View style={styles.cardsStack}>
                  {afternoonTasks.map((task) => (
                    <TaskItemCard
                      key={task.id}
                      task={task}
                      onToggle={toggleTask}
                      onPressEdit={openEditTaskModal}
                    />
                  ))}
                </View>
              </View>
            )}

            {/* SECTION: Evening Routine */}
            {eveningTasks.length > 0 && (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleGroup}>
                    <Moon size={15} color={Colors.secondary} strokeWidth={2} />
                    <Text style={styles.sectionHeaderMuted}>EVENING</Text>
                  </View>
                  <Text style={styles.sectionBadgeMuted}>
                    {eveningPendingCount === 0
                      ? 'Completed'
                      : `${eveningTasks.length} Routine${eveningTasks.length > 1 ? 's' : ''}`}
                  </Text>
                </View>

                <View style={styles.cardsStack}>
                  {eveningTasks.map((task) => (
                    <TaskItemCard
                      key={task.id}
                      task={task}
                      onToggle={toggleTask}
                      onPressEdit={openEditTaskModal}
                    />
                  ))}
                </View>
              </View>
            )}
          </>
        )}

        {/* UPCOMING TAB VIEW */}
        {activeTab === 'upcoming' && upcomingViewTasks.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <CalendarClock size={16} color={Colors.primary} strokeWidth={2} />
                <Text style={styles.sectionHeaderDark}>ACTIVE & UPCOMING</Text>
              </View>
              <Text style={styles.sectionBadgePrimary}>
                {upcomingViewTasks.length} Scheduled
              </Text>
            </View>

            <View style={styles.cardsStack}>
              {upcomingViewTasks.map((task) => (
                <TaskItemCard
                  key={task.id}
                  task={task}
                  onToggle={toggleTask}
                  onPressEdit={openEditTaskModal}
                />
              ))}
            </View>
          </View>
        )}

        {/* COMPLETED TAB VIEW */}
        {activeTab === 'completed' && completedViewTasks.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <CheckCircle2 size={16} color={Colors.secondary} strokeWidth={2} />
                <Text style={styles.sectionHeaderMuted}>COMPLETED RITUALS & TASKS</Text>
              </View>
              <Text style={styles.sectionBadgeMuted}>
                {completedViewTasks.length} Done
              </Text>
            </View>

            <View style={styles.cardsStack}>
              {completedViewTasks.map((task) => (
                <TaskItemCard
                  key={task.id}
                  task={task}
                  onToggle={toggleTask}
                  onPressEdit={openEditTaskModal}
                  isMorningRitualVariant={task.ritualTime === 'morning'}
                />
              ))}
            </View>
          </View>
        )}

        {/* Empty State */}
        {isEmptyState && (
          <View style={styles.emptyStateCard}>
            <Text style={styles.emptyStateTitle}>No matching tasks found</Text>
            <Text style={styles.emptyStateSubtitle}>
              Your schedule is clear for this view, or try adjusting your search filters.
            </Text>
            {hasSearchOrSubFilter && (
              <Pressable onPress={resetAllFilters} style={styles.resetButton}>
                <Text style={styles.resetButtonText}>Reset filters</Text>
              </Pressable>
            )}
          </View>
        )}

        {/* 7. Ambient Mindful Inspiration Note */}
        <MindfulInspirationBanner />
      </ScreenContainer>

      {/* Primary Floating Action Button (+ New Task) on Bottom-Left */}
      <View style={[styles.newTaskFabContainer, { bottom: fabBottom }]}>
        <Pressable
          onPress={openNewTaskModal}
          style={({ pressed }) => [
            styles.newTaskFab,
            pressed && styles.newTaskFabPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Create New Task"
          hitSlop={8}
        >
          <Plus size={20} color={Colors.onPrimary} strokeWidth={2.4} />
          <Text style={styles.newTaskFabLabel}>New Task</Text>
        </Pressable>
      </View>

      {/* Floating Copilot Trigger on Bottom-Right */}
      <FloatingCopilotPill />

      {/* Task Creation & Editing Modal */}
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
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 76,
  },
  sectionBlock: {
    marginTop: 42,
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionHeaderMuted: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.7,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  sectionHeaderDark: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.7,
    color: Colors.onSurface,
    textTransform: 'uppercase',
  },
  sectionBadgeMuted: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  sectionBadgePrimary: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
  },
  cardsStack: {
    gap: 18,
  },
  emptyStateCard: {
    marginTop: 24,
    padding: 24,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    gap: 6,
  },
  emptyStateTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    color: Colors.onSurface,
  },
  emptyStateSubtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 18,
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
  },
  resetButton: {
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  resetButtonText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    color: Colors.primary,
  },
  newTaskFabContainer: {
    position: 'absolute',
    bottom: 88,
    left: Spacing.lg,
    zIndex: 40,
  },
  newTaskFab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 14,
    elevation: 6,
  },
  newTaskFabPressed: {
    transform: [{ scale: 0.96 }],
    backgroundColor: Colors.primaryContainer,
  },
  newTaskFabLabel: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    lineHeight: 18,
    color: Colors.onPrimary,
    paddingRight: 2,
  },
});
