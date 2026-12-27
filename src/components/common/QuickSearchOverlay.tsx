import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowUpRight,
  Calendar,
  CheckSquare,
  Search,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLifeOS } from '../../context/LifeOSContext';
import { formatCurrency } from '../../utils/financeUtils';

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

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface QuickSearchOverlayProps {
  visible: boolean;
  onClose: () => void;
}

interface SearchResultItem {
  id: string;
  section: 'Quick Actions' | 'Tasks' | 'Calendar' | 'Bills';
  title: string;
  subtitle: string;
  route: string;
  icon: 'copilot' | 'task' | 'calendar' | 'bill';
}

/**
 * Beautiful UI (#18 Search) Mobile-first Apple Liquid Glass quick search overlay.
 * Instantly filters Tasks, Calendar events, Bills, and quick Copilot actions.
 */
export const QuickSearchOverlay: React.FC<QuickSearchOverlayProps> = ({
  visible,
  onClose,
}) => {
  const router = useRouter();
  const { tasks, events, bills } = useLifeOS();
  const { colors, fonts, isDark, prefersReducedMotion } = useTheme();

  const [query, setQuery] = useState('');
  const [mounted, setMounted] = useState(visible);
  const anim = useRef(HAS_ANIMATED ? new Animated.Value(visible ? 1 : 0) : null);

  useEffect(() => {
    if (!visible) {
      setQuery('');
    }
    if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
      setMounted(visible);
      anim.current?.setValue(visible ? 1 : 0);
      return;
    }

    if (visible) {
      setMounted(true);
      Animated.spring(anim.current, {
        toValue: 1,
        stiffness: 310,
        damping: 26,
        mass: 0.8,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    } else if (mounted) {
      Animated.timing(anim.current, {
        toValue: 0,
        duration: 170,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false);
        }
      });
    }
  }, [visible, prefersReducedMotion, mounted]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: SearchResultItem[] = [];

    const quickActions: SearchResultItem[] = [
      {
        id: 'qa-copilot',
        section: 'Quick Actions',
        title: 'Ask LifeOS Copilot',
        subtitle: 'Plan your week, draft a task, or schedule focus time',
        route: '/copilot',
        icon: 'copilot',
      },
      {
        id: 'qa-tasks',
        section: 'Quick Actions',
        title: 'Open Tasks & Routines',
        subtitle: `${tasks.filter((t) => !t.completed).length} active tasks`,
        route: '/(tabs)/tasks',
        icon: 'task',
      },
      {
        id: 'qa-calendar',
        section: 'Quick Actions',
        title: 'Open Calendar Schedule',
        subtitle: `${events.length} scheduled events`,
        route: '/(tabs)/calendar',
        icon: 'calendar',
      },
      {
        id: 'qa-finance',
        section: 'Quick Actions',
        title: 'Open Finance & Bills',
        subtitle: `${bills.filter((b) => !b.isPaid).length} upcoming bills`,
        route: '/(tabs)/finance',
        icon: 'bill',
      },
    ];

    if (!q) {
      return quickActions;
    }

    for (const action of quickActions) {
      if (
        action.title.toLowerCase().includes(q) ||
        action.subtitle.toLowerCase().includes(q)
      ) {
        list.push(action);
      }
    }

    for (const task of tasks) {
      if (
        task.title.toLowerCase().includes(q) ||
        task.domain.toLowerCase().includes(q) ||
        (task.projectTag || '').toLowerCase().includes(q)
      ) {
        list.push({
          id: `task-${task.id}`,
          section: 'Tasks',
          title: task.title,
          subtitle: `${task.completed ? 'Completed' : task.priority} · ${task.timeSlot || task.domain}`,
          route: '/(tabs)/tasks',
          icon: 'task',
        });
      }
    }

    for (const ev of events) {
      if (
        ev.title.toLowerCase().includes(q) ||
        (ev.location || '').toLowerCase().includes(q) ||
        ev.category.toLowerCase().includes(q)
      ) {
        list.push({
          id: `ev-${ev.id}`,
          section: 'Calendar',
          title: ev.title,
          subtitle: `${ev.date} · ${ev.startTime} – ${ev.endTime}`,
          route: '/(tabs)/calendar',
          icon: 'calendar',
        });
      }
    }

    for (const bill of bills) {
      if (
        bill.merchant.toLowerCase().includes(q) ||
        bill.category.toLowerCase().includes(q)
      ) {
        list.push({
          id: `bill-${bill.id}`,
          section: 'Bills',
          title: bill.merchant,
          subtitle: `${formatCurrency(bill.amount)} · ${bill.isPaid ? 'Paid' : `Due ${bill.dueDate}`}`,
          route: '/(tabs)/finance',
          icon: 'bill',
        });
      }
    }

    return list.slice(0, 12);
  }, [query, tasks, events, bills]);

  if (!mounted) {
    return null;
  }

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const webGlassStyle: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(30px) saturate(195%)',
          WebkitBackdropFilter: 'blur(30px) saturate(195%)',
          boxShadow: isDark
            ? '0 24px 64px rgba(0,0,0,0.52), inset 0 1.5px 0 rgba(255,255,255,0.24)'
            : '0 24px 64px rgba(15,23,42,0.18), inset 0 1.5px 0 rgba(255,255,255,0.95)',
        } as unknown as ViewStyle)
      : undefined;

  const renderIcon = (kind: SearchResultItem['icon']) => {
    switch (kind) {
      case 'copilot':
        return <Sparkles size={15} color={colors.accentBlue} strokeWidth={2.2} />;
      case 'calendar':
        return <Calendar size={15} color={colors.textPrimary} strokeWidth={2} />;
      case 'bill':
        return <Wallet size={15} color={colors.textPrimary} strokeWidth={2} />;
      case 'task':
      default:
        return <CheckSquare size={15} color={colors.textPrimary} strokeWidth={2} />;
    }
  };

  const glassCard = (
    <View
      testID="quick-search-glass-card"
      style={[
        styles.glassCard,
        {
          backgroundColor: isDark
            ? 'rgba(20, 24, 34, 0.62)'
            : 'rgba(255, 255, 255, 0.62)',
          borderColor: isDark
            ? 'rgba(255, 255, 255, 0.22)'
            : 'rgba(255, 255, 255, 0.9)',
        },
        webGlassStyle,
      ]}
    >
      {OptionalBlurView && Platform.OS !== 'web' ? (
        <OptionalBlurView
          intensity={isDark ? 55 : 65}
          tint={isDark ? 'dark' : 'light'}
          style={styles.absoluteFill}
        />
      ) : null}

      {/* Top Search Bar */}
      <View
        style={[
          styles.searchBarRow,
          { borderBottomColor: colors.borderSubtle },
        ]}
      >
        <Search size={17} color={colors.textMuted} strokeWidth={2.1} />
        <TextInput
          testID="quick-search-input"
          autoFocus
          value={query}
          onChangeText={setQuery}
          placeholder="Search tasks, events, bills..."
          placeholderTextColor={colors.textMuted}
          style={[
            styles.searchInput,
            { fontFamily: fonts.regular, color: colors.textPrimary },
          ]}
          accessibilityLabel="Quick search across LifeOS"
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => setQuery('')}
            hitSlop={6}
            style={webPointer}
            accessibilityRole="button"
            accessibilityLabel="Clear search text"
          >
            <X size={15} color={colors.textMuted} strokeWidth={2.2} />
          </Pressable>
        ) : null}
        <Pressable
          testID="quick-search-close-btn"
          onPress={onClose}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close search"
          style={({ pressed }) => [
            styles.closePill,
            {
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.12)'
                : 'rgba(17, 18, 20, 0.08)',
            },
            webPointer,
            pressed && styles.pressed,
          ]}
        >
          <X size={14} color={colors.textPrimary} strokeWidth={2.2} />
        </Pressable>
      </View>

      {/* Live Results List */}
      <ScrollView
        style={styles.resultsScroll}
        contentContainerStyle={styles.resultsContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {results.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text
              style={[
                styles.emptyTitle,
                { fontFamily: fonts.semiBold, color: colors.textPrimary },
              ]}
            >
              No matches for &ldquo;{query.trim()}&rdquo;
            </Text>
            <Text
              style={[
                styles.emptySub,
                { fontFamily: fonts.regular, color: colors.textMuted },
              ]}
            >
              Try searching a task, calendar event, bill, or ask Copilot.
            </Text>
          </View>
        ) : (
          results.map((item) => (
            <Pressable
              key={item.id}
              testID={`quick-search-result-${item.id}`}
              onPress={() => {
                onClose();
                router.push(item.route as any);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${item.subtitle}`}
              style={({ pressed }) => [
                styles.resultRow,
                {
                  backgroundColor: isDark
                    ? 'rgba(255, 255, 255, 0.05)'
                    : 'rgba(255, 255, 255, 0.65)',
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.resultIconWrap,
                  { backgroundColor: colors.surfaceSecondary },
                ]}
              >
                {renderIcon(item.icon)}
              </View>
              <View style={styles.resultTextCol}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.resultTitle,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  {item.title}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.resultSub,
                    { fontFamily: fonts.regular, color: colors.textMuted },
                  ]}
                >
                  {item.section} · {item.subtitle}
                </Text>
              </View>
              <ArrowUpRight size={14} color={colors.textMuted} strokeWidth={2} />
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );

  if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
    return (
      <View style={styles.overlayRoot} pointerEvents="box-none">
        <Pressable
          testID="quick-search-backdrop"
          onPress={onClose}
          style={[
            styles.backdrop,
            {
              backgroundColor: isDark
                ? 'rgba(4, 6, 12, 0.56)'
                : 'rgba(15, 23, 42, 0.24)',
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close search overlay"
        />
        <View style={styles.cardPositioner} pointerEvents="box-none">
          {glassCard}
        </View>
      </View>
    );
  }

  const translateY = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [-24, 0],
  });
  const scale = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [0.95, 1],
  });

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <Animated.View style={[styles.absoluteFill, { opacity: anim.current }]}>
        <Pressable
          testID="quick-search-backdrop"
          onPress={onClose}
          style={[
            styles.backdrop,
            {
              backgroundColor: isDark
                ? 'rgba(4, 6, 12, 0.56)'
                : 'rgba(15, 23, 42, 0.24)',
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close search overlay"
        />
      </Animated.View>

      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.cardPositioner,
          {
            opacity: anim.current,
            transform: [{ translateY }, { scale }],
          },
        ]}
      >
        {glassCard}
      </Animated.View>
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
    zIndex: 95,
    alignItems: 'center',
    paddingTop: 64,
  },
  absoluteFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdrop: {
    flex: 1,
  },
  cardPositioner: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '72%',
    paddingHorizontal: 16,
  },
  glassCard: {
    borderRadius: 28,
    borderWidth: 1.4,
    overflow: 'hidden',
    position: 'relative',
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 0,
  },
  closePill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultsScroll: {
    maxHeight: 380,
  },
  resultsContent: {
    padding: 12,
    gap: 7,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: 15,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  resultIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  resultTitle: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  resultSub: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  emptyWrap: {
    paddingVertical: 28,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 4,
  },
  emptyTitle: {
    fontSize: 14,
    lineHeight: 19,
  },
  emptySub: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.97 }],
  },
});
