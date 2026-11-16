import React from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
} from 'react-native';
import {
  LayoutGrid,
  Receipt,
  ArrowLeftRight,
  Repeat,
  Target,
} from 'lucide-react-native';
import { Colors, Fonts } from '../../constants/theme';

export type FinanceCategoryTab =
  | 'overview'
  | 'bills'
  | 'transactions'
  | 'subscriptions'
  | 'budgets';

interface FinanceCategoryTabsProps {
  activeTab: FinanceCategoryTab;
  onSelectTab: (tab: FinanceCategoryTab) => void;
  counts: {
    bills: number;
    transactions: number;
    subscriptions: number;
  };
}

interface TabOption {
  key: FinanceCategoryTab;
  label: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
  countKey?: 'bills' | 'transactions' | 'subscriptions';
}

const TAB_OPTIONS: TabOption[] = [
  { key: 'overview', label: 'Overview', icon: LayoutGrid },
  { key: 'bills', label: 'Bills', icon: Receipt, countKey: 'bills' },
  {
    key: 'transactions',
    label: 'Transactions',
    icon: ArrowLeftRight,
    countKey: 'transactions',
  },
  {
    key: 'subscriptions',
    label: 'Subscriptions',
    icon: Repeat,
    countKey: 'subscriptions',
  },
  { key: 'budgets', label: 'Budgets', icon: Target },
];

export const FinanceCategoryTabs: React.FC<FinanceCategoryTabsProps> = ({
  activeTab,
  onSelectTab,
  counts,
}) => {
  return (
    <View style={styles.wrapper} accessibilityRole="tablist">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {TAB_OPTIONS.map((tab) => {
          const isActive = activeTab === tab.key;
          const IconComponent = tab.icon;
          const countValue = tab.countKey ? counts[tab.countKey] : undefined;

          return (
            <Pressable
              key={tab.key}
              onPress={() => onSelectTab(tab.key)}
              style={({ pressed }) => [
                styles.pill,
                isActive ? styles.pillActive : styles.pillInactive,
                pressed && styles.pressed,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={
                typeof countValue === 'number'
                  ? `${tab.label}, ${countValue} items`
                  : tab.label
              }
            >
              <IconComponent
                size={14}
                color={isActive ? '#FFFFFF' : Colors.onSurfaceVariant}
                strokeWidth={2.1}
              />
              <Text
                style={[
                  styles.pillLabel,
                  isActive ? styles.pillLabelActive : styles.pillLabelInactive,
                ]}
              >
                {tab.label}
              </Text>
              {typeof countValue === 'number' && (
                <View
                  style={[
                    styles.countBadge,
                    isActive
                      ? styles.countBadgeActive
                      : styles.countBadgeInactive,
                  ]}
                >
                  <Text
                    style={[
                      styles.countText,
                      isActive
                        ? styles.countTextActive
                        : styles.countTextInactive,
                    ]}
                  >
                    {countValue}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 14,
    marginBottom: 8,
  },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 2,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  pillInactive: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderColor: 'rgba(226, 232, 240, 0.95)',
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  pillLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    letterSpacing: -0.1,
  },
  pillLabelActive: {
    color: '#FFFFFF',
  },
  pillLabelInactive: {
    color: Colors.onSurfaceVariant,
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  countBadgeInactive: {
    backgroundColor: Colors.surfaceContainerLow,
  },
  countText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
  },
  countTextActive: {
    color: '#FFFFFF',
  },
  countTextInactive: {
    color: Colors.onSurface,
  },
});
