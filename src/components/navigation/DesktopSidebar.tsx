import React, { useMemo } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sparkles } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { SpotlightAnchor } from '../learning/SpotlightAnchor';
import { Navigation, NavigationItem, PrimaryNavKey } from '../ui/Navigation';
import {
  BottomTabBarProps,
  emitTabPressAndNavigate,
  getTabMetadata,
  navKeyToRouteName,
  routeNameToNavKey,
} from './navConfig';

/**
 * Thin Expo Router adapter around Phase 1B's `<Navigation variant="sidebar" />`.
 * Preserves React Navigation `tabPress` semantics, safe-area inset protection,
 * ThemeContext collapse persistence (248px / 72px), and desktop Copilot access.
 */
export const DesktopSidebar: React.FC<BottomTabBarProps> = ({
  state,
  descriptors,
  navigation,
}) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    colors,
    fonts,
    radii,
    space,
    layout,
    isSidebarCollapsed,
    shadows,
  } = useTheme();

  const focusedRoute = state.routes[state.index] ?? state.routes[0];
  const activeKey: PrimaryNavKey = routeNameToNavKey(focusedRoute?.name ?? 'index');

  const items: readonly NavigationItem[] = useMemo(
    () =>
      state.routes.map((route) => {
        const meta = getTabMetadata(route.name);
        const descriptorTitle = descriptors?.[route.key]?.options?.title;
        const navKey = routeNameToNavKey(route.name);
        return {
          key: navKey,
          label: typeof descriptorTitle === 'string' && descriptorTitle.length > 0
            ? descriptorTitle
            : meta.label,
        };
      }),
    [state.routes, descriptors]
  );

  const handleSelect = (navKey: PrimaryNavKey) => {
    const targetRouteName = navKeyToRouteName(navKey);
    const routeIndex = state.routes.findIndex((r) => r.name === targetRouteName);
    const targetRoute = routeIndex >= 0 ? state.routes[routeIndex] : undefined;
    if (!targetRoute) {
      return;
    }

    const isFocused = state.index === routeIndex;
    emitTabPressAndNavigate(navigation, targetRoute, isFocused);
  };

  const minTouch = layout.mobile.minTouchTarget;
  const copilotTooltip = 'Open LifeOS Copilot AI Assistant';

  const copilotAction = (
    <SpotlightAnchor id="desktop-sidebar-copilot" style={isSidebarCollapsed ? undefined : { width: '100%' }}>
      <TouchableOpacity
        testID="desktop-sidebar-copilot"
        onPress={() => router.push('/copilot' as any)}
        activeOpacity={0.82}
        accessibilityRole="button"
        accessibilityLabel={copilotTooltip}
        accessibilityHint="Opens the LifeOS Copilot AI Assistant"
        {...(Platform.OS === 'web' ? ({ title: copilotTooltip } as object) : {})}
        style={[
          styles.copilotButton,
          shadows.intelligenceGlow,
          isSidebarCollapsed
            ? {
                width: minTouch,
                height: minTouch,
                paddingHorizontal: 0,
                justifyContent: 'center',
              }
            : {
                width: '100%',
                minHeight: minTouch,
                paddingHorizontal: space.space3,
                justifyContent: 'flex-start',
              },
          {
            minWidth: minTouch,
            minHeight: minTouch,
            borderRadius: radii.control,
            backgroundColor: colors.cyanTint,
            borderColor: colors.borderActive,
          },
        ]}
      >
        <View style={styles.copilotIconWrap}>
          <Sparkles size={18} color={colors.accentCyan} strokeWidth={2.2} />
        </View>
        {!isSidebarCollapsed ? (
          <View style={styles.copilotTextWrap}>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: fonts.semiBold,
                fontSize: 13,
                lineHeight: 18,
                color: colors.textPrimary,
              }}
            >
              LifeOS Copilot
            </Text>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: fonts.medium,
                fontSize: 10,
                lineHeight: 14,
                color: colors.accentCyan,
              }}
            >
              AI Assistant
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>
    </SpotlightAnchor>
  );

  return (
    <Navigation
      variant="sidebar"
      testID="desktop-sidebar"
      activeKey={activeKey}
      onSelect={handleSelect}
      items={items}
      copilotAction={copilotAction}
      style={{
        paddingTop: Math.max(insets.top, space.space5),
        paddingBottom: Math.max(insets.bottom, space.space5),
      }}
    />
  );
};

const styles = StyleSheet.create({
  copilotButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 10,
  },
  copilotIconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  copilotTextWrap: {
    flex: 1,
    minWidth: 0,
  },
});
