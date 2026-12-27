import React from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { LifeDomain, TaskPriority } from '../../types';
import { AnimatedDisclosure } from '../ui/MotionPrimitives';

interface TasksSearchBarProps {
  searchQuery: string;
  onSearchChange: (text: string) => void;
  showAdvancedFilters: boolean;
  onToggleAdvancedFilters: () => void;
  selectedDomain: LifeDomain | 'all';
  onSelectDomain: (domain: LifeDomain | 'all') => void;
  selectedPriority: TaskPriority | 'all';
  onSelectPriority: (priority: TaskPriority | 'all') => void;
}

const DOMAIN_OPTIONS: { key: LifeDomain | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'work', label: 'Work' },
  { key: 'personal', label: 'Personal' },
  { key: 'finance', label: 'Finance' },
  { key: 'health', label: 'Health' },
  { key: 'growth', label: 'Growth' },
];

const PRIORITY_OPTIONS: { key: TaskPriority | 'all'; label: string }[] = [
  { key: 'all', label: 'Any priority' },
  { key: 'urgent', label: 'Urgent' },
  { key: 'high', label: 'High' },
  { key: 'medium', label: 'Medium' },
  { key: 'low', label: 'Low' },
];

export const TasksSearchBar: React.FC<TasksSearchBarProps> = ({
  searchQuery,
  onSearchChange,
  showAdvancedFilters,
  onToggleAdvancedFilters,
  selectedDomain,
  onSelectDomain,
  selectedPriority,
  onSelectPriority,
}) => {
  const { colors, fonts, radii, shadows } = useTheme();
  const hasActiveSubFilter = selectedDomain !== 'all' || selectedPriority !== 'all';
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.row}>
        {/* Search Input Box */}
        <View
          testID="lifeos-input-group"
          style={[
            styles.inputContainer,
            {
              backgroundColor: colors.surfaceSecondary,
              borderRadius: radii.pill,
            },
          ]}
        >
          <Search size={16} color={colors.textMuted} strokeWidth={2} style={styles.searchIcon} />
          <TextInput
            value={searchQuery}
            onChangeText={onSearchChange}
            placeholder="Search tasks, tags, projects..."
            placeholderTextColor={colors.textMuted}
            style={[
              styles.input,
              {
                fontFamily: fonts.regular,
                color: colors.textPrimary,
              },
            ]}
            returnKeyType="search"
            accessibilityLabel="Search tasks, tags, projects"
          />
          {searchQuery.length > 0 ? (
            <Pressable
              onPress={() => onSearchChange('')}
              hitSlop={8}
              style={[styles.clearBtn, webPointer]}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <X size={14} color={colors.textMuted} strokeWidth={2.2} />
            </Pressable>
          ) : null}
        </View>

        {/* Filter Chips Drawer Toggle */}
        <Pressable
          onPress={onToggleAdvancedFilters}
          style={({ pressed }) => [
            styles.filterButton,
            {
              backgroundColor:
                showAdvancedFilters || hasActiveSubFilter
                  ? colors.accentCyan
                  : colors.surfaceSecondary,
            },
            webPointer,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ expanded: showAdvancedFilters }}
          accessibilityLabel="Filter tasks by category or priority"
          hitSlop={8}
        >
          <SlidersHorizontal
            size={16}
            color={
              showAdvancedFilters || hasActiveSubFilter
                ? colors.onAccentCyan
                : colors.textPrimary
            }
            strokeWidth={2}
          />
        </Pressable>
      </View>

      {/* Smooth Expandable Domain & Priority Filter Chips */}
      <AnimatedDisclosure open={showAdvancedFilters}>
        <View style={[styles.drawer, { borderTopColor: colors.borderSubtle }]}>
          <View style={styles.chipRow}>
            {DOMAIN_OPTIONS.map((opt) => {
              const isSelected = selectedDomain === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => onSelectDomain(opt.key)}
                  style={[
                    styles.chip,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: isSelected ? colors.accentCyan : colors.surfaceSecondary,
                    },
                    webPointer,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Filter domain: ${opt.label}`}
                  hitSlop={4}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        fontFamily: isSelected ? fonts.semiBold : fonts.medium,
                        color: isSelected ? colors.onAccentCyan : colors.textSecondary,
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.chipRow}>
            {PRIORITY_OPTIONS.map((opt) => {
              const isSelected = selectedPriority === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => onSelectPriority(opt.key)}
                  style={[
                    styles.chip,
                    {
                      borderRadius: radii.pill,
                      backgroundColor: isSelected ? colors.accentCyan : colors.surfaceSecondary,
                    },
                    webPointer,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Filter priority: ${opt.label}`}
                  hitSlop={4}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        fontFamily: isSelected ? fonts.semiBold : fonts.medium,
                        color: isSelected ? colors.onAccentCyan : colors.textSecondary,
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </AnimatedDisclosure>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 10,
    marginBottom: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: 14,
    minWidth: 0,
  },
  searchIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 18,
    minWidth: 0,
  },
  clearBtn: {
    padding: 4,
    marginLeft: 4,
  },
  filterButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawer: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  chipText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.95 }],
  },
});
