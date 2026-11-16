import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import {
  Clock,
  Zap,
  Paintbrush,
  Dumbbell,
  RefreshCw,
  Check,
  Plus,
  Receipt,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { Bill } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';

interface UpcomingBillsSectionProps {
  bills: Bill[];
  onSelectBill: (bill: Bill) => void;
  onAddBillPress: () => void;
  isFocusedView?: boolean;
}

export const UpcomingBillsSection: React.FC<UpcomingBillsSectionProps> = ({
  bills,
  onSelectBill,
  onAddBillPress,
  isFocusedView = false,
}) => {
  const scheduledCount = bills.filter((b) => !b.isPaid).length;

  const renderBillIcon = (bill: Bill) => {
    if (bill.iconName === 'bolt' || bill.category === 'utilities') {
      return (
        <View style={[styles.iconBox, styles.iconBoxCoral]}>
          <Zap size={19} color="#93000A" strokeWidth={2.2} />
        </View>
      );
    }
    if (bill.iconName === 'brush' || bill.category === 'software') {
      return (
        <View style={[styles.iconBox, styles.iconBoxNeutral]}>
          <Paintbrush size={19} color={Colors.onSurface} strokeWidth={2} />
        </View>
      );
    }
    return (
      <View style={[styles.iconBox, styles.iconBoxSage]}>
        <Dumbbell
          size={19}
          color={Colors.onSecondaryContainer}
          strokeWidth={2}
        />
      </View>
    );
  };

  return (
    <View style={[styles.section, isFocusedView && styles.sectionFocused]}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <View style={styles.titleRow}>
            <Clock size={17} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.sectionTitle} numberOfLines={1}>
              Upcoming Bills
            </Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            {bills.length === 0
              ? 'Next 7 days · No bills scheduled'
              : `${scheduledCount} unpaid · ${bills.length} total`}
          </Text>
        </View>

        <Pressable
          onPress={onAddBillPress}
          style={({ pressed }) => [
            styles.addBillButton,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Add new bill"
          hitSlop={8}
        >
          <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
          <Text style={styles.addBillButtonText}>Add Bill</Text>
        </Pressable>
      </View>

      {/* Bills Stack or Empty State */}
      {bills.length > 0 ? (
        <View style={styles.cardsStack}>
          {bills.map((bill) => {
          return (
            <Pressable
              key={bill.id}
              onPress={() => onSelectBill(bill)}
              style={({ pressed }) => [
                styles.billCard,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ checked: bill.isPaid }}
              accessibilityLabel={`${bill.merchant}, ${formatCurrency(bill.amount)}, ${bill.isPaid ? 'Paid' : bill.dueDate}`}
            >
              <View style={styles.leftRow}>
                {renderBillIcon(bill)}

                <View style={styles.textCol}>
                  <Text style={styles.merchantName} numberOfLines={1}>
                    {bill.merchant}
                  </Text>

                  <View style={styles.metaRow}>
                    <Text style={styles.dueDateText}>
                      {bill.isPaid ? `Paid ${bill.paidAt || 'Today'}` : bill.dueDate}
                    </Text>

                    {!bill.isPaid && bill.dueBadgeLabel ? (
                      <View style={styles.urgentBadge}>
                        <Text style={styles.urgentBadgeText}>
                          {bill.dueBadgeLabel}
                        </Text>
                      </View>
                    ) : null}

                    {!bill.isPaid && bill.isAutoPay ? (
                      <View style={styles.autoPayRow}>
                        <RefreshCw
                          size={11}
                          color={Colors.secondary}
                          strokeWidth={2.2}
                        />
                        <Text style={styles.autoPayText}>Auto-pay</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.rightCol}>
                <Text style={styles.amountText}>
                  {formatCurrency(bill.amount)}
                </Text>

                {bill.isPaid ? (
                  <View style={styles.paidBadge}>
                    <Check
                      size={11}
                      color={Colors.success}
                      strokeWidth={2.5}
                    />
                    <Text style={styles.paidBadgeText}>Paid</Text>
                  </View>
                ) : bill.paymentMethodLabel === 'Review' ? (
                  <Text style={styles.reviewActionText}>Review</Text>
                ) : (
                  <Text style={styles.methodLabelText}>
                    {bill.paymentMethodLabel || 'Scheduled'}
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconCircle}>
            <Receipt size={20} color={Colors.primary} strokeWidth={2} />
          </View>
          <Text style={styles.emptyTitle}>No Upcoming Bills</Text>
          <Text style={styles.emptySubtitle}>
            Add upcoming rent, utilities, or recurring payments so due dates and
            amounts stay visible here.
          </Text>
          <Pressable
            onPress={onAddBillPress}
            style={({ pressed }) => [
              styles.emptyAddButton,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Create Your First Bill"
          >
            <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.emptyAddButtonText}>Create Your First Bill</Text>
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
  addBillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    minHeight: 34,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 2,
  },
  addBillButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  emptyCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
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
  cardsStack: {
    gap: 15,
  },
  billCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 24,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.14)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 16,
    elevation: 1,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    paddingRight: 4,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxCoral: {
    backgroundColor: 'rgba(255, 218, 214, 0.72)', // error-container/70
  },
  iconBoxNeutral: {
    backgroundColor: Colors.surfaceContainer, // #EBEDF9
  },
  iconBoxSage: {
    backgroundColor: Colors.secondaryContainer,
  },
  textCol: {
    flex: 1,
  },
  merchantName: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15.5,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  dueDateText: {
    fontFamily: FontFamily.regular,
    fontSize: 11.5,
    lineHeight: 15,
    color: Colors.onSurfaceVariant,
  },
  urgentBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: BorderRadius.full,
    backgroundColor: '#FFDAD6',
  },
  urgentBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 13,
    color: '#93000A',
  },
  autoPayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  autoPayText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  rightCol: {
    alignItems: 'flex-end',
  },
  amountText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  reviewActionText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.primary,
    marginTop: 2,
  },
  methodLabelText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.successContainer,
    marginTop: 2,
  },
  paidBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 13,
    color: Colors.success,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
});
