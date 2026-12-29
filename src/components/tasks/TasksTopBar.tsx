import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { CheckCircle2, Plus, Search, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';

export interface TasksTopBarProps {
  searchOpen?: boolean;
  hasActiveFilter?: boolean;
  onToggleSearch?: () => void;
  onAddTask?: () => void;
}

/**
 * Compact Apple-style floating header pill for Tasks & Routines.
 * Unifies screen title, live completion progress, expandable search toggle,
 * and desktop quick-add CTA without stacking multiple header rows.
 */
export const TasksTopBar: React.FC<TasksTopBarProps> = ({
  searchOpen = false,
  hasActiveFilter = false,
  onToggleSearch,
  onAddTask,
}) => {
  const { completedTasksCount, totalTasksCount } = useLifeOS();
  const { colors, fonts, radii, shadows, typography, isDesktop } = useTheme();

  const allDone = totalTasksCount > 0 && completedTasksCount >= totalTasksCount;
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="tasks-top-bar"
      style={[
        styles.pillCard,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.pill,
        },
      ]}
    >
      {/* Left: Clean Monochrome Icon + Title & Progress */}
      <View style={styles.leftRow}>
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: allDone ? colors.success : colors.accentCyan },
          ]}
        >
          <CheckCircle2
            size={18}
            color={allDone ? '#FFFFFF' : colors.onAccentCyan}
            strokeWidth={2.2}
          />
        </View>
        <View style={styles.titleCol}>
          <Text
            numberOfLines={1}
            style={[styles.title, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
          >
            Tasks & Routines
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.subtitle,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {completedTasksCount} of {totalTasksCount} complete today
          </Text>
        </View>
      </View>

      {/* Right: Search Toggle + Desktop New Task Pill */}
      <View style={styles.rightRow}>
        {onToggleSearch ? (
          <Pressable
            testID="tasks-search-toggle"
            onPress={onToggleSearch}
            style={({ pressed }) => [
              styles.searchBtn,
              {
                backgroundColor:
                  searchOpen || hasActiveFilter ? colors.accentCyan : colors.surfaceSecondary,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={searchOpen ? 'Close search and filters' : 'Search and filter tasks'}
            hitSlop={8}
          >
            {searchOpen ? (
              <X size={16} color={colors.onAccentCyan} strokeWidth={2.2} />
            ) : (
              <Search
                size={16}
                color={hasActiveFilter ? colors.onAccentCyan : colors.textPrimary}
                strokeWidth={2}
              />
            )}
          </Pressable>
        ) : null}

        {isDesktop && onAddTask ? (
          <SpotlightAnchor id="tasks-desktop-add-btn">
            <Pressable
              testID="tasks-desktop-add-btn"
              onPress={onAddTask}
              style={({ pressed }) => [
                styles.desktopAddBtn,
                {
                  backgroundColor: colors.accentCyan,
                  borderRadius: radii.pill,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Add new task"
            >
              <Plus size={15} color={colors.onAccentCyan} strokeWidth={2.4} />
              <Text
                style={[
                  styles.desktopAddLabel,
                  { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                ]}
              >
                New task
              </Text>
            </Pressable>
          </SpotlightAnchor>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  pillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    marginBottom: 14,
    gap: 10,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  desktopAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  desktopAddLabel: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.95 }],
  },
});
