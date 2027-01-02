import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { LiveVoiceState } from '../../services/liveVoiceService';

let OptionalSvg: {
  default: any;
  Circle: any;
  Defs: any;
  Ellipse: any;
  RadialGradient: any;
  Stop: any;
} | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  OptionalSvg = require('react-native-svg');
} catch {
  OptionalSvg = null;
}

interface LiveVoiceOrbProps {
  size?: number;
  state?: LiveVoiceState;
  audioLevel?: number;
  isDark?: boolean;
  reducedMotion?: boolean;
  compact?: boolean;
  testID?: string;
}

interface StateVisualTarget {
  speed: number;
  swirl: number;
  glow: number;
  /** 0 = luminous purple/indigo, 1 = processing electric violet, 2 = muted silver, 3 = error rose, 4 = executing violet-cyan, 5 = success emerald-violet */
  tintMode: number;
  targetFps: number;
}

const STATE_TARGETS: Record<LiveVoiceState, StateVisualTarget> = {
  idle: { speed: 0.72, swirl: 0.58, glow: 0.76, tintMode: 0, targetFps: 30 },
  connecting: { speed: 1.45, swirl: 0.92, glow: 0.88, tintMode: 0.35, targetFps: 60 },
  listening: { speed: 1.85, swirl: 1.18, glow: 1.04, tintMode: 0.15, targetFps: 60 },
  processing: { speed: 2.55, swirl: 1.42, glow: 1.12, tintMode: 1.0, targetFps: 60 },
  thinking: { speed: 2.55, swirl: 1.42, glow: 1.12, tintMode: 1.0, targetFps: 60 },
  responding: { speed: 1.75, swirl: 1.12, glow: 1.08, tintMode: 0.25, targetFps: 60 },
  speaking: { speed: 1.75, swirl: 1.12, glow: 1.08, tintMode: 0.25, targetFps: 60 },
  executing: { speed: 2.35, swirl: 1.36, glow: 1.18, tintMode: 4.0, targetFps: 60 },
  success: { speed: 1.15, swirl: 0.78, glow: 1.06, tintMode: 5.0, targetFps: 45 },
  muted: { speed: 0.35, swirl: 0.26, glow: 0.34, tintMode: 2.0, targetFps: 24 },
  error: { speed: 0.92, swirl: 0.65, glow: 0.82, tintMode: 3.0, targetFps: 30 },
};

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Reference Video 1 (Isoline) 3D Luminous Purple-Core Crystal Glass Orb:
// Silky multi-layered translucent glass shell with smooth volumetric violet-indigo
// internal illumination, curved top specular highlight, ambient halo, and 7 smooth states.
const FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;

uniform float u_time;
uniform float u_audio;
uniform float u_swirl;
uniform float u_glow;
uniform float u_tintMode;
uniform float u_isDark;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.54;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = rot * p * 1.85;
    a *= 0.48;
  }
  return v;
}

