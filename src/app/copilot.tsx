import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ExpoRouter from 'expo-router';
import { useRouter, Redirect } from 'expo-router';
import { AlertCircle, Clock, Shield, Sprout, X } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../constants/theme';
import { useLifeOS } from '../context/LifeOSContext';
import { useTheme } from '../context/ThemeContext';
import { useLearning } from '../context/LearningContext';
import {
  deriveCopilotActivity,
  selectRelevantPendingAction,
} from '../utils/chatStreaming';
import { CopilotTopBar } from '../components/copilot/CopilotTopBar';
import { CopilotSidebar } from '../components/copilot/CopilotSidebar';
import { CopilotHeroSection } from '../components/copilot/CopilotHeroSection';
import { CopilotMessageItem } from '../components/copilot/CopilotMessageItem';
import { CopilotActivityIndicator } from '../components/copilot/CopilotActivityIndicator';
import { AIThinkingTrace } from '../components/copilot/AIThinkingTrace';
import { ProactiveInsightBanner } from '../components/copilot/ProactiveInsightBanner';
import { CopilotInputDock } from '../components/copilot/CopilotInputDock';
import { LiquidGlassCardOverlay } from '../components/copilot/LiquidGlassCardOverlay';
import { PendingTaskActionCard } from '../components/copilot/PendingTaskActionCard';
import { AIRecommendationCard } from '../components/copilot/AIRecommendationCard';
import { AIApprovalCard } from '../components/copilot/AIApprovalCard';
import { AITaskComposerCard } from '../components/copilot/AITaskComposerCard';
import { AITaskPlanCard } from '../components/copilot/AITaskPlanCard';
import { CopilotVoiceStage } from '../components/copilot/CopilotVoiceStage';
import {
  LiveVoiceState,
  stripMarkdownForSpeech,
  transcribeVoiceAudio,
} from '../services/liveVoiceService';
import { AIOperationTrace } from '../utils/aiActivityTrace';
import { ChatMessage } from '../types';
import { getTodayIsoDate } from '../utils/dateUtils';

export const NEAR_BOTTOM_THRESHOLD_PX = 80;

