import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { MessageSquare, Search, SquarePen, Trash2, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { AIConversationSummary } from '../../services/assistantService';
import { LifeOSLogoMark } from '../common/LifeOSLogoMark';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const DRAWER_WIDTH = 284;

export interface CopilotSidebarProps {
  open: boolean;
  isDesktop: boolean;
  conversations: AIConversationSummary[];
  activeConversationId: string | null;
  isLoading?: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onSelectConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
}

interface ConversationGroup {
  label: string;
  items: AIConversationSummary[];
}

function groupConversationsByRecency(
  conversations: AIConversationSummary[]
): ConversationGroup[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfWeek = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const today: AIConversationSummary[] = [];
  const yesterday: AIConversationSummary[] = [];
  const week: AIConversationSummary[] = [];
  const earlier: AIConversationSummary[] = [];

  for (const item of conversations) {
    const ts = new Date(item.updated_at || item.created_at).getTime();
    if (Number.isNaN(ts) || ts >= startOfToday) {
      today.push(item);
    } else if (ts >= startOfYesterday) {
      yesterday.push(item);
    } else if (ts >= startOfWeek) {
      week.push(item);
    } else {
      earlier.push(item);
    }
  }

  const groups: ConversationGroup[] = [];
  if (today.length > 0) groups.push({ label: 'Today', items: today });
  if (yesterday.length > 0) groups.push({ label: 'Yesterday', items: yesterday });
  if (week.length > 0) groups.push({ label: 'Previous 7 days', items: week });
  if (earlier.length > 0) groups.push({ label: 'Earlier', items: earlier });
  return groups;
}

/**
 * ChatGPT-style Copilot history sidebar:
 * - Desktop: toggleable persistent left sidebar rail
 * - Mobile: smooth spring slide-over drawer with dimmed backdrop
 */
export const CopilotSidebar: React.FC<CopilotSidebarProps> = ({
  open,
  isDesktop,
  conversations,
  activeConversationId,
  isLoading = false,
  onClose,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
}) => {
  const { colors, fonts, radii, shadows, isDark, prefersReducedMotion } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(open);

  const slideAnim = useRef(HAS_ANIMATED ? new Animated.Value(open ? 1 : 0) : null);

  useEffect(() => {
    if (isDesktop) {
      setMounted(open);
      slideAnim.current?.setValue(open ? 1 : 0);
      return;
    }

    if (!HAS_ANIMATED || !slideAnim.current || prefersReducedMotion) {
      setMounted(open);
      slideAnim.current?.setValue(open ? 1 : 0);
      return;
    }

    if (open) {
      setMounted(true);
      Animated.spring(slideAnim.current, {
        toValue: 1,
        stiffness: 310,
        damping: 28,
        mass: 0.85,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    } else if (mounted) {
      Animated.timing(slideAnim.current, {
        toValue: 0,
        duration: 200,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false);
          setConfirmDeleteId(null);
        }
      });
    }
  }, [open, isDesktop, prefersReducedMotion, mounted]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.last_message_preview || '').toLowerCase().includes(q)
    );
  }, [conversations, searchQuery]);

  const groups = useMemo(
    () => groupConversationsByRecency(filteredConversations),
    [filteredConversations]
  );

  if (!mounted) {
    return null;
  }

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const sidebarBg = isDark ? '#121418' : '#F4F6FA';

  const sidebarInner = (
    <View
      testID="copilot-sidebar-panel"
      style={[
        styles.panel,
        {
          backgroundColor: sidebarBg,
          borderRightColor: colors.borderSubtle,
        },
        !isDesktop && shadows.floating,
      ]}
    >
      {/* Sidebar Header */}
      <View style={styles.headerRow}>
        <View style={styles.brandRow}>
          <LifeOSLogoMark size={24} />
          <Text
            style={[
              styles.brandTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            Chats
          </Text>
        </View>

        {!isDesktop ? (
          <Pressable
            testID="copilot-sidebar-close-btn"
            onPress={onClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close chat history sidebar"
            style={({ pressed }) => [
              styles.iconBtn,
              { backgroundColor: colors.surfaceSecondary },
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <X size={16} color={colors.textPrimary} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      {/* Primary New Chat CTA */}
      <Pressable
        testID="copilot-sidebar-new-chat-btn"
        onPress={() => {
          setConfirmDeleteId(null);
          onNewChat();
          if (!isDesktop) onClose();
        }}
        accessibilityRole="button"
        accessibilityLabel="Start a new chat"
        style={({ pressed }) => [
          styles.newChatBtn,
          shadows.subtle,
          {
            backgroundColor: colors.accentCyan,
            borderRadius: radii.pill,
          },
          webPointer,
          pressed && styles.pressed,
        ]}
      >
        <SquarePen size={15} color={colors.onAccentCyan} strokeWidth={2.2} />
        <Text
          style={[
            styles.newChatLabel,
            { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
          ]}
        >
          New chat
        </Text>
      </Pressable>

      {/* Search Filter */}
      {conversations.length > 0 ? (
        <View
          style={[
            styles.searchWrap,
            {
              backgroundColor: colors.surfacePrimary,
              borderColor: colors.borderSubtle,
            },
          ]}
        >
          <Search size={14} color={colors.textMuted} strokeWidth={2} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search chats..."
            placeholderTextColor={colors.textMuted}
            style={[
              styles.searchInput,
              { fontFamily: fonts.regular, color: colors.textPrimary },
            ]}
            accessibilityLabel="Search conversation history"
          />
          {searchQuery.length > 0 ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              hitSlop={6}
              style={webPointer}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <X size={13} color={colors.textMuted} strokeWidth={2} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Grouped Conversation List */}
      <ScrollView
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {isLoading && conversations.length === 0 ? (
          <View style={styles.emptyWrap}>
            <ActivityIndicator size="small" color={colors.textMuted} />
          </View>
        ) : groups.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text
              style={[
                styles.emptyTitle,
                { fontFamily: fonts.medium, color: colors.textSecondary },
              ]}
            >
              {searchQuery.trim() ? 'No matching chats' : 'No saved chats yet'}
            </Text>
            <Text
              style={[
                styles.emptySub,
                { fontFamily: fonts.regular, color: colors.textMuted },
              ]}
            >
              {searchQuery.trim()
                ? 'Try a different keyword.'
                : 'Your conversations with LifeOS Copilot will appear here automatically.'}
            </Text>
          </View>
        ) : (
          groups.map((group) => (
            <View key={group.label} style={styles.groupBlock}>
              <Text
                style={[
                  styles.groupLabel,
                  { fontFamily: fonts.semiBold, color: colors.textMuted },
                ]}
              >
                {group.label}
              </Text>
              {group.items.map((item) => {
                const isActive = item.id === activeConversationId;
                const isConfirming = confirmDeleteId === item.id;
                return (
                  <View
                    key={item.id}
                    style={[
                      styles.threadRow,
                      isActive && {
                        backgroundColor: colors.surfacePrimary,
                        borderColor: colors.borderSubtle,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <Pressable
                      testID={`copilot-thread-${item.id}`}
                      onPress={() => {
                        setConfirmDeleteId(null);
                        onSelectConversation(item.id);
                        if (!isDesktop) onClose();
                      }}
                      style={({ pressed }) => [
                        styles.threadSelectBtn,
                        webPointer,
                        pressed && { opacity: 0.72 },
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive }}
                      accessibilityLabel={`Open chat: ${item.title}`}
                    >
                      <MessageSquare
                        size={14}
                        color={isActive ? colors.textPrimary : colors.textMuted}
                        strokeWidth={2}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.threadTitle,
                          {
                            fontFamily: isActive ? fonts.semiBold : fonts.medium,
                            color: isActive ? colors.textPrimary : colors.textSecondary,
                          },
                        ]}
                      >
                        {item.title}
                      </Text>
                    </Pressable>

                    <Pressable
                      testID={`copilot-thread-delete-${item.id}`}
                      onPress={() => {
                        if (isConfirming) {
                          setConfirmDeleteId(null);
                          onDeleteConversation(item.id);
                        } else {
                          setConfirmDeleteId(item.id);
                        }
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={
                        isConfirming
                          ? `Confirm delete ${item.title}`
                          : `Delete ${item.title}`
                      }
                      style={({ pressed }) => [
                        styles.deleteBtn,
                        isConfirming && {
                          backgroundColor: colors.danger,
                          paddingHorizontal: 8,
                        },
                        webPointer,
                        pressed && styles.pressed,
                      ]}
                    >
                      {isConfirming ? (
                        <Text
                          style={[
                            styles.confirmDeleteText,
                            { fontFamily: fonts.semiBold },
                          ]}
                        >
                          Delete
                        </Text>
                      ) : (
                        <Trash2 size={13} color={colors.textMuted} strokeWidth={1.9} />
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );

  // Desktop: persistent toggleable left rail
  if (isDesktop) {
    return (
      <View
        style={[
          styles.desktopRailHost,
          Platform.OS === 'web'
            ? ({
                transitionProperty: 'width, opacity',
                transitionDuration: '200ms',
                transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
              } as ViewStyle)
            : undefined,
        ]}
      >
        {sidebarInner}
      </View>
    );
  }

  // Mobile: spring slide-over drawer + dimmed backdrop
  if (!HAS_ANIMATED || !slideAnim.current || prefersReducedMotion) {
    return (
      <View style={styles.mobileOverlayRoot} pointerEvents="box-none">
        <Pressable
          testID="copilot-sidebar-backdrop"
          onPress={onClose}
          style={styles.backdropFill}
          accessibilityRole="button"
          accessibilityLabel="Close sidebar"
        />
        <View style={styles.mobileDrawerHost}>{sidebarInner}</View>
      </View>
    );
  }

  const translateX = slideAnim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [-DRAWER_WIDTH - 16, 0],
  });

  return (
    <View style={styles.mobileOverlayRoot} pointerEvents="box-none">
      <Animated.View
        style={[
          styles.backdropAnimWrap,
          { opacity: slideAnim.current },
        ]}
      >
        <Pressable
          testID="copilot-sidebar-backdrop"
          onPress={onClose}
          style={styles.backdropFill}
          accessibilityRole="button"
          accessibilityLabel="Close sidebar"
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.mobileDrawerHost,
          { transform: [{ translateX }] },
        ]}
      >
        {sidebarInner}
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  desktopRailHost: {
    width: DRAWER_WIDTH,
    height: '100%',
    flexShrink: 0,
  },
  mobileOverlayRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 80,
  },
  backdropAnimWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdropFill: {
    flex: 1,
    backgroundColor: 'rgba(10, 12, 16, 0.42)',
  },
  mobileDrawerHost: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: DRAWER_WIDTH,
    maxWidth: '84%',
  },
  panel: {
    flex: 1,
    borderRightWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  brandTitle: {
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: -0.25,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  newChatLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    letterSpacing: -0.1,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    height: 36,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 0,
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 24,
    gap: 14,
  },
  emptyWrap: {
    paddingTop: 32,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 13.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  groupBlock: {
    gap: 4,
  },
  groupLabel: {
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    paddingHorizontal: 8,
    marginBottom: 2,
  },
  threadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingLeft: 10,
    paddingRight: 6,
    minHeight: 40,
    gap: 6,
  },
  threadSelectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 9,
    minWidth: 0,
  },
  threadTitle: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 18,
  },
  deleteBtn: {
    height: 26,
    minWidth: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDeleteText: {
    color: '#FFFFFF',
    fontSize: 11,
    lineHeight: 14,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.95 }],
  },
});
