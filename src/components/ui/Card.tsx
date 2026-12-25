import React from 'react';
import {
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { ElevationLayerName } from '../../constants/designTokens';
import { useTheme } from '../../context/ThemeContext';

export type CardPurpose =
  | 'info'
  | 'interactive'
  | 'progress'
  | 'summary'
  | 'recommendation'
  | 'confirmation';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps {
  children: React.ReactNode;
  layer?: Exclude<ElevationLayerName, 'background'>;
  purpose?: CardPurpose;
  padding?: CardPadding;
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  selected?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

const PADDING_MAP: Record<CardPadding, number> = {
  none: 0,
  sm: 12,
  md: 16,
  lg: 20,
};

function resolveDefaultLayer(purpose: CardPurpose): Exclude<ElevationLayerName, 'background'> {
  if (purpose === 'recommendation' || purpose === 'confirmation') {
    return 'intelligence';
  }
  if (purpose === 'interactive') {
    return 'elevated';
  }
  return 'standard';
}

/**
 * Reusable Obsidian Intelligence card supporting differentiated surface layers,
 * optional header/footer slots, AI recommendation glow, and interactive press states.
 */
export function Card({
  children,
  layer,
  purpose = 'info',
  padding = 'md',
  title,
  subtitle,
  headerRight,
  footer,
  selected = false,
  onPress,
  disabled = false,
  style,
  testID,
  accessibilityLabel,
}: CardProps) {
  const { colors, elevation, typography, space } = useTheme();
  const activeLayer = layer ?? resolveDefaultLayer(purpose);
  const resolvedPadding = PADDING_MAP[padding];

  const purposeBorderStyle: ViewStyle | undefined =
    selected || purpose === 'confirmation'
      ? { borderColor: colors.borderActive }
      : undefined;

  const containerStyle: StyleProp<ViewStyle> = [
    elevation[activeLayer],
    { padding: resolvedPadding },
    purposeBorderStyle,
    style,
  ];

  const innerContent = (
    <>
      {title || subtitle || headerRight ? (
        <View style={[styles.headerRow, { marginBottom: space.space3 }]}>
          <View style={styles.headerText}>
            {title ? <Text style={typography.h3}>{title}</Text> : null}
            {subtitle ? (
              <Text style={[typography.bodySmall, { marginTop: 2 }]}>{subtitle}</Text>
            ) : null}
          </View>
          {headerRight ? <View style={styles.headerRight}>{headerRight}</View> : null}
        </View>
      ) : null}
      {children}
      {footer ? (
        <View
          style={[
            styles.footerRow,
            {
              marginTop: space.space4,
              paddingTop: space.space3,
              borderTopColor: colors.borderSubtle,
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        testID={testID}
        activeOpacity={0.86}
        disabled={disabled}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityState={{ selected, disabled }}
        style={[containerStyle, disabled && styles.disabled]}
      >
        {innerContent}
      </TouchableOpacity>
    );
  }

  return (
    <View testID={testID} accessibilityLabel={accessibilityLabel} style={containerStyle}>
      {innerContent}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerText: {
    flex: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  footerRow: {
    borderTopWidth: 1,
  },
  disabled: {
    opacity: 0.55,
  },
});
