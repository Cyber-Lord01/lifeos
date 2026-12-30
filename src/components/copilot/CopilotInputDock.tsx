import React, { useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import {
  ArrowUp,
  AtSign,
  Calendar,
  CheckSquare,
  ListChecks,
  Mic,
  Plus,
  Slash,
  Sparkles,
  Wallet,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

interface CopilotInputDockProps {
  onSendMessage: (text: string) => void;
  onQuickPlusPress?: () => void;
  onStartVoice?: () => void;
  isThinking?: boolean;
}

interface QuickCommandItem {
  id: string;
  trigger: string;
  label: string;
  description: string;
  insertText: string;
  icon: 'task' | 'calendar' | 'plan' | 'summary' | 'bills';
}

const SLASH_COMMANDS: readonly QuickCommandItem[] = [
  {
    id: 'cmd-task',
    trigger: '/task',
    label: '/task',
    description: 'Open smart creation card for a task or project',
    insertText: 'Create a new task: ',
    icon: 'task',
  },
  {
    id: 'cmd-schedule',
    trigger: '/schedule',
    label: '/schedule',
    description: 'Propose a calendar event or focus block',
    insertText: 'Schedule a focus session ',
    icon: 'calendar',
  },
  {
    id: 'cmd-plan',
    trigger: '/plan',
    label: '/plan',
    description: 'Organise my week with a recommendation card',
    insertText: 'Help me organise my week',
    icon: 'plan',
  },
  {
    id: 'cmd-summary',
    trigger: '/summary',
    label: '/summary',
    description: 'Summarize today’s priorities and schedule',
    insertText: 'Summarize today’s priorities and schedule.',
    icon: 'summary',
  },
];

const MENTION_SCOPES: readonly QuickCommandItem[] = [
  {
    id: 'at-tasks',
    trigger: '@tasks',
    label: '@tasks',
    description: 'Focus on your tasks & routines',
    insertText: '@tasks ',
    icon: 'task',
  },
  {
    id: 'at-calendar',
    trigger: '@calendar',
    label: '@calendar',
    description: 'Focus on your schedule & events',
    insertText: '@calendar ',
    icon: 'calendar',
  },
  {
    id: 'at-bills',
    trigger: '@bills',
    label: '@bills',
    description: 'Reference upcoming bills & spending',
    insertText: '@bills ',
    icon: 'bills',
  },
];

/**
 * Floating frosted Apple Studio pill input dock with:
 * - Tactile send-kick spring
 * - Beautiful UI (#11 Prompt Bar) floating Liquid Glass `/` slash commands & `@` context mentions
 */
export const CopilotInputDock: React.FC<CopilotInputDockProps> = ({
  onSendMessage,
  onQuickPlusPress,
  onStartVoice,
  isThinking = false,
}) => {
  const { colors, fonts, radii, shadows, isDark, prefersReducedMotion } = useTheme();
  const [inputText, setInputText] = useState('');
  const [voiceActive, setVoiceActive] = useState(false);
  const [menuOverride, setMenuOverride] = useState<'slash' | 'mention' | null>(null);

  const kickAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const hasText = inputText.trim().length > 0;

  // Detect active `/` command or `@` mention token at end of input
  const activeAutocomplete = useMemo(() => {
    const trimmedStart = inputText.trimStart();
    if (trimmedStart.startsWith('/')) {
      const q = trimmedStart.toLowerCase();
      const matches = SLASH_COMMANDS.filter((c) => c.trigger.startsWith(q));
      if (matches.length > 0) {
        return { mode: 'slash' as const, items: matches };
      }
    }
    const atMatch = inputText.match(/(?:^|\s)(@[a-z]*)$/i);
    if (atMatch) {
      const q = atMatch[1].toLowerCase();
      const matches = MENTION_SCOPES.filter((m) => m.trigger.startsWith(q));
      if (matches.length > 0) {
        return { mode: 'mention' as const, items: matches };
      }
    }
    if (menuOverride === 'slash') {
      return { mode: 'slash' as const, items: SLASH_COMMANDS };
    }
    if (menuOverride === 'mention') {
      return { mode: 'mention' as const, items: MENTION_SCOPES };
    }
    return null;
  }, [inputText, menuOverride]);

  const handleSelectSuggestion = (item: QuickCommandItem) => {
    setMenuOverride(null);
    if (activeAutocomplete?.mode === 'slash') {
      if (item.id === 'cmd-plan' || item.id === 'cmd-summary') {
        onSendMessage(item.insertText);
        setInputText('');
        return;
      }
      setInputText(item.insertText);
      return;
    }
    // Replace trailing @token or append @scope
    const replaced = inputText.replace(/(?:^|\s)@[a-z]*$/i, (m) =>
      m.startsWith(' ') ? ` ${item.insertText}` : item.insertText
    );
    setInputText(replaced === inputText ? `${inputText}${inputText.endsWith(' ') || !inputText ? '' : ' '}${item.insertText}` : replaced);
  };

  const handleSend = () => {
    if (isThinking) return;
    const trimmed = inputText.trim();
    if (!trimmed) return;
    setMenuOverride(null);

    if (HAS_ANIMATED && kickAnim.current && !prefersReducedMotion) {
      Animated.sequence([
        Animated.timing(kickAnim.current, {
          toValue: -3,
          duration: 90,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(kickAnim.current, {
          toValue: 0,
          stiffness: 320,
          damping: 18,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    }

    onSendMessage(trimmed);
    setInputText('');
  };

  const renderItemIcon = (kind: QuickCommandItem['icon']) => {
    const color = colors.textPrimary;
    switch (kind) {
      case 'task':
        return <CheckSquare size={14} color={color} strokeWidth={2} />;
      case 'calendar':
        return <Calendar size={14} color={color} strokeWidth={2} />;
      case 'plan':
        return <ListChecks size={14} color={color} strokeWidth={2} />;
      case 'bills':
        return <Wallet size={14} color={color} strokeWidth={2} />;
      case 'summary':
      default:
        return <Sparkles size={14} color={color} strokeWidth={2} />;
    }
  };

  const webGlassPopover: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(24px) saturate(185%)',
          WebkitBackdropFilter: 'blur(24px) saturate(185%)',
        } as unknown as ViewStyle)
      : undefined;

  const pillInner = (
    <View style={styles.isolineRow}>
      <View
        testID="lifeos-input-group"
        style={[
          styles.pillContainer,
          {
            backgroundColor: 'rgba(255, 255, 255, 0.06)',
            borderColor: 'rgba(255, 255, 255, 0.11)',
            borderRadius: radii.pill,
          },
          webGlassPopover,
        ]}
      >
        {/* Text Input */}
        <TextInput
          value={inputText}
          onChangeText={(txt) => {
            setInputText(txt);
            if (menuOverride) setMenuOverride(null);
          }}
          onSubmitEditing={handleSend}
          returnKeyType="send"
          placeholder={isThinking ? 'Thinking...' : 'Ask LifeOS anything'}
          placeholderTextColor="rgba(148, 163, 184, 0.65)"
          style={[
            styles.textInput,
            { fontFamily: fonts.regular, color: '#F8FAFC' },
          ]}
          accessibilityLabel="Ask LifeOS Copilot anything"
        />

        {/* Subtle + Action inside pill (matches Isoline 00:00) */}
        <Pressable
          testID="copilot-prompt-plus-btn"
          onPress={() => {
            if (menuOverride === 'slash') {
              setMenuOverride(null);
              onQuickPlusPress?.();
            } else {
              setMenuOverride((prev) => (prev === 'slash' ? null : 'slash'));
            }
          }}
          disabled={isThinking}
          style={({ pressed }) => [
            styles.plusButton,
            {
              backgroundColor:
                menuOverride === 'slash'
                  ? 'rgba(91, 90, 247, 0.28)'
                  : 'rgba(255, 255, 255, 0.07)',
            },
            isThinking && styles.buttonDisabled,
            webPointer,
            pressed && !isThinking && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: isThinking }}
          accessibilityLabel="Open quick commands or add prompt"
          hitSlop={8}
        >
          <Plus
            size={17}
            color={menuOverride === 'slash' ? '#A5B4FC' : '#CBD5E1'}
            strokeWidth={2.1}
          />
        </Pressable>
      </View>

      {/* Single Standalone Glowing Indigo Mic Button (morphs to Send arrow when typing) */}
      {hasText ? (
        <Pressable
          onPress={handleSend}
          disabled={isThinking}
          style={({ pressed }) => [
            styles.sendButton,
            { backgroundColor: '#5B5AF7' },
            Platform.OS === 'web'
              ? ({
                  boxShadow: '0 6px 20px rgba(91, 90, 247, 0.48)',
                } as unknown as ViewStyle)
              : undefined,
            isThinking && styles.sendInactive,
            webPointer,
            pressed && !isThinking && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: isThinking }}
          accessibilityLabel="Send message to LifeOS Copilot"
          hitSlop={8}
        >
          <ArrowUp size={19} color="#FFFFFF" strokeWidth={2.4} />
        </Pressable>
      ) : (
        <Pressable
          testID="copilot-mic-button"
          onPress={() => {
            if (onStartVoice) {
              onStartVoice();
            } else {
              setVoiceActive((prev) => !prev);
            }
          }}
          disabled={isThinking}
          style={({ pressed }) => [
            styles.sendButton,
            { backgroundColor: '#5B5AF7' },
            Platform.OS === 'web'
              ? ({
                  boxShadow: '0 6px 22px rgba(91, 90, 247, 0.5)',
                } as unknown as ViewStyle)
              : undefined,
            isThinking && styles.sendInactive,
            webPointer,
            pressed && !isThinking && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ selected: voiceActive, disabled: isThinking }}
          accessibilityLabel="Voice input"
          hitSlop={8}
        >
          <Mic size={19} color="#FFFFFF" strokeWidth={2.2} />
        </Pressable>
      )}
    </View>
  );

  return (
    <View style={[styles.dockOuter, { backgroundColor: '#09090E' }]}>
      {/* Floating Liquid Glass Autocomplete Popover (`/` Commands & `@` Mentions) */}
      {activeAutocomplete && !isThinking ? (
        <View
          testID="copilot-prompt-autocomplete"
          style={[
            styles.popoverCard,
            shadows.floating,
            {
              backgroundColor: isDark
                ? 'rgba(22, 26, 36, 0.76)'
                : 'rgba(255, 255, 255, 0.78)',
              borderColor: isDark
                ? 'rgba(255, 255, 255, 0.18)'
                : 'rgba(255, 255, 255, 0.92)',
            },
            webGlassPopover,
          ]}
        >
          <View style={styles.popoverHeader}>
            <View style={styles.popoverHeaderLeft}>
              {activeAutocomplete.mode === 'slash' ? (
                <Slash size={12} color={colors.accentBlue} strokeWidth={2.4} />
              ) : (
                <AtSign size={12} color={colors.accentBlue} strokeWidth={2.4} />
              )}
              <Text
                style={[
                  styles.popoverTitle,
                  { fontFamily: fonts.semiBold, color: colors.textMuted },
                ]}
              >
                {activeAutocomplete.mode === 'slash' ? 'Quick Commands' : 'Tag Context'}
              </Text>
            </View>
            <Pressable
              onPress={() =>
                setMenuOverride(activeAutocomplete.mode === 'slash' ? 'mention' : 'slash')
              }
              style={webPointer}
              accessibilityRole="button"
              accessibilityLabel="Switch between slash commands and context mentions"
            >
              <Text
                style={[
                  styles.popoverSwitch,
                  { fontFamily: fonts.medium, color: colors.accentBlue },
                ]}
              >
                {activeAutocomplete.mode === 'slash' ? '@ Mentions' : '/ Commands'}
              </Text>
            </Pressable>
          </View>

          {activeAutocomplete.items.map((item) => (
            <Pressable
              key={item.id}
              testID={`copilot-cmd-${item.id}`}
              onPress={() => handleSelectSuggestion(item)}
              style={({ pressed }) => [
                styles.popoverRow,
                pressed && {
                  backgroundColor: colors.surfaceSecondary,
                },
                webPointer,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${item.label}: ${item.description}`}
            >
              <View
                style={[
                  styles.popoverIconWrap,
                  { backgroundColor: colors.surfaceSecondary },
                ]}
              >
                {renderItemIcon(item.icon)}
              </View>
              <View style={styles.popoverTextCol}>
                <Text
                  style={[
                    styles.popoverItemLabel,
                    { fontFamily: fonts.semiBold, color: colors.textPrimary },
                  ]}
                >
                  {item.label}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.popoverItemDesc,
                    { fontFamily: fonts.regular, color: colors.textMuted },
                  ]}
                >
                  {item.description}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {HAS_ANIMATED && kickAnim.current && !prefersReducedMotion ? (
        <Animated.View style={{ transform: [{ translateY: kickAnim.current }] }}>
          {pillInner}
        </Animated.View>
      ) : (
        pillInner
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  dockOuter: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 14,
  },
  popoverCard: {
    borderRadius: 20,
    borderWidth: 1.2,
    padding: 8,
    marginBottom: 8,
    gap: 2,
  },
  popoverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  popoverHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  popoverTitle: {
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  popoverSwitch: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  popoverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
  },
  popoverIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popoverTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  popoverItemLabel: {
    fontSize: 13,
    lineHeight: 17,
  },
  popoverItemDesc: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  isolineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  pillContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingLeft: 16,
    paddingRight: 7,
    borderWidth: 1,
  },
  plusButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: 7,
    paddingHorizontal: 2,
    minWidth: 0,
  },
  voiceButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendInactive: {
    opacity: 0.36,
    transform: [{ scale: 0.94 }],
  },
  buttonPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.9 }],
  },
  buttonDisabled: {
    opacity: 0.4,
  },
});
