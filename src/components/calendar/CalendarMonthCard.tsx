import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { CalendarEvent } from '../../types';
import { CalendarViewMode } from './CalendarHeaderControls';
import {
  CalendarGridCell,
  buildDynamicMonthGrid,
  getTodayIsoDate,
  WEEKDAY_HEADERS_MONDAY_FIRST,
} from '../../utils/dateUtils';

const HAS_ANIMATED = Boolean(Animated && typeof Animated.Value === 'function' && Animated.View);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CalendarMonthCardProps {
  monthKey: string; // YYYY-MM
  selectedDate: string; // YYYY-MM-DD
  viewMode: CalendarViewMode;
  events: CalendarEvent[];
  onSelectDate: (dateStr: string) => void;
}

/**
 * Sculpted 26px Apple Studio date picker card.
 * - Day / Week mode: compact 7-day strip with a spring-sliding active date circle.
 * - Month mode: full month grid with tabular numerals and quiet event dots.
 */
export const CalendarMonthCard: React.FC<CalendarMonthCardProps> = ({
  monthKey,
  selectedDate,
  viewMode,
  events,
  onSelectDate,
}) => {
  const { colors, fonts, radii, shadows, typography, prefersReducedMotion } = useTheme();
  const todayStr = getTodayIsoDate();
  const allCells = buildDynamicMonthGrid(monthKey, events);

  // Group cells into 7-day rows
  const allRows: CalendarGridCell[][] = [];
  for (let i = 0; i < allCells.length; i += 7) {
    allRows.push(allCells.slice(i, i + 7));
  }

  const isStripMode = viewMode !== 'month';
  const visibleRows = isStripMode
    ? allRows.filter((row) => row.some((c) => c.dateStr === selectedDate)).length > 0
      ? allRows.filter((row) => row.some((c) => c.dateStr === selectedDate))
      : [allRows[0] || []]
    : allRows;

  // Spring-sliding active date circle for compact 7-day strip mode
  const [stripCellLayouts, setStripCellLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const activeCircleX = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const initializedRef = useRef(false);

  const selectedLayout = isStripMode ? stripCellLayouts[selectedDate] : undefined;

  useEffect(() => {
    if (!isStripMode || !selectedLayout || !activeCircleX.current) return;
    const targetX = selectedLayout.x + (selectedLayout.width - 34) / 2;
    if (!initializedRef.current || prefersReducedMotion) {
      activeCircleX.current.setValue(targetX);
      initializedRef.current = true;
      return;
    }
    Animated.spring(activeCircleX.current, {
      toValue: targetX,
      stiffness: 300,
      damping: 24,
      mass: 0.82,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [isStripMode, selectedLayout, prefersReducedMotion]);

  const handleStripCellLayout = (dateStr: string) => (event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    setStripCellLayouts((prev) => {
      if (prev[dateStr] && Math.abs(prev[dateStr].x - x) < 0.5 && Math.abs(prev[dateStr].width - width) < 0.5) {
        return prev;
      }
      return { ...prev, [dateStr]: { x, width } };
    });
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="calendar-month-card"
      style={[
        styles.card,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
          borderRadius: radii.card,
        },
      ]}
    >
      {/* Weekday Column Headers (Monday to Sunday) */}
      <View style={styles.weekdayHeaderRow}>
        {WEEKDAY_HEADERS_MONDAY_FIRST.map((letter, idx) => (
          <View key={`${letter}-${idx}`} style={styles.weekdayCell}>
            <Text
              style={[
                styles.weekdayText,
                { fontFamily: fonts.medium, color: colors.textMuted },
              ]}
            >
              {letter}
            </Text>
          </View>
        ))}
      </View>

      {/* Date Matrix (7-day strip or full Month grid) */}
      <View style={styles.matrixContainer}>
        {visibleRows.map((row, rIdx) => (
          <View key={`row-${rIdx}`} style={styles.weekRow}>
            {/* Spring-sliding active circle indicator in compact 7-day strip mode */}
            {isStripMode && HAS_ANIMATED && selectedLayout && activeCircleX.current ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.slidingActiveCircle,
                  shadows.subtle,
                  {
                    backgroundColor: colors.accentCyan,
                    transform: [{ translateX: activeCircleX.current }],
                  },
                ]}
              />
            ) : null}

            {row.map((cell) => {
              const isSelected = cell.dateStr === selectedDate;
              const isToday = cell.dateStr === todayStr;
              const showStaticSelectedBg = isSelected && (!isStripMode || !selectedLayout || !HAS_ANIMATED);

              return (
                <Pressable
                  key={cell.dateStr}
                  testID={`calendar-day-${cell.dateStr}`}
                  onLayout={isStripMode ? handleStripCellLayout(cell.dateStr) : undefined}
                  onPress={() => onSelectDate(cell.dateStr)}
                  style={[
                    styles.dayCell,
                    !cell.inCurrentMonth && !isSelected && styles.dayCellMuted,
                    webPointer,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Date ${cell.dateStr}${isSelected ? ', selected' : ''}`}
                  accessibilityState={{ selected: isSelected }}
                  hitSlop={4}
                >
                  <View
                    style={[
                      styles.dayNumberCircle,
                      showStaticSelectedBg
                        ? { backgroundColor: colors.accentCyan }
                        : isToday && !isSelected
                          ? { borderWidth: 1.5, borderColor: colors.accentBlue }
                          : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayNumberText,
                        typography.tabular,
                        {
                          fontFamily: isSelected || isToday ? fonts.semiBold : fonts.medium,
                          color: isSelected
                            ? colors.onAccentCyan
                            : isToday
                              ? colors.accentBlue
                              : !cell.inCurrentMonth
                                ? colors.textMuted
                                : colors.textPrimary,
                        },
                      ]}
                    >
                      {cell.dayNumber}
                    </Text>
                  </View>

                  {/* Subtle Event Indicator Dots (capped at 3) */}
                  <View style={styles.dotsRow}>
                    {cell.dots.slice(0, 3).map((_, dIdx) => (
                      <View
                        key={`${cell.dateStr}-dot-${dIdx}`}
                        style={[
                          styles.dot,
                          {
                            backgroundColor: isSelected
                              ? colors.accentBlue
                              : dIdx === 0
                                ? colors.accentBlue
                                : colors.textMuted,
                          },
                        ]}
                      />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 14,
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
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.4,
  },
  matrixContainer: {
    gap: 4,
  },
  weekRow: {
    flexDirection: 'row',
    position: 'relative',
  },
  slidingActiveCircle: {
    position: 'absolute',
    top: 2,
    left: 0,
    width: 34,
    height: 34,
    borderRadius: 17,
    zIndex: 0,
  },
  dayCell: {
    flex: 1,
    height: 46,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 2,
    zIndex: 1,
  },
  dayCellMuted: {
    opacity: 0.35,
  },
  dayNumberCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumberText: {
    fontSize: 14.5,
    lineHeight: 18,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    marginTop: 3,
    minHeight: 5,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
});
