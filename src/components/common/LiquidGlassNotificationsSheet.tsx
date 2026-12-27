import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Bell, Calendar, CheckCheck, CheckSquare, Sparkles, Wallet, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { AppNotificationItem, buildLiveNotifications } from '../../utils/notificationEngine';

export interface LiquidGlassNotificationsSheetProps {
  visible: boolean;
  onClose: () => void;
  onNavigate: (route: string) => void;
  onMarkAllRead: () => void;
}

function renderIcon(category: AppNotificationItem['category'], color: string) {
  switch (category) {
    case 'task':
      return <CheckSquare size={15} color={color} strokeWidth={2.2} />;
    case 'calendar':
      return <Calendar size={15} color={color} strokeWidth={2.2} />;
    case 'bill':
      return <Wallet size={15} color={color} strokeWidth={2.2} />;
    case 'briefing':
      return <Sparkles size={15} color={color} strokeWidth={2.2} />;
  }
}

/**
 * High-clarity Liquid Glass Notification Center sheet.
 * Displays live reminders with deep links, Mark All Read, and optional Web Push permission.
 */
export const LiquidGlassNotificationsSheet: React.FC<LiquidGlassNotificationsSheetProps> = ({
  visible,
  onClose,
  onNavigate,
  onMarkAllRead,
}) => {
  const { colors, fonts, isDark } = useTheme();
  const { tasks, events, bills } = useLifeOS();
  const [readIds, setReadIds] = useState<Record<string, boolean>>({});
  const [browserPerm, setBrowserPerm] = useState<string>(() => {
    if (Platform.OS === 'web' && typeof Notification !== 'undefined') {
      return Notification.permission;
    }
    return 'unsupported';
  });

  const notifications = useMemo(
    () => buildLiveNotifications({ tasks, events, bills }),
    [tasks, events, bills]
  );

  if (!visible) return null;

  const handleEnableBrowserAlerts = async () => {
    if (Platform.OS !== 'web' || typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setBrowserPerm(result);
    } catch {
      // Ignore permission prompt errors
    }
  };

  const handleMarkAll = () => {
    const next: Record<string, boolean> = {};
    notifications.forEach((n) => {
      next[n.id] = true;
    });
    setReadIds(next);
    onMarkAllRead();
  };

  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(30px) saturate(195%)',
          WebkitBackdropFilter: 'blur(30px) saturate(195%)',
          boxShadow: isDark
            ? '0 24px 64px rgba(0, 0, 0, 0.52), inset 0 1.5px 0 rgba(255,255,255,0.24)'
            : '0 24px 64px rgba(15, 23, 42, 0.16), inset 0 1.5px 0 rgba(255,255,255,0.95)',
        } as unknown as ViewStyle)
      : undefined;

  return (
    <View style={styles.overlayRoot} testID="notifications-center-sheet">
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close notifications" />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: isDark ? 'rgba(20, 24, 34, 0.72)' : 'rgba(255, 255, 255, 0.74)',
            borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.92)',
          },
          webGlass,
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Bell size={16} color={colors.accentBlue} strokeWidth={2.2} />
            <Text style={[styles.title, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
              Notifications
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              testID="notifications-mark-all-read"
              onPress={handleMarkAll}
              style={styles.markReadBtn}
              accessibilityRole="button"
            >
              <CheckCheck size={14} color={colors.accentBlue} strokeWidth={2.2} />
              <Text style={[styles.markReadText, { fontFamily: fonts.semiBold, color: colors.accentBlue }]}>
                Mark all read
              </Text>
            </Pressable>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <X size={17} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
          </View>
        </View>

        {browserPerm === 'default' ? (
          <Pressable
            testID="notifications-enable-browser-btn"
            onPress={handleEnableBrowserAlerts}
            style={({ pressed }) => [
              styles.permBanner,
              {
                backgroundColor: colors.blueTint,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.permText, { fontFamily: fonts.semiBold, color: colors.accentBlue }]}>
              Enable browser reminder alerts
            </Text>
          </Pressable>
        ) : null}

        <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          {notifications.map((item) => {
            const isRead = Boolean(readIds[item.id]);
            const toneColor =
              item.tone === 'warning'
                ? colors.danger
                : item.tone === 'positive'
                  ? colors.success
                  : colors.accentBlue;
            return (
              <Pressable
                key={item.id}
                testID={`notification-item-${item.id}`}
                onPress={() => {
                  setReadIds((prev) => ({ ...prev, [item.id]: true }));
                  onClose();
                  onNavigate(item.route);
                }}
                style={({ pressed }) => [
                  styles.itemRow,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.6)',
                    borderColor: colors.borderSubtle,
                    opacity: pressed ? 0.78 : isRead ? 0.65 : 1,
                  },
                ]}
              >
                <View style={[styles.itemIcon, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surfaceSecondary }]}>
                  {renderIcon(item.category, toneColor)}
                </View>
                <View style={styles.itemTextCol}>
                  <Text style={[styles.itemTitle, { fontFamily: fonts.semiBold, color: colors.textPrimary }]}>
                    {item.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.itemSubtitle, { fontFamily: fonts.regular, color: colors.textSecondary }]}
                  >
                    {item.subtitle}
                  </Text>
                </View>
                {!isRead ? <View style={[styles.unreadDot, { backgroundColor: colors.accentBlue }]} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 85,
    justifyContent: 'flex-end',
    alignItems: 'center',
    padding: 14,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(10, 14, 22, 0.35)',
  },
  sheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '75%',
    borderRadius: 28,
    borderWidth: 1.4,
    padding: 18,
    gap: 12,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 16.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  markReadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  markReadText: {
    fontSize: 12.5,
  },
  permBanner: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  permText: {
    fontSize: 13,
  },
  list: {
    flexShrink: 1,
  },
  listContent: {
    gap: 8,
    paddingBottom: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  itemIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  itemTitle: {
    fontSize: 13.5,
  },
  itemSubtitle: {
    fontSize: 12,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
});
