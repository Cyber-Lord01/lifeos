import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { Colors, Fonts, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';

export const DailyMomentumCard: React.FC = () => {
  const {
    completedTasksCount,
    totalTasksCount,
    remainingTodayCount,
    momentumPercentage,
  } = useLifeOS();

  const primaryWidth = Math.min(100, Math.max(0, momentumPercentage));
  const secondaryWidth = Math.max(0, Math.min(100 - primaryWidth, 18));

  return (
    <View style={styles.card}>
      {/* Top Row: Label & Percentage */}
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <View style={styles.pulseDot} />
          <Text style={styles.titleText}>Daily Momentum</Text>
        </View>
        <Text style={styles.percentText}>{momentumPercentage}% Done</Text>
      </View>

      {/* Segmented Progress Bar */}
      <View style={styles.track}>
        {primaryWidth > 0 && (
          <View
            style={[
              styles.primaryFill,
              { width: `${primaryWidth}%` },
            ]}
          />
        )}
        {secondaryWidth > 0 && (
          <View
            style={[
              styles.secondaryFill,
              { width: `${secondaryWidth}%` },
            ]}
          />
        )}
      </View>

      {/* Bottom Row: Remaining & Counter */}
      <View style={styles.bottomRow}>
        <View style={styles.remainingRow}>
          <CheckCircle2 size={14} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.remainingText}>
            {remainingTodayCount} task{remainingTodayCount === 1 ? '' : 's'} remaining for today
          </Text>
        </View>
        <Text style={styles.counterText}>
          {completedTasksCount} of {totalTasksCount} completed
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    marginTop: 22,
    padding: 18,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(193, 200, 196, 0.25)',
    gap: 10,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  titleText: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
    lineHeight: 18,
    color: Colors.onSurface,
  },
  percentText: {
    fontFamily: Fonts.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.primary,
  },
  track: {
    width: '100%',
    height: 10,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerHigh,
    padding: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    overflow: 'hidden',
  },
  primaryFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
  secondaryFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondary,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  remainingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  remainingText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  counterText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.2,
    color: Colors.tertiary,
  },
});
