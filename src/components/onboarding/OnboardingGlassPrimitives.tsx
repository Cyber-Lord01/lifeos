import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import type { AmbientHaloTone } from '../ui/AmbientHalo';

/**
 * Guarded runtime access to expo-blur, expo-linear-gradient, and AmbientHalo so
 * Node test harnesses without native expo-modules-core or react-native-svg mocks
 * degrade gracefully to our high-performance translucent surfaces.
 */
let OptionalBlurView: React.ComponentType<{
  intensity?: number;
  tint?: 'light' | 'dark' | 'default';
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}> | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const blurMod = require('expo-blur');
  if (blurMod && typeof blurMod.BlurView === 'function') {
    OptionalBlurView = blurMod.BlurView;
  }
} catch {
  OptionalBlurView = null;
}

let OptionalLinearGradient: React.ComponentType<{
  colors: readonly [string, string, ...string[]];
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}> | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const gradMod = require('expo-linear-gradient');
  if (gradMod && typeof gradMod.LinearGradient === 'function') {
    OptionalLinearGradient = gradMod.LinearGradient;
  }
} catch {
  OptionalLinearGradient = null;
}

let OptionalAmbientHalo: React.ComponentType<{
  tone?: AmbientHaloTone;
  size?: number;
  opacity?: number;
  style?: StyleProp<ViewStyle>;
}> | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const haloMod = require('../ui/AmbientHalo');
  if (haloMod && typeof haloMod.AmbientHalo === 'function') {
    OptionalAmbientHalo = haloMod.AmbientHalo;
  }
} catch {
  OptionalAmbientHalo = null;
}

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.timing === 'function' &&
    typeof Animated.spring === 'function' &&
    typeof Animated.loop === 'function' &&
    Animated.View
);

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export type GlassVariant = 'card' | 'inset' | 'pill';
export type GlassGlowTone = 'none' | 'blue' | 'green' | 'violet';

