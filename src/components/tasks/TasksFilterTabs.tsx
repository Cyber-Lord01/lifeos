import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLifeOS } from '../../context/LifeOSContext';
import { SlidingSegmentedControl } from '../ui/MotionPrimitives';

export type TaskFilterTab = 'today' | 'upcoming' | 'completed';

interface TasksFilterTabsProps {
  activeTab: TaskFilterTab;
  onSelectTab: (tab: TaskFilterTab) => void;
}

export const TasksFilterTabs: React.FC<TasksFilterTabsProps> = ({
  activeTab,
  onSelectTab,
}) => {
  const {
    remainingTodayCount,
    upcomingTasksCount,
    completedHistoryCount,
  } = useLifeOS();

  const options = useMemo(
    () => [
      { key: 'today' as const, label: `Today (${remainingTodayCount})` },
      { key: 'upcoming' as const, label: `Upcoming (${upcomingTasksCount})` },
      { key: 'completed' as const, label: `Done (${completedHistoryCount})` },
    ],
    [remainingTodayCount, upcomingTasksCount, completedHistoryCount]
  );

  return (
    <View style={styles.container}>
      <SlidingSegmentedControl
        testID="tasks-filter-segmented"
        options={options}
        value={activeTab}
        onChange={onSelectTab}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
});
