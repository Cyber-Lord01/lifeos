import { API_ENDPOINTS, AI_CHAT_REQUEST_TIMEOUT_MS } from '../constants/api';
import { AIActiveTaskDraftPayload } from '../utils/aiTaskComposer';
import { apiClient } from './apiClient';
import {
  cancelAiAction,
  confirmAiAction,
  proposeTaskFromComposer,
  sendAiChatMessage,
} from './assistantService';

export type LiveVoiceState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'processing'
  | 'thinking'
  | 'responding'
  | 'speaking'
  | 'executing'
  | 'success'
  | 'muted'
  | 'error';

export type VoiceConfirmationIntent = 'confirm' | 'cancel' | 'continue';

export interface LiveVoiceSessionContext {
  conversationId?: string;
  activeTaskDraft?: AIActiveTaskDraftPayload | null;
  pendingActionId?: string | null;
  pendingActionLabel?: string | null;
}

export interface LiveVoiceTurnResult {
  replyText: string;
  spokenText: string;
  nextSession: LiveVoiceSessionContext;
  statusNote?: string | null;
  didMutateTasks?: boolean;
  didMutateCalendar?: boolean;
}

export interface TranscribeAudioResponse {
  text: string;
  provider: string;
  model: string;
}

const CONFIRM_PHRASES = [
  'yes',
  'yeah',
  'yep',
  'yup',
  'sure',
  'ok',
  'okay',
  'go ahead',
  'save it',
  'save',
  'confirm',
  'do it',
  'add it',
  'create it',
  'schedule it',
  'sounds good',
  'please do',
  'yes please',
  'yes save it',
  'yeah save it',
  'ok save it',
  'okay save it',
  'go ahead and save it',
  'that works',
  'looks good',
  'perfect',
];

const CANCEL_PHRASES = [
  'no',
  'nope',
  'nah',
  'cancel',
  'cancel it',
  'stop',
  'never mind',
  'nevermind',
  'discard',
  'discard it',
  'forget it',
  'dont save',
  'do not save',
  'no thanks',
  'no thank you',
];

/**
 * Strip markdown formatting, bullet prefixes, and raw URLs so spoken TTS replies
 * sound natural and clean.
 */
export function stripMarkdownForSpeech(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\|/g, ' ')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Classify whether a short spoken reply is verbally confirming or cancelling a
 * pending voice action, or continuing the conversation with more details.
 */
export function classifyVoiceConfirmationIntent(
  rawTranscript: string
): VoiceConfirmationIntent {
  const normalized = rawTranscript
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return 'continue';

  if (CONFIRM_PHRASES.includes(normalized)) {
    return 'confirm';
  }
  if (CANCEL_PHRASES.includes(normalized)) {
    return 'cancel';
  }

  // Allow short affirmative/negative openings up to 6 words without extra detail clauses
  const words = normalized.split(' ');
  if (words.length <= 6) {
    if (
      /^(yes|yeah|yep|sure|okay|ok)\b/.test(normalized) &&
      !/\b(but|change|instead|actually|make|set|move|rename|no|not|cancel)\b/.test(normalized)
    ) {
      return 'confirm';
    }
    if (
      /^(no|nope|cancel|discard|never ?mind)\b/.test(normalized) &&
      !/\b(change|instead|actually|make|set|move|rename)\b/.test(normalized)
    ) {
      return 'cancel';
    }
  }

  return 'continue';
}

/**
 * Split live caption text into a softly dimmed prefix and a bright highlighted tail
 * (last 4-6 words) matching the Voice Pulse visual hierarchy.
 */
export function splitProgressiveCaption(
  rawText: string,
  highlightWordsCount = 5
): { dimmedPrefix: string; highlightedSuffix: string } {
  const cleaned = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { dimmedPrefix: '', highlightedSuffix: '' };
  }
  const words = cleaned.split(' ');
  if (words.length <= highlightWordsCount) {
    return { dimmedPrefix: '', highlightedSuffix: cleaned };
  }
  const splitIdx = Math.max(0, words.length - highlightWordsCount);
  return {
    dimmedPrefix: words.slice(0, splitIdx).join(' ') + ' ',
    highlightedSuffix: words.slice(splitIdx).join(' '),
  };
}

const DEFAULT_WHISPER_PROMPT =
  'LifeOS personal AI assistant. Common terms: task, Python task, reminder, calendar event, meeting, reschedule, tomorrow morning, routine, habit, finance, budget, bill, draft message, team update.';

/**
 * Transcribe a recorded base64 audio clip via the authenticated Groq Whisper backend fallback.
 */
export async function transcribeVoiceAudio(
  audioBase64: string,
  mimeType = 'audio/webm',
  language = 'en',
  prompt = DEFAULT_WHISPER_PROMPT
): Promise<string> {
  const response = await apiClient.post<TranscribeAudioResponse>(
    API_ENDPOINTS.AI_TRANSCRIBE,
    {
      audio_base64: audioBase64,
      mime_type: mimeType,
      language: language || 'en',
      prompt: prompt || DEFAULT_WHISPER_PROMPT,
    },
    { timeoutMs: 30000 }
  );
  return (response?.text || '').trim();
}

function mapComposerToActiveDraft(composer: any): AIActiveTaskDraftPayload | null {
  if (!composer || typeof composer !== 'object') return null;
  return {
    title: typeof composer.title === 'string' ? composer.title : null,
    description: typeof composer.description === 'string' ? composer.description : null,
    due_date: typeof composer.due_date === 'string' ? composer.due_date : null,
    time_slot: typeof composer.time_slot === 'string' ? composer.time_slot : null,
    priority: composer.priority || 'medium',
    category: typeof composer.category === 'string' ? composer.category : null,
    domain: composer.domain || 'personal',
    project_tag: typeof composer.project_tag === 'string' ? composer.project_tag : null,
    ritual_time: composer.ritual_time || 'anytime',
    schedule_bucket: composer.schedule_bucket || null,
  };
}

