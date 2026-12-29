import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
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
const HAS_ANIMATED = Boolean(
  Animated && typeof Animated.Value === 'function' && Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

// Subtle procedural SVG noise grain to give frosted Liquid Glass tactile depth & reduce gradient banding
const GLASS_GRAIN_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E\")";

function triggerLightHaptic() {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(10);
    } catch {
      // Ignore vibration permission blocks
    }
  }
}

function buildSyntheticBars(phase: number, amplitude: number): number[] {
  const bars: number[] = [];
  const center = (WAVEFORM_BAR_COUNT - 1) / 2;
  for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
    const dist = Math.abs(i - center) / center;
    const envelope = Math.max(0.18, 1 - dist * 0.72);
    const wave =
      0.5 +
      0.5 * Math.sin(phase * 1.4 + i * 0.62) * Math.cos(phase * 0.7 - i * 0.25);
    bars.push(Math.max(0.1, Math.min(1, envelope * (0.2 + wave * amplitude))));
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
  const { isDark, fonts, prefersReducedMotion } = useTheme();
  const { syncTasksNow, syncEventsNow } = useLifeOS();

  const [sessionState, setSessionState] = useState<LiveVoiceState>('connecting');
  const [captionText, setCaptionText] = useState<string>('');
  const [subtitleText, setSubtitleText] = useState<string>('Connecting live voice...');
  const [statusPillNote, setStatusPillNote] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [waveformLevels, setWaveformLevels] = useState<number[]>(() =>
    buildSyntheticBars(0, 0.2)
  );
  const [voiceMuted, setVoiceMuted] = useState<boolean>(false);
  const [handsFree, setHandsFree] = useState<boolean>(true);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [keyboardFallbackOpen, setKeyboardFallbackOpen] = useState<boolean>(false);
  const [typedInput, setTypedInput] = useState<string>('');

  // Shared-feel expand/collapse entrance & caption fade animations
  const screenOpacity = useRef(HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0) : null).current;
  const orbEntranceScale = useRef(HAS_ANIMATED ? new Animated.Value(prefersReducedMotion ? 1 : 0.34) : null).current;
  const captionFade = useRef(HAS_ANIMATED ? new Animated.Value(1) : null).current;

  const sessionCtxRef = useRef<LiveVoiceSessionContext>({});
  const stateRef = useRef<LiveVoiceState>('connecting');
  const handsFreeRef = useRef<boolean>(true);
  const voiceMutedRef = useRef<boolean>(false);
  const liveTranscriptRef = useRef<string>('');
  const mountedRef = useRef<boolean>(true);
  const smoothedAudioRef = useRef<number>(0);
  const smoothedBarsRef = useRef<number[]>(buildSyntheticBars(0, 0.2));
  const closingRef = useRef<boolean>(false);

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

  // Smooth expand-in entrance matching the Home floating orb tap
  useEffect(() => {
    if (!HAS_ANIMATED || !screenOpacity || !orbEntranceScale || prefersReducedMotion) return;
    Animated.parallel([
      Animated.timing(screenOpacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(orbEntranceScale, {
        toValue: 1,
        stiffness: 210,
        damping: 20,
        mass: 0.85,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  }, [screenOpacity, orbEntranceScale, prefersReducedMotion]);

  // Gentle fade-in whenever caption text updates
  useEffect(() => {
    if (!HAS_ANIMATED || !captionFade || prefersReducedMotion || !captionText) return;
    captionFade.setValue(0.68);
    Animated.timing(captionFade, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [captionText, captionFade, prefersReducedMotion]);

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

  // Smooth synthetic speech/thinking cadence when no live mic analyser is driving bars
  useEffect(() => {
    if (sessionState !== 'thinking' && sessionState !== 'speaking' && sessionState !== 'connecting') {
      if (sessionState === 'idle' || sessionState === 'muted') {
        smoothedAudioRef.current = 0;
        setAudioLevel(0);
        setWaveformLevels(buildSyntheticBars(0, 0.16));
      }
      return;
    }
    let phase = 0;
    const interval = setInterval(() => {
      phase += sessionState === 'speaking' ? 0.36 : sessionState === 'thinking' ? 0.24 : 0.18;
      const amp =
        sessionState === 'speaking' ? 0.88 : sessionState === 'thinking' ? 0.56 : 0.34;
      setWaveformLevels(buildSyntheticBars(phase, amp));
      const targetLvl =
        sessionState === 'speaking'
          ? 0.34 + Math.abs(Math.sin(phase)) * 0.5
          : sessionState === 'thinking'
          ? 0.22 + Math.abs(Math.sin(phase * 0.8)) * 0.22
          : 0.14;
      smoothedAudioRef.current = smoothedAudioRef.current * 0.65 + targetLvl * 0.35;
      setAudioLevel(smoothedAudioRef.current);
    }, 75);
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
        setSessionState(voiceMutedRef.current ? 'muted' : 'idle');
        setSubtitleText(
          voiceMutedRef.current
            ? 'Voice output muted — tap orb to speak'
            : "I'm here to help, just say it"
        );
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
        analyser.smoothingTimeConstant = 0.78;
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
          const prevBars = smoothedBarsRef.current;
          const nextBars: number[] = [];
          for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
            const idx = Math.floor((i / WAVEFORM_BAR_COUNT) * Math.min(dataArray.length, 28));
            const rawVal = Math.max(0.08, Math.min(1, ((dataArray[idx] || 0) / 255) * 1.45));
            sum += rawVal;
            const smoothedBar = (prevBars[i] ?? 0.12) * 0.62 + rawVal * 0.38;
            nextBars.push(smoothedBar);
          }
          smoothedBarsRef.current = nextBars;
          const rawAudio = Math.min(1, (sum / WAVEFORM_BAR_COUNT) * 1.85);
          smoothedAudioRef.current = smoothedAudioRef.current * 0.7 + rawAudio * 0.3;
          setAudioLevel(smoothedAudioRef.current);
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
    setSessionState('connecting');
    setSubtitleText('Listening...');

    const stream = await startWebAudioMeter();
    if (!mountedRef.current) return;

    setSessionState('listening');
    setSubtitleText("I'm here to help, just say it");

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
            setSubtitleText('Microphone access blocked — type below');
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

  useEffect(() => {
    mountedRef.current = true;
    if (Platform.OS === 'web') {
      const timer = setTimeout(() => {
        if (mountedRef.current) {
          void startListeningRef.current();
        }
      }, 240);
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
    triggerLightHaptic();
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

    void startListening();
  }, [
    sessionState,
    startListening,
    stopListeningHardware,
    stopSpeechOutput,
    submitVoiceTranscript,
  ]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    triggerLightHaptic();
    abortControllerRef.current?.abort();
    stopListeningHardware();
    stopSpeechOutput();

    const finishNav = () => {
      if (router?.canGoBack?.()) {
        router.back();
      } else if (router) {
        router.replace('/(tabs)' as never);
      }
    };

    if (HAS_ANIMATED && screenOpacity && orbEntranceScale && !prefersReducedMotion) {
      Animated.parallel([
        Animated.timing(screenOpacity, {
          toValue: 0,
          duration: 180,
          easing: Easing.in(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(orbEntranceScale, {
          toValue: 0.34,
          duration: 180,
          easing: Easing.in(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(() => finishNav());
    } else {
      finishNav();
    }
  }, [
    router,
    screenOpacity,
    orbEntranceScale,
    prefersReducedMotion,
    stopListeningHardware,
    stopSpeechOutput,
  ]);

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

  // Theme-matched Liquid Glass palette (Apple Studio Silver-Mist Light vs. Matte Graphite Dark)
  const bgGradientColors: [string, string, string] = isDark
    ? ['#11141B', '#0E1015', '#090B0F']
    : ['#E7ECF3', '#F2F5FA', '#E1E7F0'];

  const glassSurface = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(255, 255, 255, 0.62)';
  const glassBorder = isDark
    ? 'rgba(255, 255, 255, 0.16)'
    : 'rgba(255, 255, 255, 0.85)';
  const menuBg = isDark
    ? 'rgba(18, 21, 28, 0.92)'
    : 'rgba(250, 252, 255, 0.92)';
  const textPrimary = isDark ? '#F8FAFC' : '#0F172A';
  const textMuted = isDark ? 'rgba(203, 213, 225, 0.56)' : 'rgba(15, 23, 42, 0.44)';
  const textSubtitle = isDark ? 'rgba(226, 232, 240, 0.78)' : 'rgba(15, 23, 42, 0.64)';
  const iconColor = isDark ? '#E2E8F0' : '#0F172A';

  const primaryBg = isDark ? '#F8FAFC' : '#111318';
  const primaryFg = isDark ? '#0B0F17' : '#FFFFFF';

  // Dynamic orb light spill color & intensity (pulses softly with voice amplitude)
  const spillStrength = Math.min(1, 0.28 + audioLevel * 0.72);
  const spillColor =
    sessionState === 'error'
      ? `rgba(225, 29, 72, ${(spillStrength * (isDark ? 0.3 : 0.2)).toFixed(2)})`
      : sessionState === 'muted'
      ? `rgba(148, 163, 184, ${(spillStrength * 0.14).toFixed(2)})`
      : sessionState === 'thinking'
      ? `rgba(124, 58, 237, ${(spillStrength * (isDark ? 0.32 : 0.2)).toFixed(2)})`
      : isDark
      ? `rgba(56, 189, 248, ${(spillStrength * 0.3).toFixed(2)})`
      : `rgba(37, 99, 235, ${(spillStrength * 0.22).toFixed(2)})`;

  const primaryRimGlow: ViewStyle =
    Platform.OS === 'web'
      ? ({
          boxShadow: `0 10px 28px ${spillColor}, 0 0 0 1.5px ${
            sessionState === 'error'
              ? 'rgba(225, 29, 72, 0.55)'
              : isDark
              ? 'rgba(125, 211, 252, 0.55)'
              : 'rgba(37, 99, 235, 0.38)'
          }`,
          transitionProperty: 'box-shadow, transform',
          transitionDuration: '120ms',
        } as unknown as ViewStyle)
      : {
          shadowColor: isDark ? '#38BDF8' : '#1D4ED8',
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.28 + audioLevel * 0.25,
          shadowRadius: 18,
          elevation: 10,
        };

  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(26px) saturate(185%)',
          WebkitBackdropFilter: 'blur(26px) saturate(185%)',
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

  const bodyContent = (
    <View testID="lifeos-live-screen" style={[styles.root, { backgroundColor: bgGradientColors[1] }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Theme-Matched Frosted Liquid Glass Canvas */}
      <LinearGradient
        colors={bgGradientColors}
        locations={[0, 0.52, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Ambient Liquid Glass Light Caustics */}
      <View
        pointerEvents="none"
        style={[
          styles.ambientBlobTop,
          {
            backgroundColor: isDark
              ? 'rgba(56, 189, 248, 0.08)'
              : 'rgba(255, 255, 255, 0.72)',
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.ambientBlobBottom,
          {
            backgroundColor: isDark
              ? 'rgba(139, 92, 246, 0.08)'
              : 'rgba(191, 219, 254, 0.36)',
          },
        ]}
      />

      {/* Fine Etched-Glass Grain Texture (Web) */}
      {Platform.OS === 'web' ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundImage: GLASS_GRAIN_DATA_URI,
              opacity: isDark ? 0.045 : 0.035,
            } as unknown as ViewStyle,
          ]}
        />
      ) : null}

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
              { backgroundColor: glassSurface, borderColor: glassBorder },
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            <ChevronLeft size={20} color={iconColor} strokeWidth={2.2} />
          </Pressable>

          <View
            testID="live-status-pill"
            style={[
              styles.centerPill,
              { backgroundColor: glassSurface, borderColor: glassBorder },
              webGlass,
            ]}
          >
            <LiveVoiceOrb
              size={24}
              state={sessionState}
              audioLevel={audioLevel}
              isDark={isDark}
              compact
              reducedMotion={prefersReducedMotion}
              testID="live-status-mini-orb"
            />
            <Text style={[styles.centerPillLabel, { fontFamily: fonts.semiBold, color: textPrimary }]}>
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
              { backgroundColor: glassSurface, borderColor: glassBorder },
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            <MoreVertical size={19} color={iconColor} strokeWidth={2.2} />
          </Pressable>
        </View>

        {/* Compact Options Popover */}
        {menuOpen ? (
          <View
            testID="live-options-menu"
            style={[
              styles.menuPopover,
              { backgroundColor: menuBg, borderColor: glassBorder },
              webGlass,
            ]}
          >
            <Pressable
              testID="live-toggle-handsfree"
              onPress={() => {
                setHandsFree((prev) => !prev);
                setMenuOpen(false);
              }}
              style={styles.menuItem}
            >
              <Text style={[styles.menuItemText, { fontFamily: fonts.medium, color: textPrimary }]}>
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
              <Keyboard size={15} color={isDark ? '#7DD3FC' : '#1D4ED8'} />
              <Text style={[styles.menuItemText, { fontFamily: fonts.medium, color: textPrimary }]}>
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
              <MessageSquare size={15} color={isDark ? '#7DD3FC' : '#1D4ED8'} />
              <Text style={[styles.menuItemText, { fontFamily: fonts.medium, color: textPrimary }]}>
                Switch to text Copilot
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Subtitle & subtle transient saved pill */}
        <View style={styles.subtitleWrap}>
          <Text
            testID="live-subtitle-text"
            style={[styles.subtitle, { fontFamily: fonts.medium, color: textSubtitle }]}
          >
            {subtitleText}
          </Text>
          {statusPillNote ? (
            <View
              testID="live-transient-status-note"
              style={[
                styles.transientPill,
                {
                  backgroundColor: isDark
                    ? 'rgba(56, 189, 248, 0.16)'
                    : 'rgba(29, 78, 216, 0.1)',
                  borderColor: isDark
                    ? 'rgba(125, 211, 252, 0.4)'
                    : 'rgba(29, 78, 216, 0.25)',
                },
              ]}
            >
              <Text
                style={[
                  styles.transientPillText,
                  { fontFamily: fonts.semiBold, color: isDark ? '#E0F2FE' : '#1E3A8A' },
                ]}
              >
                {statusPillNote}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Centerpiece Real-Time Fluid Liquid Chrome Orb + Ambient Light Spill */}
        <View style={styles.orbSection}>
          <View
            pointerEvents="none"
            style={[
              styles.orbLightSpill,
              {
                backgroundColor: spillColor,
                transform: [{ scale: 0.92 + audioLevel * 0.28 }],
              },
              Platform.OS === 'web'
                ? ({
                    filter: 'blur(46px)',
                    transitionProperty: 'background-color, transform',
                    transitionDuration: '140ms',
                  } as unknown as ViewStyle)
                : undefined,
            ]}
          />

          {HAS_ANIMATED && orbEntranceScale ? (
            <Animated.View style={{ transform: [{ scale: orbEntranceScale }] }}>
              <Pressable
                testID="live-orb-pressable"
                onPress={handlePrimaryAction}
                accessibilityRole="button"
                accessibilityLabel={`LifeOS Live orb, currently ${sessionState}`}
              >
                <LiveVoiceOrb
                  size={232}
                  state={sessionState}
                  audioLevel={audioLevel}
                  isDark={isDark}
                  reducedMotion={prefersReducedMotion}
                  testID="live-main-orb"
                />
              </Pressable>
            </Animated.View>
          ) : (
            <Pressable
              testID="live-orb-pressable"
              onPress={handlePrimaryAction}
              accessibilityRole="button"
              accessibilityLabel={`LifeOS Live orb, currently ${sessionState}`}
            >
              <LiveVoiceOrb
                size={232}
                state={sessionState}
                audioLevel={audioLevel}
                isDark={isDark}
                reducedMotion={prefersReducedMotion}
                testID="live-main-orb"
              />
            </Pressable>
          )}
        </View>

        {/* Progressive Spoken Caption with gentle fade-in */}
        <View style={styles.captionSection}>
          {HAS_ANIMATED && captionFade ? (
            <Animated.View style={{ opacity: captionFade }}>
              <Text
                testID="live-caption-text"
                numberOfLines={4}
                style={[styles.captionBase, { fontFamily: fonts.medium }]}
              >
                {progressive.dimmedPrefix ? (
                  <Text style={{ color: textMuted }}>{progressive.dimmedPrefix}</Text>
                ) : null}
                <Text style={{ color: textPrimary }}>{progressive.highlightedSuffix}</Text>
              </Text>
            </Animated.View>
          ) : (
            <Text
              testID="live-caption-text"
              numberOfLines={4}
              style={[styles.captionBase, { fontFamily: fonts.medium }]}
            >
              {progressive.dimmedPrefix ? (
                <Text style={{ color: textMuted }}>{progressive.dimmedPrefix}</Text>
              ) : null}
              <Text style={{ color: textPrimary }}>{progressive.highlightedSuffix}</Text>
            </Text>
          )}
        </View>

        {/* Theme-Matched Live Waveform */}
        <View style={styles.waveformSection}>
          <LiveAudioWaveform levels={waveformLevels} state={sessionState} isDark={isDark} />
        </View>

        {/* Optional Keyboard Fallback Bar */}
        {keyboardFallbackOpen ? (
          <View
            style={[
              styles.keyboardBar,
              { backgroundColor: glassSurface, borderColor: glassBorder },
              webGlass,
            ]}
          >
            <TextInput
              testID="live-keyboard-input"
              value={typedInput}
              onChangeText={setTypedInput}
              placeholder="Say or type anything..."
              placeholderTextColor={textMuted}
              onSubmitEditing={handleTypedSubmit}
              returnKeyType="send"
              style={[styles.keyboardInput, { fontFamily: fonts.regular, color: textPrimary }]}
            />
            <Pressable
              testID="live-keyboard-send-btn"
              onPress={handleTypedSubmit}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={[styles.keyboardSendBtn, { backgroundColor: primaryBg }]}
            >
              <Send size={15} color={primaryFg} strokeWidth={2.3} />
            </Pressable>
          </View>
        ) : null}

        {/* Bottom Theme-Matched Liquid Glass Controls */}
        <View style={styles.controlsRow}>
          <Pressable
            testID="live-mute-btn"
            onPress={() => {
              triggerLightHaptic();
              const next = !voiceMuted;
              setVoiceMuted(next);
              if (next) {
                stopSpeechOutput();
                if (sessionState === 'speaking' || sessionState === 'idle') {
                  setSessionState('muted');
                  setSubtitleText('Voice output muted');
                }
              } else if (sessionState === 'muted') {
                setSessionState('idle');
                setSubtitleText("I'm here to help, just say it");
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={voiceMuted ? 'Unmute AI voice' : 'Mute AI voice'}
            style={({ pressed }) => [
              styles.sideCircleBtn,
              { backgroundColor: glassSurface, borderColor: glassBorder },
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            {voiceMuted ? (
              <VolumeX size={20} color="#E11D48" strokeWidth={2.1} />
            ) : (
              <Volume2 size={20} color={iconColor} strokeWidth={2.1} />
            )}
          </Pressable>

          <Pressable
            testID="live-primary-action-btn"
            onPress={handlePrimaryAction}
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            style={({ pressed }) => [
              styles.primaryPill,
              { backgroundColor: primaryBg },
              primaryRimGlow,
              pressed && styles.pressed,
            ]}
          >
            {sessionState === 'listening' ? (
              <AudioLines size={18} color={primaryFg} strokeWidth={2.2} />
            ) : (
              <Mic size={18} color={primaryFg} strokeWidth={2.2} />
            )}
            <Text style={[styles.primaryPillLabel, { fontFamily: fonts.semiBold, color: primaryFg }]}>
              {primaryLabel}
            </Text>
          </Pressable>

          <Pressable
            testID="live-close-btn"
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="End LifeOS Live session"
            style={({ pressed }) => [
              styles.sideCircleBtn,
              { backgroundColor: glassSurface, borderColor: glassBorder },
              webGlass,
              pressed && styles.pressed,
            ]}
          >
            <X size={20} color={iconColor} strokeWidth={2.2} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );

  if (HAS_ANIMATED && screenOpacity) {
    return (
      <Animated.View style={[styles.root, { opacity: screenOpacity }]}>
        {bodyContent}
      </Animated.View>
    );
  }

  return bodyContent;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  ambientBlobTop: {
    position: 'absolute',
    top: -110,
    left: -80,
    width: 340,
    height: 340,
    borderRadius: 170,
  },
  ambientBlobBottom: {
    position: 'absolute',
    bottom: -120,
    right: -90,
    width: 360,
    height: 360,
    borderRadius: 180,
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
    borderWidth: 1,
  },
  centerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 10,
    paddingRight: 16,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
  },
  centerPillLabel: {
    fontSize: 14,
    letterSpacing: 0.15,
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
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 10,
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
  },
  subtitleWrap: {
    alignItems: 'center',
    marginTop: 12,
    minHeight: 42,
    gap: 8,
  },
  subtitle: {
    fontSize: 15,
    textAlign: 'center',
    letterSpacing: 0.15,
  },
  transientPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  transientPillText: {
    fontSize: 12,
  },
  orbSection: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  orbLightSpill: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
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
    borderWidth: 1,
    marginBottom: 10,
  },
  keyboardInput: {
    flex: 1,
    fontSize: 14.5,
    paddingVertical: 6,
  },
  keyboardSendBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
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
    borderWidth: 1,
  },
  primaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minWidth: 140,
    height: 52,
    paddingHorizontal: 26,
    borderRadius: 999,
  },
  primaryPillLabel: {
    fontSize: 15.5,
    letterSpacing: 0.2,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.94 }],
  },
});
