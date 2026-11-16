import { ChatMessage, CopilotPendingActionState } from '../types';
import { isPendingActionExpired } from './aiActionUtils';

export const PROGRESSIVE_REVEAL_INTERVAL_MS = 28;

export type CopilotActivityStage =
  | 'idle'
  | 'thinking'
  | 'understanding'
  | 'searching_tasks'
  | 'checking_calendar'
  | 'preparing_task'
  | 'responding'
  | 'awaiting_approval'
  | 'confirming_task'
  | 'cancelling_task'
  | 'completed_task';

export type CopilotLiveOperation =
  | 'tasks_lookup'
  | 'calendar_lookup'
  | 'understanding';

export type CopilotActivityTone = 'cyan' | 'amber' | 'emerald';

export interface CopilotActivityPresentation {
  stage: CopilotActivityStage;
  label: string;
  isAnimated: boolean;
  tone: CopilotActivityTone;
}

export interface DeriveCopilotActivityInput {
  isThinking: boolean;
  activeOperation?: CopilotLiveOperation | null;
  streamingMessage?: ChatMessage | null;
  latestPendingAction?: CopilotPendingActionState | null;
  nowMs?: number;
}

const MAX_WORD_LOOKAHEAD = 28;
const MAX_INLINE_CODE_LOOKAHEAD = 80;

/**
 * Compute an adaptive per-tick character target so short replies feel crisp
 * while long Markdown responses unfold smoothly without dragging on.
 */
export function computeProgressiveChunkSize(totalLength: number): number {
  if (totalLength <= 0) return 0;
  if (totalLength <= 90) {
    return 24;
  }
  if (totalLength <= 450) {
    return 28;
  }
  return Math.min(72, Math.max(28, Math.ceil(totalLength / 65)));
}

function avoidSplitSurrogatePair(text: string, index: number): number {
  if (index <= 0 || index >= text.length) return index;
  const prevCode = text.charCodeAt(index - 1);
  if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
    return Math.min(text.length, index + 1);
  }
  return index;
}

function snapToWordBoundary(text: string, index: number): number {
  if (index <= 0 || index >= text.length) return index;
  if (/\s/.test(text[index - 1]) || /\s/.test(text[index])) {
    return index;
  }

  const limit = Math.min(text.length, index + MAX_WORD_LOOKAHEAD);
  for (let i = index; i < limit; i++) {
    if (/\s/.test(text[i])) {
      return i + 1;
    }
  }
  return index;
}

