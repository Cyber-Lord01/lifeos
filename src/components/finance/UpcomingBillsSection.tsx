import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { Bill } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';
import { AnimatedChevron, AnimatedDisclosure } from '../ui/MotionPrimitives';

interface UpcomingBillsSectionProps {
  bills: Bill[];
  onSelectBill: (bill: Bill) => void;
  onAddBillPress: () => void;
  onPayBill?: (id: string) => void;
  onDeleteBill?: (id: string) => void;
  onSeeAllPress?: () => void;
  isFocusedView?: boolean;
}

/**
 * Sculpted 26px Apple Studio Upcoming Bills card.
 * Tap any bill row to expand inline Mark Paid + Edit / Delete pills.
 */
export const UpcomingBillsSection: React.FC<UpcomingBillsSectionProps> = ({
  bills,
  onSelectBill,
  onAddBillPress,
  onPayBill,
  onDeleteBill,
  onSeeAllPress,
  isFocusedView = false,
}) => {
  const { colors, fonts, radii, shadows, typography, isDark } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sortedBills = useMemo(
    () => [...bills].sort((a, b) => Number(a.isPaid) - Number(b.isPaid)),
    [bills]
  );

  const visibleBills = isFocusedView ? sortedBills : sortedBills.slice(0, 3);
  const unpaidTotal = bills
    .filter((b) => !b.isPaid)
    .reduce((sum, b) => sum + b.amount, 0);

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
      testID="finance-bills-card"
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
      {/* Card Header */}
      <View style={[styles.headerRow, { borderBottomColor: colors.borderSubtle }]}>
        <View>
          <Text
            style={[
              styles.headerTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Upcoming bills
          </Text>
          <Text
            style={[
              styles.headerSub,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {formatCurrency(unpaidTotal)} due
          </Text>
        </View>

        <View style={styles.headerActions}>
          {!isFocusedView && onSeeAllPress ? (
            <Pressable
              onPress={onSeeAllPress}
              style={({ pressed }) => [styles.seeAllBtn, webPointer, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel="See all bills"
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
              onPress={onAddBillPress}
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
              accessibilityLabel="Add bill"
            >
              <Plus size={13} color={colors.onAccentCyan} strokeWidth={2.4} />
              <Text
                style={[
                  styles.addPillText,
                  { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                ]}
              >
                Add bill
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Hairline Bill Rows */}
      {visibleBills.length > 0 ? (
        <View>
          {visibleBills.map((bill, idx) => {
            const isExpanded = expandedId === bill.id;
            const isConfirmingDelete = confirmDeleteId === bill.id;
            const isLast = idx === visibleBills.length - 1;

            return (
              <View
                key={bill.id}
                testID={`finance-bill-row-${bill.id}`}
                style={[
                  styles.rowWrap,
                  !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
                ]}
              >
                <Pressable
                  onPress={() => handleToggleRow(bill.id)}
                  style={({ pressed }) => [
                    styles.mainRow,
                    webPointer,
                    pressed && { opacity: 0.74 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isExpanded }}
                  accessibilityLabel={`${bill.merchant}, ${formatCurrency(bill.amount)}, ${bill.isPaid ? 'Paid' : bill.dueDate}`}
                >
                  <View
                    style={[
                      styles.statusDot,
                      {
                        backgroundColor: bill.isPaid
                          ? colors.success
                          : bill.isAutoPay
                            ? colors.accentBlue
                            : colors.warning,
                      },
                    ]}
                  />

                  <View style={styles.textCol}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowTitle,
                        {
                          fontFamily: fonts.medium,
                          color: bill.isPaid ? colors.textMuted : colors.textPrimary,
                        },
                        bill.isPaid && styles.paidStrike,
                      ]}
                    >
                      {bill.merchant}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowSub,
                        { fontFamily: fonts.regular, color: colors.textMuted },
                      ]}
                    >
                      {bill.isPaid ? 'Paid' : bill.dueDate}
                      {bill.paymentMethodLabel ? ` · ${bill.paymentMethodLabel}` : ''}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.amountText,
                      typography.tabular,
                      {
                        fontFamily: fonts.semiBold,
                        color: bill.isPaid ? colors.textMuted : colors.textPrimary,
                      },
                    ]}
                  >
                    {formatCurrency(bill.amount)}
                  </Text>

                  <AnimatedChevron open={isExpanded} style={styles.chevronWrap}>
                    <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
                  </AnimatedChevron>
                </Pressable>

                {/* Inline Disclosure Actions */}
                <AnimatedDisclosure open={isExpanded}>
                  <View style={styles.disclosureActions}>
                    {!bill.isPaid && onPayBill ? (
                      <Pressable
                        testID={`finance-pay-bill-${bill.id}`}
                        onPress={() => {
                          onPayBill(bill.id);
                          setExpandedId(null);
                        }}
                        style={({ pressed }) => [
                          styles.primaryActionPill,
                          {
                            backgroundColor: colors.accentCyan,
                            borderRadius: radii.pill,
                          },
                          webPointer,
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Mark ${bill.merchant} as paid`}
                      >
                        <Check size={13} color={colors.onAccentCyan} strokeWidth={2.5} />
                        <Text
                          style={[
                            styles.actionText,
                            { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                          ]}
                        >
                          Mark paid
                        </Text>
                      </Pressable>
                    ) : bill.isPaid ? (
                      <View
                        style={[
                          styles.paidBadge,
                          { backgroundColor: colors.successTint, borderRadius: radii.pill },
                        ]}
                      >
                        <CheckCircle2 size={13} color={colors.success} strokeWidth={2.2} />
                        <Text
                          style={[
                            styles.actionText,
                            { fontFamily: fonts.medium, color: colors.success },
                          ]}
                        >
                          Settled
                        </Text>
                      </View>
                    ) : null}

                    <Pressable
                      onPress={() => onSelectBill(bill)}
                      style={({ pressed }) => [
                        styles.secondaryActionPill,
                        {
                          backgroundColor: colors.surfaceSecondary,
                          borderRadius: radii.pill,
                        },
                        webPointer,
                        pressed && styles.pressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${bill.merchant}`}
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

                    {onDeleteBill ? (
                      <Pressable
                        onPress={() => {
                          if (!isConfirmingDelete) {
                            setConfirmDeleteId(bill.id);
                            return;
                          }
                          onDeleteBill(bill.id);
                          setExpandedId(null);
                          setConfirmDeleteId(null);
                        }}
                        style={({ pressed }) => [
                          styles.secondaryActionPill,
                          {
                            backgroundColor: isConfirmingDelete ? colors.danger : dangerTint,
                            borderRadius: radii.pill,
                          },
                          webPointer,
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={
                          isConfirmingDelete ? `Confirm delete ${bill.merchant}` : `Delete ${bill.merchant}`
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
            No bills scheduled.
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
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
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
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
  paidStrike: {
    textDecorationLine: 'line-through',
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
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 18,
    paddingTop: 10,
  },
  primaryActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  secondaryActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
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