export interface GlassSurfaceProps {
  children: React.ReactNode;
  variant?: GlassVariant;
  glowTone?: GlassGlowTone;
  intensity?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Apple Liquid Glass surface for LifeOS onboarding previews.
 * - Outer prismatic double-bevel glass rim (chromatic light-bending border).
 * - Ultra-clear translucent refractive interior (28%–36% glass fill on Web/iOS,
 *   performant layered glass fallback on Android) so background prism orbs visibly
 *   refract through the card while keeping text razor-readable.
 * - Curved top-left specular corner glint + living gliding specular sheen.
 */
export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  children,
  variant = 'card',
  glowTone = 'none',
  intensity,
  style,
  contentStyle,
  testID,
}) => {
  const { isDark, radii, shadows, prefersReducedMotion } = useTheme();
  const sheenAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !sheenAnim.current || prefersReducedMotion || variant === 'inset') {
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sheenAnim.current, {
          toValue: 1,
          duration: 3400,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.delay ? Animated.delay(2400) : Animated.timing(sheenAnim.current, {
          toValue: 1,
          duration: 2400,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(sheenAnim.current, {
          toValue: 0,
          duration: 1,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [prefersReducedMotion, variant]);

  const borderRadius =
    variant === 'pill' ? radii.pill : variant === 'inset' ? 20 : 32;
  const innerRadius = variant === 'pill' ? radii.pill : Math.max(borderRadius - 1.5, 14);

  // Ultra-clear liquid glass fill so prism orbs refract visibly behind the card
  const baseFill =
    variant === 'inset'
      ? isDark
        ? 'rgba(255, 255, 255, 0.08)'
        : 'rgba(255, 255, 255, 0.44)'
      : Platform.OS === 'android'
        ? isDark
          ? 'rgba(22, 26, 40, 0.64)'
          : 'rgba(255, 255, 255, 0.48)'
        : isDark
          ? 'rgba(22, 26, 40, 0.36)'
          : 'rgba(255, 255, 255, 0.30)';

  // Chromatic Liquid Glass bevel gradient around the outer rim
  const rimColors: readonly [string, string, string, string] = isDark
    ? glowTone === 'green'
      ? [
          'rgba(255, 255, 255, 0.44)',
          'rgba(52, 211, 153, 0.38)',
          'rgba(96, 165, 250, 0.24)',
          'rgba(255, 255, 255, 0.34)',
        ]
      : glowTone === 'violet'
        ? [
            'rgba(255, 255, 255, 0.46)',
            'rgba(167, 139, 250, 0.42)',
            'rgba(244, 114, 182, 0.30)',
            'rgba(147, 197, 253, 0.38)',
          ]
        : [
            'rgba(255, 255, 255, 0.44)',
            'rgba(96, 165, 250, 0.34)',
            'rgba(244, 114, 182, 0.24)',
            'rgba(255, 255, 255, 0.32)',
          ]
    : glowTone === 'green'
      ? [
          'rgba(255, 255, 255, 0.98)',
          'rgba(134, 239, 172, 0.68)',
          'rgba(147, 197, 253, 0.52)',
          'rgba(255, 255, 255, 0.95)',
        ]
      : glowTone === 'violet'
        ? [
            'rgba(255, 255, 255, 0.98)',
            'rgba(196, 181, 253, 0.72)',
            'rgba(249, 168, 212, 0.64)',
            'rgba(147, 197, 253, 0.78)',
          ]
        : [
            'rgba(255, 255, 255, 0.98)',
            'rgba(147, 197, 253, 0.66)',
            'rgba(249, 168, 212, 0.54)',
            'rgba(255, 255, 255, 0.96)',
          ];

  const insetBorderColor =
    glowTone === 'green'
      ? isDark
        ? 'rgba(52, 211, 153, 0.36)'
        : 'rgba(22, 163, 74, 0.28)'
      : isDark
        ? 'rgba(255, 255, 255, 0.14)'
        : 'rgba(255, 255, 255, 0.76)';

  // Multi-layered optical Liquid Glass CSS specular refraction on Web
  const webGlassStyle: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter:
            variant === 'inset'
              ? 'blur(14px) saturate(165%)'
              : 'blur(28px) saturate(195%) brightness(1.05)',
          WebkitBackdropFilter:
            variant === 'inset'
              ? 'blur(14px) saturate(165%)'
              : 'blur(28px) saturate(195%) brightness(1.05)',
          boxShadow:
            variant === 'inset'
              ? isDark
                ? 'inset 0 1px 0 rgba(255,255,255,0.16), inset 0 -1px 0 rgba(147,197,253,0.10)'
                : 'inset 0 1.5px 1px rgba(255,255,255,0.90), inset 0 -1px 1px rgba(147,197,253,0.22)'
              : isDark
                ? 'inset 0 1.5px 1px rgba(255,255,255,0.34), inset 0 -2px 4px rgba(129,140,248,0.20), inset 1.5px 0 2px rgba(255,255,255,0.14), 0 22px 48px rgba(0,0,0,0.42), 0 4px 16px rgba(59,130,246,0.16)'
                : 'inset 0 2px 2px rgba(255,255,255,0.96), inset 0 -2px 5px rgba(147,197,253,0.38), inset 2px 0 3px rgba(255,255,255,0.78), inset -2px 0 4px rgba(249,168,212,0.32), 0 24px 48px rgba(79,70,229,0.12), 0 8px 20px rgba(15,23,42,0.06)',
        } as unknown as ViewStyle)
      : undefined;

  const useNativeBlur = Platform.OS === 'ios' && OptionalBlurView !== null;
  const resolvedIntensity = intensity ?? (variant === 'inset' ? 24 : 52);
  const shadowStyle =
    variant === 'inset' ? undefined : variant === 'pill' ? shadows.subtle : shadows.floating;

  const sheenTranslateX =
    HAS_ANIMATED && sheenAnim.current
      ? sheenAnim.current.interpolate({
          inputRange: [0, 1],
          outputRange: [-220, 420],
        })
      : -220;

  const sheenOpacity =
    HAS_ANIMATED && sheenAnim.current
      ? sheenAnim.current.interpolate({
          inputRange: [0, 0.25, 0.75, 1],
          outputRange: [0, isDark ? 0.18 : 0.42, isDark ? 0.16 : 0.36, 0],
        })
      : 0;

  const innerContent = (
    <View
      style={[
        styles.glassInner,
        {
          backgroundColor: baseFill,
          borderRadius: variant === 'inset' ? borderRadius : innerRadius,
          borderColor: variant === 'inset' ? insetBorderColor : 'transparent',
          borderWidth: variant === 'inset' ? 1 : 0,
        },
        webGlassStyle,
        contentStyle,
      ]}
    >
      {/* Internal prismatic liquid tint sheen (subtle diagonal glass depth) */}
      {variant !== 'inset' && OptionalLinearGradient ? (
        <OptionalLinearGradient
          colors={
            isDark
              ? [
                  'rgba(255, 255, 255, 0.12)',
                  'rgba(96, 165, 250, 0.05)',
                  'rgba(244, 114, 182, 0.05)',
                  'rgba(255, 255, 255, 0.06)',
                ]
              : [
                  'rgba(255, 255, 255, 0.52)',
                  'rgba(191, 219, 254, 0.14)',
                  'rgba(251, 207, 232, 0.14)',
                  'rgba(255, 255, 255, 0.36)',
                ]
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.absoluteFill, { borderRadius: innerRadius }]}
        />
      ) : null}

      {/* Top specular glass meniscus highlight */}
      <View
        pointerEvents="none"
        style={[
          styles.specularTopArc,
          {
            backgroundColor: isDark
              ? 'rgba(255, 255, 255, 0.38)'
              : 'rgba(255, 255, 255, 0.98)',
            left: variant === 'pill' ? 18 : 26,
            right: variant === 'pill' ? 18 : 26,
          },
        ]}
      />

      {/* Curved corner specular glint (signature Liquid Glass sparkle) */}
      {variant === 'card' ? (
        <View
          pointerEvents="none"
          style={[
            styles.cornerGlint,
            {
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.24)'
                : 'rgba(255, 255, 255, 0.90)',
            },
          ]}
        />
      ) : null}

      {/* Living gliding specular sheen across the Liquid Glass surface */}
      {variant !== 'inset' && HAS_ANIMATED && sheenAnim.current && !prefersReducedMotion ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.glidingSheen,
            {
              opacity: sheenOpacity,
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.24)'
                : 'rgba(255, 255, 255, 0.65)',
              transform: [{ translateX: sheenTranslateX }, { rotate: '18deg' }],
            },
          ]}
        />
      ) : null}

      {children}
    </View>
  );

  // Inset tiles stay lightweight without the outer chromatic double-bevel wrapper
  if (variant === 'inset') {
    return (
      <View testID={testID} style={[styles.insetWrap, { borderRadius }, style]}>
        {innerContent}
      </View>
    );
  }

  const glassBody =
    useNativeBlur && OptionalBlurView ? (
      <OptionalBlurView
        intensity={resolvedIntensity}
        tint={isDark ? 'dark' : 'light'}
        style={[styles.blurWrap, { borderRadius: innerRadius }]}
      >
        {innerContent}
      </OptionalBlurView>
    ) : (
      innerContent
    );

  return (
    <View
      testID={testID}
      style={[
        styles.glassShell,
        shadowStyle,
        {
          borderRadius,
          backgroundColor: 'transparent',
        },
        style,
      ]}
    >
      {OptionalLinearGradient ? (
        <OptionalLinearGradient
          colors={rimColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.rimBevel, { borderRadius }]}
        >
          {glassBody}
        </OptionalLinearGradient>
      ) : (
        <View
          style={[
            styles.rimBevel,
            {
              borderRadius,
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.22)'
                : 'rgba(255, 255, 255, 0.88)',
            },
          ]}
        >
          {glassBody}
        </View>
      )}
    </View>
  );
};