function extractPlanSteps(text: string): string[] {
  if (!text) return [];
  const lines = text.split('\n');
  const steps: string[] = [];
  for (const raw of lines) {
    const match = raw.trim().match(/^(?:\d+[.)]\s+|[-*•]\s+)(.{6,110})$/);
    if (match) {
      const cleaned = match[1].replace(/\*\*/g, '').replace(/`/g, '').trim();
      if (cleaned.length >= 6) {
        steps.push(cleaned);
      }
    }
    if (steps.length >= 6) break;
  }
  return steps.length >= 3 ? steps : [];
}

function hasPopupCard(msg: ChatMessage | undefined | null): boolean {
  if (!msg) return false;
  return Boolean(
    msg.pendingAction ||
      msg.recommendation ||
      msg.approvalPrompt ||
      msg.taskComposer
  );
}

function ComposerFooter({
  composer,
  busy,
  onSubmit,
  onCancel,
  children,
}: {
  composer: { draftId: string; status: string; title: string };
  busy?: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const { colors, fonts, radii } = useTheme();
  const submitting = composer.status === 'submitting';
  const disabled = submitting || !!busy || !composer.title.trim();
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          testID={`task-composer-submit-${composer.draftId}`}
          onPress={onSubmit}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel="Review Task"
          style={({ pressed }) => ({
            flex: 1.4,
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 13,
            borderRadius: radii.pill,
            backgroundColor: colors.accentBlue,
            opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ fontFamily: fonts.semiBold, fontSize: 14.5, color: '#FFFFFF' }}>
            {submitting ? 'Submitting...' : 'Review Task'}
          </Text>
        </Pressable>
        <Pressable
          testID={`task-composer-cancel-${composer.draftId}`}
          onPress={onCancel}
          disabled={submitting}
          accessibilityRole="button"
          accessibilityLabel="Cancel task draft"
          style={({ pressed }) => ({
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 13,
            borderRadius: radii.pill,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            backgroundColor: 'rgba(255,255,255,0.35)',
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <Text style={{ fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.textPrimary }}>
            Cancel
          </Text>
        </Pressable>
      </View>
      {children}
    </>
  );
}

export default function CopilotModal() {
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const { colors, fonts, radii, isDark, isDesktop } = useTheme();

  const {
    user,
    currentUser,
    aiPreferences,
    bills,
    chatMessages,
    chatOperationTraces,
    isAssistantThinking,
    assistantError,
    assistantErrorDetail,
    copilotSyncFeedback,
    sendChatMessage,
    clearAssistantError,
    requestOpenProfileModal,
    applyBentoAction,
    cancelBentoAction,
    confirmPendingAction,
    cancelPendingAction,
    acceptRecommendation,
    selectRecommendationAlternative,
    dismissRecommendation,
    submitApprovalAnswers,
    dismissApprovalPrompt,
    updateTaskComposerDraft,
    submitTaskComposerDraft,
    cancelTaskComposerDraft,
    clearCompanionHistory,
    conversations = [],
    activeConversationId = null,
    isLoadingConversations = false,
    refreshConversations,
    startNewConversation,
    selectConversation,
    deleteConversation,
    addTask,
    addEvent,
    payBill,
    isAuthenticated,
    isLoading,
  } = useLifeOS();

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => Boolean(isDesktop));
  const [activePopupMessageId, setActivePopupMessageId] = useState<string | null>(null);
  const [eventModeSavedId, setEventModeSavedId] = useState<string | null>(null);
  const skipStreamNextLoadRef = useRef<boolean>(false);
  const chatMessagesLatestRef = useRef<ChatMessage[]>(chatMessages);
  chatMessagesLatestRef.current = chatMessages;

  const { openHelpCentre } = useLearning();
  const routeParams =
    typeof ExpoRouter.useLocalSearchParams === 'function'
      ? (ExpoRouter.useLocalSearchParams() as {
          prompt?: string | string[];
          mode?: string | string[];
        })
      : {};
  const rawPromptParam = Array.isArray(routeParams?.prompt)
    ? routeParams.prompt[0]
    : routeParams?.prompt;
  const rawModeParam = Array.isArray(routeParams?.mode)
    ? routeParams.mode[0]
    : routeParams?.mode;
  const lastConsumedPromptRef = useRef<string | null>(null);
  const lastConsumedModeRef = useRef<string | null>(null);

  // Unified Isoline Voice-First State
  const [voiceModeOpen, setVoiceModeOpen] = useState<boolean>(false);
  const [voiceState, setVoiceState] = useState<LiveVoiceState>('idle');
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const [voiceSubmittedPrompt, setVoiceSubmittedPrompt] = useState<string | null>(null);
  const [voiceStatusLabel, setVoiceStatusLabel] = useState<string>('Listening');
  const [voiceAudioLevel, setVoiceAudioLevel] = useState<number>(0);
  const [voiceMuted, setVoiceMuted] = useState<boolean>(false);

  const voiceModeOpenRef = useRef<boolean>(false);
  const voiceStateRef = useRef<LiveVoiceState>('idle');
  const voiceMutedRef = useRef<boolean>(false);
  const voiceTranscriptRef = useRef<string>('');
  const awaitingVoiceReplyRef = useRef<boolean>(false);
  const recognitionRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<any>(null);
  const analyserRef = useRef<any>(null);
  const audioRafRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const smoothedAudioRef = useRef<number>(0);

  voiceModeOpenRef.current = voiceModeOpen;
  voiceStateRef.current = voiceState;
  voiceMutedRef.current = voiceMuted;

  const stopSpeechOutput = useCallback(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors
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
    analyserRef.current = null;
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
    smoothedAudioRef.current = 0;
    setVoiceAudioLevel(0);
  }, []);

  const speakAssistantReply = useCallback(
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
        const voices = window.speechSynthesis.getVoices?.() || [];
        const preferred =
          voices.find(
            (v) =>
              /en[-_]/i.test(v.lang) &&
              /(Natural|Google|Samantha|Aria|Jenny|Neural|Enhanced)/i.test(v.name)
          ) || voices.find((v) => /en[-_]/i.test(v.lang));
        if (preferred) utterance.voice = preferred;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore TTS errors
      }
    },
    [stopSpeechOutput]
  );

  const submitSpokenPrompt = useCallback(
    (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        stopVoiceHardware();
        setVoiceState('idle');
        setVoiceStatusLabel('Tap the orb to speak');
        return;
      }
      stopVoiceHardware();
      stopSpeechOutput();
      voiceTranscriptRef.current = '';
      setVoiceSubmittedPrompt(trimmed);
      setVoiceState('thinking');
      setVoiceStatusLabel('Checking your tasks & calendar...');
      awaitingVoiceReplyRef.current = true;
      skipStreamNextLoadRef.current = false;
      void sendChatMessage(trimmed);
    },
    [sendChatMessage, stopSpeechOutput, stopVoiceHardware]
  );

  const finalizeAndTranscribeRecording = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      stopVoiceHardware();
      setVoiceState('idle');
      setVoiceStatusLabel('Tap the orb to speak');
      return;
    }

    setVoiceState('thinking');
    setVoiceStatusLabel('Transcribing...');
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      try {
        recorder.requestData?.();
      } catch {
        // Ignore
      }
      try {
        recorder.stop();
      } catch {
        resolve();
      }
    });

    const chunks = [...audioChunksRef.current];
    const mimeType = recorder.mimeType || 'audio/webm';
    stopVoiceHardware();

    if (chunks.length > 0) {
      try {
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 400) {
          setVoiceState('idle');
          setVoiceStatusLabel("Didn't catch that — tap orb to speak");
          return;
        }
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const r = typeof reader.result === 'string' ? reader.result : '';
            resolve(r.includes(',') ? r.split(',')[1] : r);
          };
          reader.onerror = () => reject(new Error('Audio read error'));
          reader.readAsDataURL(blob);
        });
        const transcript = await transcribeVoiceAudio(base64, mimeType);
        if (transcript) {
          setVoiceTranscript(transcript);
          submitSpokenPrompt(transcript);
          return;
        }
      } catch {
        setVoiceState('error');
        setVoiceStatusLabel('Could not transcribe audio — tap orb to try again');
        return;
      }
    }

    setVoiceState('idle');
    setVoiceStatusLabel("Didn't catch that — tap orb to speak");
  }, [stopVoiceHardware, submitSpokenPrompt]);

  const startMediaRecorderFallback = useCallback(
    async (reasonNote?: string) => {
      stopVoiceHardware();
      if (
        Platform.OS !== 'web' ||
        typeof window === 'undefined' ||
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        setVoiceState('error');
        setVoiceStatusLabel(
          reasonNote || 'Microphone not supported in this browser — tap keyboard to type'
        );
        return;
      }

      try {
        setVoiceState('connecting');
        setVoiceStatusLabel('Starting microphone...');
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;

        const preferredMimes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ];
        const supportedMime =
          typeof MediaRecorder.isTypeSupported === 'function'
            ? preferredMimes.find((m) => MediaRecorder.isTypeSupported(m))
            : undefined;

        audioChunksRef.current = [];
        const recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (e: any) => {
          if (e?.data && e.data.size > 0) {
            audioChunksRef.current.push(e.data);
          }
        };

        recorder.start(250);
        setVoiceState('listening');
        setVoiceStatusLabel('Listening');

        // Real-time AnalyserNode voice meter + smart hands-free auto-silence send
        const AudioContextCtor =
          (window as any).AudioContext || (window as any).webkitAudioContext;
        if (AudioContextCtor) {
          try {
            const ctx = new AudioContextCtor();
            if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
              void ctx.resume().catch(() => {});
            }
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.78;
            source.connect(analyser);
            audioCtxRef.current = ctx;
            analyserRef.current = analyser;

            const timeData = new Uint8Array(analyser.fftSize);
            let heardSpeech = false;
            let speechFrames = 0;
            let lastSpeechTs = performance.now();
            const startedAt = performance.now();

            const tick = () => {
              if (!analyserRef.current || voiceStateRef.current !== 'listening') return;
              analyserRef.current.getByteTimeDomainData(timeData);
              let sumSq = 0;
              for (let i = 0; i < timeData.length; i++) {
                const centered = (timeData[i] - 128) / 128;
                sumSq += centered * centered;
              }
              const rms = Math.sqrt(sumSq / timeData.length);
              const rawLvl = Math.min(1, rms * 5.2);
              smoothedAudioRef.current = smoothedAudioRef.current * 0.68 + rawLvl * 0.32;
              setVoiceAudioLevel(smoothedAudioRef.current);

              const nowTs = performance.now();
              if (rms > 0.028) {
                speechFrames += 1;
                lastSpeechTs = nowTs;
                if (!heardSpeech && speechFrames >= 4) {
                  heardSpeech = true;
                  setVoiceStatusLabel('Hearing you...');
                }
              } else if (heardSpeech && nowTs - lastSpeechTs > 1550) {
                // User finished speaking -> auto-transcribe & send via Groq Whisper
                void finalizeAndTranscribeRecording();
                return;
              } else if (!heardSpeech && nowTs - startedAt > 12000) {
                // Prevent indefinite recording if user walked away
                stopVoiceHardware();
                setVoiceState('idle');
                setVoiceStatusLabel('Tap the orb to speak');
                return;
              }

              audioRafRef.current = requestAnimationFrame(tick);
            };
            audioRafRef.current = requestAnimationFrame(tick);
          } catch {
            setVoiceStatusLabel('Listening · tap orb when done');
          }
        } else {
          setVoiceStatusLabel('Listening · tap orb when done');
        }
      } catch (err: any) {
        stopVoiceHardware();
        const denied =
          err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
        setVoiceState('error');
        setVoiceStatusLabel(
          denied
            ? 'Allow microphone access in your browser, then tap the orb'
            : 'Could not access microphone — tap keyboard to type'
        );
      }
    },
    [finalizeAndTranscribeRecording, stopVoiceHardware]
  );

  const startVoiceListening = useCallback(() => {
    stopSpeechOutput();
    stopVoiceHardware();
    voiceTranscriptRef.current = '';
    setVoiceTranscript('');
    setVoiceSubmittedPrompt(null);
    setVoiceModeOpen(true);

    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      setVoiceState('idle');
      setVoiceStatusLabel('Tap keyboard below or open in browser for live mic');
      return;
    }

    const isMobileUa =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

    // On mobile browsers (Android/iOS), MediaRecorder + Groq Whisper + AnalyserNode VAD
    // is far more reliable than webkitSpeechRecognition (no double beeps, no silent no-speech drops,
    // and real live voice-reactive orb pulsing).
    if (isMobileUa && typeof MediaRecorder !== 'undefined') {
      void startMediaRecorderFallback();
      return;
    }

    const w = window as any;
    const SpeechRecCtor = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (SpeechRecCtor) {
      try {
        const recognition = new SpeechRecCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.lang = 'en-US';
        recognitionRef.current = recognition;

        setVoiceState('listening');
        setVoiceStatusLabel('Listening');

        let speechPulsePhase = 0;
        let pulseTimer: ReturnType<typeof setInterval> | null = null;
        const stopPulse = () => {
          if (pulseTimer) {
            clearInterval(pulseTimer);
            pulseTimer = null;
          }
        };

        recognition.onstart = () => {
          setVoiceState('listening');
          setVoiceStatusLabel('Listening');
        };

        recognition.onspeechstart = () => {
          stopPulse();
          pulseTimer = setInterval(() => {
            if (voiceStateRef.current !== 'listening') {
              stopPulse();
              return;
            }
            speechPulsePhase += 0.45;
            setVoiceAudioLevel(0.28 + Math.abs(Math.sin(speechPulsePhase)) * 0.48);
          }, 90);
        };

        recognition.onspeechend = () => {
          stopPulse();
          setVoiceAudioLevel(0.08);
        };

        recognition.onresult = (event: any) => {
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0]?.transcript || '';
          }
          const cleaned = combined.trim();
          voiceTranscriptRef.current = cleaned;
          setVoiceTranscript(cleaned);
          setVoiceAudioLevel(0.55);

          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          if (cleaned) {
            silenceTimerRef.current = setTimeout(() => {
              if (voiceStateRef.current === 'listening' && voiceTranscriptRef.current.trim()) {
                stopPulse();
                submitSpokenPrompt(voiceTranscriptRef.current);
              }
            }, 1500);
          }
        };

        recognition.onerror = (event: any) => {
          stopPulse();
          const code = event?.error;
          if (code === 'no-speech') {
            setVoiceState('idle');
            setVoiceStatusLabel('Tap the orb and speak');
            return;
          }
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            void startMediaRecorderFallback(
              'Allow microphone access in your browser, then tap the orb'
            );
            return;
          }
          if (code === 'audio-capture' || code === 'network' || code === 'aborted') {
            void startMediaRecorderFallback();
            return;
          }
          setVoiceState('idle');
          setVoiceStatusLabel('Tap the orb to speak');
        };

        recognition.onend = () => {
          stopPulse();
          if (voiceStateRef.current === 'listening') {
            if (voiceTranscriptRef.current.trim()) {
              submitSpokenPrompt(voiceTranscriptRef.current);
            } else {
              setVoiceState('idle');
              setVoiceStatusLabel('Tap the orb to speak');
            }
          }
        };

        recognition.start();
        return;
      } catch {
        // Fall through to MediaRecorder + Groq Whisper
      }
    }

    void startMediaRecorderFallback();
  }, [startMediaRecorderFallback, stopSpeechOutput, stopVoiceHardware, submitSpokenPrompt]);

  const handleVoicePrimaryAction = useCallback(async () => {
    if (voiceState === 'listening') {
      const current = voiceTranscriptRef.current.trim();
      if (current) {
        submitSpokenPrompt(current);
        return;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        await finalizeAndTranscribeRecording();
        return;
      }
      stopVoiceHardware();
      setVoiceState('idle');
      setVoiceStatusLabel('Tap the orb to speak');
      return;
    }

    if (voiceState === 'thinking' || voiceState === 'connecting') {
      awaitingVoiceReplyRef.current = false;
      stopVoiceHardware();
      setVoiceModeOpen(false);
      setVoiceState('idle');
      return;
    }

    startVoiceListening();
  }, [
    finalizeAndTranscribeRecording,
    startVoiceListening,
    stopVoiceHardware,
    submitSpokenPrompt,
    voiceState,
  ]);

  const handleCloseVoiceMode = useCallback(() => {
    awaitingVoiceReplyRef.current = false;
    stopVoiceHardware();
    stopSpeechOutput();
    setVoiceModeOpen(false);
    setVoiceState('idle');
  }, [stopSpeechOutput, stopVoiceHardware]);

  // Smooth Isoline transition: when voice thinking completes and reply arrives, reveal thread + inline cards & speak reply
  useEffect(() => {
    if (!awaitingVoiceReplyRef.current || isAssistantThinking) return;
    awaitingVoiceReplyRef.current = false;
    setVoiceModeOpen(false);
    setVoiceState('idle');
    const latest = chatMessages[chatMessages.length - 1];
    if (latest?.sender === 'assistant' && latest.text) {
      speakAssistantReply(latest.text);
    }
  }, [isAssistantThinking, chatMessages, speakAssistantReply]);

  useEffect(() => {
    if (rawModeParam === 'live' && isAuthenticated && !isLoading && lastConsumedModeRef.current !== 'live') {
      lastConsumedModeRef.current = 'live';
      void startVoiceListening();
      if (typeof (router as { setParams?: (p: Record<string, unknown>) => void }).setParams === 'function') {
        try {
          (router as { setParams: (p: Record<string, unknown>) => void }).setParams({ mode: undefined });
        } catch {
          // Ignore
        }
      }
    } else if (rawModeParam !== 'live') {
      lastConsumedModeRef.current = null;
    }
  }, [rawModeParam, isAuthenticated, isLoading, startVoiceListening, router]);

  useEffect(() => {
    return () => {
      stopVoiceHardware();
      stopSpeechOutput();
    };
  }, [stopSpeechOutput, stopVoiceHardware]);

  useEffect(() => {
    if (isAuthenticated && typeof refreshConversations === 'function') {
      void refreshConversations();
    }
  }, [isAuthenticated, refreshConversations]);

  useEffect(() => {
    const trimmed = typeof rawPromptParam === 'string' ? rawPromptParam.trim() : '';
    if (!trimmed) {
      lastConsumedPromptRef.current = null;
      return;
    }
    if (!isAuthenticated || isLoading || isAssistantThinking) return;
    if (lastConsumedPromptRef.current === trimmed) return;
    lastConsumedPromptRef.current = trimmed;
    skipStreamNextLoadRef.current = false;
    void sendChatMessage(trimmed);
    if (typeof (router as { setParams?: (p: Record<string, unknown>) => void }).setParams === 'function') {
      try {
        (router as { setParams: (p: Record<string, unknown>) => void }).setParams({
          prompt: undefined,
        });
      } catch {
        // Ignore if router mock cannot mutate search params
      }
    }
  }, [rawPromptParam, isAuthenticated, isLoading, isAssistantThinking, sendChatMessage, router]);

  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const seenMessageIdsRef = useRef<Set<string>>(
    new Set(chatMessages.map((m) => m.id))
  );

  const streamingMessage = useMemo(
    () =>
      streamingMessageId
        ? chatMessages.find((m) => m.id === streamingMessageId) ?? null
        : null,
    [chatMessages, streamingMessageId]
  );

  const relevantPendingAction = useMemo(
    () => selectRelevantPendingAction(chatMessages),
    [chatMessages]
  );

  const activityPresentation = useMemo(
    () =>
      deriveCopilotActivity({
        isThinking: isAssistantThinking,
        streamingMessage,
        latestPendingAction: relevantPendingAction,
      }),
    [isAssistantThinking, streamingMessage, relevantPendingAction]
  );

  const latestUserMessageId = useMemo(() => {
    for (let i = chatMessages.length - 1; i >= 0; i--) {
      if (chatMessages[i]?.sender === 'user') {
        return chatMessages[i].id;
      }
    }
    return null;
  }, [chatMessages]);

  const activityOperationKey = useMemo(() => {
    if (
      relevantPendingAction?.status === 'confirming' ||
      relevantPendingAction?.status === 'cancelling'
    ) {
      return `action:${relevantPendingAction.actionId}:${relevantPendingAction.status}`;
    }
    if (activityPresentation.stage === 'idle') {
      return 'idle';
    }
    return `turn:${latestUserMessageId ?? 'none'}`;
  }, [
    activityPresentation.stage,
    latestUserMessageId,
    relevantPendingAction?.actionId,
    relevantPendingAction?.status,
  ]);

  const {
    traceByMessageId,
    traceByOperationId,
    unattachedTracesByUserMessageId,
    activeOperationTrace,
  } = useMemo(() => {
    const safeTraces = Array.isArray(chatOperationTraces) ? chatOperationTraces : [];
    const byMsg = new Map<string, AIOperationTrace>();
    const byOp = new Map<string, AIOperationTrace>();
    const byAfterUser = new Map<string, AIOperationTrace[]>();
    let latestActive: AIOperationTrace | null = null;

    for (const trace of safeTraces) {
      byOp.set(trace.operationId, trace);
      if (trace.messageId) {
        byMsg.set(trace.messageId, trace);
      } else if (trace.afterUserMessageId) {
        const list = byAfterUser.get(trace.afterUserMessageId) ?? [];
        list.push(trace);
        byAfterUser.set(trace.afterUserMessageId, list);
      }
      if (trace.status === 'active') {
        latestActive = trace;
      }
    }

    return {
      traceByMessageId: byMsg,
      traceByOperationId: byOp,
      unattachedTracesByUserMessageId: byAfterUser,
      activeOperationTrace: latestActive,
    };
  }, [chatOperationTraces]);

  const isNearBottomRef = useRef<boolean>(true);
  const pendingForceScrollRef = useRef<boolean>(false);
  const lastScrollYRef = useRef<number>(0);
  const isUserDraggingRef = useRef<boolean>(false);
  const hasConversationActivityRef = useRef<boolean>(false);
  hasConversationActivityRef.current =
    chatMessages.length > 0 ||
    isAssistantThinking ||
    streamingMessageId !== null ||
    activityPresentation.stage !== 'idle';
  const lastMessageCountRef = useRef<number>(chatMessages.length);
  const lastMessageIdRef = useRef<string | null>(
    chatMessages.length > 0 ? chatMessages[chatMessages.length - 1].id : null
  );
  const lastContentHeightRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelScheduledScroll = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  }, []);

  const scheduleScrollToEnd = useCallback(
    (options?: { animated?: boolean; force?: boolean }) => {
      const force = Boolean(options?.force);
      if (force) {
        isUserDraggingRef.current = false;
        isNearBottomRef.current = true;
        pendingForceScrollRef.current = true;
      }

      if (!isNearBottomRef.current && !pendingForceScrollRef.current) {
        return;
      }

      cancelScheduledScroll();

      const animated = options?.animated ?? true;
      const runScroll = () => {
        rafIdRef.current = null;
        scrollTimerRef.current = null;
        if (!isNearBottomRef.current && !pendingForceScrollRef.current) {
          return;
        }
        pendingForceScrollRef.current = false;
        scrollRef.current?.scrollToEnd({ animated });
      };

      if (typeof requestAnimationFrame === 'function') {
        rafIdRef.current = requestAnimationFrame(runScroll);
      } else {
        scrollTimerRef.current = setTimeout(runScroll, 16);
      }
    },
    [cancelScheduledScroll]
  );

  const handleScrollBeginDrag = useCallback(() => {
    isUserDraggingRef.current = true;
    pendingForceScrollRef.current = false;
    cancelScheduledScroll();
  }, [cancelScheduledScroll]);

  const handleScrollEndDrag = useCallback(() => {
    isUserDraggingRef.current = false;
  }, []);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event?.nativeEvent?.contentOffset?.y ?? 0;
      const layoutHeight = event?.nativeEvent?.layoutMeasurement?.height ?? 0;
      const contentHeight = event?.nativeEvent?.contentSize?.height ?? 0;
      if (layoutHeight <= 0 || contentHeight <= 0) {
        return;
      }
      const scrolledUpward = offsetY < lastScrollYRef.current - 2;
      lastScrollYRef.current = offsetY;

      if (isUserDraggingRef.current && scrolledUpward) {
        isNearBottomRef.current = false;
        pendingForceScrollRef.current = false;
        cancelScheduledScroll();
        return;
      }

      const distanceFromBottom = contentHeight - (offsetY + layoutHeight);
      const nearBottom = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
      isNearBottomRef.current = nearBottom;
      if (!nearBottom) {
        pendingForceScrollRef.current = false;
        cancelScheduledScroll();
      }
    },
    [cancelScheduledScroll]
  );

  const handleContentSizeChange = useCallback(
    (_width: number, height: number) => {
      const prevHeight = lastContentHeightRef.current;
      lastContentHeightRef.current = height;
      const canFollow = isNearBottomRef.current || pendingForceScrollRef.current;
      const hasContentToFollow =
        hasConversationActivityRef.current || pendingForceScrollRef.current;
      if (
        canFollow &&
        hasContentToFollow &&
        (height > prevHeight || pendingForceScrollRef.current)
      ) {
        scheduleScrollToEnd({ animated: true });
      }
    },
    [scheduleScrollToEnd]
  );

  const handleStreamComplete = useCallback((completedId: string) => {
    setStreamingMessageId((current) => (current === completedId ? null : current));
  }, []);

  useEffect(() => {
    if (!isAuthenticated || chatMessages.length === 0) {
      seenMessageIdsRef.current.clear();
      setStreamingMessageId(null);
      setActivePopupMessageId(null);
      return;
    }

    const latest = chatMessages[chatMessages.length - 1];
    for (let i = 0; i < chatMessages.length - 1; i++) {
      seenMessageIdsRef.current.add(chatMessages[i].id);
    }

    if (!seenMessageIdsRef.current.has(latest.id)) {
      seenMessageIdsRef.current.add(latest.id);
      if (
        latest.sender === 'assistant' &&
        latest.isEphemeral === true &&
        latest.text.trim().length > 0 &&
        !latest.highlightedSpan &&
        !latest.trailingText
      ) {
        setStreamingMessageId(latest.id);
      } else {
        setStreamingMessageId(null);
      }
    }
  }, [chatMessages, isAuthenticated]);

  useEffect(() => {
    if (
      isAssistantThinking ||
      relevantPendingAction?.status === 'confirming' ||
      relevantPendingAction?.status === 'cancelling'
    ) {
      setStreamingMessageId(null);
    }
  }, [isAssistantThinking, relevantPendingAction?.status]);

  useEffect(() => {
    const subscription =
      typeof AppState?.addEventListener === 'function'
        ? AppState.addEventListener('change', (nextState) => {
            if (nextState !== 'active') {
              setStreamingMessageId(null);
            }
          })
        : null;
    return () => {
      subscription?.remove?.();
    };
  }, []);

  useEffect(() => {
    const prevCount = lastMessageCountRef.current;
    const prevLastId = lastMessageIdRef.current;
    const latestMessage =
      chatMessages.length > 0 ? chatMessages[chatMessages.length - 1] : null;
    const latestId = latestMessage?.id ?? null;

    lastMessageCountRef.current = chatMessages.length;
    lastMessageIdRef.current = latestId;

    const newMessageArrived =
      chatMessages.length > prevCount ||
      (latestId !== null && latestId !== prevLastId);

    if (!newMessageArrived || !latestMessage) {
      return;
    }

    if (latestMessage.sender === 'user') {
      scheduleScrollToEnd({ animated: true, force: true });
      return;
    }

    if (isNearBottomRef.current || pendingForceScrollRef.current) {
      scheduleScrollToEnd({ animated: true });
    }
  }, [chatMessages, scheduleScrollToEnd]);

  useEffect(() => {
    if (skipStreamNextLoadRef.current && chatMessages.length > 0) {
      seenMessageIdsRef.current = new Set(chatMessages.map((m) => m.id));
      setStreamingMessageId(null);
      skipStreamNextLoadRef.current = false;
    }
  }, [chatMessages]);

  useEffect(() => {
    return () => {
      cancelScheduledScroll();
      setStreamingMessageId(null);
    };
  }, [cancelScheduledScroll]);

  if (isLoading) {
    return null;
  }

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/login" />;
  }

  const rawName =
    currentUser?.full_name?.trim() && user.name === 'Alex Mercer'
      ? currentUser.full_name.trim()
      : user.name.trim();
  const firstName = rawName.split(/\s+/)[0] || 'Alex';
  const unpaidBills = bills.filter((b) => !b.isPaid);
  const primaryUtilityBill =
    unpaidBills.find((b) => b.isDueTomorrow) ||
    unpaidBills[0] ||
    bills[0];

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)' as any);
    }
  };

  const handleSendMessage = (queryText: string) => {
    if (isAssistantThinking || !queryText.trim()) return;
    skipStreamNextLoadRef.current = false;
    scheduleScrollToEnd({ animated: true, force: true });
    void sendChatMessage(queryText);
  };

  const handleNewChat = () => {
    setStreamingMessageId(null);
    if (typeof startNewConversation === 'function') {
      startNewConversation();
    } else {
      clearCompanionHistory();
    }
  };

  const handleSelectConversation = async (conversationId: string) => {
    skipStreamNextLoadRef.current = true;
    setStreamingMessageId(null);
    if (typeof selectConversation === 'function') {
      await selectConversation(conversationId);
    }
  };

  const handleDeleteConversation = (conversationId: string) => {
    if (typeof deleteConversation === 'function') {
      void deleteConversation(conversationId);
    }
  };

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: '#09090E' }]}
      edges={['top', 'bottom']}
    >
      <View style={styles.shellRow}>
        {/* ChatGPT-style Conversation History Sidebar */}
        <CopilotSidebar
          open={sidebarOpen}
          isDesktop={isDesktop}
          conversations={conversations}
          activeConversationId={activeConversationId}
          isLoading={isLoadingConversations}
          onClose={() => setSidebarOpen(false)}
          onNewChat={handleNewChat}
          onSelectConversation={handleSelectConversation}
          onDeleteConversation={handleDeleteConversation}
        />

        <KeyboardAvoidingView
          style={[styles.keyboardContainer, { backgroundColor: '#09090E' }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* 1. Minimal Transparent Top Bar with Isoline "LifeOS LIVE" Pill */}
          <CopilotTopBar
            onBackPress={handleBack}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            isSidebarOpen={sidebarOpen}
            onProfilePress={() => router.push('/(tabs)/profile' as any)}
            onNewChatPress={handleNewChat}
            onHelpPress={() => openHelpCentre({ tab: 'guides' })}
            isVoiceMode={voiceModeOpen}
            onToggleVoiceMode={() => {
              if (voiceModeOpen) {
                handleCloseVoiceMode();
              } else {
                void startVoiceListening();
              }
            }}
          />

        {/* 2. Unified Isoline Voice Stage OR Scrollable Conversation Stream */}
        {voiceModeOpen ? (
          <CopilotVoiceStage
            state={voiceState}
            audioLevel={voiceAudioLevel}
            transcript={voiceTranscript}
            submittedPrompt={voiceSubmittedPrompt}
            statusLabel={voiceStatusLabel}
            voiceMuted={voiceMuted}
            onPrimaryAction={() => void handleVoicePrimaryAction()}
            onSwitchToKeyboard={handleCloseVoiceMode}
            onToggleMute={() => {
              const next = !voiceMuted;
              setVoiceMuted(next);
              if (next) stopSpeechOutput();
            }}
            onCloseVoice={handleCloseVoiceMode}
          />
        ) : (
        <>
        <ScrollView
          ref={scrollRef}
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            chatMessages.length === 0 && !isAssistantThinking && styles.scrollContentEmpty,
          ]}
          showsVerticalScrollIndicator={false}
          onScroll={handleScroll}
          onScrollBeginDrag={handleScrollBeginDrag}
          onScrollEndDrag={handleScrollEndDrag}
          onMomentumScrollEnd={handleScrollEndDrag}
          scrollEventThrottle={16}
          onContentSizeChange={handleContentSizeChange}
        >
          {/* Centered AI Welcome Canvas (visible when conversation is empty) */}
          {chatMessages.length === 0 && !isAssistantThinking ? (
            <View style={styles.emptyCanvasWrap}>
              <CopilotHeroSection
                firstName={firstName}
                timezone={aiPreferences.timezone}
                onSelectPrompt={handleSendMessage}
                onStartVoice={() => void startVoiceListening()}
              />
              <View
                testID="copilot-empty-state"
                accessibilityRole="summary"
                style={styles.emptyWhisperRow}
              >
                <Text
                  style={[
                    styles.emptyWhisperText,
                    { fontFamily: fonts.regular, color: colors.textMuted },
                  ]}
                >
                  Start a new conversation · Tap the orb or mic to talk
                </Text>
              </View>
            </View>
          ) : null}

          {/* Chronological Conversation Stream */}
          <View style={styles.streamContainer}>

            {(() => {
              let latestAssistantId: string | null = null;
              for (let i = chatMessages.length - 1; i >= 0; i -= 1) {
                if (chatMessages[i]?.sender === 'assistant') {
                  latestAssistantId = chatMessages[i].id;
                  break;
                }
              }

              return chatMessages.map((msg, msgIdx) => {
                const attachedTrace =
                  msg.sender === 'assistant'
                    ? traceByMessageId.get(msg.id) ??
                      (msg.operationId ? traceByOperationId.get(msg.operationId) : undefined) ??
                      null
                    : null;
                const unattachedTraces =
                  msg.sender === 'user'
                    ? unattachedTracesByUserMessageId.get(msg.id) ?? []
                    : [];
                let precedingUserText: string | null = null;
                if (msg.sender === 'assistant') {
                  for (let j = msgIdx - 1; j >= 0; j -= 1) {
                    if (chatMessages[j]?.sender === 'user') {
                      precedingUserText = chatMessages[j].text;
                      break;
                    }
                  }
                }
                const extractedSteps =
                  msg.sender === 'assistant' && !hasPopupCard(msg)
                    ? extractPlanSteps(msg.text)
                    : [];

                return (
                  <React.Fragment key={msg.id}>
                    <CopilotMessageItem
                      message={msg}
                      activityTrace={attachedTrace}
                      isStreaming={msg.id === streamingMessageId}
                      isAssistantBusy={isAssistantThinking}
                      isLatestAssistant={msg.id === latestAssistantId}
                      useLiquidGlassPopup={false}
                      hasExtractedPlan={extractedSteps.length >= 3}
                      onOpenCardPopup={(id) => {
                        setEventModeSavedId(null);
                        setActivePopupMessageId(id);
                      }}
                      onRegenerate={
                        precedingUserText
                          ? () => handleSendMessage(precedingUserText!)
                          : undefined
                      }
                      onSelectFollowUp={handleSendMessage}
                      onAskAgainPendingAction={
                        precedingUserText
                          ? () => handleSendMessage(precedingUserText!)
                          : undefined
                      }
                      onStreamComplete={handleStreamComplete}
                      onApplyBentoAction={applyBentoAction}
                      onCancelBentoAction={cancelBentoAction}
                      onConfirmPendingAction={confirmPendingAction}
                      onCancelPendingAction={cancelPendingAction}
                      onAcceptRecommendation={acceptRecommendation}
                      onSelectRecommendationAlternative={selectRecommendationAlternative}
                      onDismissRecommendation={dismissRecommendation}
                      onSubmitApprovalAnswers={submitApprovalAnswers}
                      onDismissApprovalPrompt={dismissApprovalPrompt}
                      onUpdateTaskComposer={updateTaskComposerDraft}
                      onSubmitTaskComposer={submitTaskComposerDraft}
                      onCancelTaskComposer={cancelTaskComposerDraft}
                    />
                  </React.Fragment>
                );
              });
            })()}

            {/* Animated 3x3 pixel-grid activity indicator (only while actively working) */}
            {activityPresentation.stage !== 'idle' &&
              activityPresentation.stage !== 'completed_task' && (
              <CopilotActivityIndicator
                activity={
                  activityPresentation.label
                    ? activityPresentation
                    : { ...activityPresentation, label: 'Thinking...' }
                }
                operationKey={activityOperationKey}
                startedAtMs={
                  activeOperationTrace?.startedAtMs ??
                  (streamingMessage ? traceByMessageId.get(streamingMessage.id)?.startedAtMs : undefined)
                }
              />
            )}
          </View>
        </ScrollView>

        {/* Synchronization Status Banner */}
        {copilotSyncFeedback.shouldShowBanner && (
          <View
            testID="copilot-sync-banner"
            style={[
              styles.syncBanner,
              copilotSyncFeedback.bannerTone === 'error'
                ? styles.syncBannerError
                : styles.syncBannerWarning,
            ]}
          >
            <View style={styles.syncBannerHeaderRow}>
              <View style={styles.syncBannerTitleRow}>
                {copilotSyncFeedback.bannerTone === 'error' ? (
                  <AlertCircle size={15} color={Colors.error} strokeWidth={2.2} />
                ) : (
                  <Clock size={15} color={Colors.warning} strokeWidth={2.2} />
                )}
                <Text
                  testID="copilot-sync-banner-title"
                  style={[
                    styles.syncBannerTitle,
                    copilotSyncFeedback.bannerTone === 'error'
                      ? styles.syncBannerTitleError
                      : styles.syncBannerTitleWarning,
                  ]}
                  numberOfLines={1}
                >
                  {copilotSyncFeedback.bannerTitle}
                </Text>
              </View>
              <View style={styles.syncBannerBadgesRow}>
                {copilotSyncFeedback.tasks.status !== 'synced' && (
                  <View
                    testID="copilot-sync-domain-tasks"
                    style={[
                      styles.syncDomainPill,
                      copilotSyncFeedback.tasks.status === 'failed'
                        ? styles.syncDomainPillError
                        : styles.syncDomainPillWarning,
                    ]}
                  >
                    <Text
                      style={[
                        styles.syncDomainPillText,
                        copilotSyncFeedback.tasks.status === 'failed'
                          ? styles.syncDomainPillTextError
                          : styles.syncDomainPillTextWarning,
                      ]}
                    >
                      {`Tasks · ${
                        copilotSyncFeedback.tasks.status === 'failed'
                          ? 'Failed'
                          : copilotSyncFeedback.tasks.status === 'unknown'
                            ? 'Unverified'
                            : 'Pending'
                      }`}
                    </Text>
                  </View>
                )}
                {copilotSyncFeedback.calendar.status !== 'synced' && (
                  <View
                    testID="copilot-sync-domain-calendar"
                    style={[
                      styles.syncDomainPill,
                      copilotSyncFeedback.calendar.status === 'failed'
                        ? styles.syncDomainPillError
                        : styles.syncDomainPillWarning,
                    ]}
                  >
                    <Text
                      style={[
                        styles.syncDomainPillText,
                        copilotSyncFeedback.calendar.status === 'failed'
                          ? styles.syncDomainPillTextError
                          : styles.syncDomainPillTextWarning,
                      ]}
                    >
                      {`Calendar · ${
                        copilotSyncFeedback.calendar.status === 'failed'
                          ? 'Failed'
                          : copilotSyncFeedback.calendar.status === 'unknown'
                            ? 'Unverified'
                            : 'Pending'
                      }`}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            {copilotSyncFeedback.bannerMessage && (
              <Text
                testID="copilot-sync-banner-message"
                style={[
                  styles.syncBannerMessage,
                  copilotSyncFeedback.bannerTone === 'error'
                    ? styles.syncBannerMessageError
                    : styles.syncBannerMessageWarning,
                ]}
              >
                {copilotSyncFeedback.bannerMessage}
              </Text>
            )}
          </View>
        )}

        {/* Dismissible Error Banner */}
        {assistantError && (
          <View
            style={styles.errorBanner}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            testID="copilot-error-banner"
          >
            <View style={styles.errorBannerRow}>
              <AlertCircle size={17} color={Colors.error} strokeWidth={2.1} />
              <Text style={styles.errorBannerText}>{assistantError}</Text>
              <Pressable
                onPress={clearAssistantError}
                style={styles.errorDismissButton}
                accessibilityRole="button"
                accessibilityLabel="Dismiss AI error message"
                testID="copilot-dismiss-error-button"
                hitSlop={8}
              >
                <X size={16} color={Colors.error} strokeWidth={2.2} />
              </Pressable>
            </View>
            {assistantErrorDetail?.category === 'privacy_blocked' &&
              assistantErrorDetail?.canOpenPrivacySettings === true && (
                <Pressable
                  onPress={() => {
                    requestOpenProfileModal('local_ai_privacy');
                    router.push('/(tabs)/profile?openModal=local_ai_privacy' as any);
                  }}
                  style={styles.privacyActionButton}
                  accessibilityRole="button"
                  accessibilityLabel="Review AI privacy settings"
                  testID="copilot-review-privacy-button"
                >
                  <Shield size={13} color={Colors.error} strokeWidth={2.1} />
                  <Text style={styles.privacyActionButtonText}>
                    Review AI privacy settings
                  </Text>
                </Pressable>
              )}
          </View>
        )}

        {/* Legacy Compact 1-Line Expandable Bill Pill (commented out for clean Isoline canvas; preserved in case needed)
        {chatMessages.length === 0 &&
          user.smartBillWarnings &&
          user.companionInsightFrequency !== 'Paused' && (
            <ProactiveInsightBanner
              primaryBill={primaryUtilityBill}
              onConfirmPreauthorize={payBill}
            />
          )}
        */}

        {/* 3. Fixed Bottom Message Input Dock with Prominent Glowing Isoline Mic */}
        <CopilotInputDock
          onSendMessage={handleSendMessage}
          onQuickPlusPress={() =>
            handleSendMessage('Summarize today’s priorities.')
          }
          onStartVoice={() => void startVoiceListening()}
          isThinking={isAssistantThinking}
        />
        </>
        )}
        </KeyboardAvoidingView>

        {/* 4. Ultra-Transparent Liquid Glass Floating Card Pop-Up */}
        {(() => {
          const popupMessage = activePopupMessageId
            ? chatMessages.find((m) => m.id === activePopupMessageId) ?? null
            : null;
          if (!popupMessage) return null;

          const popupPlanSteps = !hasPopupCard(popupMessage)
            ? extractPlanSteps(popupMessage.text)
            : [];
          if (!hasPopupCard(popupMessage) && popupPlanSteps.length < 3) {
            return null;
          }

          let popupPrevUserText: string | null = null;
          const popupIdx = chatMessages.findIndex((m) => m.id === popupMessage.id);
          for (let j = popupIdx - 1; j >= 0; j -= 1) {
            if (chatMessages[j]?.sender === 'user') {
              popupPrevUserText = chatMessages[j].text;
              break;
            }
          }

          const badgeLabel = popupMessage.taskComposer
            ? 'Smart Creation'
            : popupMessage.pendingAction
              ? 'Action Confirmation'
              : popupMessage.recommendation
                ? 'Recommendation'
                : popupMessage.approvalPrompt
                  ? 'Quick Questions'
                  : 'Task Plan';

          const sheetTitle = popupMessage.taskComposer
            ? popupMessage.taskComposer.title || 'Draft your item'
            : popupMessage.pendingAction
              ? popupMessage.pendingAction.proposedTask?.title ||
                popupMessage.pendingAction.proposedCalendarEvent?.title ||
                popupMessage.pendingAction.proposedCompletion?.title ||
                'Confirm action'
              : popupMessage.recommendation
                ? popupMessage.recommendation.title || 'Suggested plan'
                : popupMessage.approvalPrompt
                  ? popupMessage.approvalPrompt.title || 'A few quick details'
                  : 'Editable step-by-step plan';

          const sheetSubtitle = popupMessage.taskComposer
            ? 'Fill in or adjust details, then submit below.'
            : popupMessage.pendingAction
              ? 'Nothing is saved until you tap Confirm.'
              : undefined;

          return (
            <LiquidGlassCardOverlay
              visible
              badgeLabel={badgeLabel}
              title={sheetTitle}
              subtitle={sheetSubtitle}
              onClose={() => setActivePopupMessageId(null)}
              footer={
                popupMessage.taskComposer &&
                (popupMessage.taskComposer.status === 'editing' ||
                  popupMessage.taskComposer.status === 'submitting' ||
                  popupMessage.taskComposer.status === 'error') ? (
                  <ComposerFooter
                    composer={popupMessage.taskComposer}
                    busy={isAssistantThinking}
                    onSubmit={() =>
                      submitTaskComposerDraft(
                        popupMessage.id,
                        popupMessage.taskComposer!.draftId
                      )
                    }
                    onCancel={() => {
                      cancelTaskComposerDraft(
                        popupMessage.id,
                        popupMessage.taskComposer!.draftId
                      );
                      setActivePopupMessageId(null);
                    }}
                  >
                  {popupMessage.taskComposer.status === 'editing' &&
                  typeof addEvent === 'function' ? (
                    <Pressable
                      testID="copilot-save-draft-as-event-btn"
                      onPress={() => {
                        const draft = popupMessage.taskComposer!;
                        const title = (draft.title || '').trim() || 'Focus session';
                        addEvent({
                          title,
                          date: draft.dueDate || getTodayIsoDate(),
                          startTime: draft.timeSlot || '02:00 PM',
                          endTime: '03:00 PM',
                          category: 'work',
                          focusModeOn: true,
                        });
                        setEventModeSavedId(popupMessage.id);
                      }}
                      style={({ pressed }) => [
                        {
                          alignItems: 'center',
                          justifyContent: 'center',
                          paddingVertical: 10,
                          paddingHorizontal: 14,
                          borderRadius: radii.pill,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle,
                          backgroundColor:
                            eventModeSavedId === popupMessage.id
                              ? colors.successTint
                              : colors.surfaceSecondary,
                          opacity: pressed ? 0.78 : 1,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Save draft as Calendar Event instead"
                    >
                      <Text
                        style={{
                          fontFamily: fonts.semiBold,
                          fontSize: 12.5,
                          color:
                            eventModeSavedId === popupMessage.id
                              ? colors.success
                              : colors.textPrimary,
                        }}
                      >
                        {eventModeSavedId === popupMessage.id
                          ? 'Saved to Calendar'
                          : 'Or save as Calendar Event'}
                      </Text>
                    </Pressable>
                  ) : null}
                  </ComposerFooter>
                ) : undefined
              }
            >
              {popupMessage.pendingAction ? (
                <PendingTaskActionCard
                  messageId={popupMessage.id}
                  action={popupMessage.pendingAction}
                  onConfirm={confirmPendingAction}
                  onCancel={cancelPendingAction}
                  onAskAgain={
                    popupPrevUserText
                      ? () => {
                          setActivePopupMessageId(null);
                          handleSendMessage(popupPrevUserText!);
                        }
                      : undefined
                  }
                />
              ) : null}

              {popupMessage.recommendation ? (
                <AIRecommendationCard
                  messageId={popupMessage.id}
                  recommendation={popupMessage.recommendation}
                  isBusy={isAssistantThinking}
                  onAccept={acceptRecommendation}
                  onSelectAlternative={selectRecommendationAlternative}
                  onDismiss={(mId, rId) => {
                    dismissRecommendation(mId, rId);
                    setActivePopupMessageId(null);
                  }}
                />
              ) : null}

              {popupMessage.approvalPrompt ? (
                <AIApprovalCard
                  messageId={popupMessage.id}
                  approvalPrompt={popupMessage.approvalPrompt}
                  isBusy={isAssistantThinking}
                  onSubmit={submitApprovalAnswers}
                  onDismiss={(mId, aId) => {
                    dismissApprovalPrompt(mId, aId);
                    setActivePopupMessageId(null);
                  }}
                />
              ) : null}

              {popupMessage.taskComposer ? (
                <View style={{ gap: 10 }}>
                  <AITaskComposerCard
                    messageId={popupMessage.id}
                    composer={popupMessage.taskComposer}
                    glass
                    hideActions
                    isBusy={isAssistantThinking}
                    onUpdateDraft={updateTaskComposerDraft}
                    onSubmitDraft={submitTaskComposerDraft}
                    onCancelDraft={(mId, dId) => {
                      cancelTaskComposerDraft(mId, dId);
                      setActivePopupMessageId(null);
                    }}
                  />
                </View>
              ) : null}

              {!hasPopupCard(popupMessage) && popupPlanSteps.length >= 3 ? (
                <AITaskPlanCard
                  title="Step-by-Step Plan"
                  initialSteps={popupPlanSteps}
                  onExecuteStep={(stepTitle) => {
                    if (typeof addTask === 'function') {
                      addTask({
                        title: stepTitle,
                        domain: 'work',
                        priority: 'medium',
                        ritualTime: 'anytime',
                      });
                    }
                  }}
                />
              ) : null}
            </LiquidGlassCardOverlay>
          );
        })()}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  shellRow: {
    flex: 1,
    flexDirection: 'row',
    position: 'relative',
  },
  keyboardContainer: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  scrollContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyCanvasWrap: {
    width: '100%',
    alignItems: 'center',
  },
  emptyWhisperRow: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 6,
  },
  emptyWhisperText: {
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'center',
  },
  streamContainer: {
    paddingHorizontal: 14,
    gap: 20,
  },
  emptyStateCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: Colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.25)',
  },
  emptyStateIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyStateContent: {
    flex: 1,
    gap: 4,
  },
  emptyStateTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  emptyStateDescription: {
    fontFamily: FontFamily.regular,
    fontSize: 13,
    lineHeight: 19,
    color: Colors.secondary,
  },
  syncBanner: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 5,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  syncBannerWarning: {
    backgroundColor: Colors.warningContainer,
    borderColor: 'rgba(196, 138, 24, 0.28)',
  },
  syncBannerError: {
    backgroundColor: Colors.errorContainer,
    borderColor: 'rgba(186, 26, 26, 0.2)',
  },
  syncBannerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  syncBannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  syncBannerTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
  },
  syncBannerTitleWarning: {
    color: Colors.warning,
  },
  syncBannerTitleError: {
    color: Colors.error,
  },
  syncBannerBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  syncDomainPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  syncDomainPillWarning: {
    backgroundColor: 'rgba(196, 138, 24, 0.12)',
    borderColor: 'rgba(196, 138, 24, 0.28)',
  },
  syncDomainPillError: {
    backgroundColor: 'rgba(186, 26, 26, 0.1)',
    borderColor: 'rgba(186, 26, 26, 0.25)',
  },
  syncDomainPillText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 14,
  },
  syncDomainPillTextWarning: {
    color: Colors.warning,
  },
  syncDomainPillTextError: {
    color: Colors.error,
  },
  syncBannerMessage: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  syncBannerMessageWarning: {
    color: Colors.onSurface,
  },
  syncBannerMessageError: {
    color: Colors.error,
  },
  errorBanner: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: Colors.errorContainer,
    borderWidth: 1,
    borderColor: 'rgba(186, 26, 26, 0.2)',
  },
  errorBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.error,
  },
  errorDismissButton: {
    padding: 4,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyActionButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 27,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(186, 26, 26, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(186, 26, 26, 0.25)',
  },
  privacyActionButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.error,
  },
});
