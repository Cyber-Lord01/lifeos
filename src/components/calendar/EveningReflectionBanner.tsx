import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Moon, ArrowRight } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';

interface EveningReflectionBannerProps {
  onPress?: () => void;
}

export const EveningReflectionBanner: React.FC<EveningReflectionBannerProps> = ({
  onPress,
}) => {
  return (
    <View style={styles.outerWrap}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.bannerCard,
          pressed && styles.cardPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Evening Reflection, Scheduled for 09:30 PM, 10 min ritual"
      >
        <View style={styles.leftRow}>
          <View style={styles.iconBox}>
            <Moon size={20} color="#1B1B24" strokeWidth={2} />
          </View>
          <View style={styles.textStack}>
            <Text style={styles.titleText}>Evening Reflection</Text>
            <Text style={styles.subtitleText}>
              Scheduled for 09:30 PM · 10 min ritual
            </Text>
          </View>
        </View>

        <View style={styles.arrowButton}>
          <ArrowRight size={16} color={Colors.onSurface} strokeWidth={2.1} />
        </View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    paddingHorizontal: 20,
    marginTop: 24,
  },
  bannerCard: {
    backgroundColor: 'rgba(229, 232, 243, 0.48)', // surface-container-high/45
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.2)',
  },
  cardPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#E4E1EF', // bg-tertiary-fixed
    alignItems: 'center',
    justifyContent: 'center',
  },
  textStack: {
    flex: 1,
  },
  titleText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  subtitleText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.secondary,
    marginTop: 2,
  },
  arrowButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#181C23',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 1,
  },
});
