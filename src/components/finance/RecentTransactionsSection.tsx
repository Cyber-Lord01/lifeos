import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View, ViewStyle } from 'react-native';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { Transaction } from '../../types';
import { formatTransactionAmount } from '../../utils/financeUtils';
import { AnimatedChevron, AnimatedDisclosure } from '../ui/MotionPrimitives';

interface RecentTransactionsSectionProps {
  recentTransactions: Transaction[];
  allMonthTransactions: Transaction[];
  onSelectTransaction: (tx: Transaction) => void;
  onAddTransactionPress: () => void;
  onDeleteTransaction?: (id: string) => void;
  onSeeAllPress?: () => void;
  isFocusedView?: boolean;
}

/**
 * Sculpted 26px Apple Studio Recent Activity card.
 * Tap any transaction row to expand inline category/date details + Edit / Delete pills.
 */
export const RecentTransactionsSection: React.FC<RecentTransactionsSectionProps> = ({
  recentTransactions,
  allMonthTransactions,
  onSelectTransaction,
  onAddTransactionPress,
  onDeleteTransaction,
  onSeeAllPress,
  isFocusedView = false,
}) => {
  const { colors, fonts, radii, shadows, typography, isDark } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const visibleList = isFocusedView
    ? trimmedQuery
      ? allMonthTransactions.filter(
          (tx) =>
            tx.title.toLowerCase().includes(trimmedQuery) ||
            (tx.category || '').toLowerCase().includes(trimmedQuery)
        )
      : allMonthTransactions
    : recentTransactions.slice(0, 3);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const dangerTint = isDark ? 'rgba(248, 113, 113, 0.14)' : 'rgba(220, 38, 38, 0.08)';

  const handleToggleRow = (id: string) => {
    setExpandedId((prev) => {
      const next = prev === id ? null : id;
      if (next !== id) setConfirmDeleteId(null);
      return next;
    });
  };

  return (
    <View
      testID="finance-activity-card"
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
      {/* Header */}
      <View style={[styles.headerRow, { borderBottomColor: colors.borderSubtle }]}>
        <View>
          <Text
            style={[
              styles.headerTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Recent activity
          </Text>
          <Text
            style={[
              styles.headerSub,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {allMonthTransactions.length}{' '}
            {allMonthTransactions.length === 1 ? 'transaction' : 'transactions'}
          </Text>
        </View>

        {!isFocusedView && onSeeAllPress ? (
          <Pressable
            onPress={onSeeAllPress}
            style={({ pressed }) => [styles.seeAllBtn, webPointer, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel="See all transactions"
          >
            <Text
              style={[
                styles.seeAllText,
                { fontFamily: fonts.medium, color: colors.accentBlue },
              ]}
            >
              See all
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={onAddTransactionPress}
            style={({ pressed }) => [
              styles.addPill,
              {
                backgroundColor: colors.accentCyan,
                borderRadius: radii.pill,
              },
              webPointer,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Add transaction"
          >
            <Plus size={13} color={colors.onAccentCyan} strokeWidth={2.4} />
            <Text
              style={[
                styles.addPillText,
                { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
              ]}
            >
              Add
            </Text>
          </Pressable>
        )}
      </View>

      {isFocusedView ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 }}>
          <TextInput
            testID="finance-transactions-search"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search transactions or categories..."
            placeholderTextColor={colors.textMuted}
            style={{
              backgroundColor: colors.surfaceSecondary,
              color: colors.textPrimary,
              fontFamily: fonts.regular,
              fontSize: 13.5,
              borderRadius: 14,
              paddingHorizontal: 13,
              paddingVertical: 9,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
            }}
            accessibilityLabel="Search transactions"
          />
        </View>
      ) : null}

      {/* Hairline Transaction Rows */}
      {visibleList.length > 0 ? (
        <View>
          {visibleList.map((tx, idx) => {
            const isCredit = tx.transactionType === 'credit';
            const isExpanded = expandedId === tx.id;
            const isConfirmingDelete = confirmDeleteId === tx.id;
            const isLast = idx === visibleList.length - 1;

            return (
              <View
                key={tx.id}
                testID={`finance-tx-row-${tx.id}`}
                style={[
                  styles.rowWrap,
                  !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
                ]}
              >
                <Pressable
                  onPress={() => handleToggleRow(tx.id)}
                  style={({ pressed }) => [
                    styles.mainRow,
                    webPointer,
                    pressed && { opacity: 0.74 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isExpanded }}
                  accessibilityLabel={`${tx.title}, ${formatTransactionAmount(tx.amount, tx.transactionType)}`}
                >
                  <View
                    style={[
                      styles.txIcon,
                      {
                        backgroundColor: isCredit
                          ? colors.successTint
                          : colors.surfaceSecondary,
                      },
                    ]}
                  >
                    {isCredit ? (
                      <ArrowDownLeft size={14} color={colors.success} strokeWidth={2.2} />
                    ) : (
                      <ArrowUpRight size={14} color={colors.textSecondary} strokeWidth={2.2} />
                    )}
                  </View>

                  <View style={styles.textCol}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowTitle,
                        { fontFamily: fonts.medium, color: colors.textPrimary },
                      ]}
                    >
                      {tx.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowSub,
                        { fontFamily: fonts.regular, color: colors.textMuted },
                      ]}
                    >
                      {tx.category} · {tx.date}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.amountText,
                      typography.tabular,
                      {
                        fontFamily: fonts.semiBold,
                        color: isCredit ? colors.success : colors.textPrimary,
                      },
                    ]}
                  >
                    {formatTransactionAmount(tx.amount, tx.transactionType)}
                  </Text>

                  <AnimatedChevron open={isExpanded} style={styles.chevronWrap}>
                    <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
                  </AnimatedChevron>
                </Pressable>

                <AnimatedDisclosure open={isExpanded}>
                  <View style={styles.disclosureActions}>
                    <Pressable
                      onPress={() => onSelectTransaction(tx)}
                      style={({ pressed }) => [
                        styles.actionPill,
                        {
                          backgroundColor: colors.surfaceSecondary,
                          borderRadius: radii.pill,
                        },
                        webPointer,
                        pressed && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${tx.title}`}
                    >
                      <Pencil size={12.5} color={colors.textPrimary} strokeWidth={2} />
                      <Text
                        style={[
                          styles.actionText,
                          { fontFamily: fonts.medium, color: colors.textPrimary },
                        ]}
                      >
                        Edit
                      </Text>
                    </Pressable>

                    {onDeleteTransaction ? (
                      <Pressable
                        onPress={() => {
                          if (!isConfirmingDelete) {
                            setConfirmDeleteId(tx.id);
                            return;
                          }
                          onDeleteTransaction(tx.id);
                          setExpandedId(null);
                          setConfirmDeleteId(null);
                        }}
                        style={({ pressed }) => [
                          styles.actionPill,
                          {
                            backgroundColor: isConfirmingDelete ? colors.danger : dangerTint,
                            borderRadius: radii.pill,
                          },
                          webPointer,
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={
                          isConfirmingDelete ? `Confirm delete ${tx.title}` : `Delete ${tx.title}`
                        }
                      >
                        <Trash2
                          size={12.5}
                          color={isConfirmingDelete ? '#FFFFFF' : colors.danger}
                          strokeWidth={2}
                        />
                        <Text
                          style={[
                            styles.actionText,
                            {
                              fontFamily: fonts.medium,
                              color: isConfirmingDelete ? '#FFFFFF' : colors.danger,
                            },
                          ]}
                        >
                          {isConfirmingDelete ? 'Confirm' : 'Delete'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </AnimatedDisclosure>
              </View>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { fontFamily: fonts.regular, color: colors.textMuted }]}>
            No activity recorded for this month.
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.2,
  },
  headerSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  seeAllBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  seeAllText: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  addPillText: {
    fontSize: 12,
    lineHeight: 15,
  },
  rowWrap: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  txIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  rowSub: {
    fontSize: 12,
    lineHeight: 16,
  },
  amountText: {
    fontSize: 14,
    lineHeight: 19,
  },
  chevronWrap: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disclosureActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 40,
    paddingTop: 10,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  actionText: {
    fontSize: 12,
    lineHeight: 15,
  },
  emptyWrap: {
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.96 }],
  },
});
