/**
 * LifeOS — Adaptive Intelligence (Stage 6.0-B) Design System Tokens
 * Platform: React Native, Expo & Expo Web
 *
 * Defines the Obsidian/Graphite dark primary palette, Soft Neutral light theme tokens,
 * DM Sans exclusive typography scale with tabular numeral support, spacing scale,
 * mobile/desktop layout constraints, module accent tokens, 5-layer elevation/glassmorphism model,
 * semantic chart palette, and reduced-motion-aware interaction timing.
 */

import { Platform, StyleSheet, TextStyle, ViewStyle } from 'react-native';

export type DesignThemeMode = 'dark' | 'light';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface ThemeColors {
  // Core canvas & surface hierarchy (Section 2.1 + Layer model)
  backgroundPrimary: string;
  backgroundSecondary: string;
  surfacePrimary: string;
  surfaceSecondary: string;
  surfaceTertiary: string;

  // Borders
  borderSubtle: string;
  borderActive: string;

  // Typography
  textPrimary: string;
  textSecondary: string;
  textMuted: string;

  // Brand & Intelligence Accents
  accentCyan: string;
  accentTeal: string;
  accentViolet: string;
  accentBlue: string;

  // Semantic status
  success: string;
  warning: string;
  danger: string;

  // High-contrast foregrounds on solid accents
  onAccentCyan: string;
  onAccentTeal: string;
  onAccentViolet: string;
  onAccentBlue: string;
  onDanger: string;

  // Layered Glassmorphism & Intelligence surfaces (Section 5)
  surfaceFloating: string;
  surfaceIntelligence: string;
  surfaceIntelligenceBorder: string;
  overlayBackdrop: string;

  // Subtle semantic containers (derived cleanly without mixing unrelated accents)
  cyanTint: string;
  tealTint: string;
  violetTint: string;
  blueTint: string;
  successTint: string;
  warningTint: string;
  dangerTint: string;

  // Life Domain accents
  domainWork: string;
  domainHealth: string;
  domainFinance: string;
  domainPersonal: string;
  domainGrowth: string;

  // Shadow anchor
  shadowColor: string;
}

/**
 * Matte Studio Graphite (Dark Parity)
 * True neutral charcoal surfaces with crisp monochrome CTAs and zero neon glow.
 */
export const DARK_THEME_COLORS: ThemeColors = Object.freeze({
  backgroundPrimary: '#0E0F12',
  backgroundSecondary: '#16181D',
  surfacePrimary: '#15171B',
  surfaceSecondary: '#1E2127',
  surfaceTertiary: '#262A32',

  borderSubtle: 'rgba(255, 255, 255, 0.07)',
  borderActive: 'rgba(255, 255, 255, 0.18)',

  textPrimary: '#F5F6F8',
  textSecondary: '#9CA3AF',
  textMuted: '#6B7280',

  accentCyan: '#F5F6F8',
  accentTeal: '#14B8A6',
  accentViolet: '#818CF8',
  accentBlue: '#3B82F6',

  success: '#22C55E',
  warning: '#FBBF24',
  danger: '#F87171',

  onAccentCyan: '#0B0C0E',
  onAccentTeal: '#051916',
  onAccentViolet: '#FFFFFF',
  onAccentBlue: '#FFFFFF',
  onDanger: '#1E070A',

  surfaceFloating: 'rgba(24, 26, 31, 0.86)',
  surfaceIntelligence: '#15171B',
  surfaceIntelligenceBorder: 'rgba(255, 255, 255, 0.09)',
  overlayBackdrop: 'rgba(0, 0, 0, 0.65)',

  cyanTint: 'rgba(245, 246, 248, 0.10)',
  tealTint: 'rgba(20, 184, 166, 0.14)',
  violetTint: 'rgba(129, 140, 248, 0.14)',
  blueTint: 'rgba(59, 130, 246, 0.16)',
  successTint: 'rgba(34, 197, 94, 0.15)',
  warningTint: 'rgba(251, 191, 36, 0.15)',
  dangerTint: 'rgba(248, 113, 113, 0.14)',

  domainWork: '#3B82F6',
  domainHealth: '#22C55E',
  domainFinance: '#14B8A6',
  domainPersonal: '#818CF8',
  domainGrowth: '#22C55E',

  shadowColor: '#000000',
});

