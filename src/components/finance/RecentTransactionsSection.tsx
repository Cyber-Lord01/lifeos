import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import {
  ChevronRight,
  ShoppingCart,
  Banknote,
  Coffee,
  Car,
  Zap,
  Home,
  Sparkles,
  Plus,
  Receipt,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { Transaction } from '../../types';
import { formatTransactionAmount } from '../../utils/financeUtils';

interface RecentTransactionsSectionProps {
  recentTransactions: Transaction[];
  allMonthTransactions: Transaction[];
  onSelectTransaction: (tx: Transaction) => void;
  onAddTransactionPress: () => void;
  isFocusedView?: boolean;
}

export const RecentTransactionsSection: React.FC<
  RecentTransactionsSectionProps
> = ({
  recentTransactions,
  allMonthTransactions,
  onSelectTransaction,
  onAddTransactionPress,
  isFocusedView = false,
}) => {
  const [showAll, setShowAll] = useState(false);

  const displayedList =
    isFocusedView || showAll
      ? allMonthTransactions
      : recentTransactions.slice(0, 6);

  const renderTxIcon = (tx: Transaction) => {
    const isCredit = tx.transactionType === 'credit';
    const circleStyle = [
      styles.iconCircle,
      isCredit ? styles.iconCircleSage : styles.iconCircleNeutral,
    ];
    const iconColor = isCredit ? Colors.primary : Colors.onSurfaceVariant;

    switch (tx.iconName) {
      case 'salary':
        return (
          <View style={circleStyle}>
            <Banknote size={17} color={iconColor} strokeWidth={2.1} />
          </View>
        );
      case 'coffee':
        return (
          <View style={circleStyle}>
            <Coffee size={17} color={iconColor} strokeWidth={2.1} />
          </View>
        );
      case 'car':
        return (
          <View style={circleStyle}>
            <Car size={17} color={iconColor} strokeWidth={2.1} />
          </View>
        );
      case 'bolt':
        return (
          <View style={circleStyle}>
            <Zap size={17} color={iconColor} strokeWidth={2.1} />
          </View>
        );
      case 'home':
        return (
          <View style={circleStyle}>
            <Home size={17} color={iconColor} strokeWidth={2.1} />
          </View>
        );
      case 'sparkles':
        return (
          <View style={circleStyle}>
            <Sparkles size={17} color={iconColor} strokeWidth={2.1} />
          </View>
        );
      case 'cart':
      default:
        return (
          <View style={circleStyle}>
            <ShoppingCart size={17} color={iconColor} strokeWidth={2.1} />
          </View>
        );
    }
  };

  return (
    <View style={[styles.section, isFocusedView && styles.sectionFocused]}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <View style={styles.titleRow}>
            <Receipt size={16} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.sectionTitle}>
              {isFocusedView ? 'Transactions' : 'Recent Transactions'}
            </Text>
          </View>
          {isFocusedView && (
            <Text style={styles.sectionSubtitle}>
              {allMonthTransactions.length === 0
                ? 'No entries in this period'
                : `${allMonthTransactions.length} ${
                    allMonthTransactions.length === 1 ? 'entry' : 'entries'
                  } in period`}
            </Text>
          )}
        </View>

        <View style={styles.rightHeaderActions}>
          {!isFocusedView && allMonthTransactions.length > 0 && (
            <Pressable
              onPress={() => setShowAll((prev) => !prev)}
              style={({ pressed }) => [
                styles.viewAllButton,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                showAll ? 'Show recent transactions' : 'View all transactions'
              }
              hitSlop={8}
            >
              <Text style={styles.viewAllText}>
                {showAll ? 'Show less' : 'View all'}
              </Text>
              <ChevronRight size={14} color={Colors.primary} strokeWidth={2.2} />
            </Pressable>
          )}

          <Pressable
            onPress={onAddTransactionPress}
            style={({ pressed }) => [
              styles.addTxPill,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Add new transaction"
            hitSlop={8}
          >
            <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.addTxPillText}>Add</Text>
          </Pressable>
        </View>
      </View>

      {/* Grouped Transactions Feed or Empty State */}
      {displayedList.length > 0 ? (
        <View style={styles.groupCard}>
          {displayedList.map((tx, idx) => {
            const isCredit = tx.transactionType === 'credit';
            const subtitle = tx.subtitle || `${tx.category} · ${tx.date}`;
            return (
              <React.Fragment key={tx.id}>
                {idx > 0 && <View style={styles.divider} />}
                <Pressable
                  onPress={() => onSelectTransaction(tx)}
                  style={({ pressed }) => [
                    styles.txRow,
                    pressed && styles.rowPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`${tx.title}, ${subtitle}, ${formatTransactionAmount(tx.amount, tx.transactionType)}`}
                >
                  <View style={styles.leftRow}>
                    {renderTxIcon(tx)}

                    <View style={styles.textCol}>
                      <View style={styles.titleBadgeRow}>
                        <Text style={styles.txTitle} numberOfLines={1}>
                          {tx.title}
                        </Text>
                        {tx.badgeLabel ? (
                          <View style={styles.salaryBadge}>
                            <Text style={styles.salaryBadgeText}>
                              {tx.badgeLabel}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <Text style={styles.txSubtitle} numberOfLines={1}>
                        {subtitle}
                      </Text>
                    </View>
                  </View>

                  <Text
                    style={[
                      styles.amountText,
                      isCredit && styles.amountTextCredit,
                    ]}
                  >
                    {formatTransactionAmount(
                      tx.amount,
                      tx.transactionType,
                      tx.currency
                    )}
                  </Text>
                </Pressable>
              </React.Fragment>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconCircle}>
            <Receipt size={20} color={Colors.primary} strokeWidth={2} />
          </View>
          <Text style={styles.emptyTitle}>No Transactions Recorded</Text>
          <Text style={styles.emptySubtitle}>
            There are no transactions in this billing period yet. Record an
            expense or income entry to track your cash flow.
          </Text>
          <Pressable
            onPress={onAddTransactionPress}
            style={({ pressed }) => [
              styles.emptyAddButton,
              pressed && styles.pressed,
            ]}
          >
            <Plus size={14} color="#FFFFFF" strokeWidth={2.4} />
            <Text style={styles.emptyAddButtonText}>Record Transaction</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 20,
    marginTop: 42,
    gap: 12,
  },
  sectionFocused: {
    marginTop: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  sectionSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  rightHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  addTxPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minHeight: 34,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 2,
  },
  addTxPillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  viewAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
  },
  viewAllText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.primary,
  },
  groupCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.14)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.03,
    shadowRadius: 24,
    elevation: 2,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.surfaceContainerHigh, // #E5E8F3
    marginHorizontal: 16,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  rowPressed: {
    backgroundColor: 'rgba(241, 243, 254, 0.5)',
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleNeutral: {
    backgroundColor: Colors.surfaceContainer, // #EBEDF9
  },
  iconCircleSage: {
    backgroundColor: Colors.secondaryContainer,
  },
  textCol: {
    flex: 1,
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  txTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  salaryBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
    backgroundColor: Colors.secondaryContainer,
  },
  salaryBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 13,
    color: Colors.onSecondaryContainer,
  },
  txSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
    marginTop: 1,
  },
  amountText: {
    fontFamily: FontFamily.medium,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  amountTextCredit: {
    fontFamily: FontFamily.semiBold,
    color: Colors.primary,
  },
  emptyCard: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.2)',
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  emptyTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    color: Colors.onSurface,
  },
  emptySubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 18,
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  emptyAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: BorderRadius.full,
  },
  emptyAddButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.98 }],
  },
});