/**
 * Execute one card-free conversational voice turn against the LifeOS AI backend.
 *
 * - Never renders popup cards.
 * - Keeps active task drafts and pending confirmations in memory so the AI can
 *   slot-fill details naturally by voice and execute once the user says "Yes".
 */
export async function executeLiveVoiceTurn(
  userTranscript: string,
  session: LiveVoiceSessionContext,
  deps?: {
    sendChat?: typeof sendAiChatMessage;
    confirmAction?: typeof confirmAiAction;
    cancelAction?: typeof cancelAiAction;
    proposeTask?: typeof proposeTaskFromComposer;
    signal?: AbortSignal;
  }
): Promise<LiveVoiceTurnResult> {
  const sendChat = deps?.sendChat ?? sendAiChatMessage;
  const confirmAction = deps?.confirmAction ?? confirmAiAction;
  const cancelAction = deps?.cancelAction ?? cancelAiAction;
  const proposeTask = deps?.proposeTask ?? proposeTaskFromComposer;

  const trimmed = userTranscript.trim();
  const hasPendingAction = Boolean(session.pendingActionId);
  const hasReadyTaskDraft = Boolean(session.activeTaskDraft?.title?.trim());

  // 1. Handle direct verbal confirmation or cancellation without popup cards
  if (hasPendingAction || hasReadyTaskDraft) {
    const intent = classifyVoiceConfirmationIntent(trimmed);

    if (intent === 'cancel') {
      if (session.pendingActionId) {
        try {
          await cancelAction(session.pendingActionId);
        } catch {
          // Ignore already-expired action on cancel
        }
      }
      const reply = 'No problem, I cancelled that. What else can I help you with?';
      return {
        replyText: reply,
        spokenText: reply,
        nextSession: {
          conversationId: session.conversationId,
          activeTaskDraft: null,
          pendingActionId: null,
          pendingActionLabel: null,
        },
        statusNote: 'Cancelled',
      };
    }

    if (intent === 'confirm') {
      if (session.pendingActionId) {
        const result = await confirmAction(session.pendingActionId);
        const isCalendar = Boolean(result.calendar_event);
        const isTask = Boolean(result.task);
        const itemTitle =
          result.task?.title ||
          result.calendar_event?.title ||
          session.pendingActionLabel ||
          'that';
        const reply = isCalendar
          ? `Done! I've saved ${itemTitle} to your calendar.`
          : `Done! I've saved ${itemTitle} to your tasks.`;
        return {
          replyText: reply,
          spokenText: reply,
          nextSession: {
            conversationId: session.conversationId,
            activeTaskDraft: null,
            pendingActionId: null,
            pendingActionLabel: null,
          },
          statusNote: isCalendar ? 'Saved to Calendar' : 'Saved to Tasks',
          didMutateTasks: isTask || !isCalendar,
          didMutateCalendar: isCalendar,
        };
      }

      if (session.activeTaskDraft?.title?.trim()) {
        const draft = session.activeTaskDraft;
        const proposed = await proposeTask({
          title: draft.title!.trim(),
          description: draft.description ?? null,
          due_date: draft.due_date ?? null,
          time_slot: draft.time_slot ?? null,
          priority: draft.priority || 'medium',
          category: draft.category ?? null,
          domain: draft.domain || 'personal',
          project_tag: draft.project_tag ?? null,
          ritual_time: draft.ritual_time || 'anytime',
          schedule_bucket: draft.schedule_bucket ?? null,
        });
        const confirmed = await confirmAction(proposed.actionId);
        const savedTitle = confirmed.task?.title || draft.title!.trim();
        const reply = `Done! I've added "${savedTitle}" to your tasks.`;
        return {
          replyText: reply,
          spokenText: stripMarkdownForSpeech(reply),
          nextSession: {
            conversationId: session.conversationId,
            activeTaskDraft: null,
            pendingActionId: null,
            pendingActionLabel: null,
          },
          statusNote: 'Saved to Tasks',
          didMutateTasks: true,
        };
      }
    }
  }

  // 2. Normal conversational voice turn through existing LifeOS Copilot backend
  const response = await sendChat(trimmed, {
    conversationId: session.conversationId,
    activeTaskDraft: session.activeTaskDraft ?? undefined,
    voiceMode: true,
    timeoutMs: AI_CHAT_REQUEST_TIMEOUT_MS,
    signal: deps?.signal,
  });

  const nextConversationId = response.conversation_id || session.conversationId;
  const nextDraft = response.task_composer
    ? mapComposerToActiveDraft(response.task_composer)
    : session.activeTaskDraft ?? null;

  const pending = response.pending_action as any;
  const nextPendingId =
    pending && typeof pending.action_id === 'string'
      ? pending.action_id
      : pending && typeof pending.id === 'string'
      ? pending.id
      : null;
  const nextPendingLabel =
    pending?.proposed_task?.title ||
    pending?.proposed_calendar_event?.title ||
    pending?.proposed_completion?.title ||
    null;

  const rawReply = (response.reply || '').trim();
  const cleanSpoken = stripMarkdownForSpeech(rawReply) || "I'm here—how can I help?";

  return {
    replyText: cleanSpoken,
    spokenText: cleanSpoken,
    nextSession: {
      conversationId: nextConversationId,
      activeTaskDraft: nextPendingId ? null : nextDraft,
      pendingActionId: nextPendingId,
      pendingActionLabel: nextPendingLabel,
    },
  };
}
