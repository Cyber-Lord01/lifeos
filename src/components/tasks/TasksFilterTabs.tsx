import React from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Colors, Fonts, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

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

  const tabs: { key: TaskFilterTab; label: string; count: number }[] = [
    { key: 'today', label: 'Today', count: remainingTodayCount },
    { key: 'upcoming', label: 'Upcoming', count: upcomingTasksCount },
    { key: 'completed', label: 'Completed', count: completedHistoryCount },
  ];

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {tabs.map((tab) => {
          const isSelected = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => onSelectTab(tab.key)}
              style={({ pressed }) => [
                styles.pill,
                isSelected ? styles.pillActive : styles.pillInactive,
                pressed && styles.pillPressed,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${tab.label}, ${tab.count} tasks`}
              hitSlop={8}
            >
              <Text
                style={[
                  styles.pillLabel,
                  isSelected ? styles.pillLabelActive : styles.pillLabelInactive,
                ]}
              >
                {tab.label}
              </Text>
              <View
                style={[
                  styles.countBadge,
                  isSelected ? styles.countBadgeActive : styles.countBadgeInactive,
                ]}
              >
                <Text
                  style={[
                    styles.countText,
                    isSelected ? styles.countTextActive : styles.countTextInactive,
                  ]}
                >
                  {tab.count}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 16,
  },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
  },
  pillActive: {
    backgroundColor: Colors.primary,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  pillInactive: {
    backgroundColor: Colors.surfaceContainerLow,
  },
  pillPressed: {
    transform: [{ scale: 0.96 }],
  },
  pillLabel: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  pillLabelActive: {
    color: Colors.onPrimary,
  },
  pillLabelInactive: {
    color: Colors.onSurfaceVariant,
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  countBadgeInactive: {
    backgroundColor: Colors.surfaceContainer,
  },
  countText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
  },
  countTextActive: {
    color: Colors.onPrimary,
  },
  countTextInactive: {
    color: Colors.secondary,
  },
});
