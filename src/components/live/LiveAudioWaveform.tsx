import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LiveVoiceState } from '../../services/liveVoiceService';

interface LiveAudioWaveformProps {
  levels: number[];
  state: LiveVoiceState;
  testID?: string;
}

const DEFAULT_BARS = [
  0.14, 0.24, 0.42, 0.72, 0.36, 0.58, 0.26, 0.44, 0.62, 0.8, 0.5, 0.34, 0.22,
  0.46, 0.88, 0.76, 0.52, 0.3, 0.48, 0.62, 0.38, 0.26, 0.4, 0.22, 0.14,
];

/**
 * Symmetric 25-bar live voice waveform visualizer matching the Voice Pulse UI.
 */
export const LiveAudioWaveform: React.FC<LiveAudioWaveformProps> = ({
  levels,
  state,
  testID = 'live-audio-waveform',
}) => {
  const bars = levels.length > 0 ? levels : DEFAULT_BARS;
  const isActive = state === 'listening' || state === 'speaking' || state === 'thinking';

  return (
    <View
      testID={testID}
      accessibilityLabel={`Voice waveform ${state}`}
      style={styles.container}
    >
      {bars.map((rawLevel, idx) => {
        const clamped = Math.max(0.08, Math.min(1, rawLevel));
        const height = isActive ? Math.round(8 + clamped * 40) : Math.round(8 + clamped * 14);
        const opacity = isActive ? 0.48 + clamped * 0.52 : 0.28 + clamped * 0.24;
        const barColor =
          state === 'speaking'
            ? `rgba(125, 211, 252, ${opacity.toFixed(2)})`
            : state === 'thinking'
            ? `rgba(196, 181, 253, ${opacity.toFixed(2)})`
            : `rgba(241, 245, 249, ${opacity.toFixed(2)})`;

        return (
          <View
            key={idx}
            style={[
              styles.bar,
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
