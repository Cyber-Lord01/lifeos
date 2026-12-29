import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import * as ExpoRouter from 'expo-router';
import * as SafeAreaContext from 'react-native-safe-area-context';
import {
  AudioLines,
  ChevronLeft,
  Keyboard,
  MessageSquare,
  Mic,
  MoreVertical,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useLifeOS } from '../context/LifeOSContext';
import { LiveVoiceOrb } from '../components/live/LiveVoiceOrb';
import { LiveAudioWaveform } from '../components/live/LiveAudioWaveform';
import {
  executeLiveVoiceTurn,
  LiveVoiceSessionContext,
  LiveVoiceState,
  splitProgressiveCaption,
  transcribeVoiceAudio,
} from '../services/liveVoiceService';

const WAVEFORM_BAR_COUNT = 25;
const SILENCE_AUTO_SEND_MS = 1650;

function buildSyntheticBars(phase: number, amplitude: number): number[] {
  const bars: number[] = [];
  const center = (WAVEFORM_BAR_COUNT - 1) / 2;
  for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
    const dist = Math.abs(i - center) / center;
    const envelope = Math.max(0.18, 1 - dist * 0.72);
    const wave =
      0.5 +
      0.5 * Math.sin(phase * 1.4 + i * 0.62) * Math.cos(phase * 0.7 - i * 0.25);
    bars.push(Math.max(0.1, Math.min(1, envelope * (0.22 + wave * amplitude))));
  }
  return bars;
}

