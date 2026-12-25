import React from 'react';
import { View, TextInput, Pressable, Text, StyleSheet } from 'react-native';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { Colors, Fonts, BorderRadius } from '../../constants/theme';
import { LifeDomain, TaskPriority } from '../../types';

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
  { key: 'all', label: 'All Domains' },
  { key: 'work', label: 'Work' },
  { key: 'personal', label: 'Personal' },
  { key: 'finance', label: 'Finance' },
  { key: 'health', label: 'Health' },
  { key: 'growth', label: 'Growth' },
];

const PRIORITY_OPTIONS: { key: TaskPriority | 'all'; label: string }[] = [
  { key: 'all', label: 'All Priorities' },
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
  const hasActiveSubFilter = selectedDomain !== 'all' || selectedPriority !== 'all';

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        {/* Search Input Box */}
        <View testID="lifeos-input-group" style={styles.inputContainer}>
          <Search
            size={17}
            color={Colors.outline}
            strokeWidth={2}
            style={styles.searchIcon}
          />
          <TextInput
            value={searchQuery}
            onChangeText={onSearchChange}
            placeholder="Search tasks, tags, projects..."
            placeholderTextColor={Colors.outline}
            style={styles.input}
            returnKeyType="search"
            accessibilityLabel="Search tasks, tags, projects"
          />
          {searchQuery.length > 0 && (
            <Pressable
              onPress={() => onSearchChange('')}
              hitSlop={8}
              style={styles.clearBtn}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <X size={15} color={Colors.outline} strokeWidth={2.2} />
            </Pressable>
          )}
        </View>

        {/* Tune / Filter Button */}
        <Pressable
          onPress={onToggleAdvancedFilters}
          style={({ pressed }) => [
            styles.filterButton,
            (showAdvancedFilters || hasActiveSubFilter) && styles.filterButtonActive,
            pressed && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ expanded: showAdvancedFilters }}
          accessibilityLabel="Filter tasks by category or priority"
          hitSlop={8}
        >
          <SlidersHorizontal
            size={19}
            color={
              showAdvancedFilters || hasActiveSubFilter
                ? Colors.onPrimary
                : Colors.onSurfaceVariant
            }
            strokeWidth={2}
          />
        </Pressable>
      </View>

      {/* Expandable Domain & Priority Chip Drawer when Tune is Toggled */}
      {showAdvancedFilters && (
        <View style={styles.drawer}>
          <View style={styles.chipRow}>
            {DOMAIN_OPTIONS.map((opt) => {
              const isSelected = selectedDomain === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => onSelectDomain(opt.key)}
                  style={[styles.chip, isSelected && styles.chipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Filter domain: ${opt.label}`}
                  hitSlop={6}
                >
                  <Text
                    style={[styles.chipText, isSelected && styles.chipTextActive]}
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
                  style={[styles.chip, isSelected && styles.chipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Filter priority: ${opt.label}`}
                  hitSlop={6}
                >
                  <Text
                    style={[styles.chipText, isSelected && styles.chipTextActive]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputContainer: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(193, 200, 196, 0.35)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  searchIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: 14,
    color: Colors.onSurface,
    paddingVertical: 0,
  },
  clearBtn: {
    padding: 2,
    marginLeft: 4,
  },
  filterButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(193, 200, 196, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  filterButtonActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  buttonPressed: {
    transform: [{ scale: 0.96 }],
  },
  drawer: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerLow,
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  chipText: {
    fontFamily: Fonts.medium,
    fontSize: 11,
    color: Colors.onSurfaceVariant,
  },
  chipTextActive: {
    color: Colors.onPrimary,
  },
});
