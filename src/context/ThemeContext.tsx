import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as RN from 'react-native';
import {
  DesignThemeMode,
  LAYOUT_RULES,
  ModuleAccentKey,
  ModuleAccentToken,
  OBSIDIAN_DARK_THEME,
  OBSIDIAN_LIGHT_THEME,
  ObsidianTheme,
  ThemePreference,
  resolveMotionDuration,
} from '../constants/designTokens';

export const THEME_PREFERENCE_STORAGE_KEY = '@lifeos/theme_preference_v1';
export const SIDEBAR_COLLAPSED_STORAGE_KEY = '@lifeos/sidebar_collapsed_v1';

export interface ThemeStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const rnUseColorScheme: () => RN.ColorSchemeName =
  typeof (RN as { useColorScheme?: () => RN.ColorSchemeName }).useColorScheme === 'function'
    ? (RN as { useColorScheme: () => RN.ColorSchemeName }).useColorScheme
    : () => 'dark';

const rnUseWindowDimensions: () => { width: number; height: number } =
  typeof (RN as { useWindowDimensions?: () => { width: number; height: number } })
    .useWindowDimensions === 'function'
    ? (RN as { useWindowDimensions: () => { width: number; height: number } }).useWindowDimensions
    : () => ({
        width: LAYOUT_RULES.mobile.referenceWidth,
        height: LAYOUT_RULES.mobile.referenceHeight,
      });

function resolveDefaultThemeStorage(): ThemeStorageAdapter | null {
  try {
    // Dynamically required so environments without native AsyncStorage bindings degrade cleanly.
    const mod = require('@react-native-async-storage/async-storage') as {
      default?: Partial<ThemeStorageAdapter>;
      getItem?: ThemeStorageAdapter['getItem'];
      setItem?: ThemeStorageAdapter['setItem'];
    };
    const candidate = mod?.default ?? mod;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function'
    ) {
      return {
        getItem: candidate.getItem.bind(candidate),
        setItem: candidate.setItem.bind(candidate),
      };
    }
  } catch {
    // Storage unavailable in bare test/SSR runtime
  }
  return null;
}

const DEFAULT_THEME_STORAGE: ThemeStorageAdapter | null = resolveDefaultThemeStorage();

/**
 * Validate raw stored theme preference strings. Returns null for unknown/malformed values.
 */
export function parseStoredThemePreference(raw: unknown): ThemePreference | null {
  if (raw === 'dark' || raw === 'light' || raw === 'system') {
    return raw;
  }
  return null;
}

/**
 * Validate raw stored sidebar-collapse strings. Returns null for unknown/malformed values.
 */
export function parseStoredSidebarCollapsed(raw: unknown): boolean | null {
  if (raw === 'true') {
    return true;
  }
  if (raw === 'false') {
    return false;
  }
  return null;
}

export interface HydrateThemePreferencesOptions {
  storage: ThemeStorageAdapter | null;
  isMounted: () => boolean;
  isThemeControlled: boolean;
  isSidebarControlled: boolean;
  hasUserModifiedTheme: () => boolean;
  hasUserModifiedSidebar: () => boolean;
  onApplyTheme: (preference: ThemePreference) => void;
  onApplySidebarCollapsed: (collapsed: boolean) => void;
  onHydrated: () => void;
}

/**
 * Hydrate persisted theme and sidebar-collapse preferences asynchronously with
 * unmount safety and race protection so slow reads never overwrite newer user changes.
 */
export async function hydrateThemePreferences({
  storage,
  isMounted,
  isThemeControlled,
  isSidebarControlled,
  hasUserModifiedTheme,
  hasUserModifiedSidebar,
  onApplyTheme,
  onApplySidebarCollapsed,
  onHydrated,
}: HydrateThemePreferencesOptions): Promise<void> {
  if (!storage) {
    if (isMounted()) {
      onHydrated();
    }
    return;
  }

  try {
    const [themeResult, sidebarResult] = await Promise.allSettled([
      Promise.resolve().then(() => storage.getItem(THEME_PREFERENCE_STORAGE_KEY)),
      Promise.resolve().then(() => storage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)),
    ]);

    if (!isMounted()) {
      return;
    }

    if (
      !isThemeControlled &&
      !hasUserModifiedTheme() &&
      themeResult.status === 'fulfilled'
    ) {
      const parsedTheme = parseStoredThemePreference(themeResult.value);
      if (parsedTheme !== null) {
        onApplyTheme(parsedTheme);
      }
    }

    if (
      !isSidebarControlled &&
      !hasUserModifiedSidebar() &&
      sidebarResult.status === 'fulfilled'
    ) {
      const parsedSidebar = parseStoredSidebarCollapsed(sidebarResult.value);
      if (parsedSidebar !== null) {
        onApplySidebarCollapsed(parsedSidebar);
      }
    }
  } catch {
    // Ignore storage read failures and retain active defaults
  } finally {
    if (isMounted()) {
      onHydrated();
    }
  }
}

