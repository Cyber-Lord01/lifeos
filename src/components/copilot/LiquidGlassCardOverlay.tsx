import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import * as RN from 'react-native';
import { CheckCircle2, ChevronRight, Sparkles, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

let OptionalBlurView: React.ComponentType<{
  intensity?: number;
  tint?: 'light' | 'dark' | 'default';
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}> | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const blurMod = require('expo-blur');
  if (blurMod && typeof blurMod.BlurView === 'function') {
    OptionalBlurView = blurMod.BlurView;
  }
} catch {
  OptionalBlurView = null;
}

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.Value.prototype?.interpolate === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface LiquidGlassCardOverlayProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  badgeLabel?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testID?: string;
}

/**
 * Ultra-transparent Apple Liquid Glass floating pop-up sheet for Copilot AI cards.
 * Springs smoothly over the dimmed/blurred chat once Copilot finishes streaming text.
 * Uses an in-tree absolute overlay (not a disconnected native Modal) so keyboard,
 * animations, and automated tests all remain seamlessly connected.
 */
export const LiquidGlassCardOverlay: React.FC<LiquidGlassCardOverlayProps> = ({
  visible,
  title,
  subtitle,
  badgeLabel = 'Copilot Card',
  onClose,
  children,
  footer,
  testID = 'copilot-liquid-glass-popup',
}) => {
  const winH: number =
    typeof RN.useWindowDimensions === 'function'
      ? RN.useWindowDimensions().height
      : 800;
  const maxSheetH = Math.max(320, Math.round(winH * 0.82));
  const { colors, fonts, isDark, prefersReducedMotion } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const anim = useRef(HAS_ANIMATED ? new Animated.Value(visible ? 1 : 0) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
      setMounted(visible);
      anim.current?.setValue(visible ? 1 : 0);
      return;
    }

    if (visible) {
      setMounted(true);
      Animated.spring(anim.current, {
        toValue: 1,
        stiffness: 290,
        damping: 25,
        mass: 0.82,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    } else if (mounted) {
      Animated.timing(anim.current, {
        toValue: 0,
        duration: 185,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false);
        }
      });
    }
  }, [visible, prefersReducedMotion, mounted]);

  if (!mounted) {
    return null;
  }

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;

  const glassFill = isDark
    ? 'rgba(20, 24, 34, 0.42)'
    : 'rgba(255, 255, 255, 0.42)';
  const outerRim = isDark
    ? 'rgba(255, 255, 255, 0.22)'
    : 'rgba(255, 255, 255, 0.88)';
  const innerRim = isDark
    ? 'rgba(147, 197, 253, 0.16)'
    : 'rgba(255, 255, 255, 0.65)';
  const meniscusColor = isDark
    ? 'rgba(255, 255, 255, 0.34)'
    : 'rgba(255, 255, 255, 0.96)';

  const webBackdropGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(30px) saturate(195%) brightness(1.04)',
          WebkitBackdropFilter: 'blur(30px) saturate(195%) brightness(1.04)',
          boxShadow: isDark
            ? '0 24px 64px rgba(0, 0, 0, 0.52), inset 0 1.5px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(255,255,255,0.08)'
            : '0 24px 64px rgba(15, 23, 42, 0.16), inset 0 1.5px 0 rgba(255,255,255,0.95), inset 0 -1px 0 rgba(255,255,255,0.45)',
        } as unknown as ViewStyle)
      : undefined;

  const webBackdropDim: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as unknown as ViewStyle)
      : undefined;

  const sheetBody = (
    <View
      testID={testID}
      style={[
        styles.outerBevel,
        {
          maxHeight: maxSheetH,
          borderColor: outerRim,
          backgroundColor: glassFill,
        },
        webBackdropGlass,
      ]}
    >
      {OptionalBlurView && Platform.OS !== 'web' ? (
        <OptionalBlurView
          intensity={isDark ? 55 : 65}
          tint={isDark ? 'dark' : 'light'}
          style={styles.absoluteFill}
        />
      ) : null}

      {/* Top Meniscus Specular Rim */}
      <View
        pointerEvents="none"
        style={[styles.meniscusHighlight, { backgroundColor: meniscusColor }]}
      />

      {/* Inner Chromatic Glass Bevel */}
      <View
        pointerEvents="none"
        style={[styles.innerBevel, { borderColor: innerRim }]}
      />

      {/* Grabber + Compact Glass Header */}
      <View style={styles.grabberRow}>
        <View
          style={[
            styles.grabber,
            {
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.26)'
                : 'rgba(17, 18, 20, 0.18)',
            },
          ]}
        />
      </View>

      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: isDark
                  ? 'rgba(255, 255, 255, 0.12)'
                  : 'rgba(255, 255, 255, 0.72)',
                borderColor: isDark
                  ? 'rgba(255, 255, 255, 0.16)'
                  : 'rgba(17, 18, 20, 0.08)',
              },
            ]}
          >
            <Sparkles size={11.5} color={colors.accentBlue} strokeWidth={2.2} />
            <Text
              style={[
                styles.badgeText,
                { fontFamily: fonts.semiBold, color: colors.textPrimary },
              ]}
            >
              {badgeLabel}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={[
              styles.sheetTitle,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={[
                styles.sheetSubtitle,
                { fontFamily: fonts.regular, color: colors.textSecondary },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        <Pressable
          testID={`${testID}-close`}
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Minimize card pop-up"
          style={({ pressed }) => [
            styles.closeCircle,
            {
              backgroundColor: isDark
                ? 'rgba(255, 255, 255, 0.12)'
                : 'rgba(255, 255, 255, 0.75)',
              borderColor: isDark
                ? 'rgba(255, 255, 255, 0.16)'
                : 'rgba(17, 18, 20, 0.08)',
            },
            webPointer,
            pressed && styles.pressed,
          ]}
        >
          <X size={15} color={colors.textPrimary} strokeWidth={2.2} />
        </Pressable>
      </View>

      {/* Scrollable Card Content */}
      <ScrollView
        style={styles.cardScroll}
        contentContainerStyle={styles.cardScrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {footer ? (
        <View
          testID={`${testID}-footer`}
          style={[
            styles.footer,
            {
              borderTopColor: isDark
                ? 'rgba(255,255,255,0.12)'
                : 'rgba(17,18,20,0.08)',
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );

  if (!HAS_ANIMATED || !anim.current || prefersReducedMotion) {
    return (
      <View style={styles.overlayRoot} pointerEvents="box-none">
        <Pressable
          testID={`${testID}-backdrop`}
          onPress={onClose}
          style={[
            styles.backdrop,
            {
              backgroundColor: isDark
                ? 'rgba(4, 6, 12, 0.56)'
                : 'rgba(15, 23, 42, 0.22)',
            },
            webBackdropDim,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close card pop-up"
        />
        <View style={styles.sheetPositioner} pointerEvents="box-none">
          {sheetBody}
        </View>
      </View>
    );
  }

  const translateY = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [44, 0],
  });
  const scale = anim.current.interpolate({
    inputRange: [0, 1],
    outputRange: [0.93, 1],
  });

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <Animated.View
        style={[
          styles.absoluteFill,
          { opacity: anim.current },
        ]}
      >
        <Pressable
          testID={`${testID}-backdrop`}
          onPress={onClose}
          style={[
            styles.backdrop,
            {
              backgroundColor: isDark
                ? 'rgba(4, 6, 12, 0.56)'
                : 'rgba(15, 23, 42, 0.22)',
            },
            webBackdropDim,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Close card pop-up"
        />
      </Animated.View>

      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.sheetPositioner,
          {
            opacity: anim.current,
            transform: [{ translateY }, { scale }],
          },
        ]}
      >
        {sheetBody}
      </Animated.View>
    </View>
  );
};

export interface LiquidGlassCardChipProps {
  label: string;
  statusText?: string;
  isCompleted?: boolean;
  onPress: () => void;
  testID?: string;
}

/**
 * Compact inline Liquid Glass chip left beneath the assistant message so the user
 * can always reopen the floating Liquid Glass card or view its final state.
 */
export const LiquidGlassCardChip: React.FC<LiquidGlassCardChipProps> = ({
  label,
  statusText,
  isCompleted = false,
  onPress,
  testID,
}) => {
  const { colors, fonts, isDark } = useTheme();
  const webGlassChip: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          cursor: 'pointer',
          backdropFilter: 'blur(18px) saturate(180%)',
          WebkitBackdropFilter: 'blur(18px) saturate(180%)',
          transitionProperty: 'transform, opacity, border-color',
          transitionDuration: '150ms',
        } as unknown as ViewStyle)
      : undefined;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open ${label}`}
      style={({ pressed }) => [
        styles.chipOuter,
        {
          backgroundColor: isDark
            ? 'rgba(255, 255, 255, 0.08)'
            : 'rgba(255, 255, 255, 0.62)',
          borderColor: isDark
            ? 'rgba(255, 255, 255, 0.18)'
            : 'rgba(255, 255, 255, 0.92)',
        },
        webGlassChip,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.chipLeft}>
        {isCompleted ? (
          <CheckCircle2 size={15} color={colors.success} strokeWidth={2.2} />
        ) : (
          <Sparkles size={14.5} color={colors.accentBlue} strokeWidth={2.2} />
        )}
        <View style={styles.chipTextCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.chipLabel,
              { fontFamily: fonts.semiBold, color: colors.textPrimary },
            ]}
          >
            {label}
          </Text>
          {statusText ? (
            <Text
              numberOfLines={1}
              style={[
                styles.chipStatus,
                {
                  fontFamily: fonts.medium,
                  color: isCompleted ? colors.success : colors.textMuted,
                },
              ]}
            >
              {statusText}
            </Text>
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.chipOpenPill,
          {
            backgroundColor: isDark
              ? 'rgba(255, 255, 255, 0.12)'
              : 'rgba(17, 18, 20, 0.07)',
          },
        ]}
      >
        <Text
          style={[
            styles.chipOpenText,
            { fontFamily: fonts.semiBold, color: colors.textPrimary },
          ]}
        >
          Open
        </Text>
        <ChevronRight size={12.5} color={colors.textPrimary} strokeWidth={2.3} />
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 75,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  absoluteFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdrop: {
    flex: 1,
  },
  sheetPositioner: {
    width: '100%',
    maxWidth: 520,
    paddingHorizontal: 14,
    paddingBottom: 18,
  },
  outerBevel: {
    borderRadius: 30,
    borderWidth: 1.4,
    overflow: 'hidden',
    position: 'relative',
  },
  innerBevel: {
    position: 'absolute',
    top: 1,
    left: 1,
    right: 1,
    bottom: 1,
    borderRadius: 28.5,
    borderWidth: 0.75,
  },
  meniscusHighlight: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 1.5,
    borderRadius: 1,
    zIndex: 3,
  },
  grabberRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 9999,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 10,
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
    marginBottom: 2,
  },
  badgeText: {
    fontSize: 11,
    lineHeight: 14,
  },
  sheetTitle: {
    fontSize: 16.5,
    lineHeight: 21,
    letterSpacing: -0.25,
  },
  sheetSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  closeCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardScroll: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 0,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  cardScrollContent: {
    paddingHorizontal: 14,
    paddingBottom: 18,
  },
  chipOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 18,
    borderWidth: 1.2,
    paddingVertical: 10,
    paddingHorizontal: 13,
    marginTop: 10,
    gap: 10,
  },
  chipLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
    minWidth: 0,
  },
  chipTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  chipLabel: {
    fontSize: 13.5,
    lineHeight: 18,
  },
  chipStatus: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  chipOpenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
  },
  chipOpenText: {
    fontSize: 12,
    lineHeight: 15,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.96 }],
  },
});
