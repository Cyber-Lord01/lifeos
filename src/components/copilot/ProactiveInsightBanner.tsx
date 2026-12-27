import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { Bill } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';
import { AnimatedDisclosure } from '../ui/MotionPrimitives';

interface ProactiveInsightBannerProps {
  primaryBill?: Bill;
  onConfirmPreauthorize: (billId: string) => void;
}

/**
 * Compact 1-line expandable bill pill tucked right above the Copilot composer.
 * Tap Review to smoothly expand inline Confirm / Later controls via AnimatedDisclosure.
 */
export const ProactiveInsightBanner: React.FC<ProactiveInsightBannerProps> = ({
  primaryBill,
  onConfirmPreauthorize,
}) => {
  const { colors, fonts, radii, shadows, typography } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !primaryBill) {
    return null;
  }

  const amountStr = formatCurrency(primaryBill.amount);
  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View
      testID="copilot-bill-pill"
      style={[
        styles.pillCard,
        shadows.subtle,
        {
          backgroundColor: colors.surfacePrimary,
          borderColor: colors.borderSubtle,
        },
      ]}
    >
      <Pressable
        onPress={() => {
          if (!primaryBill.isPaid) setExpanded((prev) => !prev);
        }}
        style={[styles.headerRow, webPointer]}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${primaryBill.merchant} ${amountStr}`}
      >
        <View style={styles.leftRow}>
          {primaryBill.isPaid ? (
            <CheckCircle2 size={14} color={colors.success} strokeWidth={2.2} />
          ) : (
            <View style={[styles.dot, { backgroundColor: colors.accentBlue }]} />
          )}

          <Text
            numberOfLines={1}
            style={[
              styles.lineText,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textSecondary },
            ]}
          >
            <Text style={{ fontFamily: fonts.semiBold, color: colors.textPrimary }}>
              {primaryBill.merchant}
            </Text>
            {primaryBill.isPaid
              ? ` · ${amountStr} settled`
              : ` · ${amountStr} due soon`}
          </Text>
        </View>

        {!primaryBill.isPaid ? (
          <Text
            style={[
              styles.reviewText,
              { fontFamily: fonts.semiBold, color: colors.accentBlue },
            ]}
          >
            {expanded ? 'Close' : 'Review'}
          </Text>
        ) : null}
      </Pressable>

      {!primaryBill.isPaid ? (
        <AnimatedDisclosure open={expanded}>
          <View style={styles.actionsRow}>
            <Pressable
              onPress={() => {
                onConfirmPreauthorize(primaryBill.id);
                setExpanded(false);
              }}
              style={({ pressed }) => [
                styles.confirmBtn,
                {
                  backgroundColor: colors.accentCyan,
                  borderRadius: radii.pill,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Confirm ${amountStr} payment`}
            >
              <Text
                style={[
                  styles.confirmBtnText,
                  { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                ]}
              >
                Confirm ({amountStr})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setDismissed(true)}
              style={({ pressed }) => [
                styles.laterBtn,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderRadius: radii.pill,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Remind me later"
            >
              <Text
                style={[
                  styles.laterBtnText,
                  { fontFamily: fonts.medium, color: colors.textSecondary },
                ]}
              >
                Later
              </Text>
            </Pressable>
          </View>
        </AnimatedDisclosure>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  pillCard: {
    borderRadius: 22,
    borderWidth: 1,
    marginHorizontal: 14,
    marginBottom: 4,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  lineText: {
    fontSize: 12.5,
    lineHeight: 16,
    flex: 1,
  },
  reviewText: {
    fontSize: 12,
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 11,
  },
  confirmBtn: {
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  confirmBtnText: {
    fontSize: 12,
    lineHeight: 15,
  },
  laterBtn: {
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  laterBtnText: {
    fontSize: 12,
    lineHeight: 15,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.95 }],
  },
});