/**
 * Resolve user theme preference against OS color scheme.
 * Obsidian Dark mode is the primary default whenever scheme is unspecified.
 */
export function resolveThemeMode(
  preference: ThemePreference = 'dark',
  systemColorScheme?: RN.ColorSchemeName | null
): DesignThemeMode {
  if (preference === 'light') {
    return 'light';
  }
  if (preference === 'dark') {
    return 'dark';
  }
  return systemColorScheme === 'light' ? 'light' : 'dark';
}

export interface ThemeContextValue extends ObsidianTheme {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  toggleMode: () => void;
  isThemeHydrated: boolean;
  isSidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  activeSidebarWidth: number;
  getModuleAccent: (moduleKey: ModuleAccentKey) => ModuleAccentToken;
  viewportWidth: number;
  viewportHeight: number;
  isDesktop: boolean;
  prefersReducedMotion: boolean;
  motionDuration: (durationMs: number) => number;
}

const DEFAULT_CONTEXT_VALUE: ThemeContextValue = {
  ...OBSIDIAN_DARK_THEME,
  preference: 'dark',
  setPreference: () => {},
  toggleMode: () => {},
  isThemeHydrated: true,
  isSidebarCollapsed: false,
  setSidebarCollapsed: () => {},
  toggleSidebar: () => {},
  activeSidebarWidth: 0,
  getModuleAccent: (moduleKey: ModuleAccentKey) => OBSIDIAN_DARK_THEME.moduleAccents[moduleKey],
  viewportWidth: LAYOUT_RULES.mobile.referenceWidth,
  viewportHeight: LAYOUT_RULES.mobile.referenceHeight,
  isDesktop: false,
  prefersReducedMotion: false,
  motionDuration: (durationMs: number) => durationMs,
};

const ThemeContext = createContext<ThemeContextValue>(DEFAULT_CONTEXT_VALUE);

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialPreference?: ThemePreference;
  preference?: ThemePreference;
  onPreferenceChange?: (next: ThemePreference) => void;
  initialSidebarCollapsed?: boolean;
  sidebarCollapsed?: boolean;
  onSidebarCollapsedChange?: (collapsed: boolean) => void;
  storage?: ThemeStorageAdapter | null;
  forcedViewportWidth?: number;
  forcedReducedMotion?: boolean;
}

/**
 * Provides Adaptive Intelligence theme tokens, Dark/Light/System switching,
 * isolated AsyncStorage persistence, desktop sidebar collapse state, responsive
 * viewport classification, and reduced-motion helpers.
 */
