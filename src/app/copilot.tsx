import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ExpoRouter from 'expo-router';
import { Redirect, useRouter } from 'expo-router';
import {
  AlertCircle,
  ArrowUp,
  HelpCircle,
  Mic,
  RefreshCw,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react-native';
import { useLifeOS } from '../context/LifeOSContext';
import { useLearning } from '../context/LearningContext';
import { LiveVoiceOrb } from '../components/live/LiveVoiceOrb';
import { LiveActionCard } from '../components/live/LiveActionCard';
import {
  LiveVoiceState,
  stripMarkdownForSpeech,
  transcribeVoiceAudio,
} from '../services/liveVoiceService';
import {
  buildCopilotHeroPresentation,
  cancelAiAction,
  classifyAiActionError,
  classifyAiChatError,
  type ClassifiedAiError,
  confirmAiAction,
  getProactiveInsights,
  parseBackendPendingAction,
  sendAiChatMessage,
  updatePendingAiAction,
} from '../services/assistantService';
import { CopilotPendingActionState, ProactiveInsightItem } from '../types';

export const NEAR_BOTTOM_THRESHOLD_PX = 80;

const SUGGESTED_ACTIONS: ReadonlyArray<{ id: string; label: string; prompt: string }> = [
  { id: 'plan-day', label: 'Plan my day', prompt: 'Plan my day based on my tasks and schedule.' },
  { id: 'summarize-tasks', label: 'Summarize my tasks', prompt: 'Show me my upcoming tasks and priorities.' },
  { id: 'review-finances', label: 'Review my finances', prompt: 'Review my finances and upcoming bills.' },
  { id: 'draft-message', label: 'Draft a message', prompt: 'Draft a concise update message to my team.' },
];

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning.';
  if (hour < 18) return 'Good afternoon.';
  return 'Good evening.';
}

function getStateLabel(state: LiveVoiceState): string {
  switch (state) {
    case 'connecting':
      return 'Connecting...';
    case 'listening':
      return 'Listening...';
    case 'processing':
    case 'thinking':
      return 'Thinking...';
    case 'responding':
    case 'speaking':
      return 'Responding';
    case 'executing':
      return 'Executing...';
    case 'success':
      return 'Done';
    case 'error':
      return 'Needs attention';
    case 'muted':
      return 'Audio muted';
    default:
      return 'Ready';
  }
}

function getInsightBadge(kind: ProactiveInsightItem['kind']): { label: string; color: string } {
  switch (kind) {
    case 'action_suggestion':
      return { label: 'ACTION', color: '#C084FC' };
    case 'recommendation':
      return { label: 'RECOMMENDATION', color: '#818CF8' };
    default:
      return { label: 'OBSERVATION', color: '#38BDF8' };
  }
}

/**
 * LifeOS Copilot — Single Continuous Live AI Assistant Interface.
 *
 * Strictly follows the Reference Video 1 (Isoline) single-live-assistant architecture:
 * - Persistent central 3D purple crystal orb visible across ALL interaction states.
 * - Zero ChatGPT message bubbles, zero conversation sidebar, zero white form modals.
 * - Full backend-persisted multi-turn context, multi-action inline cards, in-place
 *   PATCH editing, RMS-gated voice capture, and evidence-based proactive insights.
 */
