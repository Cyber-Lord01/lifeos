import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Lightbulb, CheckCircle2 } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { Bill } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';

interface ProactiveInsightBannerProps {
  primaryBill?: Bill;
  onConfirmPreauthorize: (billId: string) => void;
}

export const ProactiveInsightBanner: React.FC<ProactiveInsightBannerProps> = ({
  primaryBill,
  onConfirmPreauthorize,
}) => {
  const [confirmingPay, setConfirmingPay] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !primaryBill) {
    return null;
  }

  const amountStr = formatCurrency(primaryBill.amount);

  return (
    <View style={styles.card}>
      <View style={styles.iconCircle}>
        {primaryBill.isPaid ? (
          <CheckCircle2 size={15} color={Colors.primary} strokeWidth={2.2} />
        ) : (
          <Lightbulb size={15} color={Colors.tertiary} strokeWidth={2.1} />
        )}
      </View>

      <View style={styles.textCol}>
        {primaryBill.isPaid ? (
          <Text style={styles.bodyText}>
            <Text style={styles.boldLabel}>Proactive Insight:</Text>{' '}
            {primaryBill.merchant} ({amountStr}) has been settled and recorded
            in your October spending ledger.
          </Text>
        ) : (
          <>
            <Text style={styles.bodyText}>
              <Text style={styles.boldLabel}>Proactive Insight:</Text> You have a{' '}
              {amountStr} utility bill due tomorrow. Would you like me to
              pre-authorize payment via Monzo?
            </Text>

            {confirmingPay ? (
              <View style={styles.confirmRow}>
                <Pressable
                  onPress={() => {
                    onConfirmPreauthorize(primaryBill.id);
                    setConfirmingPay(false);
                  }}
                  style={styles.confirmBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`Confirm ${amountStr} payment`}
                >
                  <Text style={styles.confirmBtnText}>
                    Confirm ({amountStr})
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setConfirmingPay(false)}
                  style={styles.cancelLink}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel pre-authorization"
                >
                  <Text style={styles.remindLaterText}>Cancel</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.actionsRow}>
                <Pressable
                  onPress={() => setConfirmingPay(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Pre-authorize now"
                >
                  <Text style={styles.preAuthText}>Pre-authorize now</Text>
                </Pressable>

                <Text style={styles.bulletDivider}>•</Text>

                <Pressable
                  onPress={() => setDismissed(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Remind me later"
                >
                  <Text style={styles.remindLaterText}>Remind me later</Text>
                </Pressable>
              </View>
            )}
          </>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    marginTop: 8,
    padding: 16,
    borderRadius: 16,
    backgroundColor: 'rgba(228, 225, 239, 0.45)', // tertiary-fixed/40
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  textCol: {
    flex: 1,
  },
  bodyText: {
    fontFamily: FontFamily.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  boldLabel: {
    fontFamily: FontFamily.semiBold,
    color: Colors.onSurface,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  preAuthText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.primary,
  },
  bulletDivider: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: Colors.outlineVariant,
  },
  remindLaterText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
  },
  confirmBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.primary,
  },
  confirmBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  cancelLink: {
    paddingVertical: 4,
  },
});
