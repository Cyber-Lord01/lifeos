import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Sprout } from 'lucide-react-native';
import { Colors, Fonts } from '../../constants/theme';

export const MindfulInspirationBanner: React.FC = () => {
  return (
    <View style={styles.banner}>
      <View style={styles.iconCircle}>
        <Sprout size={20} color={Colors.primary} strokeWidth={2} />
      </View>
      <View style={styles.textCol}>
        <Text style={styles.title} numberOfLines={1}>
          Mindful pacing keeps clarity alive.
        </Text>
        <Text style={styles.subtitle}>
          Focus on the current hour, leave tomorrow for later.
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    marginTop: 28,
    padding: 16,
    borderRadius: 16,
    backgroundColor: 'rgba(241, 243, 254, 0.68)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurface,
  },
  subtitle: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
});
