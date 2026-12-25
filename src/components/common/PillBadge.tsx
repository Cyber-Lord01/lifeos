import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle, TextStyle } from 'react-native';
import { Colors, Typography, BorderRadius, Spacing } from '../../constants/theme';
import { LifeDomain } from '../../types';

interface PillBadgeProps {
  label: string;
  variant?: 'domain' | 'status' | 'ai' | 'neutral' | 'urgent';
  domain?: LifeDomain;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  icon?: React.ReactNode;
}

export const PillBadge: React.FC<PillBadgeProps> = ({
  label,
  variant = 'neutral',
  domain,
  style,
  textStyle,
  icon,
}) => {
  const getBadgeColors = () => {
    if (variant === 'domain' && domain) {
      switch (domain) {
        case 'work':
          return { bg: '#EFF6FF', text: Colors.primary };
        case 'health':
          return { bg: '#E7F6ED', text: Colors.success };
        case 'finance':
          return { bg: '#E8EFF9', text: Colors.domainFinance };
        case 'personal':
          return { bg: '#F1ECF8', text: Colors.domainPersonal };
        case 'growth':
          return { bg: '#E7F6ED', text: Colors.success };
      }
    }

    switch (variant) {
      case 'ai':
        return { bg: Colors.tertiaryFixed, text: Colors.tertiary };
      case 'urgent':
        return { bg: Colors.errorContainer, text: Colors.error };
      case 'status':
        return { bg: Colors.successContainer, text: Colors.success };
      case 'neutral':
      default:
        return { bg: Colors.surfaceContainer, text: Colors.onSurfaceVariant };
    }
  };

  const { bg, text } = getBadgeColors();

  return (
    <View style={[styles.badge, { backgroundColor: bg }, style]}>
      {icon && <View style={styles.iconContainer}>{icon}</View>}
      <Text style={[Typography.labelSm, { color: text }, textStyle]}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    alignSelf: 'flex-start',
  },
  iconContainer: {
    marginRight: 4,
  },
});
