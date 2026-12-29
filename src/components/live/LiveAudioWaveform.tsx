import React from 'react';
import { Platform, StyleSheet, View, ViewStyle } from 'react-native';
import { LiveVoiceState } from '../../services/liveVoiceService';

interface LiveAudioWaveformProps {
  levels: number[];
  state: LiveVoiceState;
  isDark?: boolean;
  testID?: string;
}

const DEFAULT_BARS = [
  0.14, 0.24, 0.42, 0.72, 0.36, 0.58, 0.26, 0.44, 0.62, 0.8, 0.5, 0.34, 0.22,
  0.46, 0.88, 0.76, 0.52, 0.3, 0.48, 0.62, 0.38, 0.26, 0.4, 0.22, 0.14,
];

/**
 * Symmetric 25-bar voice-reactive waveform visualizer styled for both
 * Light silver-mist Liquid Glass and Dark matte-graphite Liquid Glass.
 */
export const LiveAudioWaveform: React.FC<LiveAudioWaveformProps> = ({
  levels,
  state,
  isDark = false,
  testID = 'live-audio-waveform',
}) => {
  const bars = levels.length > 0 ? levels : DEFAULT_BARS;
  const isActive =
    state === 'listening' ||
    state === 'speaking' ||
    state === 'thinking' ||
    state === 'connecting';

  const webSmooth: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          transitionProperty: 'height, background-color',
          transitionDuration: '90ms',
          transitionTimingFunction: 'ease-out',
        } as unknown as ViewStyle)
      : undefined;

  return (
    <View
      testID={testID}
      accessibilityLabel={`Voice waveform ${state}`}
      style={styles.container}
    >
      {bars.map((rawLevel, idx) => {
        const clamped = Math.max(0.08, Math.min(1, rawLevel));
        const height =
          state === 'muted'
            ? 6
            : isActive
            ? Math.round(8 + clamped * 40)
            : Math.round(7 + clamped * 12);

        const opacity =
          state === 'muted'
            ? 0.24
            : isActive
            ? 0.44 + clamped * 0.54
            : 0.26 + clamped * 0.22;

        let barColor: string;
        if (state === 'error') {
          barColor = `rgba(225, 29, 72, ${opacity.toFixed(2)})`;
        } else if (state === 'muted') {
          barColor = isDark
            ? `rgba(148, 163, 184, ${opacity.toFixed(2)})`
            : `rgba(100, 116, 139, ${opacity.toFixed(2)})`;
        } else if (state === 'speaking') {
          barColor = isDark
            ? `rgba(125, 211, 252, ${opacity.toFixed(2)})`
            : `rgba(29, 78, 216, ${opacity.toFixed(2)})`;
        } else if (state === 'thinking') {
          barColor = isDark
            ? `rgba(196, 181, 253, ${opacity.toFixed(2)})`
            : `rgba(99, 102, 241, ${opacity.toFixed(2)})`;
        } else {
          barColor = isDark
            ? `rgba(241, 245, 249, ${opacity.toFixed(2)})`
            : `rgba(15, 23, 42, ${opacity.toFixed(2)})`;
        }

        return (
          <View
            key={idx}
            style={[
              styles.bar,
              webSmooth,
              {
                height,
                backgroundColor: barColor,
              },
            ]}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 54,
    paddingHorizontal: 16,
  },
  bar: {
    width: 3,
    borderRadius: 999,
  },
});
