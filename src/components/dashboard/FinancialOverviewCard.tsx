import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { formatCurrency } from '../../utils/financeUtils';
import { AnimatedDisclosure } from '../ui/MotionPrimitives';

export interface FinancialOverviewCardProps {
  /** Renders without outer card chrome when embedded inside Home's Up next / Spending switcher card. */
  embedded?: boolean;
  onNotify?: (message: string) => void;
}

export const FinancialOverviewCard: React.FC<FinancialOverviewCardProps> = ({
  embedded = false,
  onNotify,
}) => {
  const router = useRouter();
  const { currentSpending, budgetLimit, bills, payBill } = useLifeOS();
  const { colors, fonts, radii, shadows, typography } = useTheme();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const payTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (payTimerRef.current) {
        clearTimeout(payTimerRef.current);
      }
    };
  }, []);

  const remainingBudget = Number((budgetLimit - currentSpending).toFixed(2));
  const isOverBudget = remainingBudget < 0 || (budgetLimit === 0 && currentSpending > 0);
  const budgetPercentage =
    budgetLimit > 0
      ? Math.round((currentSpending / budgetLimit) * 100)
      : currentSpending > 0
        ? 100
        : 0;
  const barPercent = Math.min(100, Math.max(0, budgetPercentage));

  const unpaidBills = bills.filter((b) => !b.isPaid);
  const primaryBill =
    unpaidBills.find((b) => b.isDueTomorrow) || unpaidBills[0] || bills[0];

  const handleConfirmPayment = () => {
    if (!primaryBill || isPaying) return;
    setConfirmOpen(false);
    setIsPaying(true);

    // Smooth Pay -> Paying -> Paid morph matching best_ui.mp4 00:07-00:08
    payTimerRef.current = setTimeout(() => {
      payBill(primaryBill.id);
      setIsPaying(false);
      onNotify?.(`${primaryBill.merchant} marked as paid`);
    }, 450);
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const content = (
    <View testID="dashboard-financial-overview-card" style={styles.innerStack}>
      {/* Two-Tone Oversized Spending Readout */}
      <View>
        <View style={styles.amountRow}>
          <View style={styles.amountLeft}>
            <Text
              style={[
                styles.spentAmount,
                typography.tabular,
                { fontFamily: fonts.bold, color: colors.textPrimary },
              ]}
            >
              {formatCurrency(currentSpending)}
            </Text>
            <Text
              style={[
                styles.limitText,
                typography.tabular,
                { fontFamily: fonts.medium, color: colors.textMuted },
              ]}
            >
              of{' '}
              {formatCurrency(budgetLimit, {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              })}
            </Text>
          </View>

          <Text
            style={[
              styles.pctText,
              typography.tabular,
              {
                fontFamily: fonts.semiBold,
                color: isOverBudget ? colors.danger : colors.textSecondary,
              },
            ]}
          >
            {budgetPercentage}% used
          </Text>
        </View>

        {/* Clean Royal Blue / Red Matte Progress Bar */}
        <View
          testID="financial-spending-progress"
          style={[styles.barTrack, { backgroundColor: colors.surfaceSecondary }]}
        >
          <View
            style={[
              styles.barFill,
              {
                width: `${barPercent}%`,
                backgroundColor: isOverBudget ? colors.danger : colors.accentBlue,
              },
            ]}
          />
        </View>

        <View style={styles.remainingRow}>
          <Text
            style={[
              styles.remainingText,
              typography.tabular,
              {
                fontFamily: fonts.medium,
                color: isOverBudget ? colors.danger : colors.textMuted,
              },
            ]}
          >
            {remainingBudget >= 0
              ? `${formatCurrency(remainingBudget)} remaining`
              : `${formatCurrency(Math.abs(remainingBudget))} over budget`}
          </Text>
          <Pressable
            onPress={() => router.push('/(tabs)/finance' as any)}
            hitSlop={8}
            style={webPointer}
            accessibilityRole="link"
            accessibilityLabel="View Financial Analytics"
          >
            <Text style={[styles.analyticsLink, { fontFamily: fonts.semiBold, color: colors.textSecondary }]}>
              Analytics →
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Upcoming Bill Inset Tile + Inline Confirmation Drawer */}
      {primaryBill ? (
        <View
          testID="financial-upcoming-bill"
          style={[styles.billTile, { backgroundColor: colors.surfaceSecondary }]}
        >
          <View style={styles.billTopRow}>
            <View style={styles.billTextCol}>
              <Text
                numberOfLines={1}
                style={[styles.billMerchant, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}
              >
                {primaryBill.merchant}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.billStatus,
                  typography.tabular,
                  {
                    fontFamily: fonts.medium,
                    color: primaryBill.isPaid ? colors.success : colors.danger,
                  },
                ]}
              >
                ${primaryBill.amount.toFixed(2)} ·{' '}
                {primaryBill.isPaid ? 'Paid today' : primaryBill.dueDate}
              </Text>
            </View>

            {primaryBill.isPaid ? (
              <View
                style={[
                  styles.paidPill,
                  { backgroundColor: colors.successTint, borderRadius: radii.pill },
                ]}
              >
                <Check size={12} color={colors.success} strokeWidth={2.8} />
                <Text style={[styles.paidText, { fontFamily: fonts.semiBold, color: colors.success }]}>
                  Paid
                </Text>
              </View>
            ) : (
              <Pressable
                testID="financial-pay-bill-btn"
                disabled={isPaying}
                onPress={() => setConfirmOpen((prev) => !prev)}
                style={({ pressed }) => [
                  styles.payPill,
                  { backgroundColor: colors.accentCyan, borderRadius: radii.pill },
                  webPointer,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Pay ${primaryBill.merchant} bill of $${primaryBill.amount.toFixed(2)}`}
              >
                {isPaying ? (
                  <View style={styles.payingRow}>
                    <ActivityIndicator size="small" color={colors.onAccentCyan} />
                    <Text
                      style={[
                        styles.payText,
                        { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                      ]}
                    >
                      Paying
                    </Text>
                  </View>
                ) : (
                  <Text
                    style={[styles.payText, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}
                  >
                    Pay
                  </Text>
                )}
              </Pressable>
            )}
          </View>

          {/* Inline Explicit Confirmation Drawer */}
          <AnimatedDisclosure open={confirmOpen && !primaryBill.isPaid} testID="financial-pay-confirm-drawer">
            <View style={[styles.confirmRow, { borderTopColor: colors.borderSubtle }]}>
              <Text
                style={[styles.confirmPrompt, { fontFamily: fonts.regular, color: colors.textSecondary }]}
              >
                Record{' '}
                <Text style={[typography.tabular, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                  ${primaryBill.amount.toFixed(2)}
                </Text>{' '}
                as paid?
              </Text>
              <View style={styles.confirmBtns}>
                <Pressable
                  onPress={() => setConfirmOpen(false)}
                  style={({ pressed }) => [
                    styles.cancelPill,
                    { backgroundColor: colors.surfacePrimary, borderRadius: radii.pill },
                    webPointer,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel payment confirmation"
                >
                  <Text style={[styles.confirmBtnLabel, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
                    Cancel
                  </Text>
                </Pressable>
                <Pressable
                  testID="financial-pay-confirm-btn"
                  onPress={handleConfirmPayment}
                  style={({ pressed }) => [
                    styles.confirmPill,
                    { backgroundColor: colors.accentCyan, borderRadius: radii.pill },
                    webPointer,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Confirm payment of $${primaryBill.amount.toFixed(2)} for ${primaryBill.merchant}`}
                >
                  <Text style={[styles.confirmBtnLabel, { fontFamily: fonts.semiBold, color: colors.onAccentCyan }]}>
                    Confirm
                  </Text>
                </Pressable>
              </View>
            </View>
          </AnimatedDisclosure>
        </View>
      ) : null}
    </View>
  );

  if (embedded) {
    return content;
  }

  return (
    <View
      style={[
        styles.standaloneCard,
        shadows.floating,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <View style={styles.standaloneHeader}>
        <Text style={[styles.standaloneTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
          October Spending
        </Text>
      </View>
      {content}
    </View>
  );
};

const styles = StyleSheet.create({
  standaloneCard: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 20,
    marginBottom: 16,
  },
  standaloneHeader: {
    marginBottom: 12,
  },
  standaloneTitle: {
    fontSize: 15,
    lineHeight: 20,
  },
  innerStack: {
    gap: 16,
    paddingTop: 4,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  amountLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  spentAmount: {
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.6,
  },
  limitText: {
    fontSize: 13,
    lineHeight: 17,
  },
  pctText: {
    fontSize: 12,
    lineHeight: 16,
  },
  barTrack: {
    width: '100%',
    height: 7,
    borderRadius: 9999,
    overflow: 'hidden',
    marginTop: 12,
  },
  barFill: {
    height: '100%',
    borderRadius: 9999,
  },
  remainingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  remainingText: {
    fontSize: 12,
    lineHeight: 16,
  },
  analyticsLink: {
    fontSize: 12,
    lineHeight: 16,
  },
  billTile: {
    borderRadius: 16,
    padding: 14,
  },
  billTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  billTextCol: {
    flex: 1,
    minWidth: 0,
  },
  billMerchant: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  billStatus: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 2,
  },
  payPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  payingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  payText: {
    fontSize: 12,
    lineHeight: 16,
  },
  paidPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  paidText: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  confirmRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  confirmPrompt: {
    fontSize: 12,
    lineHeight: 16,
    flex: 1,
  },
  confirmBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cancelPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  confirmPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  confirmBtnLabel: {
    fontSize: 12,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
});