function snapPastLinePrefixMarkers(text: string, index: number): number {
  const lineStart = text.lastIndexOf('\n', Math.max(0, index - 1)) + 1;
  const nextNewline = text.indexOf('\n', lineStart);
  const lineEnd = nextNewline === -1 ? text.length : nextNewline;
  const line = text.slice(lineStart, lineEnd);

  // Guard fenced code block opener (` ```lang ` or ` ~~~lang `) so an empty box does not flash.
  if (/^( {0,4})(`{3,}|~{3,})/.test(line) && index <= lineEnd) {
    return nextNewline === -1 ? text.length : Math.min(text.length, nextNewline + 1);
  }

  // Guard Markdown table header + separator pair (`| a | b |\n| --- | --- |`).
  if (line.includes('|') && nextNewline !== -1) {
    const secondNewline = text.indexOf('\n', nextNewline + 1);
    const secondLineEnd = secondNewline === -1 ? text.length : secondNewline;
    const secondLine = text.slice(nextNewline + 1, secondLineEnd).trim();
    if (/^\|?[\s:|-]+\|$/.test(secondLine) || /^\|[\s:|-]+(\|[\s:|-]+)*\|?$/.test(secondLine)) {
      if (index <= secondLineEnd) {
        return secondNewline === -1 ? text.length : Math.min(text.length, secondNewline + 1);
      }
    }
  }

  // Guard headings, list markers, and blockquotes so bare `# ` or `- ` does not flash alone.
  const prefixMatch = /^( {0,3}#{1,6}\s+|[ \t]*(?:[-*+•]|\d{1,4}[.)])\s+| {0,3}>\s?)/.exec(
    line
  );
  if (prefixMatch) {
    const prefixEnd = lineStart + prefixMatch[0].length;
    if (index > lineStart && index <= prefixEnd) {
      return snapToWordBoundary(text, Math.min(lineEnd, prefixEnd + 1));
    }
  }

  return index;
}

function snapPastUnclosedInlineSyntax(text: string, index: number): number {
  const lineStart = text.lastIndexOf('\n', Math.max(0, index - 1)) + 1;
  const nextNewline = text.indexOf('\n', lineStart);
  const lineEnd = nextNewline === -1 ? text.length : nextNewline;
  const linePrefix = text.slice(lineStart, index);

  // Guard `[label](url)` Markdown links so raw `[label](http...` syntax is not exposed mid-tick.
  const lastOpenBracket = linePrefix.lastIndexOf('[');
  if (lastOpenBracket !== -1) {
    const remainderOfLine = text.slice(lineStart + lastOpenBracket, lineEnd);
    const linkMatch = /^\[[^\]\n]+\]\(https?:\/\/[^)\s\n]+\)/.exec(remainderOfLine);
    if (linkMatch) {
      const linkEnd = lineStart + lastOpenBracket + linkMatch[0].length;
      if (index < linkEnd) {
        return linkEnd;
      }
    }
  }

  // Guard short inline code spans (`` `code` ``) on the current line.
  let backtickCount = 0;
  for (let i = 0; i < linePrefix.length; i++) {
    if (linePrefix[i] === '`') backtickCount++;
  }
  if (backtickCount % 2 === 1) {
    const closeTick = text.indexOf('`', index);
    if (closeTick !== -1 && closeTick <= lineEnd && closeTick - index <= MAX_INLINE_CODE_LOOKAHEAD) {
      return closeTick + 1;
    }
  }

  return index;
}

/**
 * Compute the next monotonic, Markdown-safe reveal offset in `fullText`.
 * Guarantees complete reconstruction (`fullText.slice(0, final) === fullText`)
 * without splitting words, links, inline code, or block openers mid-token.
 */
export function findSafeMarkdownRevealIndex(
  fullText: string,
  prevOffset: number,
  targetStepChars?: number
): number {
  const len = fullText.length;
  if (len === 0) return 0;

  const safePrev = Math.max(0, Math.min(len, prevOffset));
  if (safePrev >= len) return len;

  const step = Math.max(1, targetStepChars ?? computeProgressiveChunkSize(len));
  let candidate = Math.min(len, safePrev + step);

  candidate = avoidSplitSurrogatePair(fullText, candidate);
  candidate = snapToWordBoundary(fullText, candidate);
  candidate = snapPastLinePrefixMarkers(fullText, candidate);
  candidate = snapPastUnclosedInlineSyntax(fullText, candidate);
  candidate = avoidSplitSurrogatePair(fullText, candidate);

  // Guarantee strict forward progress while clamping safely within [0, len].
  if (candidate <= safePrev) {
    candidate = avoidSplitSurrogatePair(fullText, Math.min(len, safePrev + 1));
  }
  return Math.min(len, Math.max(safePrev, candidate));
}

/**
 * Select the only pending action relevant for live activity status:
 * 1. Any action actively confirming or cancelling takes immediate precedence.
 * 2. Otherwise inspect only the latest message if it is an assistant action turn,
 *    preventing stale status indicators from older messages.
 */
export function selectRelevantPendingAction(
  chatMessages: readonly ChatMessage[]
): CopilotPendingActionState | null {
  if (!Array.isArray(chatMessages) || chatMessages.length === 0) {
    return null;
  }

  for (let i = chatMessages.length - 1; i >= 0; i--) {
    const action = chatMessages[i]?.pendingAction;
    if (action && (action.status === 'confirming' || action.status === 'cancelling')) {
      return action;
    }
  }

  const latestMessage = chatMessages[chatMessages.length - 1];
  if (latestMessage?.sender === 'assistant' && latestMessage.pendingAction) {
    return latestMessage.pendingAction;
  }

  return null;
}

/**
 * Derive a truthful, operation-aware activity state from actual frontend-known
 * request, progressive-reveal, and confirmation states without fabricating server events.
 */
