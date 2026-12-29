import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';
import { LiveVoiceState } from '../../services/liveVoiceService';

interface LiveVoiceOrbProps {
  size?: number;
  state?: LiveVoiceState;
  audioLevel?: number;
  isDark?: boolean;
  reducedMotion?: boolean;
  /** Keep miniature/background orbs gently active without burning GPU */
  compact?: boolean;
  testID?: string;
}

interface StateVisualTarget {
  speed: number;
  distortion: number;
  ripple: number;
  glow: number;
  /** 0 = iridescent chrome, 1 = violet thinking, 2 = muted silver, 3 = warm error */
  tintMode: number;
  targetFps: number;
}

const STATE_TARGETS: Record<LiveVoiceState, StateVisualTarget> = {
  idle: { speed: 0.55, distortion: 0.24, ripple: 0.25, glow: 0.36, tintMode: 0, targetFps: 30 },
  connecting: { speed: 1.05, distortion: 0.42, ripple: 0.55, glow: 0.52, tintMode: 0.4, targetFps: 45 },
  listening: { speed: 1.45, distortion: 0.62, ripple: 0.82, glow: 0.78, tintMode: 0, targetFps: 60 },
  thinking: { speed: 2.15, distortion: 0.74, ripple: 0.76, glow: 0.84, tintMode: 1.0, targetFps: 60 },
  speaking: { speed: 1.85, distortion: 0.86, ripple: 0.96, glow: 0.92, tintMode: 0.25, targetFps: 60 },
  muted: { speed: 0.32, distortion: 0.14, ripple: 0.12, glow: 0.18, tintMode: 2.0, targetFps: 30 },
  error: { speed: 0.75, distortion: 0.46, ripple: 0.4, glow: 0.55, tintMode: 3.0, targetFps: 30 },
};

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Real-time fluid Iridescent Liquid Chrome shader with organic morphing silhouette,
// internal liquid refraction caustics, Fresnel specular sheen, and theme-aware sapphire rim.
const FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;

