import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SlidingSegmentedControl } from '../ui/MotionPrimitives';

export type FinanceCategoryTab =
  | 'overview'
  | 'bills'
  | 'transactions'
  | 'subscriptions';

interface FinanceCategoryTabsProps {
  activeTab: FinanceCategoryTab;
  onSelectTab: (tab: FinanceCategoryTab) => void;
  counts?: {
    bills: number;
    transactions: number;
    subscriptions: number;
  };
}

const TAB_OPTIONS: readonly { key: FinanceCategoryTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'bills', label: 'Bills' },
  { key: 'transactions', label: 'Activity' },
  { key: 'subscriptions', label: 'Subs' },
];

/**
 * Spring sliding segmented control for Finance tabs (Overview | Bills | Activity | Subs).
 */
export const FinanceCategoryTabs: React.FC<FinanceCategoryTabsProps> = ({
  activeTab,
  onSelectTab,
}) => {
  return (
    <View style={styles.container}>
      <SlidingSegmentedControl
        testID="finance-category-segmented"
        options={TAB_OPTIONS}
        value={activeTab}
        onChange={onSelectTab}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
});
