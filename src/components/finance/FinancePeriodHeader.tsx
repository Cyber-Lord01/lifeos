import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Calendar, ChevronDown, Check } from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';

export type FinanceMonthKey = '2024-10' | '2024-09' | '2024-08';

export const FINANCE_MONTH_OPTIONS: Array<{
  key: FinanceMonthKey;
  label: string;
  cycleRangeLabel: string;
  daysLeftLabel: string;
}> = [
  {
    key: '2024-10',
    label: 'October 2024',
    cycleRangeLabel: 'Oct 1 – Oct 28 spending velocity',
    daysLeftLabel: '7 days left in cycle',
  },
  {
    key: '2024-09',
    label: 'September 2024',
    cycleRangeLabel: 'Sep 1 – Sep 30 spending velocity',
    daysLeftLabel: 'Cycle completed',
  },
  {
    key: '2024-08',
    label: 'August 2024',
    cycleRangeLabel: 'Aug 1 – Aug 31 spending velocity',
    daysLeftLabel: 'No activity recorded',
  },
];

interface FinancePeriodHeaderProps {
  selectedMonth: FinanceMonthKey;
  onSelectMonth: (month: FinanceMonthKey) => void;
}

export const FinancePeriodHeader: React.FC<FinancePeriodHeaderProps> = ({
  selectedMonth,
  onSelectMonth,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const currentMeta =
    FINANCE_MONTH_OPTIONS.find((m) => m.key === selectedMonth) ||
    FINANCE_MONTH_OPTIONS[0];

  return (
    <View style={styles.wrapper}>
      <View style={styles.headerRow}>
        <View style={styles.titleStack}>
          <Text style={styles.overline}>CASH FLOW & BUDGET</Text>
          <Text style={styles.headline}>Financial Rhythm</Text>
        </View>

        <Pressable
          onPress={() => setDropdownOpen((prev) => !prev)}
          style={({ pressed }) => [
            styles.monthDropdownPill,
            pressed && styles.pillPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ expanded: dropdownOpen }}
          accessibilityLabel={`Selected month ${currentMeta.label}. Tap to switch month`}
          hitSlop={8}
        >
          <Calendar size={15} color={Colors.primary} strokeWidth={2.1} />
          <Text style={styles.monthPillText}>{currentMeta.label}</Text>
          <ChevronDown
            size={15}
            color={Colors.onSurfaceVariant}
            strokeWidth={2.2}
          />
        </Pressable>
      </View>

      {dropdownOpen && (
        <View style={styles.dropdownMenu}>
          {FINANCE_MONTH_OPTIONS.map((option) => {
            const isSelected = option.key === selectedMonth;
            return (
              <Pressable
                key={option.key}
                onPress={() => {
                  onSelectMonth(option.key);
                  setDropdownOpen(false);
                }}
                style={[
                  styles.dropdownItem,
                  isSelected && styles.dropdownItemActive,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`Select period: ${option.label}`}
                hitSlop={6}
              >
                <Text
                  style={[
                    styles.dropdownItemText,
                    isSelected && styles.dropdownItemTextActive,
                  ]}
                >
                  {option.label}
                </Text>
                {isSelected && (
                  <Check size={14} color={Colors.primary} strokeWidth={2.4} />
                )}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 20,
    paddingTop: 8,
    position: 'relative',
    zIndex: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleStack: {
    flex: 1,
    paddingRight: 8,
  },
  overline: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.8,
    color: Colors.secondary,
    textTransform: 'uppercase',
  },
  headline: {
    fontFamily: FontFamily.semiBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: Colors.onSurface,
    marginTop: 1,
  },
  monthDropdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(229, 232, 243, 0.85)', // surface-container-high/80
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  monthPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  pillPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.98 }],
  },
  dropdownMenu: {
    marginTop: 8,
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 14,
    padding: 6,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.35)',
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  dropdownItemActive: {
    backgroundColor: Colors.secondaryContainer,
  },
  dropdownItemText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    color: Colors.onSurfaceVariant,
  },
  dropdownItemTextActive: {
    fontFamily: FontFamily.semiBold,
    color: Colors.onSurface,
  },
});
