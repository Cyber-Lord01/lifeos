/**
 * LifeOS Onboarding Design & Spacing System
 * Reconciled with Adaptive Intelligence (Stage 6.0-B) unified design tokens.
 */

import {
  DARK_THEME_COLORS,
  DM_SANS_FONTS,
  DesignThemeMode,
  LAYOUT_RULES,
  LIGHT_THEME_COLORS,
  RADII,
  SPACE,
} from './designTokens';

export const OnboardingSpacing = Object.freeze({
  xs: SPACE.space1, // 4
  sm: SPACE.space2, // 8
  md: SPACE.space4, // 16
  lg: SPACE.space6, // 24
  xl: SPACE.space8, // 32
  xxl: SPACE.space10, // 40
  gutter: SPACE.space5, // 20
  footerHeight: LAYOUT_RULES.mobile.bottomNavClearance, // 96
});

export const OnboardingRadius = Object.freeze({
  sm: RADII.sm, // 8
  md: RADII.md, // 12
  lg: RADII.lg, // 16
  xl: RADII.xl, // 20
  xxl: RADII.xxl, // 24
  full: RADII.pill, // 9999
});

export const OnboardingFonts = DM_SANS_FONTS;

export interface OnboardingPalette {
  background: string;
  cardBackground: string;
  elevatedSurface: string;
  secondarySurface: string;
  primaryBlue: string;
  primaryBlueDark: string;
  brightBlue: string;
  cyanAccent: string;
  iceBlue: string;
  onPrimaryAccent: string;
  accentTeal: string;
  tealTint: string;
  accentViolet: string;
  violetTint: string;
  primaryText: string;
  secondaryText: string;
  mutedText: string;
  border: string;
  borderSubtle: string;
  borderActive: string;
  success: string;
  successSurface: string;
  successBorder: string;
  urgent: string;
  urgentSurface: string;
  urgentBorder: string;
  warning: string;
  warningSurface: string;
  warningBorder: string;
}

/**
 * Derive an Adaptive Intelligence onboarding palette strictly from Stage 6.0-B semantic tokens.
 */
export function createOnboardingPalette(mode: DesignThemeMode): Readonly<OnboardingPalette> {
  const c = mode === 'dark' ? DARK_THEME_COLORS : LIGHT_THEME_COLORS;
  return Object.freeze({
    background: c.backgroundPrimary,
    cardBackground: c.surfacePrimary,
    elevatedSurface: c.surfaceSecondary,
    secondarySurface: c.cyanTint,
    primaryBlue: c.accentCyan,
    primaryBlueDark: c.accentCyan,
    brightBlue: c.accentBlue,
    cyanAccent: c.accentCyan,
    iceBlue: c.borderActive,
    onPrimaryAccent: c.onAccentCyan,
    accentTeal: c.accentTeal,
    tealTint: c.tealTint,
    accentViolet: c.accentViolet,
    violetTint: c.violetTint,
    primaryText: c.textPrimary,
    secondaryText: c.textSecondary,
    mutedText: c.textMuted,
    border: c.borderSubtle,
    borderSubtle: c.borderSubtle,
    borderActive: c.borderActive,
    success: c.success,
    successSurface: c.successTint,
    successBorder: c.success,
    urgent: c.danger,
    urgentSurface: c.dangerTint,
    urgentBorder: c.danger,
    warning: c.warning,
    warningSurface: c.warningTint,
    warningBorder: c.warning,
  });
}

export const ONBOARDING_DARK_COLORS: Readonly<OnboardingPalette> = createOnboardingPalette('dark');
export const ONBOARDING_LIGHT_COLORS: Readonly<OnboardingPalette> = createOnboardingPalette('light');

// Backward-compatible default export (Obsidian Dark primary)
export const OnboardingColors: Readonly<OnboardingPalette> = ONBOARDING_DARK_COLORS;