export interface OnboardingAmbientBackdropProps {
  tone?: AmbientHaloTone;
  secondaryTone?: AmbientHaloTone;
}

/**
 * Luminous Studio Prism Backdrop.
 * Places rich, soft drifting sky-blue, periwinkle, and pearl-pink light pools
 * directly behind the Liquid Glass preview stage so every card visibly refracts
 * and bends color like Apple Liquid Glass.
 */
export const OnboardingAmbientBackdrop: React.FC<OnboardingAmbientBackdropProps> = ({
  tone = 'blue',
  secondaryTone = 'violet',
}) => {
  const { isDark, prefersReducedMotion } = useTheme();

  const orb1X = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const orb1Y = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const orb2X = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const orb2Y = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);
  const orb3Y = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  useEffect(() => {
    if (
      !HAS_ANIMATED ||
      prefersReducedMotion ||
      !orb1X.current ||
      !orb1Y.current ||
      !orb2X.current ||
      !orb2Y.current ||
      !orb3Y.current
    ) {
      return;
    }

    const drift = (val: Animated.Value, a: number, b: number, dur: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(val, { toValue: a, duration: dur, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(val, { toValue: b, duration: dur, useNativeDriver: USE_NATIVE_DRIVER }),
        ])
      );

    const l1 = drift(orb1X.current, 24, -18, 5200);
    const l2 = drift(orb1Y.current, -18, 20, 4600);
    const l3 = drift(orb2X.current, -26, 20, 5800);
    const l4 = drift(orb2Y.current, 22, -16, 5100);
    const l5 = drift(orb3Y.current, -20, 18, 4800);

    l1.start();
    l2.start();
    l3.start();
    l4.start();
    l5.start();

    return () => {
      l1.stop();
      l2.stop();
      l3.stop();
      l4.stop();
      l5.stop();
    };
  }, [prefersReducedMotion]);

  const canvasGradient: readonly [string, string, string] = isDark
    ? ['#0B0E18', '#101425', '#130F1F']
    : ['#E8EFFB', '#F2EFF9', '#FAF0F6'];

  const webBlurOrb: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ filter: 'blur(54px)' } as unknown as ViewStyle) : undefined;

  const skyColor = isDark ? 'rgba(56, 189, 248, 0.34)' : 'rgba(96, 165, 250, 0.56)';
  const irisColor = isDark ? 'rgba(129, 140, 248, 0.38)' : 'rgba(139, 92, 246, 0.44)';
  const pearlPinkColor = isDark ? 'rgba(244, 114, 182, 0.28)' : 'rgba(244, 114, 182, 0.46)';

  return (
    <View pointerEvents="none" style={styles.backdropRoot}>
      {OptionalLinearGradient ? (
        <OptionalLinearGradient
          colors={canvasGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.absoluteFill}
        />
      ) : null}

      {/* Drifting Sky-Blue Refraction Pool (Upper-Left behind glass card) */}
      <Animated.View
        style={[
          styles.prismOrb,
          styles.orbSky,
          webBlurOrb,
          { backgroundColor: skyColor },
          HAS_ANIMATED && orb1X.current && orb1Y.current && !prefersReducedMotion
            ? {
                transform: [
                  { translateX: orb1X.current },
                  { translateY: orb1Y.current },
                ],
              }
            : undefined,
        ]}
      />

      {/* Drifting Periwinkle / Iris Refraction Pool (Center-Left behind glass card) */}
      <Animated.View
        style={[
          styles.prismOrb,
          styles.orbIris,
          webBlurOrb,
          { backgroundColor: irisColor },
          HAS_ANIMATED && orb2X.current && orb2Y.current && !prefersReducedMotion
            ? {
                transform: [
                  { translateX: orb2X.current },
                  { translateY: orb2Y.current },
                ],
              }
            : undefined,
        ]}
      />

      {/* Drifting Pearl-Pink Refraction Pool (Center-Right behind glass card) */}
      <Animated.View
        style={[
          styles.prismOrb,
          styles.orbPink,
          webBlurOrb,
          { backgroundColor: pearlPinkColor },
          HAS_ANIMATED && orb3Y.current && !prefersReducedMotion
            ? {
                transform: [{ translateY: orb3Y.current }],
              }
            : undefined,
        ]}
      />

      {/* Native SVG radial halos for smooth non-web refraction */}
      {OptionalAmbientHalo ? (
        <>
          <OptionalAmbientHalo
            tone={tone}
            size={340}
            opacity={isDark ? 0.34 : 0.28}
            style={styles.topRightHalo}
          />
          <OptionalAmbientHalo
            tone={secondaryTone}
            size={320}
            opacity={isDark ? 0.28 : 0.22}
            style={styles.bottomLeftHalo}
          />
        </>
      ) : null}
    </View>
  );
};