export function deriveCopilotActivity({
  isThinking,
  activeOperation = null,
  streamingMessage = null,
  latestPendingAction = null,
  nowMs = Date.now(),
}: DeriveCopilotActivityInput): CopilotActivityPresentation {
  if (latestPendingAction?.status === 'confirming') {
    const label =
      latestPendingAction.actionType === 'delete_calendar_event'
        ? 'Deleting your calendar event...'
        : latestPendingAction.actionType === 'update_calendar_event'
          ? 'Updating your calendar event...'
          : latestPendingAction.actionType === 'create_calendar_event'
            ? 'Creating your calendar event...'
            : latestPendingAction.actionType === 'complete_task'
              ? 'Completing your task...'
              : 'Creating your task...';
    return {
      stage: 'confirming_task',
      label,
      isAnimated: true,
      tone: 'cyan',
    };
  }

  if (latestPendingAction?.status === 'cancelling') {
    const label =
      latestPendingAction.actionType === 'delete_calendar_event'
        ? 'Cancelling calendar deletion proposal...'
        : latestPendingAction.actionType === 'update_calendar_event'
          ? 'Cancelling calendar update proposal...'
          : latestPendingAction.actionType === 'create_calendar_event'
            ? 'Cancelling calendar event proposal...'
            : 'Cancelling task proposal...';
    return {
      stage: 'cancelling_task',
      label,
      isAnimated: true,
      tone: 'amber',
    };
  }

  if (isThinking) {
    switch (activeOperation) {
      case 'tasks_lookup':
        return {
          stage: 'searching_tasks',
          label: 'Searching your tasks...',
          isAnimated: true,
          tone: 'cyan',
        };
      case 'calendar_lookup':
        return {
          stage: 'checking_calendar',
          label: 'Checking your calendar...',
          isAnimated: true,
          tone: 'cyan',
        };
      case 'understanding':
        return {
          stage: 'understanding',
          label: 'Understanding your request...',
          isAnimated: true,
          tone: 'cyan',
        };
      default:
        return {
          stage: 'thinking',
          label: 'Thinking...',
          isAnimated: true,
          tone: 'cyan',
        };
    }
  }

  if (streamingMessage) {
    const streamingPending = streamingMessage.pendingAction;
    if (
      streamingPending &&
      streamingPending.status === 'pending' &&
      !isPendingActionExpired(streamingPending.expiresAt, nowMs)
    ) {
      const label =
        streamingPending.actionType === 'delete_calendar_event'
          ? 'Preparing your calendar deletion...'
          : streamingPending.actionType === 'update_calendar_event'
            ? 'Preparing your calendar update...'
            : streamingPending.actionType === 'create_calendar_event'
              ? 'Preparing your calendar event...'
              : 'Preparing your task...';
      return {
        stage: 'preparing_task',
        label,
        isAnimated: true,
        tone: 'cyan',
      };
    }

    return {
      stage: 'responding',
      label: 'Putting everything together...',
      isAnimated: true,
      tone: 'cyan',
    };
  }

  if (latestPendingAction) {
    const expired =
      latestPendingAction.status === 'pending' &&
      isPendingActionExpired(latestPendingAction.expiresAt, nowMs);

    if (!expired && latestPendingAction.status === 'pending') {
      return {
        stage: 'awaiting_approval',
        label: 'Awaiting your approval...',
        isAnimated: true,
        tone: 'amber',
      };
    }

    if (latestPendingAction.status === 'executed') {
      const completedLabel =
        latestPendingAction.actionType === 'delete_calendar_event'
          ? 'Calendar event deleted'
          : latestPendingAction.actionType === 'update_calendar_event'
            ? 'Calendar event updated'
            : latestPendingAction.actionType === 'create_calendar_event'
              ? 'Calendar event created'
              : latestPendingAction.actionType === 'complete_task'
                ? 'Task completed'
                : 'Task created';
      return {
        stage: 'completed_task',
        label: completedLabel,
        isAnimated: false,
        tone: 'emerald',
      };
    }
  }

  return {
    stage: 'idle',
    label: '',
    isAnimated: false,
    tone: 'cyan',
  };
}
