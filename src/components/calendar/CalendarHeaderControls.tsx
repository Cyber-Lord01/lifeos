import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SlidingSegmentedControl } from '../ui/MotionPrimitives';

export type CalendarViewMode = 'month' | 'week' | 'day';

interface CalendarHeaderControlsProps {
  headerTitle?: string;
  viewMode: CalendarViewMode;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  onTodayPress?: () => void;
  onAddEventPress?: () => void;
  onSelectViewMode: (mode: CalendarViewMode) => void;
}

const VIEW_OPTIONS: readonly { key: CalendarViewMode; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
];

/**
 * Spring sliding segmented control for switching between Day, Week, and Month views.
 */
export const CalendarHeaderControls: React.FC<CalendarHeaderControlsProps> = ({
  viewMode,
  onSelectViewMode,
}) => {
  return (
    <View style={styles.container}>
      <SlidingSegmentedControl
        testID="calendar-view-segmented"
        options={VIEW_OPTIONS}
        value={viewMode}
        onChange={onSelectViewMode}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 14,
  },
});