export interface SamplePreviewBadgeProps {
  label?: string;
}

/**
 * Transparently marks onboarding preview metrics and actions as sample preview data.
 */
export const SamplePreviewBadge: React.FC<SamplePreviewBadgeProps> = ({
  label = 'Interactive Preview',
}) => {
  const { colors, fonts, isDark } = useTheme();
  return (
    <View
      testID="onboarding-sample-badge"
      style={[
        styles.sampleBadge,
        {
          backgroundColor: isDark
            ? 'rgba(255, 255, 255, 0.10)'
            : 'rgba(255, 255, 255, 0.56)',
          borderColor: isDark
            ? 'rgba(255, 255, 255, 0.16)'
            : 'rgba(255, 255, 255, 0.85)',
        },
      ]}
    >
      <View style={[styles.sampleDot, { backgroundColor: colors.accentBlue }]} />
      <Text style={[styles.sampleText, { fontFamily: fonts.medium, color: colors.textSecondary }]}>
        {label}
      </Text>
    </View>
  );
};

export interface OnboardingSlideHeaderProps {
  eyebrow: string;
  eyebrowColor?: string;
  title: string;
  subtitle: string;
  footer?: React.ReactNode;
}

/**
 * Staggered-entrance editorial copy block shared across all 5 onboarding slides.
 */
