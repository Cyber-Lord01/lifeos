import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  Modal,
  StyleSheet,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Wallet, Zap, Check } from 'lucide-react-native';
import { GlassCard } from '../common/GlassCard';
import { ProgressBar } from '../common/ProgressBar';
import { Colors, Fonts, Spacing, BorderRadius } from '../../constants/theme';
import { useLifeOS } from '../../context/LifeOSContext';
import { formatCurrency } from '../../utils/financeUtils';

export const FinancialOverviewCard: React.FC = () => {
  const router = useRouter();
  const { currentSpending, budgetLimit, bills, payBill } = useLifeOS();

  const [showPayConfirmModal, setShowPayConfirmModal] = useState(false);

  const remainingBudget = Number((budgetLimit - currentSpending).toFixed(2));
  const isOverBudget = remainingBudget < 0 || (budgetLimit === 0 && currentSpending > 0);
  const budgetPercentage =
    budgetLimit > 0
      ? Math.round((currentSpending / budgetLimit) * 100)
      : currentSpending > 0
      ? 100
      : 0;
  const progressBarPercent = Math.min(100, Math.max(0, budgetPercentage));

  // Dynamically select the next upcoming bill:
  // 1. Unpaid bill due tomorrow
  // 2. Any unpaid bill
  // 3. Fallback to first bill (shows paid state if all are paid)
  const unpaidBills = bills.filter((b) => !b.isPaid);
  const primaryBill =
    unpaidBills.find((b) => b.isDueTomorrow) ||
    unpaidBills[0] ||
    bills[0];

  const handleConfirmPayment = () => {
    if (primaryBill) {
      payBill(primaryBill.id);
    }
    setShowPayConfirmModal(false);
  };

  return (
    <>
      <GlassCard style={styles.card}>
        {/* Header Row */}
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <Wallet size={19} color={Colors.primary} strokeWidth={2.2} />
            <Text style={styles.cardTitle}>October Spending</Text>
          </View>

          <Pressable
            onPress={() => router.push('/(tabs)/finance' as any)}
            hitSlop={8}
            accessibilityRole="link"
            accessibilityLabel="View Financial Analytics"
          >
            <Text style={styles.analyticsLink}>View Analytics</Text>
          </Pressable>
        </View>

        {/* Spending Progress Bar Block */}
        <View style={styles.spendingBlock}>
          <View style={styles.amountRow}>
            <View style={styles.amountLeft}>
              <Text style={styles.spentAmount}>
                {formatCurrency(currentSpending)}
              </Text>
              <Text style={styles.limitText}>
                of {formatCurrency(budgetLimit, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} limit
              </Text>
            </View>
            <Text style={[styles.percentUsedText, isOverBudget && styles.percentUsedTextOver]}>
              {budgetPercentage}% used
            </Text>
          </View>

          <ProgressBar
            progress={progressBarPercent}
            height={10}
            color={isOverBudget ? Colors.error : Colors.primary}
            trackColor={Colors.surfaceContainerHigh}
          />

          <View style={styles.remainingRow}>
            <Text style={[styles.remainingText, isOverBudget && styles.remainingTextOver]}>
              {remainingBudget >= 0
                ? `${formatCurrency(remainingBudget)} remaining`
                : `${formatCurrency(Math.abs(remainingBudget))} over budget`}
            </Text>
            <Text style={styles.daysLeftText}>7 days left in cycle</Text>
          </View>
        </View>

        {/* Upcoming Bill Item Sub-Card */}
        {primaryBill && (
          <View style={styles.billSubCard}>
            <View style={styles.billLeftRow}>
              <View style={styles.billIconBox}>
                <Zap size={17} color={Colors.primary} strokeWidth={2.2} />
              </View>

              <View style={styles.billTextCol}>
                <Text style={styles.billMerchant} numberOfLines={1}>
                  {primaryBill.merchant}
                </Text>
                <Text
                  style={[
                    styles.billStatusText,
                    primaryBill.isPaid
                      ? styles.billPaidText
                      : styles.billDueText,
                  ]}
                  numberOfLines={1}
                >
                  ${primaryBill.amount.toFixed(2)} •{' '}
                  {primaryBill.isPaid ? 'Paid Today' : primaryBill.dueDate}
                </Text>
              </View>
            </View>

            {primaryBill.isPaid ? (
              <View style={styles.paidBadge}>
                <Check
                  size={12}
                  color={Colors.onSecondaryContainer}
                  strokeWidth={2.5}
                />
                <Text style={styles.paidBadgeText}>Paid</Text>
              </View>
            ) : (
              <Pressable
                onPress={() => setShowPayConfirmModal(true)}
                style={({ pressed }) => [
                  styles.payButton,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Pay ${primaryBill.merchant} bill of $${primaryBill.amount.toFixed(2)}`}
              >
                <Text style={styles.payButtonText}>Pay</Text>
              </Pressable>
            )}
          </View>
        )}
      </GlassCard>

      {/* Explicit Confirmation Modal for Bill Payment */}
      {primaryBill && (
        <Modal
          visible={showPayConfirmModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowPayConfirmModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <View style={styles.billIconBox}>
                  <Zap size={17} color={Colors.primary} strokeWidth={2.2} />
                </View>
                <Text style={styles.modalTitle}>Confirm Bill Tracking</Text>
              </View>

              <Text style={styles.modalDescription}>
                Mark <Text style={styles.boldText}>{primaryBill.merchant}</Text>{' '}
                (<Text style={styles.boldText}>${primaryBill.amount.toFixed(2)}</Text>) as paid and add it to your October spending ledger?
              </Text>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setShowPayConfirmModal(false)}
                  style={({ pressed }) => [
                    styles.modalCancelBtn,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel payment confirmation"
                  hitSlop={8}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>

                <Pressable
                  onPress={handleConfirmPayment}
                  style={({ pressed }) => [
                    styles.modalConfirmBtn,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Confirm payment of $${primaryBill.amount.toFixed(2)} for ${primaryBill.merchant}`}
                  hitSlop={8}
                >
                  <Text style={styles.modalConfirmText}>
                    Confirm (${primaryBill.amount.toFixed(2)})
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 20,
    marginBottom: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  analyticsLink: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.primary,
  },
  spendingBlock: {
    gap: 8,
    marginBottom: 16,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  amountLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  spentAmount: {
    fontFamily: Fonts.semiBold,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: Colors.onSurface,
  },
  limitText: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
  },
  percentUsedText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
    letterSpacing: 0.3,
  },
  percentUsedTextOver: {
    color: Colors.error,
  },
  remainingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  remainingText: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  remainingTextOver: {
    color: Colors.error,
  },
  daysLeftText: {
    fontFamily: Fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
  },
  billSubCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: Colors.surfaceContainerLow,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 21,
  },
  billLeftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  billIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: Colors.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  billTextCol: {
    flex: 1,
  },
  billMerchant: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.onSurface,
  },
  billStatusText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  billDueText: {
    color: Colors.error,
  },
  billPaidText: {
    color: Colors.success,
  },
  payButton: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
  payButtonText: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onPrimary,
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.secondaryContainer,
  },
  paidBadgeText: {
    fontFamily: Fonts.semiBold,
    fontSize: 11,
    lineHeight: 14,
    color: Colors.onSecondaryContainer,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(24, 28, 35, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    minHeight: 280,
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  modalTitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  modalDescription: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    color: Colors.onSurfaceVariant,
    marginBottom: 28,
  },
  boldText: {
    fontFamily: Fonts.bold,
    color: Colors.onSurface,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceContainerLow,
  },
  modalCancelText: {
    fontFamily: Fonts.medium,
    fontSize: 13,
    color: Colors.secondary,
  },
  modalConfirmBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary,
  },
  modalConfirmText: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    color: Colors.onPrimary,
  },
});