/**
 * Primary Design Direction: Apple Studio Silver (Light-First Default)
 * Cool studio-silver backdrop with sculpted off-white floating cards, soft gray inset tiles,
 * solid charcoal pill CTAs, and Apple Royal Blue / Emerald / Red semantic accents.
 */
export const LIGHT_THEME_COLORS: ThemeColors = Object.freeze({
  backgroundPrimary: '#DFE3EA',
  backgroundSecondary: '#ECEEF3',
  surfacePrimary: '#FBFBFD',
  surfaceSecondary: '#ECEEF3',
  surfaceTertiary: '#E2E6EE',

  borderSubtle: 'rgba(15, 23, 42, 0.06)',
  borderActive: 'rgba(15, 23, 42, 0.16)',

  textPrimary: '#111214',
  textSecondary: '#525760',
  textMuted: '#8C929D',

  accentCyan: '#111214',
  accentTeal: '#0D9488',
  accentViolet: '#4F46E5',
  accentBlue: '#2563EB',

  success: '#16A34A',
  warning: '#D97706',
  danger: '#DC2626',

  onAccentCyan: '#FFFFFF',
  onAccentTeal: '#FFFFFF',
  onAccentViolet: '#FFFFFF',
  onAccentBlue: '#FFFFFF',
  onDanger: '#FFFFFF',

  surfaceFloating: 'rgba(255, 255, 255, 0.84)',
  surfaceIntelligence: '#FBFBFD',
  surfaceIntelligenceBorder: 'rgba(15, 23, 42, 0.08)',
  overlayBackdrop: 'rgba(15, 23, 42, 0.36)',

  cyanTint: 'rgba(17, 18, 20, 0.07)',
  tealTint: 'rgba(13, 148, 136, 0.10)',
  violetTint: 'rgba(79, 70, 229, 0.10)',
  blueTint: 'rgba(37, 99, 235, 0.11)',
  successTint: 'rgba(22, 163, 74, 0.12)',
  warningTint: 'rgba(217, 119, 6, 0.12)',
  dangerTint: 'rgba(220, 38, 38, 0.10)',

  domainWork: '#2563EB',
  domainHealth: '#16A34A',
  domainFinance: '#0D9488',
  domainPersonal: '#4F46E5',
  domainGrowth: '#16A34A',

  shadowColor: '#0F172A',
});

/**
 * Typography tokens (Section 3)
 * Exclusive application typeface: DM Sans with platform system fallbacks.
 */
export const DM_SANS_FONTS = Object.freeze({
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semiBold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
  fallbackRegular:
    typeof Platform?.select === 'function'
      ? Platform.select({
          ios: 'System',
          android: 'Roboto',
          default: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        })
      : '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
});

export interface TypographyScale {
  display: TextStyle;
  h1: TextStyle;
  h2: TextStyle;
  h3: TextStyle;
  bodyLarge: TextStyle;
  body: TextStyle;
  bodySmall: TextStyle;
  label: TextStyle;
  caption: TextStyle;
  tabular: TextStyle;
}

export const TABULAR_NUMS_STYLE: TextStyle = Object.freeze({
  fontVariant: ['tabular-nums'] as TextStyle['fontVariant'],
});

