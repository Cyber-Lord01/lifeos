import React from 'react';
import {
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import {
  Calendar,
  CheckSquare,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  User,
  Wallet,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

export type PrimaryNavKey = 'home' | 'tasks' | 'calendar' | 'finance' | 'profile';

export interface NavigationItem {
  key: PrimaryNavKey;
  label: string;
  badgeCount?: number;
  icon?: React.ReactNode;
}

export const DEFAULT_PRIMARY_NAV_ITEMS: readonly NavigationItem[] = Object.freeze([
  { key: 'home', label: 'Home' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'finance', label: 'Finance' },
  { key: 'profile', label: 'Profile' },
]);

export interface NavigationProps {
  activeKey: PrimaryNavKey;
  onSelect: (key: PrimaryNavKey) => void;
  items?: readonly NavigationItem[];
  variant?: 'adaptive' | 'bottom' | 'sidebar';
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  collapsible?: boolean;
  collapseToggleTestID?: string;
  brandTitle?: string;
  brandSubtitle?: string;
  copilotAction?: React.ReactNode;
  bottomInset?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function renderDefaultNavIcon(key: PrimaryNavKey, color: string, size: number): React.ReactNode {
  switch (key) {
    case 'home':
      return <Home size={size} color={color} />;
    case 'tasks':
      return <CheckSquare size={size} color={color} />;
    case 'calendar':
      return <Calendar size={size} color={color} />;
    case 'finance':
      return <Wallet size={size} color={color} />;
    case 'profile':
      return <User size={size} color={color} />;
  }
}

/**
 * Primary LifeOS navigation covering Home, Tasks, Calendar, Finance, and Profile.
 * Adapts automatically between a translucent floating bottom dock on mobile and a
 * persistent collapsible left sidebar (248px expanded / 72px collapsed) on desktop.
 */
export function Navigation({
  activeKey,
  onSelect,
  items = DEFAULT_PRIMARY_NAV_ITEMS,
  variant = 'adaptive',
  collapsed,
  onToggleCollapse,
  collapsible = true,
  collapseToggleTestID = 'nav-sidebar-toggle',
  brandTitle = 'LifeOS',
  brandSubtitle = 'Adaptive OS',
  copilotAction,
  bottomInset = 12,
  style,
  testID,
}: NavigationProps) {
  const {
    colors,
    elevation,
    typography,
    fonts,
    radii,
    space,
    layout,
    isDesktop,
    isSidebarCollapsed,
    toggleSidebar,
    getModuleAccent,
  } = useTheme();

  const resolvedVariant: 'bottom' | 'sidebar' =
    variant === 'adaptive' ? (isDesktop ? 'sidebar' : 'bottom') : variant;
  const isCollapsed = collapsed ?? isSidebarCollapsed;
  const handleToggleCollapse = onToggleCollapse ?? toggleSidebar;

  if (resolvedVariant === 'sidebar') {
    const sidebarWidth = isCollapsed
      ? layout.desktop.sidebarCollapsedWidth
      : layout.desktop.sidebarWidth;
    const collapseActionLabel = isCollapsed
      ? 'Expand sidebar navigation'
      : 'Collapse sidebar navigation';

    return (
      <View
        testID={testID}
        accessibilityRole="tablist"
        style={[
          elevation.floating,
          styles.sidebar,
          {
            width: sidebarWidth,
            backgroundColor: colors.surfacePrimary,
            borderColor: colors.borderSubtle,
            borderRadius: 0,
            borderRightWidth: 1,
            paddingHorizontal: isCollapsed ? space.space2 : space.space4,
            paddingVertical: space.space5,
          },
          style,
        ]}
      >
        <View
          style={[
            isCollapsed ? styles.brandHeaderCollapsed : styles.brandHeader,
            { marginBottom: space.space5 },
          ]}
        >
          <View style={styles.brandIdentityRow}>
            <View
              style={[
                styles.brandMark,
                {
                  backgroundColor: colors.cyanTint,
                  borderColor: colors.borderActive,
                  borderRadius: radii.md,
                },
              ]}
            >
              <View style={[styles.brandDot, { backgroundColor: colors.accentCyan }]} />
            </View>
            {!isCollapsed ? (
              <View>
                <Text style={typography.h3}>{brandTitle}</Text>
                <Text style={typography.caption}>{brandSubtitle}</Text>
              </View>
            ) : null}
          </View>

          {collapsible ? (
            <TouchableOpacity
              testID={collapseToggleTestID}
              onPress={handleToggleCollapse}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={collapseActionLabel}
              accessibilityHint={collapseActionLabel}
              accessibilityState={{ expanded: !isCollapsed }}
              {...(Platform.OS === 'web' ? ({ title: collapseActionLabel } as object) : {})}
              style={[
                styles.collapseButton,
                {
                  minWidth: layout.mobile.minTouchTarget,
                  minHeight: layout.mobile.minTouchTarget,
                  borderRadius: radii.control,
                  backgroundColor: colors.surfaceSecondary,
                  borderColor: colors.borderSubtle,
                },
              ]}
            >
              {isCollapsed ? (
                <PanelLeftOpen size={18} color={colors.accentCyan} />
              ) : (
                <PanelLeftClose size={18} color={colors.textSecondary} />
              )}
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.sidebarItems}>
          {items.map((item) => {
            const active = item.key === activeKey;
            const accent = getModuleAccent(item.key);
            const tint = active ? accent.primary : colors.textSecondary;
            const badgeText =
              typeof item.badgeCount === 'number' && item.badgeCount > 0
                ? String(item.badgeCount)
                : null;
            const tooltipText = badgeText ? `${item.label} (${badgeText})` : item.label;

            return (
              <TouchableOpacity
                key={item.key}
                onPress={() => onSelect(item.key)}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityLabel={tooltipText}
                accessibilityHint={tooltipText}
                accessibilityState={{ selected: active }}
                {...(Platform.OS === 'web' && isCollapsed ? ({ title: tooltipText } as object) : {})}
                style={[
                  styles.sidebarItem,
                  isCollapsed && styles.sidebarItemCollapsed,
                  {
                    minHeight: layout.mobile.minTouchTarget,
                    borderRadius: radii.control,
                    paddingHorizontal: isCollapsed ? 0 : space.space3,
                    backgroundColor: active ? accent.tint : 'transparent',
                    borderColor: active ? accent.border : 'transparent',
                  },
                ]}
              >
                <View style={styles.navLabelRow}>
                  {item.icon ?? renderDefaultNavIcon(item.key, tint, 18)}
                  {!isCollapsed ? (
                    <Text
                      style={[
                        typography.body,
                        {
                          color: active ? colors.textPrimary : colors.textSecondary,
                          fontFamily: active ? fonts.semiBold : fonts.medium,
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                  ) : null}
                </View>

                {badgeText ? (
                  isCollapsed ? (
                    <View
                      style={[
                        styles.collapsedBadgeDot,
                        { backgroundColor: colors.accentViolet },
                      ]}
                    />
                  ) : (
                    <View
                      style={[
                        styles.badgeCount,
                        { backgroundColor: colors.violetTint, borderRadius: radii.pill },
                      ]}
                    >
                      <Text
                        style={[
                          typography.caption,
                          typography.tabular,
                          { color: colors.accentViolet },
                        ]}
                      >
                        {badgeText}
                      </Text>
                    </View>
                  )
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        {copilotAction ? (
          <View
            style={[
              styles.sidebarFooter,
              isCollapsed && styles.sidebarFooterCollapsed,
              { borderTopColor: colors.borderSubtle },
            ]}
          >
            {copilotAction}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        elevation.floating,
        styles.bottomBar,
        {
          backgroundColor: colors.surfaceFloating,
          borderColor: colors.borderSubtle,
          borderRadius: radii.dialog,
          paddingBottom: bottomInset,
          paddingTop: space.space2,
          paddingHorizontal: space.space2,
        },
        style,
      ]}
    >
      {items.map((item) => {
        const active = item.key === activeKey;
        const accent = getModuleAccent(item.key);
        const tint = active ? accent.primary : colors.textMuted;
        return (
          <TouchableOpacity
            key={item.key}
            onPress={() => onSelect(item.key)}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            style={[
              styles.bottomItem,
              {
                minHeight: layout.mobile.minTouchTarget,
                borderRadius: radii.control,
                backgroundColor: active ? accent.tint : 'transparent',
              },
            ]}
          >
            {item.icon ?? renderDefaultNavIcon(item.key, tint, 19)}
            <Text
              numberOfLines={1}
              style={[
                typography.caption,
                {
                  marginTop: 3,
                  color: active ? accent.primary : colors.textMuted,
                  fontFamily: active ? fonts.semiBold : fonts.medium,
                },
              ]}
            >
              {item.label}
            </Text>
            <View
              style={[
                styles.bottomActiveBar,
                { backgroundColor: active ? accent.primary : 'transparent' },
              ]}
            />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    height: '100%',
    borderWidth: 0,
    justifyContent: 'space-between',
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandHeaderCollapsed: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
  },
  brandIdentityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandMark: {
    width: 36,
    height: 36,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandDot: {
    width: 12,
    height: 12,
    borderRadius: 999,
  },
  collapseButton: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarItems: {
    flex: 1,
    gap: 6,
  },
  sidebarItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
  },
  sidebarItemCollapsed: {
    justifyContent: 'center',
    position: 'relative',
  },
  navLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badgeCount: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  collapsedBadgeDot: {
    position: 'absolute',
    top: 8,
    right: 12,
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  sidebarFooter: {
    borderTopWidth: 1,
    paddingTop: 16,
  },
  sidebarFooterCollapsed: {
    alignItems: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  bottomItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
  },
  bottomActiveBar: {
    width: 14,
    height: 3,
    borderRadius: 999,
    marginTop: 2,
  },
});
