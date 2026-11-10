import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Sparkles } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';

export const MindfulSpendingNoteCard: React.FC = () => {
  return (
    <View style={styles.outerWrap}>
      <View style={styles.card}>
        <View style={styles.iconCircle}>
          <Sparkles size={16} color={Colors.primary} strokeWidth={2.1} />
        </View>

        <View style={styles.textCol}>
          <Text style={styles.titleText}>Mindful Spending Note</Text>
          <Text style={styles.bodyText}>
            You are currently $280 below your discretionary dining threshold
            this month. At this pace, you will meet your November Scandinavian
            retreat savings target 9 days early.
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    paddingHorizontal: 20,
    marginTop: 22,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(228, 225, 239, 0.45)', // tertiary-fixed/40
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  textCol: {
    flex: 1,
    gap: 4,
  },
  titleText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onTertiaryFixed, // #1B1B24
  },
  bodyText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 19,
    color: Colors.onSurfaceVariant,
  },
});
