import React, { useState } from 'react';
import {
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import * as RN from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ElevationLayerName } from '../../constants/designTokens';
import { useTheme } from '../../context/ThemeContext';
import { AmbientHalo, AmbientHaloTone } from './AmbientHalo';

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
  /** Enables subtle expo-linear-gradient surface depth (defaults to true for elevated/intelligence layers). */
  gradient?: boolean;
  /** Custom gradient color stops overriding the layer default. */
  gradientColors?: readonly [string, string, ...string[]];
  /** Renders a crisp 1px top-edge glass specular highlight. */
  specular?: boolean;
  /** Optional SVG RadialGradient ambient halo in the upper-right corner. */
  ambientTone?: AmbientHaloTone;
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

const SAFE_ABSOLUTE_FILL: ViewStyle = StyleSheet?.absoluteFill ?? {
  position: 'absolute',
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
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
 * expo-linear-gradient depth, 1px top-edge glass specular highlights, SVG ambient halos,
 * optional header/footer slots, and desktop Web hover states.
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
  gradient = false,
  gradientColors,
  specular = false,
  ambientTone,
  style,
  testID,
  accessibilityLabel,
}: CardProps) {
  const { colors, elevation, typography, space, visuals, isDark } = useTheme();
  const [hovered, setHovered] = useState(false);

  const activeLayer = layer ?? resolveDefaultLayer(purpose);
  const resolvedPadding = PADDING_MAP[padding];
  const isIntelligence = activeLayer === 'intelligence';
  const showGradient = Boolean(gradient);

  const resolvedGradientColors: readonly [string, string, ...string[]] =
    gradientColors ??
    (activeLayer === 'intelligence'
      ? visuals.intelligenceGradient
      : activeLayer === 'elevated'
        ? visuals.elevatedGradient
        : visuals.cardGradient);

  const isWebHoverActive = Boolean(onPress && !disabled && Platform.OS === 'web' && hovered);

  const purposeBorderStyle: ViewStyle | undefined =
    selected || purpose === 'confirmation'
      ? { borderColor: colors.borderActive }
      : isWebHoverActive
        ? { borderColor: visuals.hoverBorder }
        : undefined;

  const webInteractiveStyle: ViewStyle | undefined =
    onPress && Platform.OS === 'web'
      ? ({
          cursor: disabled ? 'not-allowed' : 'pointer',
          transitionProperty: 'border-color, transform, box-shadow, background-color',
          transitionDuration: '160ms',
          transitionTimingFunction: 'ease-out',
          ...(isWebHoverActive ? { transform: [{ translateY: -1 }] } : {}),
        } as ViewStyle)
      : undefined;

  const containerStyle: StyleProp<ViewStyle> = [
    elevation[activeLayer],
    styles.surfaceClip,
    { padding: resolvedPadding },
    purposeBorderStyle,
    webInteractiveStyle,
    style,
  ];

  const specularColor = isIntelligence
    ? visuals.specularIntelligenceEdge
    : visuals.specularTopEdge;

  const innerContent = (
    <>
      {showGradient && LinearGradient ? (
        <LinearGradient
          colors={resolvedGradientColors as [string, string, ...string[]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          pointerEvents="none"
          style={SAFE_ABSOLUTE_FILL}
        />
      ) : null}

      {ambientTone ? (
        <AmbientHalo
          tone={ambientTone}
          size={220}
          opacity={isDark ? 0.2 : 0.11}
          style={styles.ambientPosition}
        />
      ) : null}

      {specular ? (
        <View
          pointerEvents="none"
          style={[
            styles.specularLine,
            { backgroundColor: specularColor },
          ]}
        />
      ) : null}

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
    const PressableComp = (RN as { Pressable?: React.ComponentType<any> }).Pressable;
    if (PressableComp) {
      return (
        <PressableComp
          testID={testID}
          disabled={disabled}
          onPress={onPress}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? title}
          accessibilityState={{ selected, disabled }}
          style={({ pressed }: { pressed: boolean }) => [
            containerStyle,
            pressed && !disabled && styles.pressed,
            disabled && styles.disabled,
          ]}
        >
          {innerContent}
        </PressableComp>
      );
    }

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
  surfaceClip: {
    position: 'relative',
    overflow: 'hidden',
  },
  specularLine: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 1,
    zIndex: 2,
  },
  ambientPosition: {
    top: -90,
    right: -70,
  },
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
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  disabled: {
    opacity: 0.55,
  },
});