uniform float u_time;
uniform float u_audio;
uniform float u_distortion;
uniform float u_ripple;
uniform float u_tintMode;
uniform float u_isDark;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = (v_uv - 0.5) * 2.38;
  float angle = atan(p.y, p.x);
  float r = length(p);

  float t = u_time;
  float voiceBoost = u_audio * 0.16;

  // Organic non-circular morphing edge (3 coupled harmonic fluid waves)
  float w1 = sin(angle * 3.0 + t * 1.45) * 0.052;
  float w2 = cos(angle * 5.0 - t * 2.05 + 1.1) * 0.032;
  float w3 = sin(angle * 2.0 + t * 0.95 - 0.6) * 0.044;
  float edgeWarp = (w1 + w2 + w3) * (0.45 + u_distortion * 0.95 + voiceBoost * 2.2);

  float radius = 0.83 + edgeWarp + voiceBoost * 0.42;
  float dist = r - radius;

  // Soft outer ambient shadow/glow outside silhouette
  if (dist > 0.08) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float alpha = 1.0 - smoothstep(-0.012, 0.022, dist);

  // Spherical surface normal + swirling internal domain-warped liquid caustics
  float rNorm = clamp(r / max(radius, 0.001), 0.0, 1.0);
  float z = sqrt(max(0.001, 1.0 - rNorm * rNorm));
  vec3 normal = normalize(vec3(p / max(radius, 0.001), z));

  vec2 flowUv = p * (1.75 + u_ripple * 0.45);
  vec2 q = vec2(
    fbm(flowUv + vec2(t * 0.48, -t * 0.36)),
    fbm(flowUv + vec2(-t * 0.38, t * 0.52) + vec2(5.2, 1.3))
  );
  vec2 rWarp = vec2(
    fbm(flowUv + 2.6 * q + vec2(t * 0.62, t * 0.28) + vec2(1.7, 9.2)),
    fbm(flowUv + 2.6 * q + vec2(-t * 0.42, t * 0.58) + vec2(8.3, 2.8))
  );
  float caustic = fbm(flowUv + (2.3 + u_audio * 1.4) * rWarp);

  // Iridescent Liquid Chrome palette (crystal pearl, cyan, deep sapphire, prism violet)
  vec3 deepSapphire = mix(vec3(0.06, 0.20, 0.56), vec3(0.05, 0.14, 0.42), u_isDark);
  vec3 electricCyan = vec3(0.18, 0.78, 0.98);
  vec3 prismViolet  = vec3(0.64, 0.44, 0.98);
  vec3 liquidPearl  = vec3(0.95, 0.98, 1.00);
  vec3 aquaChrome   = vec3(0.32, 0.92, 0.88);

  vec3 col = mix(deepSapphire, electricCyan, smoothstep(0.18, 0.65, caustic));
  col = mix(col, prismViolet, smoothstep(0.42, 0.84, q.x) * 0.78);
  col = mix(col, aquaChrome, smoothstep(0.48, 0.86, rWarp.y) * 0.55);

  // Liquid chrome caustic ribbons
  float ribbon = smoothstep(0.56, 0.78, sin((caustic * 7.5 + q.y * 3.2 - t * 0.9)) * 0.5 + 0.5);
  col = mix(col, liquidPearl, ribbon * 0.55);

  // Fresnel rim refraction — deeper cobalt/sapphire rim in Light Mode so it never washes out
  float fresnel = pow(1.0 - max(dot(normal, vec3(0.0, 0.0, 1.0)), 0.0), 2.35);
  vec3 rimColor = mix(
    vec3(0.12, 0.34, 0.82), // Light Mode: rich sapphire edge for crisp contrast
    vec3(0.55, 0.88, 1.00), // Dark Mode: luminous cyan-chrome edge
    u_isDark
  );
  col = mix(col, rimColor, fresnel * mix(0.88, 0.72, u_isDark));

  // Glossy specular highlights (dual studio softboxes)
  vec3 lightDir1 = normalize(vec3(-0.48, -0.58, 0.85));
  vec3 lightDir2 = normalize(vec3(0.55, 0.52, 0.65));
  float spec1 = pow(max(dot(reflect(-lightDir1, normal), vec3(0.0, 0.0, 1.0)), 0.0), 26.0);
  float spec2 = pow(max(dot(reflect(-lightDir2, normal), vec3(0.0, 0.0, 1.0)), 0.0), 14.0);
  col += vec3(1.0, 1.0, 1.0) * spec1 * 0.88;
  col += vec3(0.68, 0.90, 1.0) * spec2 * 0.42;

  // Inner glass edge highlight
  float innerRim = smoothstep(0.76, 0.96, rNorm) * (1.0 - smoothstep(0.96, 1.0, rNorm));
  col += mix(vec3(0.24, 0.52, 0.96), vec3(0.82, 0.96, 1.0), u_isDark) * innerRim * 0.45;

  // Smooth state tint adjustments: thinking (1.0), muted (2.0), error (3.0)
  float thinkingAmt = clamp(1.0 - abs(u_tintMode - 1.0), 0.0, 1.0);
  col = mix(col, mix(col, vec3(0.56, 0.36, 0.98), 0.42), thinkingAmt);

  float mutedAmt = clamp(1.0 - abs(u_tintMode - 2.0), 0.0, 1.0);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(luma * 0.92, luma * 0.95, luma * 1.02), mutedAmt * 0.78);

  float errorAmt = clamp(1.0 - abs(u_tintMode - 3.0), 0.0, 1.0);
  col = mix(col, mix(vec3(0.88, 0.24, 0.32), vec3(0.98, 0.56, 0.48), caustic), errorAmt * 0.72);

  // Subtle ambient shadow/glow halo right around the morphing edge
  float outerAura = (1.0 - alpha) * exp(-max(dist, 0.0) * 28.0);
  vec3 auraCol = mix(vec3(0.14, 0.32, 0.78), vec3(0.26, 0.74, 0.98), u_isDark);
  vec3 finalCol = mix(auraCol, col, alpha);
  float finalAlpha = clamp(alpha + outerAura * mix(0.32, 0.45, u_isDark), 0.0, 1.0);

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

/**
 * High-craft Canvas 2D fluid-caustic fallback when WebGL is unavailable on a browser.
 */
