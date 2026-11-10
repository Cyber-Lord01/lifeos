import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { CalendarEvent } from '../../types';
import { CalendarViewMode } from './CalendarHeaderControls';

export interface CalendarGridCell {
  dateStr: string; // YYYY-MM-DD
  dayNumber: number;
  inCurrentMonth: boolean;
  dots: string[]; // Hex colors
}

interface CalendarMonthCardProps {
  monthKey: '2024-09' | '2024-10' | '2024-11';
  selectedDate: string; // YYYY-MM-DD
  viewMode: CalendarViewMode;
  events: CalendarEvent[];
  onSelectDate: (dateStr: string) => void;
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// Exact Stitch category dot colors
const DOT_WORK = '#48615A';      // bg-primary
const DOT_PRODUCT = '#607A72';   // bg-primary-container
const DOT_HEALTH = '#52625A';    // bg-secondary
const DOT_FINANCE = '#5C5B66';   // bg-tertiary

// Exact Stitch October 2024 baseline dot map (supplemented dynamically by user-created events)
const OCTOBER_BASE_DOTS: Record<string, string[]> = {
  '2024-10-01': [DOT_WORK],
  '2024-10-02': [DOT_HEALTH],
  '2024-10-03': [DOT_PRODUCT, DOT_HEALTH],
  '2024-10-04': [DOT_FINANCE],
  '2024-10-06': [DOT_HEALTH],
  '2024-10-07': [DOT_WORK],
  '2024-10-08': [DOT_PRODUCT],
  '2024-10-09': [DOT_HEALTH, DOT_FINANCE],
  '2024-10-10': [DOT_WORK],
  '2024-10-11': [DOT_HEALTH],
  '2024-10-13': [DOT_HEALTH],
  '2024-10-14': [DOT_WORK],
  '2024-10-15': [DOT_FINANCE],
  '2024-10-16': [DOT_PRODUCT, DOT_HEALTH],
  '2024-10-17': [DOT_WORK],
  '2024-10-18': [DOT_HEALTH],
  '2024-10-21': [DOT_WORK],
  '2024-10-22': [DOT_HEALTH],
  '2024-10-23': [DOT_PRODUCT, DOT_FINANCE],
  '2024-10-24': [DOT_WORK, DOT_PRODUCT, DOT_HEALTH, DOT_FINANCE],
  '2024-10-25': [DOT_WORK],
  '2024-10-26': [DOT_HEALTH],
  '2024-10-28': [DOT_WORK],
  '2024-10-29': [DOT_HEALTH],
  '2024-10-30': [DOT_FINANCE],
  '2024-10-31': [DOT_WORK],
};

function getCategoryDotColor(category: CalendarEvent['category']): string {
  switch (category) {
    case 'work':
      return DOT_WORK;
    case 'product':
      return DOT_PRODUCT;
    case 'finance':
    case 'deep-work':
      return DOT_FINANCE;
    case 'health':
    case 'ritual':
    case 'personal':
    default:
      return DOT_HEALTH;
  }
}

function buildMonthGrid(
  monthKey: '2024-09' | '2024-10' | '2024-11',
  events: CalendarEvent[]
): CalendarGridCell[] {
  const rawCells: Array<{ dateStr: string; dayNumber: number; inCurrentMonth: boolean }> = [];

  if (monthKey === '2024-10') {
    // Sep 30 (Mon) + Oct 1..31 + Nov 1..3 = 35 cells (5 rows)
    rawCells.push({ dateStr: '2024-09-30', dayNumber: 30, inCurrentMonth: false });
    for (let d = 1; d <= 31; d++) {
      const ds = `2024-10-${String(d).padStart(2, '0')}`;
      rawCells.push({ dateStr: ds, dayNumber: d, inCurrentMonth: true });
    }
    for (let d = 1; d <= 3; d++) {
      const ds = `2024-11-${String(d).padStart(2, '0')}`;
      rawCells.push({ dateStr: ds, dayNumber: d, inCurrentMonth: false });
    }
  } else if (monthKey === '2024-09') {
    // Aug 26..31 (Mon..Sat) + Sep 1..29 = 35 cells
    for (let d = 26; d <= 31; d++) {
      rawCells.push({ dateStr: `2024-08-${d}`, dayNumber: d, inCurrentMonth: false });
    }
    for (let d = 1; d <= 29; d++) {
      const ds = `2024-09-${String(d).padStart(2, '0')}`;
      rawCells.push({ dateStr: ds, dayNumber: d, inCurrentMonth: true });
    }
  } else {
    // Oct 28..31 (Mon..Thu) + Nov 1..30 + Dec 1 = 35 cells
    for (let d = 28; d <= 31; d++) {
      rawCells.push({ dateStr: `2024-10-${d}`, dayNumber: d, inCurrentMonth: false });
    }
    for (let d = 1; d <= 30; d++) {
      const ds = `2024-11-${String(d).padStart(2, '0')}`;
      rawCells.push({ dateStr: ds, dayNumber: d, inCurrentMonth: true });
    }
    rawCells.push({ dateStr: '2024-12-01', dayNumber: 1, inCurrentMonth: false });
  }

  return rawCells.map((cell) => {
    const baseDots = cell.inCurrentMonth ? OCTOBER_BASE_DOTS[cell.dateStr] || [] : [];
    const dateEvents = events.filter((e) => e.date === cell.dateStr);
    const dynamicDots = dateEvents.map((e) => getCategoryDotColor(e.category));

    // Preserve Stitch's exact 4-dot array for 2024-10-24 unless more events are added
    let mergedDots: string[] = [];
    if (cell.dateStr === '2024-10-24' && dateEvents.length === 4) {
      mergedDots = [DOT_WORK, DOT_PRODUCT, DOT_HEALTH, DOT_FINANCE];
    } else if (baseDots.length > 0 && dateEvents.length === 0) {
      mergedDots = baseDots;
    } else if (dateEvents.length > 0) {
      mergedDots = dynamicDots.slice(0, 4);
    }

    return {
      ...cell,
      dots: mergedDots,
    };
  });
}

export const CalendarMonthCard: React.FC<CalendarMonthCardProps> = ({
  monthKey,
  selectedDate,
  viewMode,
  events,
  onSelectDate,
}) => {
  const allCells = buildMonthGrid(monthKey, events);

  // Split 35 cells into 5 rows of 7
  const allRows: CalendarGridCell[][] = [];
  for (let i = 0; i < allCells.length; i += 7) {
    allRows.push(allCells.slice(i, i + 7));
  }

  // In 'week' or 'day' mode, filter to the week row containing selectedDate (or row 3 for Oct 24)
  const visibleRows =
    viewMode === 'month'
      ? allRows
      : allRows.filter((row) => row.some((c) => c.dateStr === selectedDate)).length > 0
      ? allRows.filter((row) => row.some((c) => c.dateStr === selectedDate))
      : [allRows[3] || allRows[0]];

  return (
    <View style={styles.outerWrap}>
      <View style={styles.card}>
        {/* Weekday Column Headers */}
        <View style={styles.weekdayHeaderRow}>
          {WEEKDAY_HEADERS.map((letter, idx) => (
            <View key={`${letter}-${idx}`} style={styles.weekdayCell}>
              <Text style={styles.weekdayText}>{letter}</Text>
            </View>
          ))}
        </View>

        {/* Calendar Date Matrix */}
        <View style={styles.matrixContainer}>
          {visibleRows.map((row, rIdx) => (
            <View key={`row-${rIdx}`} style={styles.weekRow}>
              {row.map((cell) => {
                const isSelected = cell.dateStr === selectedDate;
                return (
                  <Pressable
                    key={cell.dateStr}
                    onPress={() => onSelectDate(cell.dateStr)}
                    style={[
                      styles.dayCell,
                      !cell.inCurrentMonth && !isSelected && styles.dayCellMuted,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Select date ${cell.dateStr}`}
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View
                      style={[
                        styles.dayNumberCircle,
                        isSelected && styles.dayNumberCircleSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayNumberText,
                          !cell.inCurrentMonth && styles.dayNumberTextMuted,
                          isSelected && styles.dayNumberTextSelected,
                        ]}
                      >
                        {cell.dayNumber}
                      </Text>
                    </View>

                    {/* Category Indicator Dots */}
                    <View style={styles.dotsRow}>
                      {cell.dots.map((dotColor, dIdx) => (
                        <View
                          key={`${cell.dateStr}-dot-${dIdx}`}
                          style={[styles.dot, { backgroundColor: dotColor }]}
                        />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        {/* Category Micro-Legend Footer */}
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: DOT_WORK }]} />
            <Text style={styles.legendText}>Work</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: DOT_PRODUCT }]} />
            <Text style={styles.legendText}>Product</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: DOT_FINANCE }]} />
            <Text style={styles.legendText}>Finance</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: DOT_HEALTH }]} />
            <Text style={styles.legendText}>Health</Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    paddingHorizontal: 20,
    marginTop: 8,
  },
  card: {
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.12)',
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  weekdayHeaderRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.8,
    color: Colors.outline, // #727876
    textTransform: 'uppercase',
  },
  matrixContainer: {
    gap: 4,
  },
  weekRow: {
    flexDirection: 'row',
  },
  dayCell: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 2,
    borderRadius: 12,
  },
  dayCellMuted: {
    opacity: 0.35,
  },
  dayNumberCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumberCircleSelected: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primary, // #48615A
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  dayNumberText: {
    fontFamily: FontFamily.medium,
    fontSize: 16,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  dayNumberTextMuted: {
    color: '#424846',
  },
  dayNumberTextSelected: {
    fontFamily: FontFamily.semiBold,
    color: '#FFFFFF',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5,
    marginTop: 2,
    minHeight: 5,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  legendRow: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceContainerLow, // #F1F3FE
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  legendText: {
    fontFamily: FontFamily.regular,
    fontSize: 10,
    lineHeight: 14,
    color: '#424846',
  },
});