void main() {
  vec2 p = (v_uv - 0.5) * 2.34;
  float r = length(p);
  float angle = atan(p.y, p.x);

  // Calm breathing at rest, silky expansion on listening/voice activity
  float breath = sin(u_time * 1.05) * 0.012;
  float microWave = (
    sin(angle * 3.0 + u_time * 1.8) * 0.008 +
    cos(angle * 4.0 - u_time * 2.2) * 0.005
  ) * (0.3 + u_audio * 2.1);
  float radius = 0.84 + breath + u_audio * 0.052 + microWave;
  float dist = r - radius;

  if (dist > 0.24) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float sphereMask = 1.0 - smoothstep(-0.014, 0.018, dist);
  float rNorm = clamp(r / max(radius, 0.001), 0.0, 1.0);
  float z = sqrt(max(0.001, 1.0 - rNorm * rNorm));
  vec3 normal = normalize(vec3(p / max(radius, 0.001), z));

  // Silky low-frequency volumetric purple-violet energy layers (no blocky artifacts)
  float t = u_time * 0.72;
  float cRot = cos(t * 0.32);
  float sRot = sin(t * 0.32);
  vec2 spinUv = mat2(cRot, -sRot, sRot, cRot) * (p * (0.98 - z * 0.26));

  vec2 q = vec2(
    fbm(spinUv * 1.05 + vec2(t * 0.42, -t * 0.34)),
    fbm(spinUv * 1.05 + vec2(-t * 0.36, t * 0.44) + vec2(3.7, 1.9))
  );
  float cloud = fbm(spinUv * 1.15 + (1.05 + u_swirl * 0.65 + u_audio * 0.95) * q);
  float coreGlow = exp(-rNorm * rNorm * 2.35) * (0.72 + u_glow * 0.26 + u_audio * 0.35);
  float innerMist = smoothstep(0.18, 0.86, cloud) * (1.0 - smoothstep(0.58, 1.02, rNorm));

  // Deep midnight-violet glass interior
  vec3 glassBase = vec3(0.05, 0.04, 0.13);
  vec3 deepViolet = vec3(0.32, 0.24, 0.82);
  vec3 luminousPurple = vec3(0.58, 0.42, 0.99);
  vec3 lavenderCore = vec3(0.84, 0.76, 1.00);

  vec3 col = glassBase;
  col = mix(col, deepViolet, smoothstep(0.12, 0.78, cloud) * (0.74 + u_glow * 0.2));
  col = mix(col, luminousPurple, innerMist * (0.78 + u_audio * 0.3));
  col += lavenderCore * coreGlow * (0.48 + u_audio * 0.32);

  // Subtle flowing energy aurora arc inside sphere
  float aurora = sin(angle * 2.0 + cloud * 5.0 - u_time * 1.6) * 0.5 + 0.5;
  float auroraMask = smoothstep(0.66, 0.95, aurora) * (1.0 - smoothstep(0.38, 0.95, rNorm));
  col += vec3(0.66, 0.54, 1.0) * auroraMask * (0.34 + u_audio * 0.36);

  // Curved glossy top crystal reflection
  vec2 topSpecUv = vec2(p.x * 0.92, (p.y + 0.54) * 2.25);
  float topCrescent = exp(-dot(topSpecUv, topSpecUv) * 4.8) * smoothstep(0.22, 0.92, z + 0.14);
  float topStreak = smoothstep(0.52, 0.94, -p.y / max(radius, 0.01)) * (1.0 - smoothstep(0.0, 0.68, abs(p.x)));
  col += vec3(1.0, 0.99, 1.0) * (topCrescent * 0.52 + topStreak * 0.22);

  // Translucent multi-layered Fresnel rim
  float fresnel = pow(1.0 - max(dot(normal, vec3(0.0, 0.0, 1.0)), 0.0), 2.5);
  vec3 rimCol = vec3(0.76, 0.68, 1.0);
  col = mix(col, rimCol, fresnel * 0.78);

  // Smooth state-specific visual illumination
  float processingAmt = clamp(1.0 - abs(u_tintMode - 1.0), 0.0, 1.0);
  col = mix(col, col + vec3(0.24, 0.14, 0.48) * (0.5 + innerMist), processingAmt * 0.75);

  float mutedAmt = clamp(1.0 - abs(u_tintMode - 2.0), 0.0, 1.0);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(luma * 0.92, luma * 0.94, luma * 1.0), mutedAmt * 0.82);

  float errorAmt = clamp(1.0 - abs(u_tintMode - 3.0), 0.0, 1.0);
  col = mix(col, mix(vec3(0.38, 0.08, 0.18), vec3(0.94, 0.36, 0.48), cloud), errorAmt * 0.66);

  float executingAmt = clamp(1.0 - abs(u_tintMode - 4.0), 0.0, 1.0);
  col = mix(col, col + vec3(0.14, 0.34, 0.56) * (0.55 + fresnel), executingAmt * 0.72);

  float successAmt = clamp(1.0 - abs(u_tintMode - 5.0), 0.0, 1.0);
  col = mix(col, mix(col, vec3(0.14, 0.76, 0.58), 0.42 + coreGlow * 0.25), successAmt * 0.72);

  // Soft ambient purple halo outside the crystal shell
  float outerHalo = (1.0 - sphereMask) * exp(-max(dist, 0.0) * 11.5);
  vec3 haloCol = vec3(0.52, 0.38, 0.98);
  haloCol = mix(haloCol, vec3(0.20, 0.78, 0.62), successAmt * 0.7);
  haloCol = mix(haloCol, vec3(0.92, 0.36, 0.48), errorAmt * 0.7);
  vec3 finalCol = mix(haloCol, col, sphereMask);
  float finalAlpha = clamp(sphereMask + outerHalo * (0.42 + u_audio * 0.34), 0.0, 1.0);

  gl_FragColor = vec4(finalCol, finalAlpha);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function drawIsolineCanvas2D(
  ctx: CanvasRenderingContext2D,
  pxSize: number,
  t: number,
  audio: number,
  tintMode: number,
  isDark: boolean
) {
  ctx.clearRect(0, 0, pxSize, pxSize);
  const cx = pxSize / 2;
  const cy = pxSize / 2;
  const r = pxSize * (0.41 + audio * 0.02);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  const isError = tintMode > 2.5;
  const isMuted = tintMode > 1.5 && tintMode <= 2.5;

  // Base smoked glass sphere
  const base = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  if (isError) {
    base.addColorStop(0, '#FB7185');
    base.addColorStop(1, '#4C0519');
  } else if (isMuted) {
    base.addColorStop(0, '#94A3B8');
    base.addColorStop(1, '#1E293B');
  } else {
    base.addColorStop(0, '#6D6BF2');
    base.addColorStop(0.58, '#2C2A6E');
    base.addColorStop(1, isDark ? '#0C0C1A' : '#1E1F4B');
  }
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, pxSize, pxSize);

  // Swirling internal volumetric mist
  for (let i = 0; i < 3; i++) {
    const mx = cx + Math.cos(t * (0.7 + i * 0.25) + i * 2.1) * r * 0.26;
    const my = cy + Math.sin(t * (0.8 + i * 0.2) + i * 1.6) * r * 0.24;
    const mist = ctx.createRadialGradient(mx, my, 2, mx, my, r * 0.72);
    mist.addColorStop(0, i === 2 ? 'rgba(232, 234, 255, 0.55)' : 'rgba(139, 134, 255, 0.55)');
    mist.addColorStop(1, 'rgba(139, 134, 255, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, pxSize, pxSize);
  }

  // Glossy curved top glass highlight
  const spec = ctx.createRadialGradient(cx, cy - r * 0.62, r * 0.05, cx, cy - r * 0.58, r * 0.56);
  spec.addColorStop(0, 'rgba(255, 255, 255, 0.68)');
  spec.addColorStop(0.55, 'rgba(224, 231, 255, 0.16)');
  spec.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = spec;
  ctx.fillRect(0, 0, pxSize, pxSize);

  // Crisp hairline glass rim
  ctx.strokeStyle = isDark ? 'rgba(199, 206, 255, 0.45)' : 'rgba(99, 102, 241, 0.52)';
  ctx.lineWidth = Math.max(1.5, pxSize * 0.012);
  ctx.stroke();
  ctx.restore();
}

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.loop === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Isoline-style 3D Translucent Crystal Glass Orb with volumetric internal swirling mist.
 * Powers the Hero Orb, Listening Centerpiece, Mini Assistant Avatar, and Home Floating Orb.
 */