function drawFluidCanvas2D(
  ctx: CanvasRenderingContext2D,
  pxSize: number,
  t: number,
  audio: number,
  distortion: number,
  tintMode: number,
  isDark: boolean
) {
  ctx.clearRect(0, 0, pxSize, pxSize);
  const cx = pxSize / 2;
  const cy = pxSize / 2;
  const baseR = pxSize * 0.375;

  ctx.save();
  ctx.beginPath();
  const pts = 72;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const warp =
      (Math.sin(a * 3 + t * 1.6) * 0.055 +
        Math.cos(a * 5 - t * 2.1) * 0.032 +
        Math.sin(a * 2 + t * 0.9) * 0.04) *
      (0.5 + distortion + audio * 1.4);
    const r = baseR * (1 + warp + audio * 0.08);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.clip();

  const isError = tintMode > 2.5;
  const isMuted = tintMode > 1.5 && tintMode <= 2.5;
  const isThinking = tintMode > 0.6 && tintMode <= 1.5;

  const grad = ctx.createRadialGradient(
    cx - baseR * 0.32 + Math.sin(t) * baseR * 0.14,
    cy - baseR * 0.32 + Math.cos(t * 0.8) * baseR * 0.14,
    baseR * 0.08,
    cx,
    cy,
    baseR * 1.15
  );
  if (isError) {
    grad.addColorStop(0, '#FFE4E6');
    grad.addColorStop(0.45, '#FB7185');
    grad.addColorStop(1, '#9F1239');
  } else if (isMuted) {
    grad.addColorStop(0, '#F1F5F9');
    grad.addColorStop(0.5, '#94A3B8');
    grad.addColorStop(1, '#334155');
  } else {
    grad.addColorStop(0, '#F0FAFF');
    grad.addColorStop(0.28, isThinking ? '#C084FC' : '#38BDF8');
    grad.addColorStop(0.62, isThinking ? '#6366F1' : '#3B82F6');
    grad.addColorStop(1, isDark ? '#0F2958' : '#1D3E8A');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, pxSize, pxSize);

  // Swirling internal chrome caustic blobs
  for (let i = 0; i < 3; i++) {
    const bx = cx + Math.cos(t * (0.9 + i * 0.35) + i * 2.1) * baseR * 0.34;
    const by = cy + Math.sin(t * (1.1 + i * 0.25) + i * 1.7) * baseR * 0.34;
    const bg = ctx.createRadialGradient(bx, by, 2, bx, by, baseR * 0.65);
    if (i === 0) {
      bg.addColorStop(0, 'rgba(232, 121, 249, 0.62)');
      bg.addColorStop(1, 'rgba(232, 121, 249, 0)');
    } else if (i === 1) {
      bg.addColorStop(0, 'rgba(103, 232, 249, 0.72)');
      bg.addColorStop(1, 'rgba(103, 232, 249, 0)');
    } else {
      bg.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
      bg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, pxSize, pxSize);
  }

  // Crisp sapphire/chrome rim
  ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.7)' : 'rgba(29, 78, 216, 0.62)';
  ctx.lineWidth = Math.max(2, pxSize * 0.015);
  ctx.stroke();
  ctx.restore();
}