export function ThemeProvider({
  children,
  initialPreference = 'light',
  preference: controlledPreference,
  onPreferenceChange,
  initialSidebarCollapsed = false,
  sidebarCollapsed: controlledSidebarCollapsed,
  onSidebarCollapsedChange,
  storage,
  forcedViewportWidth,
  forcedReducedMotion,
}: ThemeProviderProps) {
  const systemColorScheme = rnUseColorScheme();
  const dimensions = rnUseWindowDimensions();

  const resolvedStorage = useMemo<ThemeStorageAdapter | null>(
    () => (storage === undefined ? DEFAULT_THEME_STORAGE : storage),
    [storage]
  );

  const [uncontrolledPreference, setUncontrolledPreference] =
    useState<ThemePreference>(initialPreference);
  const [uncontrolledSidebarCollapsed, setUncontrolledSidebarCollapsed] =
    useState<boolean>(initialSidebarCollapsed);
  const [isThemeHydrated, setIsThemeHydrated] = useState<boolean>(resolvedStorage === null);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);

  const userModifiedThemeRef = useRef(false);
  const userModifiedSidebarRef = useRef(false);

  const preference = controlledPreference ?? uncontrolledPreference;
  const isSidebarCollapsed = controlledSidebarCollapsed ?? uncontrolledSidebarCollapsed;

  useEffect(() => {
    let mounted = true;
    userModifiedThemeRef.current = false;
    userModifiedSidebarRef.current = false;

    void hydrateThemePreferences({
      storage: resolvedStorage,
      isMounted: () => mounted,
      isThemeControlled: controlledPreference !== undefined,
      isSidebarControlled: controlledSidebarCollapsed !== undefined,
      hasUserModifiedTheme: () => userModifiedThemeRef.current,
      hasUserModifiedSidebar: () => userModifiedSidebarRef.current,
      onApplyTheme: (nextPref) => setUncontrolledPreference(nextPref),
      onApplySidebarCollapsed: (nextCollapsed) => setUncontrolledSidebarCollapsed(nextCollapsed),
      onHydrated: () => setIsThemeHydrated(true),
    });

    return () => {
      mounted = false;
    };
  }, [resolvedStorage, controlledPreference, controlledSidebarCollapsed]);

  useEffect(() => {
    const accessibility = (RN as { AccessibilityInfo?: typeof RN.AccessibilityInfo }).AccessibilityInfo;
    if (!accessibility || typeof accessibility.isReduceMotionEnabled !== 'function') {
      return;
    }

    let mounted = true;
    accessibility
      .isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setSystemReducedMotion(Boolean(enabled));
        }
      })
      .catch(() => {});

    if (typeof accessibility.addEventListener !== 'function') {
      return () => {
        mounted = false;
      };
    }

    const subscription = accessibility.addEventListener('reduceMotionChanged', (enabled) => {
      if (mounted) {
        setSystemReducedMotion(Boolean(enabled));
      }
    });

    return () => {
      mounted = false;
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, []);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      const validated = parseStoredThemePreference(next);
      if (validated === null) {
        return;
      }
      userModifiedThemeRef.current = true;
      if (controlledPreference === undefined) {
        setUncontrolledPreference(validated);
      }
      onPreferenceChange?.(validated);
      if (resolvedStorage) {
        Promise.resolve()
          .then(() => resolvedStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, validated))
          .catch(() => {});
      }
    },
    [controlledPreference, onPreferenceChange, resolvedStorage]
  );

  const setSidebarCollapsed = useCallback(
    (next: boolean) => {
      const normalized = Boolean(next);
      userModifiedSidebarRef.current = true;
      if (controlledSidebarCollapsed === undefined) {
        setUncontrolledSidebarCollapsed(normalized);
      }
      onSidebarCollapsedChange?.(normalized);
      if (resolvedStorage) {
        Promise.resolve()
          .then(() =>
            resolvedStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, normalized ? 'true' : 'false')
          )
          .catch(() => {});
      }
    },
    [controlledSidebarCollapsed, onSidebarCollapsedChange, resolvedStorage]
  );

  const resolvedMode = useMemo(
    () => resolveThemeMode(preference, systemColorScheme),
    [preference, systemColorScheme]
  );

  const toggleMode = useCallback(() => {
    setPreference(resolvedMode === 'dark' ? 'light' : 'dark');
  }, [resolvedMode, setPreference]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed(!isSidebarCollapsed);
  }, [isSidebarCollapsed, setSidebarCollapsed]);

  const prefersReducedMotion = forcedReducedMotion ?? systemReducedMotion;
  const viewportWidth = forcedViewportWidth ?? dimensions.width;
  const viewportHeight = dimensions.height;
  const isDesktop = viewportWidth >= LAYOUT_RULES.desktopBreakpoint;
  const activeSidebarWidth = isDesktop
    ? isSidebarCollapsed
      ? LAYOUT_RULES.desktop.sidebarCollapsedWidth
      : LAYOUT_RULES.desktop.sidebarWidth
    : 0;

  const motionDuration = useCallback(
    (durationMs: number) => resolveMotionDuration(durationMs, prefersReducedMotion),
    [prefersReducedMotion]
  );

  const activeTheme = resolvedMode === 'dark' ? OBSIDIAN_DARK_THEME : OBSIDIAN_LIGHT_THEME;

  const getModuleAccent = useCallback(
    (moduleKey: ModuleAccentKey): ModuleAccentToken => activeTheme.moduleAccents[moduleKey],
    [activeTheme]
  );

  const value = useMemo<ThemeContextValue>(() => {
    return {
      ...activeTheme,
      preference,
      setPreference,
      toggleMode,
      isThemeHydrated,
      isSidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebar,
      activeSidebarWidth,
      getModuleAccent,
      viewportWidth,
      viewportHeight,
      isDesktop,
      prefersReducedMotion,
      motionDuration,
    };
  }, [
    activeTheme,
    preference,
    setPreference,
    toggleMode,
    isThemeHydrated,
    isSidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebar,
    activeSidebarWidth,
    getModuleAccent,
    viewportWidth,
    viewportHeight,
    isDesktop,
    prefersReducedMotion,
    motionDuration,
  ]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Access the active Adaptive Intelligence theme tokens, persistence controls, and layout state.
 */
export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
