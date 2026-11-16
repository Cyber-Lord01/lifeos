import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import {
  Tag,
  AudioLines,
  Film,
  Bot,
  Cloud,
  Plus,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';
import { SubscriptionService } from '../../types';
import { calculateSubscriptionsSummary } from '../../utils/financeUtils';

interface SubscriptionsRibbonSectionProps {
  subscriptions: SubscriptionService[];
  onSelectSubscription?: (sub: SubscriptionService) => void;
  onAddSubscriptionPress?: () => void;
  isFocusedView?: boolean;
}

export const SubscriptionsRibbonSection: React.FC<
  SubscriptionsRibbonSectionProps
> = ({
  subscriptions,
  onSelectSubscription,
  onAddSubscriptionPress,
  isFocusedView = false,
}) => {
  const { activeCount, formattedMonthlyCost } = calculateSubscriptionsSummary(subscriptions);

  const renderIcon = (sub: SubscriptionService) => {
    switch (sub.iconType) {
      case 'audio':
        return (
          <View style={[styles.chipIconBox, styles.iconNeutral]}>
            <AudioLines size={15} color={Colors.primary} strokeWidth={2.2} />
          </View>
        );
      case 'movie':
        return (
          <View style={[styles.chipIconBox, styles.iconCoral]}>
            <Film size={15} color="#93000A" strokeWidth={2.1} />
          </View>
        );
      case 'bot':
        return (
          <View style={[styles.chipIconBox, styles.iconLavender]}>
            <Bot size={15} color="#1B1B24" strokeWidth={2.1} />
          </View>
        );
      case 'cloud':
      default:
        return (
          <View style={[styles.chipIconBox, styles.iconNeutral]}>
            <Cloud
              size={15}
              color={Colors.onSurfaceVariant}
              strokeWidth={2.1}
            />
          </View>
        );
    }
  };

  return (
    <View style={[styles.section, isFocusedView && styles.sectionFocused]}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <View style={styles.titleRow}>
            <Tag size={16} color={Colors.primary} strokeWidth={2.1} />
            <Text style={styles.sectionTitle}>Subscriptions</Text>
          </View>
          <Text style={styles.summarySubText}>
            {subscriptions.length === 0
              ? 'Recurring plans & memberships'
              : `${activeCount} active (${formattedMonthlyCost}/mo)`}
          </Text>
        </View>

        {onAddSubscriptionPress ? (
          <Pressable
            onPress={onAddSubscriptionPress}
            style={({ pressed }) => [
              styles.addHeaderBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Add new subscription"
            hitSlop={8}
          >
            <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.addHeaderBtnText}>Add</Text>
          </Pressable>
        ) : null}
      </View>

      {subscriptions.length === 0 ? (
        <View style={styles.emptyCardWrap}>
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Tag size={20} color={Colors.primary} strokeWidth={2} />
            </View>
            <Text style={styles.emptyTitle}>No Subscriptions Yet</Text>
            <Text style={styles.emptySubtitle}>
              Track streaming, software, and recurring memberships to keep your
              monthly fixed costs clear.
            </Text>
            {onAddSubscriptionPress ? (
              <Pressable
                onPress={onAddSubscriptionPress}
                style={({ pressed }) => [
                  styles.emptyAddButton,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Add First Subscription"
              >
                <Plus size={14} color="#FFFFFF" strokeWidth={2.5} />
                <Text style={styles.emptyAddButtonText}>
                  Add First Subscription
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : isFocusedView ? (
        <View style={styles.focusedList}>
          {subscriptions.map((sub) => {
            const isInactive = sub.isActive === false;
            return (
              <Pressable
                key={sub.id}
                onPress={() => onSelectSubscription && onSelectSubscription(sub)}
                style={({ pressed }) => [
                  styles.focusedCard,
                  isInactive && styles.chipCardInactive,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${sub.name}, ${sub.priceLabel}${
                  isInactive ? ' (Paused)' : ' (Active)'
                }. Tap to edit`}
              >
                <View style={styles.focusedLeft}>
                  {renderIcon(sub)}
                  <View style={styles.focusedTextCol}>
                    <Text
                      style={[
                        styles.focusedName,
                        isInactive && styles.chipTextInactive,
                      ]}
                      numberOfLines={1}
                    >
                      {sub.name}
                    </Text>
                    <Text style={styles.focusedMeta}>
                      {sub.cycleInterval === 'yearly'
                        ? 'Yearly cycle'
                        : 'Monthly cycle'}
                    </Text>
                  </View>
                </View>

                <View style={styles.focusedRight}>
                  <Text
                    style={[
                      styles.focusedPrice,
                      isInactive && styles.chipTextInactive,
                    ]}
                  >
                    {sub.priceLabel}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      isInactive
                        ? styles.statusBadgePaused
                        : styles.statusBadgeActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        isInactive
                          ? styles.statusBadgeTextPaused
                          : styles.statusBadgeTextActive,
                      ]}
                    >
                      {isInactive ? 'Paused' : 'Active'}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScrollContent}
        >
          {subscriptions.map((sub) => {
            const isInactive = sub.isActive === false;
            return (
              <Pressable
                key={sub.id}
                onPress={() => onSelectSubscription && onSelectSubscription(sub)}
                style={({ pressed }) => [
                  styles.chipCard,
                  isInactive && styles.chipCardInactive,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityState={{ disabled: isInactive }}
                accessibilityLabel={`${sub.name}, ${sub.priceLabel}${isInactive ? ' (Paused)' : ' (Active)'}`}
                hitSlop={6}
              >
                {renderIcon(sub)}
                <View style={styles.chipTextCol}>
                  <Text
                    style={[
                      styles.chipName,
                      isInactive && styles.chipTextInactive,
                    ]}
                  >
                    {sub.name}
                  </Text>
                  <Text
                    style={[
                      styles.chipPrice,
                      isInactive && styles.chipTextInactive,
                    ]}
                  >
                    {isInactive ? 'Paused' : sub.priceLabel}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginTop: 28,
    gap: 12,
  },
  sectionFocused: {
    marginTop: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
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
  summarySubText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  addHeaderBtn: {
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
  addHeaderBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  emptyCardWrap: {
    paddingHorizontal: 20,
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
  focusedList: {
    paddingHorizontal: 20,
    gap: 12,
  },
  focusedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 16,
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
  focusedLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  focusedTextCol: {
    flex: 1,
    gap: 2,
  },
  focusedName: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  focusedMeta: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  focusedRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  focusedPrice: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  statusBadgeActive: {
    backgroundColor: Colors.secondaryContainer,
  },
  statusBadgePaused: {
    backgroundColor: Colors.surfaceContainerHigh,
  },
  statusBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
  },
  statusBadgeTextActive: {
    color: Colors.onSecondaryContainer,
  },
  statusBadgeTextPaused: {
    color: Colors.onSurfaceVariant,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  chipsScrollContent: {
    paddingHorizontal: 20,
    gap: 10,
    paddingBottom: 4,
  },
  chipCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.14)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
  },
  chipCardInactive: {
    opacity: 0.55,
    backgroundColor: 'rgba(240, 242, 245, 0.75)',
  },
  chipTextInactive: {
    color: Colors.outline,
  },
  chipIconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconNeutral: {
    backgroundColor: Colors.surfaceContainer, // #EBEDF9
  },
  iconCoral: {
    backgroundColor: 'rgba(255, 218, 214, 0.65)', // error-container/60
  },
  iconLavender: {
    backgroundColor: Colors.tertiaryFixed, // #E4E1EF
  },
  chipTextCol: {
    justifyContent: 'center',
  },
  chipName: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  chipPrice: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
});