export const OnboardingSlideHeader: React.FC<OnboardingSlideHeaderProps> = ({
  eyebrow,
  eyebrowColor,
  title,
  subtitle,
  footer,
}) => {
  const { colors, fonts, prefersReducedMotion } = useTheme();
  const reveal = useRef(HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !reveal.current || prefersReducedMotion) return;
    reveal.current.setValue(0);
    Animated.timing(reveal.current, {
      toValue: 1,
      duration: 420,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [eyebrow, title, prefersReducedMotion]);

  const content = (
    <View style={styles.copyBlock}>
      <Text
        style={[
          styles.eyebrow,
          { fontFamily: fonts.semiBold, color: eyebrowColor ?? colors.accentBlue },
        ]}
      >
        {eyebrow}
      </Text>
      <Text style={[styles.title, { fontFamily: fonts.bold, color: colors.textPrimary }]}>
        {title}
      </Text>
      <Text style={[styles.subtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}>
        {subtitle}
      </Text>
      {footer}
    </View>
  );

  if (!HAS_ANIMATED || !reveal.current || prefersReducedMotion) {
    return content;
  }

  return (
    <Animated.View
      style={{
        width: '100%',
        opacity: reveal.current,
        transform: [
          {
            translateY: reveal.current.interpolate({
              inputRange: [0, 1],
              outputRange: [12, 0],
            }),
          },
        ],
      }}
    >
      {content}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  glassShell: {
    overflow: 'visible',
  },
  rimBevel: {
    padding: 1.75,
    overflow: 'hidden',
  },
  insetWrap: {
    overflow: 'hidden',
  },
  blurWrap: {
    overflow: 'hidden',
  },
  glassInner: {
    position: 'relative',
    overflow: 'hidden',
  },
  absoluteFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  specularTopArc: {
    position: 'absolute',
    top: 0,
    height: 1.5,
    borderRadius: 1,
    zIndex: 3,
  },
  cornerGlint: {
    position: 'absolute',
    top: -10,
    left: 18,
    width: 72,
    height: 18,
    borderRadius: 12,
    opacity: 0.45,
    zIndex: 2,
  },
  glidingSheen: {
    position: 'absolute',
    top: -60,
    bottom: -60,
    width: 64,
    zIndex: 2,
  },
  backdropRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  prismOrb: {
    position: 'absolute',
    borderRadius: 999,
  },
  orbSky: {
    width: 250,
    height: 250,
    top: '14%',
    left: -55,
  },
  orbIris: {
    width: 240,
    height: 240,
    top: '26%',
    left: '20%',
  },
  orbPink: {
    width: 250,
    height: 250,
    top: '20%',
    right: -55,
  },
  topRightHalo: {
    position: 'absolute',
    top: '10%',
    right: -60,
  },
  bottomLeftHalo: {
    position: 'absolute',
    top: '26%',
    left: -60,
  },
  sampleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  sampleDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 2.75,
  },
  sampleText: {
    fontSize: 10.5,
    lineHeight: 13,
    letterSpacing: 0.2,
  },
  copyBlock: {
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 8,
  },
  eyebrow: {
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: 1.35,
  },
  title: {
    fontSize: 27,
    lineHeight: 32,
    letterSpacing: -0.7,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14.5,
    lineHeight: 21,
    textAlign: 'center',
    maxWidth: 332,
  },
});