export function createTypographyScale(colors: ThemeColors): TypographyScale {
  return {
    display: {
      fontFamily: DM_SANS_FONTS.bold,
      fontSize: 32,
      fontWeight: '700',
      lineHeight: 38,
      letterSpacing: -0.6,
      color: colors.textPrimary,
    },
    h1: {
      fontFamily: DM_SANS_FONTS.bold,
      fontSize: 28,
      fontWeight: '700',
      lineHeight: 34,
      letterSpacing: -0.45,
      color: colors.textPrimary,
    },
    h2: {
      fontFamily: DM_SANS_FONTS.semiBold,
      fontSize: 22,
      fontWeight: '600',
      lineHeight: 28,
      letterSpacing: -0.25,
      color: colors.textPrimary,
    },
    h3: {
      fontFamily: DM_SANS_FONTS.semiBold,
      fontSize: 18,
      fontWeight: '600',
      lineHeight: 24,
      letterSpacing: -0.15,
      color: colors.textPrimary,
    },
    bodyLarge: {
      fontFamily: DM_SANS_FONTS.regular,
      fontSize: 16,
      fontWeight: '400',
      lineHeight: 24,
      color: colors.textPrimary,
    },
    body: {
      fontFamily: DM_SANS_FONTS.regular,
      fontSize: 14,
      fontWeight: '400',
      lineHeight: 20,
      color: colors.textPrimary,
    },
    bodySmall: {
      fontFamily: DM_SANS_FONTS.regular,
      fontSize: 12,
      fontWeight: '400',
      lineHeight: 16,
      color: colors.textSecondary,
    },
    label: {
      fontFamily: DM_SANS_FONTS.medium,
      fontSize: 11,
      fontWeight: '500',
      lineHeight: 16,
      letterSpacing: 0.1,
      color: colors.textSecondary,
    },
    caption: {
      fontFamily: DM_SANS_FONTS.medium,
      fontSize: 10,
      fontWeight: '500',
      lineHeight: 14,
      letterSpacing: 0.15,
      color: colors.textMuted,
    },
    tabular: {
      fontVariant: ['tabular-nums'],
    },
  };
}

/**
 * Spacing scale (Section 4)
 */
export const SPACE = Object.freeze({
  space1: 4,
  space2: 8,
  space3: 12,
  space4: 16,
  space5: 20,
  space6: 24,
  space8: 32,
  space10: 40,
  space12: 48,
  // Kebab aliases matching specification notation
  'space-1': 4,
  'space-2': 8,
  'space-3': 12,
  'space-4': 16,
  'space-5': 20,
  'space-6': 24,
  'space-8': 32,
  'space-10': 40,
  'space-12': 48,
});

export const LAYOUT_RULES = Object.freeze({
  desktopBreakpoint: 900,
  mobile: Object.freeze({
    referenceWidth: 390,
    referenceHeight: 844,
    horizontalPadding: SPACE.space5, // 20px
    cardSpacing: SPACE.space4, // 16px
    sectionSpacing: 28, // 28-32px
    minTouchTarget: 44,
    bottomNavClearance: 96,
  }),
  desktop: Object.freeze({
    referenceWidth: 1280,
    referenceHeight: 800,
    horizontalPadding: SPACE.space8, // 32px
    cardSpacing: SPACE.space5, // 20px
    sectionSpacing: SPACE.space8, // 32px
    sidebarWidth: 248,
    sidebarCollapsedWidth: 72,
    maxContentWidth: 1200,
    maxFormWidth: 520,
    maxConversationWidth: 780,
  }),
});

export const RADII = Object.freeze({
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 9999,
  // Semantic component geometry tokens (Balanced Futuristic)
  control: 12,
  card: 16,
  dialog: 20,
});

export const BORDERS = Object.freeze({
  hairline: StyleSheet?.hairlineWidth ?? 1,
  thin: 1,
  focus: 1.5,
  strong: 2,
});

export interface ThemeShadows {
  none: ViewStyle;
  subtle: ViewStyle;
  elevated: ViewStyle;
  floating: ViewStyle;
  intelligenceGlow: ViewStyle;
}

export function createThemeShadows(colors: ThemeColors, isDark: boolean): ThemeShadows {
  return {
    none: {},
    subtle: {
      shadowColor: colors.shadowColor,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0.28 : 0.05,
      shadowRadius: 8,
      elevation: 1,
    },
    elevated: {
      shadowColor: colors.shadowColor,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: isDark ? 0.36 : 0.08,
      shadowRadius: 16,
      elevation: 3,
    },
    floating: {
      shadowColor: colors.shadowColor,
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: isDark ? 0.50 : 0.14,
      shadowRadius: 28,
      elevation: 6,
    },
    intelligenceGlow: {
      shadowColor: colors.shadowColor,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: isDark ? 0.42 : 0.10,
      shadowRadius: 22,
      elevation: 4,
    },
  };
}

export type ElevationLayerName =
  | 'background'
  | 'standard'
  | 'elevated'
  | 'floating'
  | 'intelligence';

export type ElevationLayerMap = Record<ElevationLayerName, ViewStyle>;

