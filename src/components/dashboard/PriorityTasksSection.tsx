import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Clock } from 'lucide-react-native';
import { CheckboxButton } from '../common/CheckboxButton';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { Task } from '../../types';

export const PriorityTasksSection: React.FC = () => {
  const router = useRouter();
  const { priorityTasks, toggleTask } = useLifeOS();

  const formatDomainLabel = (domain: string) =>
    domain.charAt(0).toUpperCase() + domain.slice(1);

  const renderPriorityBadge = (task: Task) => {
    if (task.completed) return null;

    if (task.priority === 'high') {
      return (
        <View style={[styles.badge, styles.highPriorityBadge]}>
          <Text style={styles.highPriorityText}>High</Text>
        </View>
      );
    }

    return (
      <View style={[styles.badge, styles.mediumPriorityBadge]}>
        <Text style={styles.mediumPriorityText}>Medium</Text>
      </View>
    );
  };

  return (
    <View style={styles.section}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Text style={styles.sectionTitle}>Priority Tasks</Text>
          <View style={styles.titleDot} />
        </View>

        <Pressable
          onPress={() => router.push('/(tabs)/tasks' as any)}
          hitSlop={8}
          accessibilityRole="link"
          accessibilityLabel={`See all ${priorityTasks.length} priority tasks`}
        >
          <Text style={styles.seeAllLink}>See all ({priorityTasks.length})</Text>
        </Pressable>
      </View>

      {/* Task Cards List */}
      <View style={styles.listContainer}>
        {priorityTasks.map((task) => {
          const isCompleted = task.completed;

          return (
            <Pressable
              key={task.id}
              onPress={() => toggleTask(task.id)}
              style={({ pressed }) => [
                styles.taskCard,
                isCompleted && styles.taskCardCompleted,
                pressed && styles.cardPressed,
              ]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isCompleted }}
              accessibilityLabel={`${task.title}, priority ${task.priority}, ${isCompleted ? 'completed' : 'not completed'}`}
            >
              <CheckboxButton
                checked={isCompleted}
                onToggle={() => toggleTask(task.id)}
                accessibilityLabel={`Toggle ${task.title}`}
              />

              <View style={styles.taskContent}>
                <Text
                  style={[
                    styles.taskTitle,
                    isCompleted && styles.taskTitleCompleted,
                  ]}
                  numberOfLines={2}
                >
                  {task.title}
                </Text>

                <View style={styles.metaRow}>
                  {renderPriorityBadge(task)}

                  <View style={[styles.badge, styles.domainBadge]}>
                    <Text style={styles.domainText}>
                      {formatDomainLabel(task.domain)}
                    </Text>
                  </View>

                  {isCompleted ? (
                    <Text style={styles.completedTimeText}>
                      Completed {task.completedAt || '9:00 AM'}
                    </Text>
                  ) : (
                    task.timeSlot && (
                      <View style={styles.timeRow}>
                        <Clock
                          size={12}
                          color={
                            task.priority === 'high'
                              ? Colors.primary
                              : Colors.secondary
                          }
                          strokeWidth={2.2}
                        />
                        <Text style={styles.timeText}>{task.timeSlot}</Text>
                      </View>
                    )
                  )}
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginBottom: 42,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontFamily: Fonts.medium,
    fontSize: 18,
    lineHeight: 24,
    color: Colors.onSurface,
    letterSpacing: -0.1,
  },
  titleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  seeAllLink: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.primary,
  },
  listContainer: {
    gap: 18,
  },
  taskCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  taskCardCompleted: {
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    opacity: 0.78,
  },
  cardPressed: {
    transform: [{ scale: 0.99 }],
  },
  taskContent: {
    flex: 1,
    gap: 6,
  },
  taskTitle: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  taskTitleCompleted: {
    color: Colors.outline,
    textDecorationLine: 'line-through',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  highPriorityBadge: {
    backgroundColor: Colors.errorContainer,
  },
  highPriorityText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: '#93000A',
    letterSpacing: 0.3,
  },
  mediumPriorityBadge: {
    backgroundColor: Colors.secondaryContainer,
  },
  mediumPriorityText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
    letterSpacing: 0.3,
  },
  domainBadge: {
    backgroundColor: Colors.surfaceContainer,
  },
  domainText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  completedTimeText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
    textDecorationLine: 'line-through',
  },
});
