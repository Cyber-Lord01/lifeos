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
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { Bill } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';

interface UpcomingBillsSectionProps {
  bills: Bill[];
  onSelectBill: (bill: Bill) => void;
  onAddBillPress: () => void;
}

export const UpcomingBillsSection: React.FC<UpcomingBillsSectionProps> = ({
  bills,
  onSelectBill,
  onAddBillPress,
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
    <View style={styles.section}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Clock size={17} color={Colors.primary} strokeWidth={2.2} />
          <Text style={styles.sectionTitle} numberOfLines={1}>
            Upcoming Bills (Next 7 Days)
          </Text>
        </View>

        <Pressable
          onPress={onAddBillPress}
          style={({ pressed }) => [
            styles.scheduledPill,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`${scheduledCount} Scheduled bills. Tap to add a bill`}
        >
          <Text style={styles.scheduledPillText}>
            {scheduledCount} Scheduled
          </Text>
        </Pressable>
      </View>

      {/* Bills Stack */}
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
                      color={Colors.onSecondaryContainer}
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
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 20,
    marginTop: 22,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    paddingRight: 8,
  },
  sectionTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scheduledPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerHigh, // #E5E8F3
  },
  scheduledPillText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  addIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardsStack: {
    gap: 8,
  },
  billCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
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
    backgroundColor: Colors.secondaryContainer, // #D5E7DC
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
    backgroundColor: Colors.secondaryContainer,
    marginTop: 2,
  },
  paidBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 13,
    color: Colors.onSecondaryContainer,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
});
