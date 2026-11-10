import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import {
  Tag,
  AudioLines,
  Film,
  Bot,
  Cloud,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { SubscriptionService } from '../../types';

interface SubscriptionsRibbonSectionProps {
  subscriptions: SubscriptionService[];
}

export const SubscriptionsRibbonSection: React.FC<
  SubscriptionsRibbonSectionProps
> = ({ subscriptions }) => {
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
    <View style={styles.section}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Tag size={16} color={Colors.tertiary} strokeWidth={2.1} />
          <Text style={styles.sectionTitle}>Subscriptions</Text>
        </View>
        <Text style={styles.summaryRightText}>8 active ($342/mo)</Text>
      </View>

      {/* Horizontal Scrollable Service Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsScrollContent}
      >
        {subscriptions.map((sub) => (
          <View key={sub.id} style={styles.chipCard}>
            {renderIcon(sub)}
            <View style={styles.chipTextCol}>
              <Text style={styles.chipName}>{sub.name}</Text>
              <Text style={styles.chipPrice}>{sub.priceLabel}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginTop: 22,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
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
  summaryRightText: {
    fontFamily: FontFamily.medium,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.secondary,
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