export default function CopilotScreen() {
  const router = useRouter();
  const {
    isAuthenticated,
    isLoading,
    user,
    currentUser,
    aiPreferences,
    reconcileAiActionResult,
    copilotSyncFeedback,
    requestOpenProfileModal,
  } = useLifeOS();
  const { openHelpCentre } = useLearning();

  const routeParams =
    typeof ExpoRouter.useLocalSearchParams === 'function'
      ? (ExpoRouter.useLocalSearchParams() as { prompt?: string | string[]; mode?: string | string[] })
      : {};
  const rawPromptParam = Array.isArray(routeParams?.prompt)
    ? routeParams.prompt[0]
    : routeParams?.prompt;
  const rawModeParam = Array.isArray(routeParams?.mode)
    ? routeParams.mode[0]
    : routeParams?.mode;

  // Core live assistant state
  const [orbState, setOrbState] = useState<LiveVoiceState>('idle');
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [voiceMuted, setVoiceMuted] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);

  // Conversational live stage state (single continuous environment, no chat bubbles)
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [inputText, setInputText] = useState<string>('');
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [lastUserQuery, setLastUserQuery] = useState<string | null>(null);
  const [assistantReply, setAssistantReply] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveErrorDetail, setLiveErrorDetail] = useState<ClassifiedAiError | null>(null);
  const [actionCards, setActionCards] = useState<CopilotPendingActionState[]>([]);
  const [proactiveInsights, setProactiveInsights] = useState<ProactiveInsightItem[]>([]);

  // Hardware & concurrency refs
  const inFlightRef = useRef<boolean>(false);
  const confirmingActionIdsRef = useRef<Set<string>>(new Set());
  const cancellingActionIdsRef = useRef<Set<string>>(new Set());
  const activeAccountKeyRef = useRef<string | null>(null);
  const voiceMutedRef = useRef<boolean>(false);
  const orbStateRef = useRef<LiveVoiceState>('idle');
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<any>(null);
  const audioRafRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orbResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const peakRmsRef = useRef<number>(0);
  const speechActiveMsRef = useRef<number>(0);
  const lastRmsTickRef = useRef<number>(0);
  const lastConsumedPromptRef = useRef<string | null>(null);
  const lastConsumedModeRef = useRef<string | null>(null);

  voiceMutedRef.current = voiceMuted;
  orbStateRef.current = orbState;

  const hasActiveStageContent = Boolean(
    lastUserQuery || assistantReply || actionCards.length > 0 || liveError
  );

  // Accessibility reduced-motion detection (Node-test safe)
  useEffect(() => {
    let mounted = true;
    try {
      if (AccessibilityInfo && typeof AccessibilityInfo.isReduceMotionEnabled === 'function') {
        AccessibilityInfo.isReduceMotionEnabled()
          .then((enabled) => {
            if (mounted) setReducedMotion(Boolean(enabled));
          })
          .catch(() => {});
      }
    } catch {
      // Ignore in non-DOM test environments
    }
    return () => {
      mounted = false;
    };
  }, []);

  // Load evidence-based proactive insights on mount when authenticated
  const loadProactiveInsights = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await getProactiveInsights();
      if (res && Array.isArray(res.insights)) {
        setProactiveInsights(res.insights);
      }
    } catch {
      // Proactive insights are opportunistic; fail silently
    }
  }, [isAuthenticated]);

  useEffect(() => {
    loadProactiveInsights();
  }, [loadProactiveInsights]);

  const stopSpeechOutput = useCallback(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }, []);

  const stopVoiceHardware = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    if (audioRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {
        // Ignore
      }
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      mediaStreamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (orbResetTimerRef.current) {
        clearTimeout(orbResetTimerRef.current);
        orbResetTimerRef.current = null;
      }
      stopVoiceHardware();
      stopSpeechOutput();
    };
  }, [stopSpeechOutput, stopVoiceHardware]);

  const speakReply = useCallback(
    (rawText: string) => {
      if (
        voiceMutedRef.current ||
        Platform.OS !== 'web' ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        return;
      }
      const clean = stripMarkdownForSpeech(rawText);
      if (!clean) return;
      stopSpeechOutput();
      try {
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.rate = 1.03;
        utterance.pitch = 1.0;
        utterance.onstart = () => {
          setOrbState('responding');
          setAudioLevel(0.45);
        };
        utterance.onend = () => {
          setAudioLevel(0);
          if (orbStateRef.current === 'responding' || orbStateRef.current === 'speaking') {
            setOrbState('idle');
          }
        };
        utterance.onerror = () => {
          setAudioLevel(0);
          if (orbStateRef.current === 'responding' || orbStateRef.current === 'speaking') {
            setOrbState('idle');
          }
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        // Fallback to readable text only
      }
    },
    [stopSpeechOutput]
  );

  // Submit a user turn (voice or typed) to the backend with full multi-turn context
  const submitLivePrompt = useCallback(
    async (rawText: string, fromVoice = false) => {
      const trimmed = rawText.trim();
      if (!trimmed || inFlightRef.current) return;

      inFlightRef.current = true;
      stopSpeechOutput();
      setLiveError(null);
    setLiveErrorDetail(null);
      setLiveTranscript('');
      setLastUserQuery(trimmed);
      setInputText('');
      setOrbState('processing');

      try {
        const response = await sendAiChatMessage(trimmed, {
          conversationId,
          voiceMode: false,
        });

        if (response.conversation_id) {
          setConversationId(response.conversation_id);
        }

        const replyText = (response.reply || '').trim();
        setAssistantReply(replyText);

        // Parse multi-action pending_actions[] (or legacy single pending_action)
        const rawActions =
          Array.isArray(response.pending_actions) && response.pending_actions.length > 0
            ? response.pending_actions
            : response.pending_action
            ? [response.pending_action]
            : [];

        const parsedActions: CopilotPendingActionState[] = [];
        for (const item of rawActions) {
          const parsed = parseBackendPendingAction(item);
          if (parsed) parsedActions.push(parsed);
        }
        if (parsedActions.length > 0) {
          setActionCards(parsedActions);
        }

        setOrbState('responding');
        if (fromVoice && !voiceMutedRef.current) {
          speakReply(replyText);
        } else {
          if (orbResetTimerRef.current) clearTimeout(orbResetTimerRef.current);
          orbResetTimerRef.current = setTimeout(() => {
            orbResetTimerRef.current = null;
            if (isMountedRef.current && orbStateRef.current === 'responding') {
              setOrbState('idle');
            }
          }, 1600);
        }
      } catch (err) {
        const classifiedChat = classifyAiChatError(err);
        const msg =
          classifiedChat.message ||
          (err instanceof Error && err.message) ||
          'I could not reach LifeOS right now. Please try again.';
        setLiveErrorDetail(classifiedChat);
        setLiveError(msg);
        setOrbState('error');
      } finally {
        inFlightRef.current = false;
      }
    },
    [conversationId, speakReply, stopSpeechOutput]
  );

  // Start voice capture (interrupting TTS cleanly while preserving conversation context)
  const startListening = useCallback(async () => {
    stopSpeechOutput();
    setLiveError(null);
    setLiveErrorDetail(null);

    if (orbStateRef.current === 'listening') {
      // Tapping again while listening stops recording and triggers processing
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          stopVoiceHardware();
          setOrbState('idle');
        }
      } else {
        stopVoiceHardware();
        setOrbState('idle');
      }
      return;
    }

    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      setLiveError('Live microphone capture is available in supported web browsers.');
      setOrbState('error');
      return;
    }

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isMobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    // Desktop browsers with reliable Web Speech API
    if (SpeechRec && !isMobileBrowser) {
      try {
        stopVoiceHardware();
        const recognition = new SpeechRec();
        recognition.lang = 'en-US';
        recognition.interimResults = true;
        recognition.continuous = false;
        recognitionRef.current = recognition;

        let finalTranscript = '';
        setOrbState('listening');
        setLiveTranscript('');

        recognition.onresult = (event: any) => {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const chunk = event.results[i][0]?.transcript || '';
            if (event.results[i].isFinal) {
              finalTranscript += `${chunk} `;
            } else {
              interim += chunk;
            }
          }
          const combined = (finalTranscript + interim).trim();
          setLiveTranscript(combined);
          setAudioLevel(combined ? 0.55 : 0.25);
        };

        recognition.onerror = (event: any) => {
          stopVoiceHardware();
          const code = event?.error || '';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setLiveError('Microphone permission was denied. Enable mic access in browser settings.');
          } else if (code === 'no-speech') {
            setLiveError("Didn't catch any speech — tap the mic to try again.");
          } else {
            setLiveError('Voice recognition had a hiccup. Tap the mic to try again.');
          }
          setOrbState('error');
        };

        recognition.onend = () => {
          const text = finalTranscript.trim();
          recognitionRef.current = null;
          setAudioLevel(0);
          if (text) {
            submitLivePrompt(text, true);
          } else if (orbStateRef.current === 'listening') {
            setOrbState('idle');
          }
        };

        recognition.start();
        return;
      } catch {
        // Fall through to MediaRecorder + Groq Whisper
      }
    }

    // Mobile browsers & fallback: MediaRecorder + Web Audio AnalyserNode + RMS noise gate -> Groq Whisper
    try {
      stopVoiceHardware();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setLiveError('Microphone access is not supported in this browser.');
        setOrbState('error');
        return;
      }

      setOrbState('connecting');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      peakRmsRef.current = 0;
      speechActiveMsRef.current = 0;
      lastRmsTickRef.current = Date.now();

      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);

        const sampleRms = () => {
          if (!audioCtxRef.current) return;
          analyser.getByteTimeDomainData(dataArr);
          let sumSq = 0;
          for (let i = 0; i < dataArr.length; i++) {
            const norm = (dataArr[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / dataArr.length);
          const now = Date.now();
          const dt = Math.min(120, now - lastRmsTickRef.current);
          lastRmsTickRef.current = now;

          if (rms > peakRmsRef.current) peakRmsRef.current = rms;
          if (rms > 0.025) {
            speechActiveMsRef.current += dt;
          }
          setAudioLevel(Math.min(1, rms * 4.2));
          audioRafRef.current = requestAnimationFrame(sampleRms);
        };
        audioRafRef.current = requestAnimationFrame(sampleRms);
      }

      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev: any) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const chunks = [...audioChunksRef.current];
        const peakRms = peakRmsRef.current;
        const activeMs = speechActiveMsRef.current;
        const hasAnalyser = audioCtxRef.current !== null;
        stopVoiceHardware();

        // Noise gate: reject silent/ambient-only clips so Whisper never hallucinates
        if (!chunks.length || (hasAnalyser && (peakRms < 0.028 || activeMs < 280))) {
          setLiveError("Didn't catch any speech — tap the mic and speak clearly.");
          setOrbState('idle');
          return;
        }

        setOrbState('processing');
        try {
          const blob = new Blob(chunks, { type: preferredMime });
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read audio clip.'));
            reader.readAsDataURL(blob);
          });
          const transcript = await transcribeVoiceAudio(base64, preferredMime, 'en');
          if (!transcript) {
            setLiveError("Didn't catch any speech — tap the mic to try again.");
            setOrbState('idle');
            return;
          }
          setLiveTranscript(transcript);
          await submitLivePrompt(transcript, true);
        } catch (err) {
          setLiveError(
            err instanceof Error ? err.message : 'Voice transcription failed. Please try again.'
          );
          setOrbState('error');
        }
      };

      recorder.start();
      setOrbState('listening');
      setLiveTranscript('');

      // Auto-stop after 12 seconds to keep recordings concise
      silenceTimerRef.current = setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          try {
            mediaRecorderRef.current.stop();
          } catch {
            // Ignore
          }
        }
      }, 12000);
    } catch (err: any) {
      stopVoiceHardware();
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setLiveError('Microphone permission denied. Please allow microphone access.');
      } else {
        setLiveError('Could not access microphone. You can also type below.');
      }
      setOrbState('error');
    }
  }, [stopSpeechOutput, stopVoiceHardware, submitLivePrompt]);

  // Handle deep-linked prompt or live mode query params
  useEffect(() => {
    if (rawPromptParam && rawPromptParam !== lastConsumedPromptRef.current) {
      lastConsumedPromptRef.current = rawPromptParam;
      submitLivePrompt(rawPromptParam, false);
    }
  }, [rawPromptParam, submitLivePrompt]);

  useEffect(() => {
    if (rawModeParam === 'live' && rawModeParam !== lastConsumedModeRef.current) {
      lastConsumedModeRef.current = rawModeParam;
      startListening();
    }
  }, [rawModeParam, startListening]);

  // Independent action card handlers (Requirement C)
  const handleConfirmAction = useCallback(
    async (actionId: string) => {
      if (!actionId || confirmingActionIdsRef.current.has(actionId)) {
        return;
      }
      confirmingActionIdsRef.current.add(actionId);
      setOrbState('executing');
      setActionCards((prev) =>
        prev.map((card) =>
          card.actionId === actionId
            ? { ...card, status: 'confirming', errorMessage: undefined }
            : card
        )
      );

      try {
        const res = await confirmAiAction(actionId);
        // Reconcile into LifeOSContext immediately so Tasks/Calendar/Finance reflect the DB write
        if (typeof reconcileAiActionResult === 'function') {
          reconcileAiActionResult(res);
        }

        const statusMessage =
          res.action_type === 'draft_message'
            ? 'Draft approved and ready to copy.'
            : res.action_type === 'create_task' && res.task?.title
            ? `Created "${res.task.title}" and synced it with your Tasks.`
            : res.action_type === 'complete_task' && res.task?.title
            ? `Completed "${res.task.title}" and synced it with your Tasks.`
            : res.action_type === 'update_task' && res.task?.title
            ? `Updated "${res.task.title}" and synced it with your Tasks.`
            : res.action_type === 'create_calendar_event' && res.calendar_event?.title
            ? `Created "${res.calendar_event.title}" and synced it with your Calendar.`
            : res.action_type === 'update_calendar_event' && res.calendar_event?.title
            ? `Updated "${res.calendar_event.title}" and synced it with your Calendar.`
            : res.action_type === 'delete_calendar_event'
            ? 'Deleted from your Calendar.'
            : 'Completed and saved to LifeOS.';

        setActionCards((prev) =>
          prev.map((card) =>
            card.actionId === actionId
              ? {
                  ...card,
                  status: 'executed',
                  confirmedAt: res.confirmed_at,
                  executedEntityClientId: res.executed_entity_client_id,
                  approvedDraft: res.approved_draft ?? null,
                  statusMessage,
                }
              : card
          )
        );

        setOrbState('success');
        if (orbResetTimerRef.current) clearTimeout(orbResetTimerRef.current);
        orbResetTimerRef.current = setTimeout(() => {
          orbResetTimerRef.current = null;
          if (isMountedRef.current && orbStateRef.current === 'success') {
            setOrbState('idle');
          }
        }, 2000);
      } catch (err) {
        const classified = classifyAiActionError(err);
        const mappedStatus =
          classified.actionOutcome === 'expired'
            ? 'expired'
            : classified.actionOutcome === 'unavailable'
            ? 'unavailable'
            : 'error';
        setActionCards((prev) =>
          prev.map((card) =>
            card.actionId === actionId
              ? {
                  ...card,
                  status: mappedStatus,
                  errorMessage: classified.message,
                  statusMessage:
                    mappedStatus === 'unavailable' ? classified.message : card.statusMessage,
                  requiredPermission: classified.requiredPermission,
                  canOpenPrivacySettings: classified.canOpenPrivacySettings,
                  retryable: classified.actionOutcome === 'pending_retryable',
                }
              : card
          )
        );
        setOrbState('error');
      } finally {
        confirmingActionIdsRef.current.delete(actionId);
      }
    },
    [reconcileAiActionResult]
  );

  const handleCancelAction = useCallback(async (actionId: string) => {
    if (!actionId || cancellingActionIdsRef.current.has(actionId)) {
      return;
    }
    cancellingActionIdsRef.current.add(actionId);
    setActionCards((prev) =>
      prev.map((card) =>
        card.actionId === actionId ? { ...card, status: 'cancelling' } : card
      )
    );
    try {
      await cancelAiAction(actionId);
      setActionCards((prev) =>
        prev.map((card) =>
          card.actionId === actionId
            ? {
                ...card,
                status: 'cancelled',
                statusMessage:
                  card.actionType === 'complete_task'
                    ? 'Cancelled — task was not marked completed.'
                    : 'Cancelled — no changes made.',
              }
            : card
        )
      );
    } catch (err) {
      const classified = classifyAiActionError(err);
      setActionCards((prev) =>
        prev.map((card) =>
          card.actionId === actionId
            ? { ...card, status: 'error', errorMessage: classified.message }
            : card
        )
      );
    } finally {
      cancellingActionIdsRef.current.delete(actionId);
    }
  }, []);

  const handleEditAction = useCallback(
    async (actionId: string, updates: Record<string, unknown>) => {
      const updatedCard = await updatePendingAiAction(actionId, updates);
      setActionCards((prev) =>
        prev.map((card) => (card.actionId === actionId ? updatedCard : card))
      );
    },
    []
  );

  const handleNewSession = useCallback(() => {
    stopVoiceHardware();
    stopSpeechOutput();
    setConversationId(undefined);
    setLastUserQuery(null);
    setAssistantReply(null);
    setLiveTranscript('');
    setLiveError(null);
    setLiveErrorDetail(null);
    setActionCards([]);
    setOrbState('idle');
    loadProactiveInsights();
  }, [loadProactiveInsights, stopSpeechOutput, stopVoiceHardware]);

  // Reset live stage cleanly on logout or account switch so no data leaks across users
  useEffect(() => {
    const nextKey = isAuthenticated
      ? String(currentUser?.id ?? user?.email ?? '__authed__')
      : null;
    if (activeAccountKeyRef.current !== null && activeAccountKeyRef.current !== nextKey) {
      stopVoiceHardware();
      stopSpeechOutput();
      confirmingActionIdsRef.current.clear();
      cancellingActionIdsRef.current.clear();
      inFlightRef.current = false;
      setConversationId(undefined);
      setInputText('');
      setLastUserQuery(null);
      setAssistantReply(null);
      setLiveTranscript('');
      setLiveError(null);
      setLiveErrorDetail(null);
      setActionCards([]);
      setProactiveInsights([]);
      setOrbState('idle');
    }
    activeAccountKeyRef.current = nextKey;
  }, [isAuthenticated, currentUser?.id, user?.email, stopSpeechOutput, stopVoiceHardware]);

  const heroPresentation = useMemo(() => {
    const rawName =
      currentUser?.full_name?.trim() && (!user?.name?.trim() || user.name === 'Alex Mercer')
        ? currentUser.full_name.trim()
        : user?.name?.trim() || currentUser?.full_name?.trim() || '';
    const firstName = rawName.split(/\s+/)[0] || undefined;
    return buildCopilotHeroPresentation({
      firstName,
      timezone: aiPreferences?.timezone,
    });
  }, [aiPreferences?.timezone, currentUser?.full_name, user?.name]);
  const greetingText = heroPresentation.greetingText;

  if (!isLoading && !isAuthenticated) {
    return <Redirect href="/(auth)/login" />;
  }

  const orbSize = hasActiveStageContent ? 124 : 186;
  const isListening = orbState === 'listening';

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      {/* Soft ambient purple backdrop glow */}
      <View pointerEvents="none" style={styles.ambientTopGlow} />

      {/* Minimal Live Top Bar (no sidebar, no chat list) */}
      <View style={styles.topBar}>
        <Pressable
          onPress={handleNewSession}
          style={styles.topIconBtn}
          accessibilityRole="button"
          accessibilityLabel="Start new live session"
          testID="live-new-session-btn"
        >
          <RefreshCw size={16} color="rgba(241,245,249,0.78)" />
        </Pressable>

        <View style={styles.livePill} testID="live-status-pill">
          <View
            style={[
              styles.statusDot,
              orbState === 'listening' && styles.statusDotListening,
              orbState === 'executing' && styles.statusDotExecuting,
              orbState === 'success' && styles.statusDotSuccess,
              orbState === 'error' && styles.statusDotError,
            ]}
          />
          <Text style={styles.livePillTitle}>LifeOS</Text>
          <Text style={styles.livePillState}>· {getStateLabel(orbState)}</Text>
        </View>

        <View style={styles.topBarRight}>
          <Pressable
            onPress={() => {
              const next = !voiceMuted;
              setVoiceMuted(next);
              if (next) stopSpeechOutput();
            }}
            style={styles.topIconBtn}
            accessibilityRole="button"
            accessibilityLabel={voiceMuted ? 'Unmute voice output' : 'Mute voice output'}
          >
            {voiceMuted ? (
              <VolumeX size={16} color="rgba(241,245,249,0.78)" />
            ) : (
              <Volume2 size={16} color="rgba(241,245,249,0.78)" />
            )}
          </Pressable>
          <Pressable
            onPress={() => openHelpCentre({ tab: 'guides' })}
            style={styles.topIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Open Copilot learning guide"
          >
            <HelpCircle size={16} color="rgba(241,245,249,0.78)" />
          </Pressable>
          <Pressable
            onPress={() => router.back()}
            style={styles.topIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Close Copilot"
          >
            <X size={18} color="rgba(241,245,249,0.85)" />
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.stageWrapper}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.stageContent,
            !hasActiveStageContent && styles.stageContentCentered,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* PERSISTENT CENTRAL INTELLIGENCE ORB (Requirement A: Never disappears) */}
          <View style={styles.orbAnchor} testID="persistent-copilot-orb-container">
            <Pressable
              onPress={startListening}
              accessibilityRole="button"
              accessibilityLabel={isListening ? 'Stop listening' : 'Tap orb to speak'}
              style={styles.orbPressable}
            >
              {isListening ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.listeningRing,
                    {
                      width: orbSize + 28,
                      height: orbSize + 28,
                      borderRadius: (orbSize + 28) / 2,
                    },
                  ]}
                />
              ) : null}
              <LiveVoiceOrb
                size={orbSize}
                state={orbState}
                audioLevel={audioLevel}
                isDark
                reducedMotion={reducedMotion}
                testID="copilot-persistent-orb"
              />
            </Pressable>
          </View>

          {/* Live recognition caption while listening */}
          {isListening || liveTranscript ? (
            <View style={styles.transcriptWrap} testID="live-transcript-box">
              <Text style={styles.transcriptLabel}>
                {isListening ? 'Listening...' : 'Heard'}
              </Text>
              {liveTranscript ? (
                <Text style={styles.transcriptText}>“{liveTranscript}”</Text>
              ) : null}
            </View>
          ) : null}

          {/* IDLE WELCOME + SUGGESTED ACTIONS + PROACTIVE INSIGHTS */}
          {!hasActiveStageContent && !isListening ? (
            <View style={styles.idleSection} testID="copilot-idle-stage">
              <Text style={styles.greetingHeading} testID="copilot-hero-greeting">
                {greetingText}
              </Text>
              <Text style={styles.greetingSubheading}>What should we take on?</Text>

              <View style={styles.suggestionsGrid}>
                {SUGGESTED_ACTIONS.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => submitLivePrompt(item.prompt, false)}
                    style={styles.suggestionChip}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                  >
                    <Text style={styles.suggestionChipText}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>

              {proactiveInsights.length > 0 ? (
                <View style={styles.proactiveSection} testID="proactive-insights-section">
                  {proactiveInsights.map((insight) => {
                    const badge = getInsightBadge(insight.kind);
                    return (
                      <Pressable
                        key={insight.id}
                        onPress={() => submitLivePrompt(insight.suggested_prompt, false)}
                        style={styles.insightPill}
                        accessibilityRole="button"
                        accessibilityLabel={insight.title}
                      >
                        <View style={styles.insightHeader}>
                          <Text style={[styles.insightBadge, { color: badge.color }]}>
                            {badge.label}
                          </Text>
                          <Text style={styles.insightTitle}>{insight.title}</Text>
                        </View>
                        <Text style={styles.insightSummary}>{insight.summary}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* ACTIVE LIVE RESPONSE & INTERACTIVE ACTION CARDS (No chat bubbles!) */}
          {hasActiveStageContent ? (
            <View style={styles.activeResponseSection} testID="copilot-live-response-stage">
              {lastUserQuery ? (
                <Text style={styles.userEchoText} numberOfLines={2}>
                  “{lastUserQuery}”
                </Text>
              ) : null}

              {orbState === 'processing' ? (
                <View testID="copilot-activity-indicator" accessibilityLiveRegion="polite">
                  <Text style={styles.processingText}>
                    Understanding your request and checking LifeOS...
                  </Text>
                </View>
              ) : null}

              {assistantReply ? (
                <Text style={styles.assistantResponseText} testID="copilot-live-reply-text">
                  {assistantReply}
                </Text>
              ) : null}

              {liveError ? (
                <View style={styles.errorBanner} testID="copilot-live-error">
                  <AlertCircle size={15} color="#FB7185" />
                  <Text style={styles.errorBannerText}>{liveError}</Text>
                </View>
              ) : null}

              {liveErrorDetail?.category === 'privacy_blocked' &&
              liveErrorDetail?.canOpenPrivacySettings === true ? (
                <Pressable
                  onPress={() => {
                    requestOpenProfileModal?.('local_ai_privacy');
                    router.push('/(tabs)/profile?openModal=local_ai_privacy' as any);
                  }}
                  style={styles.privacyActionButton}
                  accessibilityRole="button"
                  accessibilityLabel="Review AI privacy settings"
                  testID="copilot-review-privacy-button"
                >
                  <Text style={styles.privacyActionButtonText}>Review AI privacy settings</Text>
                </Pressable>
              ) : null}

              {actionCards.length > 0 ? (
                <View style={styles.cardsStack} testID="copilot-live-action-cards">
                  {actionCards.map((action) => (
                    <LiveActionCard
                      key={action.actionId}
                      action={action}
                      onConfirm={handleConfirmAction}
                      onCancel={handleCancelAction}
                      onSaveEdit={handleEditAction}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </ScrollView>

        {copilotSyncFeedback?.shouldShowBanner ? (
          <View
            testID="copilot-sync-banner"
            accessibilityLiveRegion="polite"
            style={[
              styles.syncBanner,
              copilotSyncFeedback.bannerTone === 'error' ? styles.syncBannerError : null,
            ]}
          >
            <Text testID="copilot-sync-banner-title" style={styles.syncBannerTitle}>
              {copilotSyncFeedback.bannerTitle}
            </Text>
            <View style={styles.syncBannerPills}>
              {copilotSyncFeedback.tasks.status !== 'synced' ? (
                <Text testID="copilot-sync-domain-tasks" style={styles.syncBannerPill}>
                  {`Tasks · ${
                    copilotSyncFeedback.tasks.status === 'failed'
                      ? 'Failed'
                      : copilotSyncFeedback.tasks.status === 'unknown'
                        ? 'Unverified'
                        : 'Pending'
                  }`}
                </Text>
              ) : null}
              {copilotSyncFeedback.calendar.status !== 'synced' ? (
                <Text testID="copilot-sync-domain-calendar" style={styles.syncBannerPill}>
                  {`Calendar · ${
                    copilotSyncFeedback.calendar.status === 'failed'
                      ? 'Failed'
                      : copilotSyncFeedback.calendar.status === 'unknown'
                        ? 'Unverified'
                        : 'Pending'
                  }`}
                </Text>
              ) : null}
            </View>
            {copilotSyncFeedback.bannerMessage ? (
              <Text testID="copilot-sync-banner-message" style={styles.syncBannerMessage}>
                {copilotSyncFeedback.bannerMessage}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Persistent Bottom Live Input & Glowing Purple Mic Dock */}
        <View style={styles.bottomDock}>
          <View style={styles.inputRow}>
            <TextInput
              value={inputText}
              onChangeText={setInputText}
              placeholder="Ask LifeOS anything..."
              placeholderTextColor="rgba(241, 245, 249, 0.38)"
              style={styles.textInput}
              returnKeyType="send"
              onSubmitEditing={() => submitLivePrompt(inputText, false)}
              editable={orbState !== 'processing'}
              accessibilityLabel="Ask LifeOS anything"
              testID="copilot-live-text-input"
            />
            {inputText.trim().length > 0 ? (
              <Pressable
                onPress={() => submitLivePrompt(inputText, false)}
                disabled={orbState === 'processing'}
                style={styles.sendBtn}
                accessibilityRole="button"
                accessibilityLabel="Send request"
                testID="copilot-live-send-btn"
              >
                <ArrowUp size={18} color="#FFFFFF" />
              </Pressable>
            ) : null}
            <Pressable
              onPress={startListening}
              style={[styles.micBtn, isListening && styles.micBtnActive]}
              accessibilityRole="button"
              accessibilityLabel={isListening ? 'Stop voice input' : 'Start voice input'}
              testID="copilot-live-mic-btn"
            >
              {isListening ? (
                <Square size={16} color="#FFFFFF" />
              ) : (
                <Mic size={18} color="#FFFFFF" />
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#09090E',
  },
  ambientTopGlow: {
    position: 'absolute',
    top: -120,
    alignSelf: 'center',
    width: 360,
    height: 360,
    borderRadius: 180,
    backgroundColor: 'rgba(124, 58, 237, 0.14)',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(19, 19, 28, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.24)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#8B5CF6',
  },
  statusDotListening: {
    backgroundColor: '#C084FC',
  },
  statusDotExecuting: {
    backgroundColor: '#38BDF8',
  },
  statusDotSuccess: {
    backgroundColor: '#34D399',
  },
  statusDotError: {
    backgroundColor: '#FB7185',
  },
  livePillTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#F8FAFC',
    letterSpacing: 0.3,
  },
  livePillState: {
    fontSize: 12,
    color: 'rgba(241, 245, 249, 0.62)',
    fontWeight: '500',
  },
  stageWrapper: {
    flex: 1,
  },
  stageContent: {
    paddingHorizontal: 20,
    paddingBottom: 28,
    alignItems: 'center',
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  stageContentCentered: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  orbAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    marginBottom: 18,
  },
  orbPressable: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  listeningRing: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: 'rgba(167, 139, 250, 0.45)',
    backgroundColor: 'rgba(124, 58, 237, 0.08)',
  },
  transcriptWrap: {
    alignItems: 'center',
    marginBottom: 14,
    paddingHorizontal: 12,
  },
  transcriptLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#C4B5FD',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  transcriptText: {
    fontSize: 16,
    color: '#F8FAFC',
    textAlign: 'center',
    lineHeight: 22,
  },
  idleSection: {
    width: '100%',
    alignItems: 'center',
  },
  greetingHeading: {
    fontSize: 28,
    fontWeight: '600',
    color: '#F8FAFC',
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  greetingSubheading: {
    fontSize: 16,
    color: 'rgba(241, 245, 249, 0.56)',
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 24,
  },
  suggestionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    width: '100%',
  },
  suggestionChip: {
    backgroundColor: '#13131C',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
  suggestionChipText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: '#E2E8F0',
  },
  proactiveSection: {
    width: '100%',
    marginTop: 22,
    gap: 8,
  },
  insightPill: {
    width: '100%',
    backgroundColor: 'rgba(19, 19, 28, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.16)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  insightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 3,
  },
  insightBadge: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  insightTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  insightSummary: {
    fontSize: 12.5,
    color: 'rgba(241, 245, 249, 0.62)',
    lineHeight: 18,
  },
  activeResponseSection: {
    width: '100%',
    alignItems: 'center',
    gap: 14,
  },
  userEchoText: {
    fontSize: 14,
    color: 'rgba(241, 245, 249, 0.5)',
    textAlign: 'center',
    fontStyle: 'italic',
  },
  privacyActionButton: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(251,113,133,0.45)',
    backgroundColor: 'rgba(251,113,133,0.10)',
  },
  privacyActionButtonText: { color: '#FDA4AF', fontSize: 13, fontWeight: '600' },
  syncBanner: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.4)',
    backgroundColor: 'rgba(24,18,8,0.9)',
  },
  syncBannerError: { borderColor: 'rgba(251,113,133,0.5)', backgroundColor: 'rgba(32,10,16,0.92)' },
  syncBannerTitle: { color: '#F5F3FF', fontSize: 13, fontWeight: '600' },
  syncBannerPills: { flexDirection: 'row', gap: 8, marginTop: 6 },
  syncBannerPill: { color: '#E9D5FF', fontSize: 12 },
  syncBannerMessage: { color: '#C4B5FD', fontSize: 12, marginTop: 4 },
  processingText: {
    fontSize: 14.5,
    color: '#C4B5FD',
    textAlign: 'center',
  },
  assistantResponseText: {
    fontSize: 17,
    lineHeight: 25,
    color: '#F8FAFC',
    textAlign: 'center',
    paddingHorizontal: 6,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.3)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    width: '100%',
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13.5,
    color: '#FDA4AF',
    lineHeight: 19,
  },
  cardsStack: {
    width: '100%',
    marginTop: 4,
  },
  bottomDock: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#13131C',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.22)',
    borderRadius: 999,
    paddingLeft: 18,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 8,
  },
  textInput: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 15,
    paddingVertical: 8,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(139, 92, 246, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#7C3AED',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 12,
    elevation: 6,
  },
  micBtnActive: {
    backgroundColor: '#A855F7',
  },
});