function getSpeechRecognitionCtor(): any {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export default function LiveVoiceScreen() {
  const router = typeof ExpoRouter.useRouter === 'function' ? ExpoRouter.useRouter() : null;
  const insets =
    typeof SafeAreaContext.useSafeAreaInsets === 'function'
      ? SafeAreaContext.useSafeAreaInsets()
      : { top: 0, bottom: 0, left: 0, right: 0 };
  const { fonts, prefersReducedMotion } = useTheme();
  const { syncTasksNow, syncEventsNow } = useLifeOS();

  const [sessionState, setSessionState] = useState<LiveVoiceState>('idle');
  const [captionText, setCaptionText] = useState<string>('');
  const [subtitleText, setSubtitleText] = useState<string>(
    "I'm here to help, just say it"
  );
  const [statusPillNote, setStatusPillNote] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [waveformLevels, setWaveformLevels] = useState<number[]>(() =>
    buildSyntheticBars(0, 0.25)
  );
  const [voiceMuted, setVoiceMuted] = useState<boolean>(false);
  const [handsFree, setHandsFree] = useState<boolean>(true);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [keyboardFallbackOpen, setKeyboardFallbackOpen] = useState<boolean>(false);
  const [typedInput, setTypedInput] = useState<string>('');

  const sessionCtxRef = useRef<LiveVoiceSessionContext>({});
  const stateRef = useRef<LiveVoiceState>('idle');
  const handsFreeRef = useRef<boolean>(true);
  const voiceMutedRef = useRef<boolean>(false);
  const liveTranscriptRef = useRef<string>('');
  const mountedRef = useRef<boolean>(true);

  const recognitionRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<any>(null);
  const analyserRef = useRef<any>(null);
  const rafRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    stateRef.current = sessionState;
  }, [sessionState]);

  useEffect(() => {
    handsFreeRef.current = handsFree;
  }, [handsFree]);

  useEffect(() => {
    voiceMutedRef.current = voiceMuted;
  }, [voiceMuted]);

  const showTransientStatusNote = useCallback((note: string) => {
    setStatusPillNote(note);
    if (statusNoteTimerRef.current) clearTimeout(statusNoteTimerRef.current);
    statusNoteTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setStatusPillNote(null);
    }, 2800);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopSpeechOutput = useCallback(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors
      }
    }
  }, []);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {
        // Ignore close errors
      }
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      mediaStreamRef.current = null;
    }
  }, []);

  const stopListeningHardware = useCallback(() => {
    clearSilenceTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore recognition stop errors
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore recorder stop errors
      }
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    stopAudioMeter();
  }, [clearSilenceTimer, stopAudioMeter]);

  // Animate synthetic waveform smoothly when thinking or speaking (or when no mic analyser)
  useEffect(() => {
    if (sessionState !== 'thinking' && sessionState !== 'speaking') {
      if (sessionState === 'idle') {
        setAudioLevel(0);
        setWaveformLevels(buildSyntheticBars(0, 0.22));
      }
      return;
    }
    let phase = 0;
    const interval = setInterval(() => {
      phase += sessionState === 'speaking' ? 0.34 : 0.22;
      const amp = sessionState === 'speaking' ? 0.85 : 0.55;
      setWaveformLevels(buildSyntheticBars(phase, amp));
      setAudioLevel(
        sessionState === 'speaking'
          ? 0.35 + Math.abs(Math.sin(phase)) * 0.45
          : 0.25 + Math.abs(Math.sin(phase * 0.8)) * 0.2
      );
    }, 85);
    return () => clearInterval(interval);
  }, [sessionState]);

  const startListeningRef = useRef<() => Promise<void>>(async () => {});

  const speakReply = useCallback(
    (text: string) => {
      if (!mountedRef.current) return;
      if (
        voiceMutedRef.current ||
        Platform.OS !== 'web' ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        setSessionState('idle');
        setSubtitleText("I'm here to help, just say it");
        return;
      }

      stopSpeechOutput();
      setSessionState('speaking');
      setSubtitleText('Speaking...');

      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.03;
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices?.() || [];
        const preferred =
          voices.find(
            (v) =>
              /en[-_]/i.test(v.lang) &&
              /(Natural|Google|Samantha|Aria|Jenny|Neural|Enhanced)/i.test(v.name)
          ) || voices.find((v) => /en[-_]/i.test(v.lang));
        if (preferred) {
          utterance.voice = preferred;
        }

        utterance.onend = () => {
          if (!mountedRef.current) return;
          if (handsFreeRef.current && stateRef.current === 'speaking') {
            setSubtitleText("I'm listening...");
            void startListeningRef.current();
          } else {
            setSessionState('idle');
            setSubtitleText("I'm here to help, just say it");
          }
        };

        utterance.onerror = () => {
          if (!mountedRef.current) return;
          setSessionState('idle');
          setSubtitleText("I'm here to help, just say it");
        };

        window.speechSynthesis.speak(utterance);
      } catch {
        setSessionState('idle');
        setSubtitleText("I'm here to help, just say it");
      }
    },
    [stopSpeechOutput]
  );

  const submitVoiceTranscript = useCallback(
    async (rawText: string) => {
      const cleaned = rawText.trim();
      if (!cleaned) {
        setSessionState('idle');
        setSubtitleText("I'm here to help, just say it");
        return;
      }

      stopListeningHardware();
      stopSpeechOutput();
      liveTranscriptRef.current = '';
      setCaptionText(cleaned);
      setSessionState('thinking');
      setSubtitleText('Thinking...');

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await executeLiveVoiceTurn(cleaned, sessionCtxRef.current, {
          signal: controller.signal,
        });
        if (!mountedRef.current) return;

        sessionCtxRef.current = result.nextSession;
        setCaptionText(result.replyText);

        if (result.statusNote) {
          showTransientStatusNote(result.statusNote);
        }
        if (result.didMutateTasks) {
          void syncTasksNow?.();
        }
        if (result.didMutateCalendar) {
          void syncEventsNow?.();
        }

        speakReply(result.spokenText);
      } catch (err: any) {
        if (!mountedRef.current || err?.name === 'AbortError') return;
        const msg =
          typeof err?.message === 'string' && err.message.trim()
            ? err.message.trim()
            : 'I could not reach LifeOS right now. Tap the orb to try again.';
        setSessionState('error');
        setSubtitleText('Connection paused');
        setCaptionText(msg);
      }
    },
    [
      showTransientStatusNote,
      speakReply,
      stopListeningHardware,
      stopSpeechOutput,
      syncEventsNow,
      syncTasksNow,
    ]
  );

  const startWebAudioMeter = useCallback(async () => {
    if (
      Platform.OS !== 'web' ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return null;
      }
      mediaStreamRef.current = stream;

      const AudioContextCtor =
        (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AudioContextCtor) {
        const ctx = new AudioContextCtor();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!mountedRef.current || !analyserRef.current || stateRef.current !== 'listening') {
            return;
          }
          analyserRef.current.getByteFrequencyData(dataArray);
          let sum = 0;
          const nextBars: number[] = [];
          for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
            const idx = Math.floor((i / WAVEFORM_BAR_COUNT) * Math.min(dataArray.length, 28));
            const val = (dataArray[idx] || 0) / 255;
            sum += val;
            nextBars.push(Math.max(0.1, Math.min(1, val * 1.35)));
          }
          setAudioLevel(Math.min(1, (sum / WAVEFORM_BAR_COUNT) * 2.1));
          setWaveformLevels(nextBars);
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
      return stream;
    } catch {
      return null;
    }
  }, []);

  const startListening = useCallback(async () => {
    stopSpeechOutput();
    stopListeningHardware();
    liveTranscriptRef.current = '';

    if (Platform.OS !== 'web') {
      setSessionState('idle');
      setSubtitleText('Tap the keyboard button below or open in browser for live mic');
      setKeyboardFallbackOpen(true);
      return;
    }

    const SpeechRecCtor = getSpeechRecognitionCtor();
    setSessionState('listening');
    setSubtitleText("I'm here to help, just say it");

    const stream = await startWebAudioMeter();

    if (SpeechRecCtor) {
      try {
        const recognition = new SpeechRecCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        recognitionRef.current = recognition;

        recognition.onresult = (event: any) => {
          if (!mountedRef.current) return;
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0]?.transcript || '';
          }
          const cleaned = combined.trim();
          liveTranscriptRef.current = cleaned;
          if (cleaned) {
            setCaptionText(cleaned);
            setSubtitleText('Listening...');
          }

          clearSilenceTimer();
          if (handsFreeRef.current && cleaned) {
            silenceTimerRef.current = setTimeout(() => {
              if (
                mountedRef.current &&
                stateRef.current === 'listening' &&
                liveTranscriptRef.current.trim()
              ) {
                void submitVoiceTranscript(liveTranscriptRef.current);
              }
            }, SILENCE_AUTO_SEND_MS);
          }
        };

        recognition.onerror = (event: any) => {
          if (!mountedRef.current) return;
          const code = event?.error;
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            stopListeningHardware();
            setSessionState('idle');
            setSubtitleText('Microphone access blocked — tap keyboard to type');
            setKeyboardFallbackOpen(true);
          }
        };

        recognition.onend = () => {
          if (!mountedRef.current) return;
          if (stateRef.current === 'listening') {
            const pendingText = liveTranscriptRef.current.trim();
            if (pendingText) {
              void submitVoiceTranscript(pendingText);
            } else {
              setSessionState('idle');
            }
          }
        };

        recognition.start();
        return;
      } catch {
        // Fall through to MediaRecorder + Groq Whisper fallback
      }
    }

    // Universal fallback: MediaRecorder -> Groq Whisper (/api/v1/ai/transcribe)
    if (stream && typeof MediaRecorder !== 'undefined') {
      try {
        audioChunksRef.current = [];
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        recorder.ondataavailable = (e: any) => {
          if (e?.data && e.data.size > 0) {
            audioChunksRef.current.push(e.data);
          }
        };
        recorder.start();
        setSubtitleText('Listening... tap Send when done');
        return;
      } catch {
        // Fall through to keyboard fallback
      }
    }

    stopListeningHardware();
    setSessionState('idle');
    setSubtitleText('Microphone unavailable — you can type below');
    setKeyboardFallbackOpen(true);
  }, [
    clearSilenceTimer,
    startWebAudioMeter,
    stopListeningHardware,
    stopSpeechOutput,
    submitVoiceTranscript,
  ]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Auto-start listening on open (web), clean up everything on unmount
  useEffect(() => {
    mountedRef.current = true;
    if (Platform.OS === 'web') {
      const timer = setTimeout(() => {
        if (mountedRef.current) {
          void startListeningRef.current();
        }
      }, 260);
      return () => {
        clearTimeout(timer);
        mountedRef.current = false;
        abortControllerRef.current?.abort();
        stopListeningHardware();
        stopSpeechOutput();
        if (statusNoteTimerRef.current) clearTimeout(statusNoteTimerRef.current);
      };
    }
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      stopListeningHardware();
      stopSpeechOutput();
      if (statusNoteTimerRef.current) clearTimeout(statusNoteTimerRef.current);
    };
  }, [stopListeningHardware, stopSpeechOutput]);

  const handlePrimaryAction = useCallback(async () => {
    if (sessionState === 'speaking') {
      stopSpeechOutput();
      void startListening();
      return;
    }

    if (sessionState === 'thinking') {
      abortControllerRef.current?.abort();
      setSessionState('idle');
      setSubtitleText("I'm here to help, just say it");
      return;
    }

    if (sessionState === 'listening') {
      const text = liveTranscriptRef.current.trim();
      if (text) {
        void submitVoiceTranscript(text);
        return;
      }

      // If using MediaRecorder fallback, finalize clip and transcribe via Groq Whisper
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        setSessionState('thinking');
        setSubtitleText('Transcribing...');
        await new Promise<void>((resolve) => {
          recorder.onstop = () => resolve();
          recorder.stop();
        });
        const chunks = [...audioChunksRef.current];
        const mimeType = recorder.mimeType || 'audio/webm';
        stopListeningHardware();

        if (chunks.length > 0) {
          try {
            const blob = new Blob(chunks, { type: mimeType });
            const base64 = await blobToBase64(blob);
            const transcript = await transcribeVoiceAudio(base64, mimeType);
            if (transcript) {
              void submitVoiceTranscript(transcript);
              return;
            }
          } catch {
            // Fall through to idle message
          }
        }
        setSessionState('idle');
        setSubtitleText("Didn't catch that — tap to speak again");
        return;
      }

      stopListeningHardware();
      setSessionState('idle');
      setSubtitleText("I'm here to help, just say it");
      return;
    }

    // Idle or error -> start listening
    void startListening();
  }, [
    sessionState,
    startListening,
    stopListeningHardware,
    stopSpeechOutput,
    submitVoiceTranscript,
  ]);

  const handleClose = useCallback(() => {
    abortControllerRef.current?.abort();
    stopListeningHardware();
    stopSpeechOutput();
    if (router?.canGoBack?.()) {
      router.back();
    } else if (router) {
      router.replace('/(tabs)' as never);
    }
  }, [router, stopListeningHardware, stopSpeechOutput]);

  const handleTypedSubmit = useCallback(() => {
    const val = typedInput.trim();
    if (!val) return;
    setTypedInput('');
    void submitVoiceTranscript(val);
  }, [typedInput, submitVoiceTranscript]);

  const progressive = useMemo(
    () =>
      splitProgressiveCaption(
        captionText || 'Ask me to create a task, plan your day, or check your schedule.'
      ),
    [captionText]
  );

  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(22px) saturate(180%)',
          WebkitBackdropFilter: 'blur(22px) saturate(180%)',
        } as unknown as ViewStyle)
      : undefined;

  const primaryLabel =
    sessionState === 'listening'
      ? 'Send'
      : sessionState === 'speaking'
      ? 'Interrupt'
      : sessionState === 'thinking'
      ? 'Cancel'
      : 'Speak';

  return (
    <View testID="lifeos-live-screen" style={styles.root}>
      <StatusBar style="light" />
      <LinearGradient
        colors={['#0F4A73', '#0A2542', '#091224', '#060A14']}
        locations={[0, 0.28, 0.66, 1]}
        style={StyleSheet.absoluteFill}
      />

      <KeyboardAvoidingView
        style={[
          styles.safeFrame,
          {
            paddingTop: Math.max(insets.top, 16) + 8,
            paddingBottom: Math.max(insets.bottom, 20) + 12,
          },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Bar */}
        <View style={styles.topBar}>
          <Pressable
            testID="live-back-btn"
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="Back to Home"
            style={({ pressed }) => [
              styles.topCircleBtn,
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            <ChevronLeft size={20} color="#E2E8F0" strokeWidth={2.2} />
          </Pressable>

          <View testID="live-status-pill" style={[styles.centerPill, webGlass]}>
            <LiveVoiceOrb
              size={22}
              state={sessionState}
              audioLevel={audioLevel}
              reducedMotion={prefersReducedMotion}
              testID="live-status-mini-orb"
            />
            <Text style={[styles.centerPillLabel, { fontFamily: fonts.semiBold }]}>
              LifeOS Live
            </Text>
          </View>

          <Pressable
            testID="live-menu-btn"
            onPress={() => setMenuOpen((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel="Live voice options"
            style={({ pressed }) => [
              styles.topCircleBtn,
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            <MoreVertical size={19} color="#E2E8F0" strokeWidth={2.2} />
          </Pressable>
        </View>

        {/* Compact Options Popover (non-blocking, only when tapped) */}
        {menuOpen ? (
          <View testID="live-options-menu" style={[styles.menuPopover, webGlass]}>
            <Pressable
              testID="live-toggle-handsfree"
              onPress={() => {
                setHandsFree((prev) => !prev);
                setMenuOpen(false);
              }}
              style={styles.menuItem}
            >
              <Text style={[styles.menuItemText, { fontFamily: fonts.medium }]}>
                Hands-free auto-send: {handsFree ? 'On' : 'Off'}
              </Text>
            </Pressable>
            <Pressable
              testID="live-toggle-keyboard"
              onPress={() => {
                setKeyboardFallbackOpen((prev) => !prev);
                setMenuOpen(false);
              }}
              style={styles.menuItem}
            >
              <Keyboard size={15} color="#BAE6FD" />
              <Text style={[styles.menuItemText, { fontFamily: fonts.medium }]}>
                {keyboardFallbackOpen ? 'Hide keyboard input' : 'Type a turn instead'}
              </Text>
            </Pressable>
            <Pressable
              testID="live-open-text-copilot"
              onPress={() => {
                setMenuOpen(false);
                stopListeningHardware();
                stopSpeechOutput();
                router?.replace('/copilot' as never);
              }}
              style={styles.menuItem}
            >
              <MessageSquare size={15} color="#BAE6FD" />
              <Text style={[styles.menuItemText, { fontFamily: fonts.medium }]}>
                Switch to text Copilot
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Subtitle & subtle transient saved pill */}
        <View style={styles.subtitleWrap}>
          <Text
            testID="live-subtitle-text"
            style={[styles.subtitle, { fontFamily: fonts.medium }]}
          >
            {subtitleText}
          </Text>
          {statusPillNote ? (
            <View testID="live-transient-status-note" style={styles.transientPill}>
              <Text style={[styles.transientPillText, { fontFamily: fonts.semiBold }]}>
                {statusPillNote}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Centerpiece Liquid Glass Orb */}
        <View style={styles.orbSection}>
          <Pressable
            testID="live-orb-pressable"
            onPress={handlePrimaryAction}
            accessibilityRole="button"
            accessibilityLabel={`LifeOS Live orb, currently ${sessionState}`}
          >
            <LiveVoiceOrb
              size={210}
              state={sessionState}
              audioLevel={audioLevel}
              reducedMotion={prefersReducedMotion}
              testID="live-main-orb"
            />
          </Pressable>
        </View>

        {/* Progressive Spoken Caption */}
        <View style={styles.captionSection}>
          <Text
            testID="live-caption-text"
            numberOfLines={4}
            style={[styles.captionBase, { fontFamily: fonts.medium }]}
          >
            {progressive.dimmedPrefix ? (
              <Text style={styles.captionDimmed}>{progressive.dimmedPrefix}</Text>
            ) : null}
            <Text style={styles.captionBright}>{progressive.highlightedSuffix}</Text>
          </Text>
        </View>

        {/* Live Waveform */}
        <View style={styles.waveformSection}>
          <LiveAudioWaveform levels={waveformLevels} state={sessionState} />
        </View>

        {/* Optional Keyboard Fallback Bar (only shown when requested or mic unavailable) */}
        {keyboardFallbackOpen ? (
          <View style={[styles.keyboardBar, webGlass]}>
            <TextInput
              testID="live-keyboard-input"
              value={typedInput}
              onChangeText={setTypedInput}
              placeholder="Say or type anything..."
              placeholderTextColor="rgba(226, 232, 240, 0.52)"
              onSubmitEditing={handleTypedSubmit}
              returnKeyType="send"
              style={[styles.keyboardInput, { fontFamily: fonts.regular }]}
            />
            <Pressable
              testID="live-keyboard-send-btn"
              onPress={handleTypedSubmit}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={styles.keyboardSendBtn}
            >
              <Send size={16} color="#061224" strokeWidth={2.3} />
            </Pressable>
          </View>
        ) : null}

        {/* Bottom Voice Controls */}
        <View style={styles.controlsRow}>
          <Pressable
            testID="live-mute-btn"
            onPress={() => {
              const next = !voiceMuted;
              setVoiceMuted(next);
              if (next) stopSpeechOutput();
            }}
            accessibilityRole="button"
            accessibilityLabel={voiceMuted ? 'Unmute AI voice' : 'Mute AI voice'}
            style={({ pressed }) => [
              styles.sideCircleBtn,
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            {voiceMuted ? (
              <VolumeX size={20} color="#F87171" strokeWidth={2.1} />
            ) : (
              <Volume2 size={20} color="#E2E8F0" strokeWidth={2.1} />
            )}
          </Pressable>

          <Pressable
            testID="live-primary-action-btn"
            onPress={handlePrimaryAction}
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            style={({ pressed }) => [
              styles.primaryPillWrap,
              pressed && styles.pressed,
            ]}
          >
            <LinearGradient
              colors={
                sessionState === 'listening'
                  ? ['#60A5FA', '#38BDF8', '#2563EB']
                  : ['#38BDF8', '#3B82F6', '#4F46E5']
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.primaryPill}
            >
              {sessionState === 'listening' ? (
                <AudioLines size={18} color="#FFFFFF" strokeWidth={2.2} />
              ) : (
                <Mic size={18} color="#FFFFFF" strokeWidth={2.2} />
              )}
              <Text style={[styles.primaryPillLabel, { fontFamily: fonts.semiBold }]}>
                {primaryLabel}
              </Text>
            </LinearGradient>
          </Pressable>

          <Pressable
            testID="live-close-btn"
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="End LifeOS Live session"
            style={({ pressed }) => [
              styles.sideCircleBtn,
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            <X size={20} color="#E2E8F0" strokeWidth={2.2} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#060A14',
  },
  safeFrame: {
    flex: 1,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  topCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  centerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 10,
    paddingRight: 16,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  centerPillLabel: {
    fontSize: 14,
    color: '#F8FAFC',
    letterSpacing: 0.2,
  },
  menuPopover: {
    position: 'absolute',
    top: 72,
    right: 22,
    zIndex: 40,
    minWidth: 216,
    borderRadius: 18,
    paddingVertical: 6,
    paddingHorizontal: 6,
    backgroundColor: 'rgba(12, 22, 39, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  menuItemText: {
    fontSize: 13.5,
    color: '#F1F5F9',
  },
  subtitleWrap: {
    alignItems: 'center',
    marginTop: 14,
    minHeight: 42,
    gap: 8,
  },
  subtitle: {
    fontSize: 15,
    color: 'rgba(226, 232, 240, 0.84)',
    textAlign: 'center',
    letterSpacing: 0.15,
  },
  transientPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(125, 211, 252, 0.45)',
  },
  transientPillText: {
    fontSize: 12,
    color: '#E0F2FE',
  },
  orbSection: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  captionSection: {
    paddingHorizontal: 12,
    minHeight: 84,
    justifyContent: 'center',
  },
  captionBase: {
    fontSize: 23,
    lineHeight: 33,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  captionDimmed: {
    color: 'rgba(203, 213, 225, 0.56)',
  },
  captionBright: {
    color: '#FFFFFF',
  },
  waveformSection: {
    marginVertical: 6,
    alignItems: 'center',
  },
  keyboardBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    marginBottom: 10,
  },
  keyboardInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14.5,
    paddingVertical: 6,
  },
  keyboardSendBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#7DD3FC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    paddingTop: 8,
  },
  sideCircleBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  primaryPillWrap: {
    borderRadius: 999,
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 12,
  },
  primaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minWidth: 138,
    height: 52,
    paddingHorizontal: 26,
    borderRadius: 999,
  },
  primaryPillLabel: {
    fontSize: 15.5,
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.94 }],
  },
});
