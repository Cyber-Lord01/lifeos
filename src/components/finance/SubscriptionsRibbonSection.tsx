import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import {
  ChevronDown,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { SubscriptionService } from '../../types';
import { formatCurrency } from '../../utils/financeUtils';
import { AnimatedChevron, AnimatedDisclosure } from '../ui/MotionPrimitives';

interface SubscriptionsRibbonSectionProps {
  subscriptions: SubscriptionService[];
  onSelectSubscription: (sub: SubscriptionService) => void;
  onAddSubscriptionPress: () => void;
  onToggleStatus?: (id: string) => void;
  onDeleteSubscription?: (id: string) => void;
  isFocusedView?: boolean;
}

/**
 * Sculpted 26px Apple Studio Subscriptions card with hairline rows and
 * inline Pause/Resume, Edit, and Delete actions.
 */
export const SubscriptionsRibbonSection: React.FC<SubscriptionsRibbonSectionProps> = ({
  subscriptions,
  onSelectSubscription,
  onAddSubscriptionPress,
  onToggleStatus,
  onDeleteSubscription,
}) => {
  const { colors, fonts, radii, shadows, typography, isDark } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const activeMonthlyTotal = subscriptions
    .filter((s) => s.isActive !== false)
    .reduce((sum, s) => sum + s.monthlyCost, 0);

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
      testID="finance-subs-card"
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
            Subscriptions
          </Text>
          <Text
            style={[
              styles.headerSub,
              typography.tabular,
              { fontFamily: fonts.regular, color: colors.textMuted },
            ]}
          >
            {formatCurrency(activeMonthlyTotal)}/mo · {formatCurrency(activeMonthlyTotal * 12)}/yr
          </Text>
        </View>

        <Pressable
          onPress={onAddSubscriptionPress}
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
          accessibilityLabel="Add subscription"
        >
          <Plus size={13} color={colors.onAccentCyan} strokeWidth={2.4} />
          <Text
            style={[
              styles.addPillText,
              { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
            ]}
          >
            Add sub
          </Text>
        </Pressable>
      </View>

      {/* Hairline Subscription Rows */}
      {subscriptions.length > 0 ? (
        <View>
          {subscriptions.map((sub, idx) => {
            const isActive = sub.isActive !== false;
            const isExpanded = expandedId === sub.id;
            const isConfirmingDelete = confirmDeleteId === sub.id;
            const isLast = idx === subscriptions.length - 1;

            return (
              <View
                key={sub.id}
                testID={`finance-sub-row-${sub.id}`}
                style={[
                  styles.rowWrap,
                  !isLast && { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
                ]}
              >
                <Pressable
                  onPress={() => handleToggleRow(sub.id)}
                  style={({ pressed }) => [
                    styles.mainRow,
                    webPointer,
                    pressed && { opacity: 0.74 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isExpanded }}
                  accessibilityLabel={`${sub.name}, ${sub.priceLabel}, ${isActive ? 'Active' : 'Paused'}`}
                >
                  <View
                    style={[
                      styles.iconCircle,
                      { backgroundColor: colors.surfaceSecondary },
                    ]}
                  >
                    <Repeat
                      size={14}
                      color={isActive ? colors.accentBlue : colors.textMuted}
                      strokeWidth={2}
                    />
                  </View>

                  <View style={styles.textCol}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowTitle,
                        {
                          fontFamily: fonts.medium,
                          color: isActive ? colors.textPrimary : colors.textMuted,
                        },
                      ]}
                    >
                      {sub.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowSub,
                        { fontFamily: fonts.regular, color: colors.textMuted },
                      ]}
                    >
                      {isActive ? 'Active' : 'Paused'} · {sub.cycleInterval || 'monthly'}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.amountText,
                      typography.tabular,
                      {
                        fontFamily: fonts.semiBold,
                        color: isActive ? colors.textPrimary : colors.textMuted,
                      },
                    ]}
                  >
                    {formatCurrency(sub.monthlyCost)}/mo
                  </Text>

                  <AnimatedChevron open={isExpanded} style={styles.chevronWrap}>
                    <ChevronDown size={15} color={colors.textMuted} strokeWidth={2} />
                  </AnimatedChevron>
                </Pressable>

                <AnimatedDisclosure open={isExpanded}>
                  <View style={styles.disclosureActions}>
                    {onToggleStatus ? (
                      <Pressable
                        onPress={() => onToggleStatus(sub.id)}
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
                        accessibilityLabel={isActive ? `Pause ${sub.name}` : `Resume ${sub.name}`}
                      >
                        {isActive ? (
                          <Pause size={12.5} color={colors.textPrimary} strokeWidth={2} />
                        ) : (
                          <Play size={12.5} color={colors.success} strokeWidth={2} />
                        )}
                        <Text
                          style={[
                            styles.actionText,
                            {
                              fontFamily: fonts.medium,
                              color: isActive ? colors.textPrimary : colors.success,
                            },
                          ]}
                        >
                          {isActive ? 'Pause' : 'Resume'}
                        </Text>
                      </Pressable>
                    ) : null}

                    <Pressable
                      onPress={() => onSelectSubscription(sub)}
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
                      accessibilityLabel={`Edit ${sub.name}`}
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

                    {onDeleteSubscription ? (
                      <Pressable
                        onPress={() => {
                          if (!isConfirmingDelete) {
                            setConfirmDeleteId(sub.id);
                            return;
                          }
                          onDeleteSubscription(sub.id);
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
                          isConfirmingDelete ? `Confirm delete ${sub.name}` : `Delete ${sub.name}`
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
            No recurring subscriptions tracked.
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
  iconCircle: {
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
    fontSize: 13.5,
    lineHeight: 18,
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