const HAS_ANIMATED = Boolean(
  Animated && typeof Animated.Value === 'function' && Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Real-time Fluid Iridescent Liquid Chrome Orb.
 * - Web/PWA: 60fps active / 30fps idle WebGL fragment shader (with Canvas 2D fluid fallback),
 *   pauses automatically when document is hidden, respects reduced-motion.
 * - Native / SSR: smooth Animated SVG Liquid Chrome sphere.
 */
export const LiveVoiceOrb: React.FC<LiveVoiceOrbProps> = ({
  size = 220,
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

  // WebGL / Canvas 2D real-time shader loop (Web/PWA)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.75 : 2);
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
              u_distortion: gl.getUniformLocation(program, 'u_distortion'),
              u_ripple: gl.getUniformLocation(program, 'u_ripple'),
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
    let simTime = 0.4;
    let lastFrameTs = performance.now();
    let curSpeed = STATE_TARGETS[stateRef.current].speed;
    let curDistortion = STATE_TARGETS[stateRef.current].distortion;
    let curRipple = STATE_TARGETS[stateRef.current].ripple;
    let curTint = STATE_TARGETS[stateRef.current].tintMode;
    let curAudio = 0;

    const renderFrame = (ts: number) => {
      const target = STATE_TARGETS[stateRef.current] || STATE_TARGETS.idle;
      const minInterval = 1000 / (compact ? Math.min(target.targetFps, 45) : target.targetFps);
      const elapsed = ts - lastFrameTs;

      if (elapsed >= minInterval - 1 || reducedMotionRef.current) {
        const dt = Math.min(0.05, Math.max(0.008, elapsed / 1000));
        lastFrameTs = ts;

        // Smoothly ease state parameters instead of abrupt switches
        const ease = 1 - Math.exp(-dt * 4.5);
        curSpeed += (target.speed - curSpeed) * ease;
        curDistortion += (target.distortion - curDistortion) * ease;
        curRipple += (target.ripple - curRipple) * ease;
        curTint += (target.tintMode - curTint) * ease;
        curAudio += (Math.max(0, Math.min(1, audioRef.current)) - curAudio) * (1 - Math.exp(-dt * 12));

        if (!reducedMotionRef.current) {
          simTime += dt * (curSpeed + curAudio * 1.45);
        }

        if (gl && program) {
          gl.viewport(0, 0, pxSize, pxSize);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(program);
          gl.uniform1f(uniforms.u_time, simTime);
          gl.uniform1f(uniforms.u_audio, curAudio);
          gl.uniform1f(uniforms.u_distortion, curDistortion);
          gl.uniform1f(uniforms.u_ripple, curRipple);
          gl.uniform1f(uniforms.u_tintMode, curTint);
          gl.uniform1f(uniforms.u_isDark, isDarkRef.current ? 1.0 : 0.0);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        } else if (ctx2d) {
          drawFluidCanvas2D(
            ctx2d,
            pxSize,
            simTime,
            curAudio,
            curDistortion,
            curTint,
            isDarkRef.current
          );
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

  // Native / non-web fallback animations
  const breathe = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;
  const levelAnim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null).current;

  useEffect(() => {
    if (Platform.OS === 'web' || !HAS_ANIMATED || !breathe || reducedMotion) return;
    const duration = state === 'speaking' ? 950 : state === 'listening' ? 1400 : 2600;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [state, reducedMotion, breathe]);

  useEffect(() => {
    if (Platform.OS === 'web' || !HAS_ANIMATED || !levelAnim || reducedMotion) return;
    Animated.timing(levelAnim, {
      toValue: Math.max(0, Math.min(1, audioLevel)),
      duration: 90,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [audioLevel, reducedMotion, levelAnim]);

  // Web renders the real-time 60fps/30fps fluid shader canvas directly
  if (Platform.OS === 'web') {
    const shadowFilter = isDark
      ? 'drop-shadow(0 18px 34px rgba(56, 189, 248, 0.32))'
      : 'drop-shadow(0 18px 32px rgba(29, 78, 216, 0.28))';

    return (
      <View
        testID={testID}
        style={[
          styles.wrapper,
          {
            width: size,
            height: size,
          },
        ]}
      >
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

  // Native & Node-test fallback
  const uid = `orb_${Math.round(size)}`;
  const orbScale =
    HAS_ANIMATED && breathe && levelAnim && !reducedMotion
      ? Animated.add(
          breathe.interpolate({
            inputRange: [0, 1],
            outputRange: [0.96, state === 'speaking' ? 1.07 : 1.03],
          }),
          levelAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 0.1],
          })
        )
      : 1;

  return (
    <View testID={testID} style={[styles.wrapper, { width: size, height: size }]}>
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
              <RadialGradient id={`${uid}_base`} cx="34%" cy="28%" r="72%">
                <Stop offset="0%" stopColor="#F0FAFF" stopOpacity="0.98" />
                <Stop offset="30%" stopColor="#38BDF8" stopOpacity="0.94" />
                <Stop offset="66%" stopColor="#6366F1" stopOpacity="0.96" />
                <Stop offset="100%" stopColor={isDark ? '#0F2958' : '#1D3E8A'} stopOpacity="0.98" />
              </RadialGradient>
            </Defs>
            <Circle cx="110" cy="110" r="100" fill={`url(#${uid}_base)`} />
            <Path
              d="M42 96 C66 44, 138 34, 174 80 C192 106, 172 158, 126 174 C82 188, 44 162, 42 120 Z"
              fill="rgba(224, 242, 254, 0.28)"
            />
            <Ellipse
              cx="80"
              cy="64"
              rx="42"
              ry="22"
              transform="rotate(-22 80 64)"
              fill="rgba(255, 255, 255, 0.62)"
            />
            <Circle
              cx="110"
              cy="110"
              r="99"
              fill="none"
              stroke={isDark ? 'rgba(186, 230, 253, 0.72)' : 'rgba(29, 78, 216, 0.68)'}
              strokeWidth="2.5"
            />
          </Svg>
        </Animated.View>
      ) : (
        <View
          style={[
            styles.orbShell,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: isDark ? '#38BDF8' : '#1D4ED8',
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
