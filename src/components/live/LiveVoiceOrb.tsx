import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';
import { LiveVoiceState } from '../../services/liveVoiceService';

interface LiveVoiceOrbProps {
  size?: number;
  state?: LiveVoiceState;
  audioLevel?: number;
  reducedMotion?: boolean;
  testID?: string;
}

const HAS_ANIMATED = Boolean(
  Animated && typeof Animated.Value === 'function' && Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Iridescent Liquid Glass Voice Orb inspired by fluid sapphire/cyan/violet glass.
 * Powers both the centerpiece on /live and the compact hovering orb on Home.
 */
export const LiveVoiceOrb: React.FC<LiveVoiceOrbProps> = ({
  size = 210,
  state = 'idle',
  audioLevel = 0,
  reducedMotion = false,
  testID = 'live-voice-orb',
}) => {
  const breathe = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;
  const swirl = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;
  const pulse = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;
  const levelAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;

  useEffect(() => {
    if (!HAS_ANIMATED || !breathe || !swirl || !pulse || reducedMotion) {
      return;
    }

    const breatheDuration =
      state === 'thinking' ? 1200 : state === 'speaking' ? 950 : state === 'listening' ? 1600 : 2800;

    const breatheLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration: breatheDuration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: breatheDuration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    const swirlDuration = state === 'thinking' ? 3200 : state === 'speaking' ? 4500 : 9000;
    const swirlLoop = Animated.loop(
      Animated.timing(swirl, {
        toValue: 1,
        duration: swirlDuration,
        easing: Easing.linear,
        useNativeDriver: USE_NATIVE_DRIVER,
      })
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: state === 'listening' || state === 'speaking' ? 1400 : 2600,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 100,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );

    breatheLoop.start();
    swirlLoop.start();
    pulseLoop.start();

    return () => {
      breatheLoop.stop();
      swirlLoop.stop();
      pulseLoop.stop();
    };
  }, [state, reducedMotion, breathe, swirl, pulse]);

  useEffect(() => {
    if (!HAS_ANIMATED || !levelAnim || reducedMotion) return;
    const clamped = Math.max(0, Math.min(1, audioLevel));
    Animated.timing(levelAnim, {
      toValue: clamped,
      duration: 90,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [audioLevel, reducedMotion, levelAnim]);

  const haloSize = size * 1.26;
  const uid = `orb_${Math.round(size)}`;

  const orbScale =
    HAS_ANIMATED && breathe && levelAnim && !reducedMotion
      ? Animated.add(
          breathe.interpolate({
            inputRange: [0, 1],
            outputRange: [0.97, state === 'speaking' ? 1.055 : 1.03],
          }),
          levelAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 0.1],
          })
        )
      : 1;

  const rotateDeg =
    HAS_ANIMATED && swirl && !reducedMotion
      ? swirl.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', '360deg'],
        })
      : '0deg';

  const haloScale =
    HAS_ANIMATED && pulse && !reducedMotion
      ? pulse.interpolate({
          inputRange: [0, 1],
          outputRange: [0.92, 1.18],
        })
      : 1;

  const haloOpacity =
    HAS_ANIMATED && pulse && !reducedMotion
      ? pulse.interpolate({
          inputRange: [0, 0.25, 1],
          outputRange: [0.05, state === 'idle' ? 0.28 : 0.48, 0],
        })
      : 0.22;

  const ringColor =
    state === 'error'
      ? 'rgba(248, 113, 113, 0.45)'
      : state === 'thinking'
      ? 'rgba(167, 139, 250, 0.5)'
      : 'rgba(56, 189, 248, 0.45)';

  return (
    <View
      testID={testID}
      style={[
        styles.wrapper,
        {
          width: haloSize,
          height: haloSize,
        },
      ]}
    >
      {/* Expanding atmospheric halo ring */}
      {HAS_ANIMATED ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.haloRing,
            {
              width: size * 1.12,
              height: size * 1.12,
              borderRadius: (size * 1.12) / 2,
              borderColor: ringColor,
              backgroundColor:
                state === 'thinking'
                  ? 'rgba(124, 58, 237, 0.14)'
                  : 'rgba(14, 165, 233, 0.14)',
              opacity: haloOpacity,
              transform: [{ scale: haloScale }],
            },
          ]}
        />
      ) : null}

      {/* Core iridescent Liquid Glass Sphere */}
      {HAS_ANIMATED ? (
        <Animated.View
          style={[
            styles.orbShell,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              transform: [{ scale: orbScale }],
            },
          ]}
        >
          <Svg width={size} height={size} viewBox="0 0 220 220">
            <Defs>
              <RadialGradient id={`${uid}_base`} cx="35%" cy="28%" r="72%">
                <Stop offset="0%" stopColor="#E0F7FF" stopOpacity="0.98" />
                <Stop offset="24%" stopColor="#5EEAD4" stopOpacity="0.92" />
                <Stop offset="52%" stopColor="#38BDF8" stopOpacity="0.94" />
                <Stop offset="78%" stopColor="#6366F1" stopOpacity="0.96" />
                <Stop offset="100%" stopColor="#0C4A6E" stopOpacity="0.98" />
              </RadialGradient>
              <RadialGradient id={`${uid}_violet`} cx="74%" cy="38%" r="55%">
                <Stop offset="0%" stopColor="#E879F9" stopOpacity="0.88" />
                <Stop offset="45%" stopColor="#818CF8" stopOpacity="0.52" />
                <Stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
              </RadialGradient>
              <RadialGradient id={`${uid}_cyanGlow`} cx="30%" cy="74%" r="58%">
                <Stop offset="0%" stopColor="#67E8F9" stopOpacity="0.95" />
                <Stop offset="55%" stopColor="#0EA5E9" stopOpacity="0.45" />
                <Stop offset="100%" stopColor="#1E3A8A" stopOpacity="0" />
              </RadialGradient>
              <RadialGradient id={`${uid}_spec`} cx="28%" cy="20%" r="42%">
                <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
                <Stop offset="45%" stopColor="#BAE6FD" stopOpacity="0.45" />
                <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </RadialGradient>
            </Defs>

            {/* Outer luminous glass body */}
            <Circle cx="110" cy="110" r="102" fill={`url(#${uid}_base)`} />
            <Circle cx="110" cy="110" r="102" fill={`url(#${uid}_violet)`} />
            <Circle cx="110" cy="110" r="102" fill={`url(#${uid}_cyanGlow)`} />

            {/* Fluid internal glass ribbons */}
            <Path
              d="M36 96 C58 46, 134 32, 174 78 C196 104, 178 158, 130 176 C86 192, 44 166, 36 122 Z"
              fill="rgba(186, 230, 253, 0.22)"
            />
            <Path
              d="M52 132 C76 92, 146 88, 178 122 C164 164, 114 190, 68 170 Z"
              fill="rgba(14, 165, 233, 0.34)"
            />
            <Path
              d="M66 56 C102 36, 154 52, 168 92 C142 74, 96 76, 66 102 Z"
              fill="rgba(244, 114, 182, 0.22)"
            />

            {/* Top-left liquid glass specular highlight */}
            <Ellipse
              cx="82"
              cy="64"
              rx="46"
              ry="26"
              transform="rotate(-24 82 64)"
              fill={`url(#${uid}_spec)`}
            />
            <Ellipse
              cx="154"
              cy="152"
              rx="34"
              ry="14"
              transform="rotate(-28 154 152)"
              fill="rgba(186, 230, 253, 0.35)"
            />

            {/* Crisp glass rim */}
            <Circle
              cx="110"
              cy="110"
              r="101"
              fill="none"
              stroke="rgba(224, 242, 254, 0.72)"
              strokeWidth="2.2"
            />
          </Svg>

          {/* Rotating subtle sheen layer for living liquid motion */}
          {!reducedMotion ? (
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  transform: [{ rotate: rotateDeg }],
                },
              ]}
            >
              <Svg width={size} height={size} viewBox="0 0 220 220">
                <Path
                  d="M42 74 C76 34, 142 30, 178 66"
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.52)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <Path
                  d="M178 148 C150 184, 86 190, 48 156"
                  fill="none"
                  stroke="rgba(103, 232, 249, 0.48)"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </Svg>
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : (
        <View
          style={[
            styles.orbShell,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: '#38BDF8',
            },
          ]}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloRing: {
    position: 'absolute',
    borderWidth: 1.5,
  },
  orbShell: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.45,
    shadowRadius: 34,
    elevation: 18,
  },
});