/**
 * 5-layer Surface & Glassmorphism system (Section 5)
 */
export function createElevationLayers(
  colors: ThemeColors,
  shadows: ThemeShadows
): ElevationLayerMap {
  return {
    // Layer 1 — Background
    background: {
      backgroundColor: colors.backgroundPrimary,
    },
    // Layer 2 — Standard surfaces
    standard: {
      backgroundColor: colors.surfacePrimary,
      borderWidth: BORDERS.thin,
      borderColor: colors.borderSubtle,
      borderRadius: RADII.card,
      ...shadows.subtle,
    },
    // Layer 3 — Elevated surfaces
    elevated: {
      backgroundColor: colors.surfaceSecondary,
      borderWidth: BORDERS.thin,
      borderColor: colors.borderSubtle,
      borderRadius: RADII.card,
      ...shadows.elevated,
    },
    // Layer 4 — Floating surfaces
    floating: {
      backgroundColor: colors.surfaceFloating,
      borderWidth: BORDERS.thin,
      borderColor: colors.borderSubtle,
      borderRadius: RADII.dialog,
      ...shadows.floating,
    },
    // Layer 5 — Intelligence surfaces
    intelligence: {
      backgroundColor: colors.surfaceIntelligence,
      borderWidth: BORDERS.thin,
      borderColor: colors.surfaceIntelligenceBorder,
      borderRadius: RADII.card,
      ...shadows.intelligenceGlow,
    },
  };
}

/**
 * Interaction & Motion tokens (Section 9)
 */
export const MOTION = Object.freeze({
  durationFastMs: 140,
  durationNormalMs: 220,
  durationModalMs: 260,
  durationProgressMs: 320,
  springDamping: 22,
  springStiffness: 220,
});

export function resolveMotionDuration(durationMs: number, prefersReducedMotion: boolean): number {
  return prefersReducedMotion ? 0 : durationMs;
}

/**
 * Chart & Data Visualization palette (Section 8)
 */
export interface ChartTheme {
  primarySeries: string;
  positiveTrend: string;
  secondarySeries: string;
  warningThreshold: string;
  criticalIndicator: string;
  gridLine: string;
  axisLabel: string;
  tooltipBackground: string;
  tooltipBorder: string;
  tooltipText: string;
}

export function createChartTheme(colors: ThemeColors): ChartTheme {
  return {
    primarySeries: colors.accentCyan,
    positiveTrend: colors.accentTeal,
    secondarySeries: colors.accentViolet,
    warningThreshold: colors.warning,
    criticalIndicator: colors.danger,
    gridLine: colors.borderSubtle,
    axisLabel: colors.textMuted,
    tooltipBackground: colors.surfaceTertiary,
    tooltipBorder: colors.borderActive,
    tooltipText: colors.textPrimary,
  };
}

/**
 * Adaptive module accent system (Balanced Futuristic direction)
 * Maps each LifeOS module to its dedicated Dark/Light primary, secondary, tint, border & foreground tokens.
 */
export type ModuleAccentKey = 'home' | 'tasks' | 'calendar' | 'finance' | 'copilot' | 'profile';

export interface ModuleAccentToken {
  primary: string;
  secondary: string;
  tint: string;
  border: string;
  onPrimary: string;
}

export type ModuleAccentMap = Readonly<Record<ModuleAccentKey, ModuleAccentToken>>;

export function createModuleAccents(colors: ThemeColors): ModuleAccentMap {
  return Object.freeze({
    home: Object.freeze({
      primary: colors.accentCyan,
      secondary: colors.accentBlue,
      tint: colors.cyanTint,
      border: colors.borderActive,
      onPrimary: colors.onAccentCyan,
    }),
    tasks: Object.freeze({
      primary: colors.success,
      secondary: colors.accentTeal,
      tint: colors.successTint,
      border: colors.accentTeal,
      onPrimary: colors.onAccentTeal,
    }),
    calendar: Object.freeze({
      primary: colors.accentBlue,
      secondary: colors.accentCyan,
      tint: colors.blueTint,
      border: colors.accentBlue,
      onPrimary: colors.onAccentBlue,
    }),
    finance: Object.freeze({
      primary: colors.accentTeal,
      secondary: colors.accentBlue,
      tint: colors.tealTint,
      border: colors.accentTeal,
      onPrimary: colors.onAccentTeal,
    }),
    copilot: Object.freeze({
      primary: colors.accentViolet,
      secondary: colors.accentCyan,
      tint: colors.violetTint,
      border: colors.surfaceIntelligenceBorder,
      onPrimary: colors.onAccentViolet,
    }),
    profile: Object.freeze({
      primary: colors.accentCyan,
      secondary: colors.accentViolet,
      tint: colors.cyanTint,
      border: colors.borderActive,
      onPrimary: colors.onAccentCyan,
    }),
  });
}

