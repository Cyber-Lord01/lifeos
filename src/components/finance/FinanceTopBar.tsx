import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { ChevronLeft, ChevronRight, Plus, Wallet } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { FINANCE_MONTH_OPTIONS, FinanceMonthKey } from './FinancePeriodHeader';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';

export interface FinanceTopBarProps {
  selectedMonth?: FinanceMonthKey;
  onSelectMonth?: (month: FinanceMonthKey) => void;
  onAddPress?: () => void;
  addAccessibilityLabel?: string;
  onProfilePress?: () => void;
}

/**
 * Compact Apple Studio floating header pill for Finance.
 * Unifies Finance identity, month switcher (< Oct 2024 >), and contextual + action.
 */
export const FinanceTopBar: React.FC<FinanceTopBarProps> = ({
  selectedMonth = '2024-10',
  onSelectMonth,
  onAddPress,
  addAccessibilityLabel = 'Add transaction',
}) => {
  const { colors, fonts, radii, shadows } = useTheme();
  const currentIdx = Math.max(
    0,
    FINANCE_MONTH_OPTIONS.findIndex((m) => m.key === selectedMonth)
  );
  const currentMeta = FINANCE_MONTH_OPTIONS[currentIdx] || FINANCE_MONTH_OPTIONS[0];
  const canGoOlder = currentIdx < FINANCE_MONTH_OPTIONS.length - 1;
  const canGoNewer = currentIdx > 0;

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const handleOlder = () => {
    if (canGoOlder && onSelectMonth) {
      onSelectMonth(FINANCE_MONTH_OPTIONS[currentIdx + 1].key);
    }
  };

  const handleNewer = () => {
    if (canGoNewer && onSelectMonth) {
      onSelectMonth(FINANCE_MONTH_OPTIONS[currentIdx - 1].key);
    }
  };

  return (
    <View
      testID="finance-top-bar"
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
      {/* Left: Monochrome Wallet Icon + Active Month */}
      <View style={styles.leftGroup}>
        <View style={[styles.iconCircle, { backgroundColor: colors.accentCyan }]}>
          <Wallet size={16} color={colors.onAccentCyan} strokeWidth={2.2} />
        </View>
        <View style={styles.titleCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Finance
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.subtitle,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {currentMeta.label}
          </Text>
        </View>
      </View>

      {/* Right: Month Chevrons + Contextual + Add */}
      <View style={styles.rightGroup}>
        {onSelectMonth ? (
          <View style={styles.chevronPair}>
            <Pressable
              testID="finance-prev-month-btn"
              onPress={handleOlder}
              disabled={!canGoOlder}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: colors.surfaceSecondary },
                !canGoOlder && styles.disabledBtn,
                webPointer,
                pressed && canGoOlder ? styles.pressed : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              hitSlop={6}
            >
              <ChevronLeft size={16} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
            <Pressable
              testID="finance-next-month-btn"
              onPress={handleNewer}
              disabled={!canGoNewer}
              style={({ pressed }) => [
                styles.iconBtn,
                { backgroundColor: colors.surfaceSecondary },
                !canGoNewer && styles.disabledBtn,
                webPointer,
                pressed && canGoNewer ? styles.pressed : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              hitSlop={6}
            >
              <ChevronRight size={16} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
          </View>
        ) : null}

        {onAddPress ? (
          <SpotlightAnchor id="finance-add-btn">
            <Pressable
              testID="finance-add-btn"
              onPress={onAddPress}
              style={({ pressed }) => [
                styles.addBtn,
                { backgroundColor: colors.accentCyan },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={addAccessibilityLabel}
              hitSlop={6}
            >
              <Plus size={17} color={colors.onAccentCyan} strokeWidth={2.4} />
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
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderWidth: 1,
    marginBottom: 14,
    gap: 8,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
  rightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chevronPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: {
    opacity: 0.35,
  },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.94 }],
  },
});
