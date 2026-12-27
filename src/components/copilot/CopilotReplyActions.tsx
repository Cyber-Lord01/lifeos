import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { ArrowUpRight, Check, Copy, RotateCcw, ThumbsUp } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

export interface CopilotReplyActionsProps {
  messageId: string;
  messageText: string;
  showFollowUps?: boolean;
  isBusy?: boolean;
  onRegenerate?: () => void;
  onSelectFollowUp?: (prompt: string) => void;
}

function deriveContextualFollowUps(text: string): string[] {
  const lower = (text || '').toLowerCase();
  if (lower.includes('week') || lower.includes('schedule') || lower.includes('calendar')) {
    return [
      'Schedule a 90-minute focus block for the top priority',
      'Turn the top item into an editable task draft',
    ];
  }
  if (lower.includes('project') || lower.includes('python') || lower.includes('plan')) {
    return [
      'Create a task draft for step 1 with a deadline',
      'Schedule time on my calendar to start this today',
    ];
  }
  if (lower.includes('task') || lower.includes('priority') || lower.includes('focus')) {
    return [
      'Schedule my top priority on today’s calendar',
      'Give me a recommendation for what to tackle next',
    ];
  }
  return [
    'Turn this into an editable task draft',
    'Help me organise my week around this',
  ];
}

/**
 * Beautiful UI (#03 Streaming Text) quiet reply action bar + clickable follow-up chips.
 * Rendered only after the assistant message finishes streaming.
 */
export const CopilotReplyActions: React.FC<CopilotReplyActionsProps> = ({
  messageId,
  messageText,
  showFollowUps = false,
  isBusy = false,
  onRegenerate,
  onSelectFollowUp,
}) => {
  const { colors, fonts, isDark } = useTheme();
  const [copied, setCopied] = useState(false);
  const [liked, setLiked] = useState(false);

  const followUps = useMemo(
    () => (showFollowUps ? deriveContextualFollowUps(messageText) : []),
    [messageText, showFollowUps]
  );

  const handleCopy = () => {
    try {
      if (
        Platform.OS === 'web' &&
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
        void navigator.clipboard.writeText(messageText);
      }
    } catch {
      // Ignore clipboard permission errors
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  return (
    <View style={styles.root} testID={`copilot-reply-actions-${messageId}`}>
      {/* Quiet Action Toolbar: Copy, Regenerate, Helpful */}
      <View style={styles.toolbarRow}>
        <Pressable
          testID={`copilot-copy-${messageId}`}
          onPress={handleCopy}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={copied ? 'Copied reply' : 'Copy reply'}
          style={({ pressed }) => [
            styles.toolBtn,
            webPointer,
            pressed && styles.pressed,
          ]}
        >
          {copied ? (
            <Check size={13.5} color={colors.success} strokeWidth={2.4} />
          ) : (
            <Copy size={13.5} color={colors.textMuted} strokeWidth={2} />
          )}
          <Text
            style={[
              styles.toolLabel,
              {
                fontFamily: fonts.medium,
                color: copied ? colors.success : colors.textMuted,
              },
            ]}
          >
            {copied ? 'Copied' : 'Copy'}
          </Text>
        </Pressable>

        {onRegenerate ? (
          <Pressable
            testID={`copilot-regen-${messageId}`}
            onPress={onRegenerate}
            disabled={isBusy}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Regenerate reply"
            style={({ pressed }) => [
              styles.toolBtn,
              webPointer,
              isBusy && { opacity: 0.45 },
              pressed && styles.pressed,
            ]}
          >
            <RotateCcw size={13} color={colors.textMuted} strokeWidth={2} />
            <Text
              style={[
                styles.toolLabel,
                { fontFamily: fonts.medium, color: colors.textMuted },
              ]}
            >
              Retry
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          testID={`copilot-like-${messageId}`}
          onPress={() => setLiked((prev) => !prev)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={liked ? 'Remove helpful mark' : 'Mark reply helpful'}
          style={({ pressed }) => [
            styles.toolBtn,
            webPointer,
            pressed && styles.pressed,
          ]}
        >
          <ThumbsUp
            size={13}
            color={liked ? colors.accentBlue : colors.textMuted}
            strokeWidth={2}
          />
        </Pressable>
      </View>

      {/* Clickable Follow-Up Prompt Rows (latest reply only) */}
      {showFollowUps && onSelectFollowUp && followUps.length > 0 ? (
        <View style={styles.followUpStack}>
          {followUps.map((prompt, idx) => (
            <Pressable
              key={`${messageId}-fu-${idx}`}
              testID={`copilot-followup-${idx}`}
              disabled={isBusy}
              onPress={() => onSelectFollowUp(prompt)}
              accessibilityRole="button"
              accessibilityLabel={`Follow up: ${prompt}`}
              style={({ pressed }) => [
                styles.followUpRow,
                {
                  backgroundColor: isDark
                    ? 'rgba(255, 255, 255, 0.04)'
                    : 'rgba(255, 255, 255, 0.55)',
                  borderColor: colors.borderSubtle,
                },
                webPointer,
                isBusy && { opacity: 0.5 },
                pressed && styles.pressed,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.followUpText,
                  { fontFamily: fonts.medium, color: colors.textSecondary },
                ]}
              >
                {prompt}
              </Text>
              <ArrowUpRight size={14} color={colors.textMuted} strokeWidth={2} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    marginTop: 8,
    gap: 8,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 4,
    borderRadius: 6,
  },
  toolLabel: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  followUpStack: {
    gap: 6,
    marginTop: 2,
  },
  followUpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 11,
  },
  followUpText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.72,
    transform: [{ scale: 0.98 }],
  },
});
