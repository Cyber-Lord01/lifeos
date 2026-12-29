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
 * Isoline-inspired Voice Stage rendered directly inside Copilot.
 * - Listening: large 3D Crystal Glass Orb + progressive spoken transcript + Keyboard / Mic / Close dock.
 * - Thinking: spoken prompt slides into a sleek top bubble while the orb swirls with a quiet status line.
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
  const { isDark, colors, fonts, prefersReducedMotion } = useTheme();

  const progressive = useMemo(
    () =>
      splitProgressiveCaption(
        transcript || 'Say what you want to plan, schedule, or add...'
      ),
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

  const glassSurface = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(255, 255, 255, 0.72)';
  const glassBorder = isDark
    ? 'rgba(255, 255, 255, 0.14)'
    : 'rgba(15, 23, 42, 0.1)';

  const spillStrength = Math.min(1, 0.25 + audioLevel * 0.75);
  const spillColor =
    state === 'error'
      ? `rgba(225, 29, 72, ${(spillStrength * 0.28).toFixed(2)})`
      : isDark
      ? `rgba(99, 102, 241, ${(spillStrength * 0.34).toFixed(2)})`
      : `rgba(79, 70, 229, ${(spillStrength * 0.2).toFixed(2)})`;

  const isThinking = state === 'thinking';

  return (
    <View testID="copilot-voice-stage" style={styles.container}>
      {/* Top status or sliding user bubble while thinking (Isoline 00:05) */}
      <View style={styles.topArea}>
        {isThinking && submittedPrompt ? (
          <View
            testID="copilot-voice-submitted-bubble"
            style={[
              styles.submittedBubble,
              {
                backgroundColor: isDark
                  ? 'rgba(255, 255, 255, 0.08)'
                  : 'rgba(15, 23, 42, 0.06)',
                borderColor: glassBorder,
              },
            ]}
          >
            <Text
              numberOfLines={3}
              style={[
                styles.submittedBubbleText,
                { fontFamily: fonts.medium, color: colors.textPrimary },
              ]}
            >
              {submittedPrompt}
            </Text>
          </View>
        ) : (
          <Text
            testID="copilot-voice-status"
            style={[
              styles.statusText,
              { fontFamily: fonts.medium, color: colors.textMuted },
            ]}
          >
            {statusLabel}
          </Text>
        )}
      </View>

      {/* Centerpiece 3D Crystal Glass Orb + soft voice-reactive light spill */}
      <View style={styles.orbCenter}>
        <View
          pointerEvents="none"
          style={[
            styles.lightSpill,
            {
              backgroundColor: spillColor,
              transform: [{ scale: 0.92 + audioLevel * 0.28 }],
            },
            Platform.OS === 'web'
              ? ({ filter: 'blur(48px)' } as unknown as ViewStyle)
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
            size={isThinking ? 196 : 224}
            state={state}
            audioLevel={audioLevel}
            isDark={isDark}
            reducedMotion={prefersReducedMotion}
            testID="copilot-voice-main-orb"
          />
        </Pressable>
      </View>

      {/* Progressive spoken caption OR subtle thinking status */}
      <View style={styles.captionWrap}>
        {isThinking ? (
          <Text
            testID="copilot-voice-thinking-caption"
            style={[
              styles.thinkingCaption,
              { fontFamily: fonts.medium, color: colors.textMuted },
            ]}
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
                  <Text style={{ color: colors.textPrimary }}>
                    {progressive.dimmedPrefix}
                  </Text>
                ) : null}
                <Text
                  style={{
                    color: isDark
                      ? 'rgba(203, 213, 225, 0.72)'
                      : 'rgba(15, 23, 42, 0.56)',
                  }}
                >
                  {progressive.highlightedSuffix}
                </Text>
              </>
            ) : (
              <Text
                style={{
                  color: isDark
                    ? 'rgba(203, 213, 225, 0.5)'
                    : 'rgba(15, 23, 42, 0.44)',
                }}
              >
                Say what you want to plan, schedule, or add...
              </Text>
            )}
          </Text>
        )}
      </View>

      {/* Minimal Isoline bottom dock: Keyboard · Glowing Mic/Send · Close (plus mute toggle) */}
      <View style={styles.controlsRow}>
        <Pressable
          testID="copilot-voice-keyboard-btn"
          onPress={onSwitchToKeyboard}
          accessibilityRole="button"
          accessibilityLabel="Switch to keyboard typing"
          style={({ pressed }) => [
            styles.sideBtn,
            { backgroundColor: glassSurface, borderColor: glassBorder },
            webGlass,
            pressed && styles.pressed,
          ]}
        >
          <Keyboard size={19} color={colors.textPrimary} strokeWidth={2} />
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
            {
              backgroundColor: state === 'listening' ? '#6366F1' : '#4F46E5',
            },
            Platform.OS === 'web'
              ? ({
                  boxShadow: `0 10px 30px ${spillColor}, 0 0 0 1.5px rgba(165, 180, 252, 0.55)`,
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
          style={({ pressed }) => [
            styles.sideBtn,
            { backgroundColor: glassSurface, borderColor: glassBorder },
            webGlass,
            pressed && styles.pressed,
          ]}
        >
          <X size={20} color={colors.textPrimary} strokeWidth={2.2} />
        </Pressable>
      </View>

      {/* Quiet secondary speaker mute pill */}
      <Pressable
        testID="copilot-voice-mute-btn"
        onPress={onToggleMute}
        accessibilityRole="button"
        accessibilityLabel={voiceMuted ? 'Unmute spoken replies' : 'Mute spoken replies'}
        style={styles.muteRow}
      >
        {voiceMuted ? (
          <VolumeX size={13} color={colors.textMuted} strokeWidth={2} />
        ) : (
          <Volume2 size={13} color={colors.textMuted} strokeWidth={2} />
        )}
        <Text style={[styles.muteLabel, { fontFamily: fonts.medium, color: colors.textMuted }]}>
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
  },
  topArea: {
    width: '100%',
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    fontSize: 15,
    letterSpacing: 0.2,
  },
  submittedBubble: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    borderRadius: 20,
    borderBottomRightRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  submittedBubbleText: {
    fontSize: 15,
    lineHeight: 21,
  },
  orbCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  lightSpill: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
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
  thinkingCaption: {
    fontSize: 15,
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  micCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.42,
    shadowRadius: 22,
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
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.93 }],
  },
});