export const LiveVoiceOrb: React.FC<LiveVoiceOrbProps> = ({
  size = 210,
  state = 'idle',
  audioLevel = 0,
  isDark = false,
  reducedMotion = false,
  compact = false,
  testID = 'live-voice-orb',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<LiveVoiceState>(state);
  const audioRef = useRef<number>(audioLevel);
  const isDarkRef = useRef<boolean>(isDark);
  const reducedMotionRef = useRef<boolean>(reducedMotion);

  stateRef.current = state;
  audioRef.current = audioLevel;
  isDarkRef.current = isDark;
  reducedMotionRef.current = reducedMotion;

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 2);
    const pxSize = Math.round(size * dpr);
    canvas.width = pxSize;
    canvas.height = pxSize;

    const gl =
      (canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false }) as
        | WebGLRenderingContext
        | null) || null;

    let program: WebGLProgram | null = null;
    let uniforms: Record<string, WebGLUniformLocation | null> = {};
    let ctx2d: CanvasRenderingContext2D | null = null;

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      if (vs && fs) {
        program = gl.createProgram();
        if (program) {
          gl.attachShader(program, vs);
          gl.attachShader(program, fs);
          gl.linkProgram(program);
          if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.useProgram(program);
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
              gl.STATIC_DRAW
            );
            const posLoc = gl.getAttribLocation(program, 'a_pos');
            gl.enableVertexAttribArray(posLoc);
            gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
            uniforms = {
              u_time: gl.getUniformLocation(program, 'u_time'),
              u_audio: gl.getUniformLocation(program, 'u_audio'),
              u_swirl: gl.getUniformLocation(program, 'u_swirl'),
              u_glow: gl.getUniformLocation(program, 'u_glow'),
              u_tintMode: gl.getUniformLocation(program, 'u_tintMode'),
              u_isDark: gl.getUniformLocation(program, 'u_isDark'),
            };
          } else {
            gl.deleteProgram(program);
            program = null;
          }
        }
      }
    }

    if (!program) {
      ctx2d = canvas.getContext('2d');
    }

    let rafId: number | null = null;
    let simTime = 0.6;
    let lastFrameTs = performance.now();
    let curSpeed = STATE_TARGETS[stateRef.current].speed;
    let curSwirl = STATE_TARGETS[stateRef.current].swirl;
    let curGlow = STATE_TARGETS[stateRef.current].glow;
    let curTint = STATE_TARGETS[stateRef.current].tintMode;
    let curAudio = 0;

    const renderFrame = (ts: number) => {
      const target = STATE_TARGETS[stateRef.current] || STATE_TARGETS.idle;
      const minInterval = 1000 / (compact ? Math.min(target.targetFps, 30) : target.targetFps);
      const elapsed = ts - lastFrameTs;

      if (elapsed >= minInterval - 1 || reducedMotionRef.current) {
        const dt = Math.min(0.05, Math.max(0.008, elapsed / 1000));
        lastFrameTs = ts;

        const ease = 1 - Math.exp(-dt * 4.5);
        curSpeed += (target.speed - curSpeed) * ease;
        curSwirl += (target.swirl - curSwirl) * ease;
        curGlow += (target.glow - curGlow) * ease;
        curTint += (target.tintMode - curTint) * ease;
        curAudio += (Math.max(0, Math.min(1, audioRef.current)) - curAudio) * (1 - Math.exp(-dt * 12));

        if (!reducedMotionRef.current) {
          simTime += dt * (curSpeed + curAudio * 1.35);
        }

        if (gl && program) {
          gl.viewport(0, 0, pxSize, pxSize);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(program);
          gl.uniform1f(uniforms.u_time, simTime);
          gl.uniform1f(uniforms.u_audio, curAudio);
          gl.uniform1f(uniforms.u_swirl, curSwirl);
          gl.uniform1f(uniforms.u_glow, curGlow);
          gl.uniform1f(uniforms.u_tintMode, curTint);
          gl.uniform1f(uniforms.u_isDark, isDarkRef.current ? 1.0 : 0.0);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        } else if (ctx2d) {
          drawIsolineCanvas2D(ctx2d, pxSize, simTime, curAudio, curTint, isDarkRef.current);
        }
      }

      if (!reducedMotionRef.current && !document.hidden) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId !== null) return;
      lastFrameTs = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    startLoop();

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (gl && program) {
        try {
          gl.deleteProgram(program);
        } catch {
          // Ignore GL cleanup errors
        }
      }
    };
  }, [size, compact, reducedMotion]);

  // Native fallback
  const breathe = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;
  useEffect(() => {
    if (Platform.OS === 'web' || !HAS_ANIMATED || !breathe || reducedMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [reducedMotion, breathe]);

  if (Platform.OS === 'web') {
    const shadowFilter = isDark
      ? 'drop-shadow(0 18px 36px rgba(99, 102, 241, 0.34))'
      : 'drop-shadow(0 16px 30px rgba(67, 56, 202, 0.28))';

    return (
      <View testID={testID} style={[styles.wrapper, { width: size, height: size }]}>
        <canvas
          ref={canvasRef}
          style={{
            width: size,
            height: size,
            display: 'block',
            filter: compact ? undefined : shadowFilter,
          }}
        />
      </View>
    );
  }

  const uid = `isoline_${Math.round(size)}`;
  const orbScale =
    HAS_ANIMATED && breathe && !reducedMotion
      ? breathe.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1.03] })
      : 1;

  const SvgComp = OptionalSvg?.default;
  const CircleComp = OptionalSvg?.Circle;
  const DefsComp = OptionalSvg?.Defs;
  const EllipseComp = OptionalSvg?.Ellipse;
  const RadialGradientComp = OptionalSvg?.RadialGradient;
  const StopComp = OptionalSvg?.Stop;

  return (
    <View testID={testID} style={[styles.wrapper, { width: size, height: size }]}>
      {HAS_ANIMATED && SvgComp && CircleComp && DefsComp && EllipseComp && RadialGradientComp && StopComp ? (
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
          <SvgComp width={size} height={size} viewBox="0 0 220 220">
            <DefsComp>
              <RadialGradientComp id={`${uid}_bg`} cx="48%" cy="46%" r="54%">
                <StopComp offset="0%" stopColor="#A5B4FC" stopOpacity="0.96" />
                <StopComp offset="48%" stopColor="#4F46E5" stopOpacity="0.92" />
                <StopComp offset="100%" stopColor={isDark ? '#0B0B18' : '#1E1B4B'} stopOpacity="0.98" />
              </RadialGradientComp>
            </DefsComp>
            <CircleComp cx="110" cy="110" r="100" fill={`url(#${uid}_bg)`} />
            <EllipseComp cx="110" cy="54" rx="52" ry="18" fill="rgba(255, 255, 255, 0.44)" />
            <CircleComp
              cx="110"
              cy="110"
              r="99"
              fill="none"
              stroke={isDark ? 'rgba(199, 210, 254, 0.48)' : 'rgba(99, 102, 241, 0.55)'}
              strokeWidth="2"
            />
          </SvgComp>
        </Animated.View>
      ) : (
        <View
          style={[
            styles.orbShell,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: '#4F46E5',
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
  orbShell: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
