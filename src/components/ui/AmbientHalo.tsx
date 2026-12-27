import React, { useId } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import * as SvgModule from 'react-native-svg';
import { ThemeColors } from '../../constants/designTokens';
import { useTheme } from '../../context/ThemeContext';

export type AmbientHaloTone = 'cyan' | 'violet' | 'teal' | 'blue';

export interface AmbientHaloProps {
  tone?: AmbientHaloTone;
  size?: number;
  opacity?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function resolveHaloColor(colors: ThemeColors, tone: AmbientHaloTone): string {
  switch (tone) {
    case 'violet':
      return colors.accentViolet;
    case 'teal':
      return colors.accentTeal;
    case 'blue':
      return colors.accentBlue;
    case 'cyan':
    default:
      return colors.accentCyan;
  }
}

/**
 * Restrained SVG RadialGradient ambient halo for hero cards and AI intelligence surfaces.
 * Uses pointerEvents="none" and degrades gracefully in minimal Node test mocks.
 */
export function AmbientHalo({
  tone = 'cyan',
  size = 240,
  opacity,
  style,
  testID,
}: AmbientHaloProps) {
  const { colors, isDark } = useTheme();
  const rawId = useId();
  const gradientId = `halo-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const haloColor = resolveHaloColor(colors, tone);
  const resolvedOpacity = opacity ?? (isDark ? 0.22 : 0.12);

  const SvgComp = (SvgModule as any).default ?? (SvgModule as any).Svg;
  const DefsComp = (SvgModule as any).Defs;
  const RadialGradientComp = (SvgModule as any).RadialGradient;
  const StopComp = (SvgModule as any).Stop;
  const CircleComp = (SvgModule as any).Circle;

  const canRenderSvgGradient =
    Boolean(SvgComp && DefsComp && RadialGradientComp && StopComp && CircleComp);

  return (
    <View
      testID={testID}
      pointerEvents="none"
      style={[
        styles.container,
        {
          width: size,
          height: size,
        },
        style,
      ]}
    >
      {canRenderSvgGradient ? (
        <SvgComp width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <DefsComp>
            <RadialGradientComp
              id={gradientId}
              cx="50%"
              cy="50%"
              rx="50%"
              ry="50%"
              fx="50%"
              fy="50%"
            >
              <StopComp offset="0%" stopColor={haloColor} stopOpacity={resolvedOpacity} />
              <StopComp offset="55%" stopColor={haloColor} stopOpacity={resolvedOpacity * 0.32} />
              <StopComp offset="100%" stopColor={haloColor} stopOpacity={0} />
            </RadialGradientComp>
          </DefsComp>
          <CircleComp cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${gradientId})`} />
        </SvgComp>
      ) : (
        <View
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: haloColor,
            opacity: resolvedOpacity * 0.25,
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    overflow: 'hidden',
  },
});
