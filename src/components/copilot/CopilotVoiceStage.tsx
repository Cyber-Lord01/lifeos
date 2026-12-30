import React, { useMemo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { AudioLines, Keyboard, Mic, Volume2, VolumeX, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { LiveVoiceOrb } from '../live/LiveVoiceOrb';
import {
  LiveVoiceState,
  splitProgressiveCaption,
} from '../../services/liveVoiceService';

interface CopilotVoiceStageProps {
  state: LiveVoiceState;
  audioLevel: number;
  transcript: string;
  submittedPrompt?: string | null;
  statusLabel: string;
  voiceMuted: boolean;
  onPrimaryAction: () => void;
  onSwitchToKeyboard: () => void;
  onToggleMute: () => void;
  onCloseVoice: () => void;
}

/**
 * Exact Deep Obsidian Isoline Voice Stage (00:01–00:05):
 * - Listening: Large high-activity 3D Glass Orb + "Listening" + progressive bright-to-muted caption + [Keyboard · Glowing Mic · ×].
 * - Thinking: Spoken prompt slides into a right-aligned dark-glass bubble at top while orb swirls over quiet status text.
 */
export const CopilotVoiceStage: React.FC<CopilotVoiceStageProps> = ({
  state,
  audioLevel,
  transcript,
  submittedPrompt,
  statusLabel,
  voiceMuted,
  onPrimaryAction,
  onSwitchToKeyboard,
  onToggleMute,
  onCloseVoice,
}) => {
  const { fonts, prefersReducedMotion } = useTheme();

  const progressive = useMemo(
    () => splitProgressiveCaption(transcript || ''),
    [transcript]
  );

  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(22px) saturate(180%)',
          WebkitBackdropFilter: 'blur(22px) saturate(180%)',
          cursor: 'pointer',
        } as unknown as ViewStyle)
      : undefined;

  const spillStrength = Math.min(1, 0.3 + audioLevel * 0.7);
  const spillColor =
    state === 'error'
      ? `rgba(225, 29, 72, ${(spillStrength * 0.34).toFixed(2)})`
      : `rgba(99, 102, 241, ${(spillStrength * 0.4).toFixed(2)})`;

  const isThinking = state === 'thinking';

  return (
    <View testID="copilot-voice-stage" style={styles.container}>
      {/* Top area: quiet "Listening" OR right-aligned user bubble when thinking (00:05) */}
      <View style={styles.topArea}>
        {isThinking && submittedPrompt ? (
          <View testID="copilot-voice-submitted-bubble" style={styles.submittedBubble}>
            <Text numberOfLines={3} style={[styles.submittedBubbleText, { fontFamily: fonts.medium }]}>
              {submittedPrompt}
            </Text>
          </View>
        ) : (
          <Text testID="copilot-voice-status" style={[styles.statusText, { fontFamily: fonts.medium }]}>
            {statusLabel}
          </Text>
        )}
      </View>

      {/* Centerpiece High-Activity 3D Crystal Glass Orb + Voice-Reactive Indigo Light Spill */}
      <View style={styles.orbCenter}>
        <View
          pointerEvents="none"
          style={[
            styles.lightSpill,
            {
              backgroundColor: spillColor,
              transform: [{ scale: 0.94 + audioLevel * 0.3 }],
            },
            Platform.OS === 'web'
              ? ({ filter: 'blur(52px)' } as unknown as ViewStyle)
              : undefined,
          ]}
        />
        <Pressable
          testID="copilot-voice-orb-btn"
          onPress={onPrimaryAction}
          accessibilityRole="button"
          accessibilityLabel={`LifeOS voice orb, ${state}`}
        >
          <LiveVoiceOrb
            size={isThinking ? 204 : 232}
            state={state}
            audioLevel={audioLevel}
            isDark
            reducedMotion={prefersReducedMotion}
            testID="copilot-voice-main-orb"
          />
        </Pressable>
      </View>

      {/* Progressive spoken caption OR quiet thinking label */}
      <View style={styles.captionWrap}>
        {isThinking ? (
          <Text
            testID="copilot-voice-thinking-caption"
            style={[styles.thinkingCaption, { fontFamily: fonts.medium }]}
          >
            {statusLabel}
          </Text>
        ) : (
          <Text
            testID="copilot-voice-transcript"
            numberOfLines={4}
            style={[styles.transcriptText, { fontFamily: fonts.medium }]}
          >
            {transcript ? (
              <>
                {progressive.dimmedPrefix ? (
                  <Text style={styles.transcriptBright}>{progressive.dimmedPrefix}</Text>
                ) : null}
                <Text style={styles.transcriptTrailing}>{progressive.highlightedSuffix}</Text>
              </>
            ) : (
              <Text style={styles.transcriptPlaceholder}>
                Say what you want to plan, schedule, or add...
              </Text>
            )}
          </Text>
        )}
      </View>

      {/* Exact Isoline bottom voice dock: [Keyboard] · [Glowing Mic] · [×] */}
      <View style={styles.controlsRow}>
        <Pressable
          testID="copilot-voice-keyboard-btn"
          onPress={onSwitchToKeyboard}
          accessibilityRole="button"
          accessibilityLabel="Switch to keyboard typing"
          style={({ pressed }) => [styles.sideBtn, webGlass, pressed && styles.pressed]}
        >
          <Keyboard size={19} color="#E2E8F0" strokeWidth={2} />
        </Pressable>

        <Pressable
          testID="copilot-voice-primary-btn"
          onPress={onPrimaryAction}
          accessibilityRole="button"
          accessibilityLabel={
            state === 'listening' ? 'Send spoken message' : 'Start listening'
          }
          style={({ pressed }) => [
            styles.micCircle,
            Platform.OS === 'web'
              ? ({
                  boxShadow: `0 10px 32px ${spillColor}, 0 0 0 1.5px rgba(165, 180, 252, 0.55)`,
                  cursor: 'pointer',
                } as unknown as ViewStyle)
              : undefined,
            pressed && styles.pressed,
          ]}
        >
          {state === 'listening' ? (
            <AudioLines size={24} color="#FFFFFF" strokeWidth={2.2} />
          ) : (
            <Mic size={24} color="#FFFFFF" strokeWidth={2.2} />
          )}
        </Pressable>

        <Pressable
          testID="copilot-voice-close-btn"
          onPress={onCloseVoice}
          accessibilityRole="button"
          accessibilityLabel="Exit voice mode"
          style={({ pressed }) => [styles.sideBtn, webGlass, pressed && styles.pressed]}
        >
          <X size={20} color="#E2E8F0" strokeWidth={2.2} />
        </Pressable>
      </View>

      {/* Quiet secondary speaker mute toggle */}
      <Pressable
        testID="copilot-voice-mute-btn"
        onPress={onToggleMute}
        accessibilityRole="button"
        accessibilityLabel={voiceMuted ? 'Unmute spoken replies' : 'Mute spoken replies'}
        style={styles.muteRow}
      >
        {voiceMuted ? (
          <VolumeX size={13} color="rgba(148, 163, 184, 0.72)" strokeWidth={2} />
        ) : (
          <Volume2 size={13} color="rgba(148, 163, 184, 0.72)" strokeWidth={2} />
        )}
        <Text style={[styles.muteLabel, { fontFamily: fonts.medium }]}>
          {voiceMuted ? 'Spoken replies off' : 'Spoken replies on'}
        </Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 18,
    backgroundColor: '#09090E',
  },
  topArea: {
    width: '100%',
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    fontSize: 15,
    color: 'rgba(203, 213, 225, 0.68)',
    letterSpacing: 0.2,
  },
  submittedBubble: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    borderRadius: 20,
    borderBottomRightRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  submittedBubbleText: {
    fontSize: 15,
    lineHeight: 21,
    color: '#F8FAFC',
  },
  orbCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  lightSpill: {
    position: 'absolute',
    width: 230,
    height: 230,
    borderRadius: 115,
  },
  captionWrap: {
    width: '100%',
    maxWidth: 380,
    minHeight: 92,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  transcriptText: {
    fontSize: 22,
    lineHeight: 31,
    textAlign: 'center',
    letterSpacing: -0.25,
  },
  transcriptBright: {
    color: '#F8FAFC',
  },
  transcriptTrailing: {
    color: 'rgba(203, 213, 225, 0.62)',
  },
  transcriptPlaceholder: {
    color: 'rgba(148, 163, 184, 0.5)',
  },
  thinkingCaption: {
    fontSize: 15,
    color: 'rgba(203, 213, 225, 0.62)',
    textAlign: 'center',
    letterSpacing: 0.15,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    paddingTop: 8,
  },
  sideBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#5B5AF7',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#5B5AF7',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.48,
    shadowRadius: 24,
    elevation: 12,
  },
  muteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  muteLabel: {
    fontSize: 12,
    color: 'rgba(148, 163, 184, 0.72)',
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.93 }],
  },
});
