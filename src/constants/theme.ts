/**
 * LifeOS Theme & Design System Tokens
 * Source: Google Stitch Design Specification ("Serene Life Management")
 */

import { StyleSheet } from 'react-native';

export const Colors = {
  // Electric Azure Brand Palette Tokens
  electricAzure: '#3B82F6',
  brightAzure: '#60A5FA',
  cyanBlue: '#38BDF8',
  iceBlue: '#BFDBFE',
  deepNavy: '#0B1220',
  midnightBlue: '#111C32',

  // Brand & Core Accents (Electric Azure Blue)
  primary: '#3B82F6', // Electric Azure
  primaryDark: '#2563EB',
  primaryContainer: '#1D4ED8',
  primaryFixed: '#BFDBFE', // Ice Blue
  primaryFixedDim: '#93C5FD',
  onPrimary: '#FFFFFF',
  onPrimaryContainer: '#EFF6FF',

  // Secondary (Bright Azure)
  secondary: '#60A5FA',
  secondaryContainer: '#DBEAFE',
  onSecondary: '#FFFFFF',
  onSecondaryContainer: '#1E40AF',

  // Tertiary (Lavender / Calm AI Accent)
  tertiary: '#5C5B66',
  tertiaryContainer: '#74737F',
  tertiaryFixed: '#E4E1EF',
  tertiaryFixedDim: '#C7C5D2',
  onTertiary: '#FFFFFF',
  onTertiaryFixed: '#1B1B24',

  // Surfaces & Backgrounds
  background: '#F9F9FF',
  surface: '#F9F9FF',
  surfaceBright: '#FFFFFF',
  surfaceDim: '#D7DAE5',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#F1F3FE',
  surfaceContainer: '#EBEDF9',
  surfaceContainerHigh: '#E5E8F3',
  surfaceContainerHighest: '#DFE2ED',

  // Typography & Content
  onSurface: '#181C23',
  onSurfaceVariant: '#424846',
  outline: '#727876',
  outlineVariant: '#C1C8C4',
  border: '#ECEEF1',

  // Feedback & States (Preserved semantic status colours)
  error: '#BA1A1A',
  errorContainer: '#FFDAD6',
  onError: '#FFFFFF',
  success: '#3D8A66', // Preserved semantic green
  successContainer: '#D5E7DC', // Preserved semantic green container
  warning: '#C48A18',
  warningContainer: '#FFF1D6',

  // Life Domains
  domainWork: '#3B82F6', // Electric Azure
  domainHealth: '#3D8A66', // Preserved semantic health green
  domainFinance: '#4D6B94',
  domainPersonal: '#7C649B',
};

export const Fonts = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semiBold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
};

export const Typography = {
  displayLg: {
    fontFamily: Fonts.bold,
    fontSize: 30,
    lineHeight: 38,
    letterSpacing: -0.5,
    color: Colors.onSurface,
  },
  headlineLg: {
    fontFamily: Fonts.semiBold,
    fontSize: 24,
    lineHeight: 32,
    letterSpacing: -0.3,
    color: Colors.onSurface,
  },
  headlineMd: {
    fontFamily: Fonts.semiBold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
    color: Colors.onSurface,
  },
  headlineSm: {
    fontFamily: Fonts.semiBold,
    fontSize: 17,
    lineHeight: 22,
    color: Colors.onSurface,
  },
  titleMd: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  bodyLg: {
    fontFamily: Fonts.regular,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.onSurface,
  },
  bodyMd: {
    fontFamily: Fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurfaceVariant,
  },
  bodySm: {
    fontFamily: Fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  labelLg: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    lineHeight: 18,
    color: Colors.onSurface,
  },
  labelMd: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.onSurfaceVariant,
  },
  labelSm: {
    fontFamily: Fonts.semiBold,
    fontSize: 10,
    lineHeight: 14,
    color: Colors.onSurfaceVariant,
  },
  numericStat: {
    fontFamily: Fonts.bold,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: Colors.onSurface,
  },
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  bottomDockOffset: 92,
};

export const BorderRadius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  card: 20,
  full: 9999,
};

export const CommonStyles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  glassCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.90)',
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    borderColor: 'rgba(236, 238, 241, 0.8)',
    padding: Spacing.lg,
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 24,
    elevation: 3,
  },
});

export * from './designTokens';
