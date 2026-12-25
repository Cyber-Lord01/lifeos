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
 * Primary Design Direction: Obsidian Intelligence (Dark)
 * Every core hex matches Stage 6.0-B Section 2.1 exactly.
 */
export const DARK_THEME_COLORS: ThemeColors = Object.freeze({
  backgroundPrimary: '#080B12',
  backgroundSecondary: '#0D1220',
  surfacePrimary: '#121A29',
  surfaceSecondary: '#182235',
  surfaceTertiary: '#202D42',

  borderSubtle: '#26364A',
  borderActive: '#2E8FA5',

  textPrimary: '#F2F7FC',
  textSecondary: '#A4B3C5',
  textMuted: '#718197',

  accentCyan: '#36D9F5',
  accentTeal: '#25C6AE',
  accentViolet: '#9878FF',
  accentBlue: '#438BFF',

  success: '#32D69A',
  warning: '#F4B94F',
  danger: '#F16F79',

  onAccentCyan: '#06131D',
  onAccentTeal: '#051916',
  onAccentViolet: '#FFFFFF',
  onAccentBlue: '#FFFFFF',
  onDanger: '#1E070A',

  surfaceFloating: 'rgba(13, 18, 32, 0.86)',
  surfaceIntelligence: 'rgba(24, 34, 53, 0.88)',
  surfaceIntelligenceBorder: 'rgba(152, 120, 255, 0.36)',
  overlayBackdrop: 'rgba(4, 7, 13, 0.72)',

  cyanTint: 'rgba(54, 217, 245, 0.14)',
  tealTint: 'rgba(37, 198, 174, 0.14)',
  violetTint: 'rgba(152, 120, 255, 0.16)',
  blueTint: 'rgba(67, 139, 255, 0.16)',
  successTint: 'rgba(50, 214, 154, 0.14)',
  warningTint: 'rgba(244, 185, 79, 0.16)',
  dangerTint: 'rgba(241, 111, 121, 0.16)',

  domainWork: '#36D9F5',
  domainHealth: '#25C6AE',
  domainFinance: '#438BFF',
  domainPersonal: '#9878FF',
  domainGrowth: '#32D69A',

  shadowColor: '#020408',
});

/**
 * Light Theme Parity Tokens (Section 2.3)
 * Maps identically to every ThemeColors token so components remain 100% theme-agnostic.
 */
export const LIGHT_THEME_COLORS: ThemeColors = Object.freeze({
  backgroundPrimary: '#F7F9FC',
  backgroundSecondary: '#EEF3F9',
  surfacePrimary: '#FFFFFF',
  surfaceSecondary: '#F1F5FB',
  surfaceTertiary: '#E4ECF7',

  borderSubtle: '#DCE4F0',
  borderActive: '#0891B2',

  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',

  accentCyan: '#0891B2',
  accentTeal: '#0D9488',
  accentViolet: '#7C3AED',
  accentBlue: '#2563EB',

  success: '#059669',
  warning: '#D97706',
  danger: '#DC2626',

  onAccentCyan: '#FFFFFF',
  onAccentTeal: '#FFFFFF',
  onAccentViolet: '#FFFFFF',
  onAccentBlue: '#FFFFFF',
  onDanger: '#FFFFFF',

  surfaceFloating: 'rgba(255, 255, 255, 0.92)',
  surfaceIntelligence: 'rgba(245, 243, 255, 0.94)',
  surfaceIntelligenceBorder: 'rgba(124, 58, 237, 0.28)',
  overlayBackdrop: 'rgba(15, 23, 42, 0.45)',

  cyanTint: 'rgba(8, 145, 178, 0.10)',
  tealTint: 'rgba(13, 148, 136, 0.10)',
  violetTint: 'rgba(124, 58, 237, 0.10)',
  blueTint: 'rgba(37, 99, 235, 0.10)',
  successTint: 'rgba(5, 150, 105, 0.10)',
  warningTint: 'rgba(217, 119, 6, 0.12)',
  dangerTint: 'rgba(220, 38, 38, 0.10)',

  domainWork: '#0891B2',
  domainHealth: '#0D9488',
  domainFinance: '#2563EB',
  domainPersonal: '#7C3AED',
  domainGrowth: '#059669',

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
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: isDark ? 0.48 : 0.12,
      shadowRadius: 24,
      elevation: 6,
    },
    intelligenceGlow: {
      shadowColor: isDark ? colors.accentCyan : colors.accentViolet,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0.16 : 0.08,
      shadowRadius: 18,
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
    motion: MOTION,
    chart: createChartTheme(colors),
    layout: LAYOUT_RULES,
  };
}

export const OBSIDIAN_DARK_THEME = createObsidianTheme('dark');
export const OBSIDIAN_LIGHT_THEME = createObsidianTheme('light');