export interface SurfaceVisuals {
  cardGradient: readonly [string, string];
  elevatedGradient: readonly [string, string];
  intelligenceGradient: readonly [string, string];
  heroGradient: readonly [string, string, string];
  primaryCyanGradient: readonly [string, string];
  primaryBlueGradient: readonly [string, string];
  specularTopEdge: string;
  specularIntelligenceEdge: string;
  hoverBorder: string;
  hoverSurface: string;
}

export function createSurfaceVisuals(colors: ThemeColors, isDark: boolean): SurfaceVisuals {
  if (isDark) {
    return Object.freeze({
      cardGradient: ['#15171B', '#15171B'] as const,
      elevatedGradient: ['#1A1D22', '#15171B'] as const,
      intelligenceGradient: ['#17191E', '#15171B'] as const,
      heroGradient: ['#191B20', '#0E0F12', '#08090B'] as const,
      primaryCyanGradient: ['#F5F6F8', '#E5E7EB'] as const,
      primaryBlueGradient: ['#3B82F6', '#2563EB'] as const,
      specularTopEdge: 'rgba(255, 255, 255, 0.06)',
      specularIntelligenceEdge: 'rgba(255, 255, 255, 0.08)',
      hoverBorder: 'rgba(255, 255, 255, 0.16)',
      hoverSurface: '#1B1E24',
    });
  }

  return Object.freeze({
    cardGradient: ['#FBFBFD', '#FBFBFD'] as const,
    elevatedGradient: ['#FFFFFF', '#F8F9FB'] as const,
    intelligenceGradient: ['#FBFBFD', '#F7F8FA'] as const,
    heroGradient: ['#EFF1F5', '#DFE3EA', '#CFD4DC'] as const,
    primaryCyanGradient: ['#111214', '#111214'] as const,
    primaryBlueGradient: ['#2563EB', '#1D4ED8'] as const,
    specularTopEdge: 'rgba(255, 255, 255, 0.90)',
    specularIntelligenceEdge: 'rgba(255, 255, 255, 0.90)',
    hoverBorder: colors.borderActive,
    hoverSurface: '#F3F5F8',
  });
}

export interface ObsidianTheme {
  mode: DesignThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  moduleAccents: ModuleAccentMap;
  typography: TypographyScale;
  fonts: typeof DM_SANS_FONTS;
  space: typeof SPACE;
  radii: typeof RADII;
  borders: typeof BORDERS;
  shadows: ThemeShadows;
  elevation: ElevationLayerMap;
  visuals: SurfaceVisuals;
  motion: typeof MOTION;
  chart: ChartTheme;
  layout: typeof LAYOUT_RULES;
}

export function createObsidianTheme(mode: DesignThemeMode = 'dark'): ObsidianTheme {
  const isDark = mode === 'dark';
  const colors = isDark ? DARK_THEME_COLORS : LIGHT_THEME_COLORS;
  const shadows = createThemeShadows(colors, isDark);
  return {
    mode,
    isDark,
    colors,
    moduleAccents: createModuleAccents(colors),
    typography: createTypographyScale(colors),
    fonts: DM_SANS_FONTS,
    space: SPACE,
    radii: RADII,
    borders: BORDERS,
    shadows,
    elevation: createElevationLayers(colors, shadows),
    visuals: createSurfaceVisuals(colors, isDark),
    motion: MOTION,
    chart: createChartTheme(colors),
    layout: LAYOUT_RULES,
  };
}

export const OBSIDIAN_DARK_THEME = createObsidianTheme('dark');
export const OBSIDIAN_LIGHT_THEME = createObsidianTheme('light');
