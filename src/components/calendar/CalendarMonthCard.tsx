import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { CalendarEvent } from '../../types';
import { CalendarViewMode } from './CalendarHeaderControls';
import {
  CalendarGridCell,
  buildDynamicMonthGrid,
  WEEKDAY_HEADERS_MONDAY_FIRST,
  DOT_WORK,
  DOT_PRODUCT,
  DOT_HEALTH,
  DOT_FINANCE,
} from '../../utils/dateUtils';

interface CalendarMonthCardProps {
  monthKey: string; // e.g. "2024-10" or any "YYYY-MM"
  selectedDate: string; // YYYY-MM-DD
  viewMode: CalendarViewMode;
  events: CalendarEvent[];
  onSelectDate: (dateStr: string) => void;
}

export const CalendarMonthCard: React.FC<CalendarMonthCardProps> = ({
  monthKey,
  selectedDate,
  viewMode,
  events,
  onSelectDate,
}) => {
  const allCells = buildDynamicMonthGrid(monthKey, events);

  // Group cells into 7-day rows
  const allRows: CalendarGridCell[][] = [];
  for (let i = 0; i < allCells.length; i += 7) {
    allRows.push(allCells.slice(i, i + 7));
  }

  // In 'week' or 'day' view mode, display only the 7-day row containing the selectedDate
  const visibleRows =
    viewMode === 'month'
      ? allRows
      : allRows.filter((row) => row.some((c) => c.dateStr === selectedDate)).length > 0
      ? allRows.filter((row) => row.some((c) => c.dateStr === selectedDate))
      : [allRows[0] || []];

  return (
    <View style={styles.outerWrap}>
      <View style={styles.card}>
        {/* Weekday Column Headers (Monday to Sunday) */}
        <View style={styles.weekdayHeaderRow}>
          {WEEKDAY_HEADERS_MONDAY_FIRST.map((letter, idx) => (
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
                    accessibilityLabel={`Date ${cell.dateStr}${isSelected ? ', selected' : ''}`}
                    accessibilityState={{ selected: isSelected }}
                    hitSlop={4}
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

        {/* Category Micro-Legend Footer (rendered in month view) */}
        {viewMode === 'month' && (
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
        )}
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
