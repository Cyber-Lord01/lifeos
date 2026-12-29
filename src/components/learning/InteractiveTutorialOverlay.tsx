import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import * as RN from 'react-native';
import * as SafeAreaContext from 'react-native-safe-area-context';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { SpotlightRect, useLearning } from '../../context/LearningContext';
import { getTutorialModuleById } from '../../data/learningContent';
import {
  TutorialSandboxCard,
  TutorialSandboxState,
  createInitialSandboxState,
} from './TutorialSandboxCard';

const HAS_ANIMATED = Boolean(
  Animated &&
    typeof Animated.Value === 'function' &&
    typeof Animated.spring === 'function' &&
    Animated.View
);
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export const InteractiveTutorialOverlay: React.FC = () => {
  const { colors, fonts, isDark, prefersReducedMotion, motionDuration } = useTheme();
  const {
    progress,
    completionBanner,
    measureTargetByIds,
    nextStep,
    previousStep,
    skipTutorial,
    startTutorial,
    openHelpCentre,
    dismissCompletionBanner,
  } = useLearning();

  const insets =
    typeof SafeAreaContext.useSafeAreaInsets === 'function'
      ? SafeAreaContext.useSafeAreaInsets()
      : { top: 0, bottom: 0, left: 0, right: 0 };

  const dims =
    typeof RN.useWindowDimensions === 'function'
      ? RN.useWindowDimensions()
      : { width: 390, height: 844 };

  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [sandboxState, setSandboxState] = useState<TutorialSandboxState>(() =>
    createInitialSandboxState()
  );
  const anim = useRef(HAS_ANIMATED ? new Animated.Value(0) : null);

  const activeTutorialId = progress.activeTutorialId;
  const activeModule = activeTutorialId ? getTutorialModuleById(activeTutorialId) : null;
  const currentStepIndex = activeTutorialId
    ? Math.min(
        progress.modules[activeTutorialId]?.currentStepIndex ?? 0,
        Math.max(0, (activeModule?.steps.length ?? 1) - 1)
      )
    : 0;
  const currentStep = activeModule ? activeModule.steps[currentStepIndex] : null;

  // Reset isolated sandbox whenever the active tutorial changes or closes
  useEffect(() => {
    setSandboxState(createInitialSandboxState());
  }, [activeTutorialId]);

  // Listen to keyboard height so tutorial cards stay visible on Android/iOS
  useEffect(() => {
    if (!Keyboard || typeof Keyboard.addListener !== 'function') return;
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardHeight(e?.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub?.remove?.();
      hideSub?.remove?.();
    };
  }, []);

  const refreshSpotlight = useCallback(async () => {
    if (!currentStep?.targetIds || currentStep.targetIds.length === 0) {
      setSpotlight(null);
      return false;
    }
    const raw = await measureTargetByIds(currentStep.targetIds);
    if (!raw || raw.width <= 0 || raw.height <= 0) {
      return false;
    }
    const pad = currentStep.padding ?? 8;
    const x = Math.max(4, raw.x - pad);
    const y = Math.max(4, raw.y - pad);
    const width = Math.min(Math.max(24, dims.width - x - 4), raw.width + pad * 2);
    const height = Math.min(Math.max(24, dims.height - y - 4), raw.height + pad * 2);
    setSpotlight({ x, y, width, height });
    return true;
  }, [currentStep, measureTargetByIds, dims.width, dims.height]);

  useEffect(() => {
    if (!activeTutorialId || !currentStep) {
      setSpotlight(null);
      return;
    }

    setSpotlight(null);

    if (HAS_ANIMATED && anim.current) {
      if (prefersReducedMotion) {
        anim.current.setValue(1);
      } else {
        anim.current.setValue(0);
        Animated.timing(anim.current, {
          toValue: 1,
          duration: motionDuration(200),
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }
    }

    if (!currentStep.targetIds || currentStep.targetIds.length === 0) {
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 12;

    const runMeasure = async () => {
      if (cancelled) return;
      attempts += 1;
      const found = await refreshSpotlight();
      if (!cancelled && found && attempts >= 3) {
        clearInterval(timer);
      } else if (attempts >= maxAttempts) {
        clearInterval(timer);
      }
    };

    void runMeasure();
    const timer = setInterval(() => {
      void runMeasure();
    }, 85);

    const handleResize = () => {
      void refreshSpotlight();
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize);
    }

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize);
      }
    };
  }, [activeTutorialId, currentStep, refreshSpotlight, prefersReducedMotion, motionDuration]);

  const updateSandbox = useCallback((patch: Partial<TutorialSandboxState>) => {
    setSandboxState((prev) => ({ ...prev, ...patch }));
  }, []);

  if (!activeTutorialId && !completionBanner) return null;

  const webPointer: ViewStyle | undefined =
    Platform.OS === 'web' ? ({ cursor: 'pointer' } as ViewStyle) : undefined;
  const glassFill = isDark ? 'rgba(21, 23, 27, 0.90)' : 'rgba(251, 251, 253, 0.92)';
  const glassBorder = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.10)';
  const webGlass: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(26px) saturate(190%)',
          WebkitBackdropFilter: 'blur(26px) saturate(190%)',
          boxShadow: isDark
            ? '0 22px 54px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255,255,255,0.16)'
            : '0 22px 54px rgba(15, 23, 42, 0.24), inset 0 1px 0 rgba(255,255,255,0.98)',
        } as unknown as ViewStyle)
      : undefined;

  // Completion card view
  if (completionBanner) {
    const doneMod = getTutorialModuleById(completionBanner.moduleId);
    const nextMod = completionBanner.nextModuleId
      ? getTutorialModuleById(completionBanner.nextModuleId)
      : null;

    return (
      <View
        testID="interactive-tutorial-overlay"
        style={[
          styles.centeredBackdrop,
          {
            backgroundColor: colors.overlayBackdrop,
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
            paddingHorizontal: 16,
          },
        ]}
      >
        <View
          testID="tutorial-completion-card"
          style={[
            styles.completionCard,
            { backgroundColor: glassFill, borderColor: glassBorder },
            webGlass,
          ]}
        >
          <View style={[styles.completionIcon, { backgroundColor: colors.successTint }]}>
            <CheckCircle2 size={28} color={colors.success} strokeWidth={2.2} />
          </View>
          <Text
            style={[
              styles.completionTitle,
              { fontFamily: fonts.bold, color: colors.textPrimary },
            ]}
          >
            {doneMod.title} Complete
          </Text>
          <Text
            style={[
              styles.completionDesc,
              { fontFamily: fonts.regular, color: colors.textSecondary },
            ]}
          >
            Nice work! You can replay this guide anytime from the ? Help Centre. No practice sandbox entries were saved to your account.
          </Text>

          <View style={styles.completionActions}>
            {nextMod ? (
              <Pressable
                testID="tutorial-next-guide-btn"
                onPress={() => startTutorial(nextMod.id, { resume: true })}
                accessibilityRole="button"
                accessibilityLabel={`Start next guide: ${nextMod.title}`}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: colors.accentCyan },
                  webPointer,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                  ]}
                >
                  Next Guide: {nextMod.shortTitle}
                </Text>
                <ArrowRight size={15} color={colors.onAccentCyan} strokeWidth={2.3} />
              </Pressable>
            ) : null}

            <View style={styles.completionRow}>
              <Pressable
                testID="tutorial-open-help-btn"
                onPress={() => openHelpCentre({ tab: 'guides' })}
                accessibilityRole="button"
                accessibilityLabel="Open Help Centre"
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    flex: 1,
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.borderSubtle,
                  },
                  webPointer,
                  pressed && styles.pressed,
                ]}
              >
                <BookOpen size={14} color={colors.textPrimary} strokeWidth={2.1} />
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { fontFamily: fonts.medium, color: colors.textPrimary },
                  ]}
                >
                  Help Centre
                </Text>
              </Pressable>
              <Pressable
                testID="tutorial-completion-done-btn"
                onPress={dismissCompletionBanner}
                accessibilityRole="button"
                accessibilityLabel="Finish"
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    flex: 1,
                    backgroundColor: nextMod ? colors.surfaceSecondary : colors.accentCyan,
                    borderColor: nextMod ? colors.borderSubtle : colors.accentCyan,
                  },
                  webPointer,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    {
                      fontFamily: fonts.semiBold,
                      color: nextMod ? colors.textPrimary : colors.onAccentCyan,
                    },
                  ]}
                >
                  Done
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    );
  }

  if (!activeModule || !currentStep) return null;

  const totalSteps = activeModule.steps.length;
  const isFirst = currentStepIndex === 0;
  const isLast = currentStepIndex >= totalSteps - 1;
  const hasPractice = Boolean(currentStep.practiceKind);
  const scrimColor = isDark ? 'rgba(0, 0, 0, 0.64)' : 'rgba(10, 12, 18, 0.56)';

  const safeTop = Math.max(insets.top, 12);
  const safeBottom = Math.max(insets.bottom, 12) + keyboardHeight;
  const usableHeight = Math.max(260, dims.height - safeTop - safeBottom);
  const cardWidth = Math.min(400, Math.max(260, dims.width - 28));
  const cardLeft = Math.max(14, (dims.width - cardWidth) / 2);

  // Determine vertical placement without covering the highlighted element
  const estCardHeight = hasPractice ? 360 : 210;
  const spaceBelow = spotlight ? dims.height - safeBottom - (spotlight.y + spotlight.height) : 0;
  const spaceAbove = spotlight ? spotlight.y - safeTop : 0;

  let placeMode: 'below' | 'above' | 'center' = 'center';
  let cardTop = safeTop + Math.max(8, (usableHeight - estCardHeight) / 2);

  if (spotlight && !hasPractice) {
    if (spaceBelow >= 210) {
      placeMode = 'below';
      cardTop = Math.min(
        dims.height - safeBottom - 200,
        spotlight.y + spotlight.height + 12
      );
    } else if (spaceAbove >= 210) {
      placeMode = 'above';
      cardTop = Math.max(safeTop, spotlight.y - estCardHeight - 12);
    } else {
      placeMode = 'center';
      cardTop = safeTop + Math.max(8, (usableHeight - estCardHeight) / 2);
    }
  }

  const maxCardHeight =
    placeMode === 'below' && spotlight
      ? Math.max(180, dims.height - safeBottom - cardTop - 8)
      : placeMode === 'above' && spotlight
        ? Math.max(180, spotlight.y - safeTop - 16)
        : Math.max(240, usableHeight - 16);

  const targetCenterX = spotlight ? spotlight.x + spotlight.width / 2 : dims.width / 2;
  const arrowLeft = Math.max(20, Math.min(cardWidth - 36, targetCenterX - cardLeft - 8));

  const webSpotlightRing: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          boxShadow: `0 0 0 3px ${colors.accentBlue}, 0 0 24px rgba(59, 130, 246, 0.42)`,
          cursor: 'pointer',
        } as unknown as ViewStyle)
      : undefined;

  const cardBody = (
    <View
      style={[
        styles.tooltipWrap,
        {
          top: cardTop,
          left: cardLeft,
          width: cardWidth,
        },
      ]}
    >
      {spotlight && placeMode === 'below' ? (
        <View
          style={[
            styles.arrowUp,
            { marginLeft: arrowLeft, borderBottomColor: glassBorder },
          ]}
        />
      ) : null}

      <View
        style={[
          styles.card,
          {
            backgroundColor: glassFill,
            borderColor: glassBorder,
            maxHeight: maxCardHeight,
          },
          webGlass,
        ]}
      >
        {/* Header: Module Name + Step Counter + Skip */}
        <View style={styles.headerRow}>
          <View style={styles.metaRow}>
            <View style={[styles.modulePill, { backgroundColor: colors.blueTint }]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.modulePillText,
                  { fontFamily: fonts.semiBold, color: colors.accentBlue },
                ]}
              >
                {activeModule.shortTitle}
              </Text>
            </View>
            <Text
              testID="tutorial-step-counter"
              style={[
                styles.stepCounter,
                { fontFamily: fonts.medium, color: colors.textMuted },
              ]}
            >
              Step {currentStepIndex + 1} of {totalSteps}
            </Text>
          </View>

          <Pressable
            testID="tutorial-skip-btn"
            onPress={skipTutorial}
            accessibilityRole="button"
            accessibilityLabel="Skip tutorial"
            hitSlop={10}
            style={({ pressed }) => [
              styles.skipBtn,
              webPointer,
              pressed && styles.pressed,
            ]}
          >
            <Text
              style={[
                styles.skipText,
                { fontFamily: fonts.medium, color: colors.textMuted },
              ]}
            >
              Skip
            </Text>
            <X size={13} color={colors.textMuted} strokeWidth={2.2} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollInner}
        >
          <Text
            style={[
              styles.title,
              { fontFamily: fonts.bold, color: colors.textPrimary },
            ]}
          >
            {currentStep.title}
          </Text>
          <Text
            style={[
              styles.description,
              { fontFamily: fonts.regular, color: colors.textSecondary },
            ]}
          >
            {currentStep.description}
          </Text>

          {currentStep.practiceKind ? (
            <TutorialSandboxCard
              kind={currentStep.practiceKind}
              state={sandboxState}
              onChange={updateSandbox}
            />
          ) : null}

          <View
            style={[
              styles.hintBar,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)',
              },
            ]}
          >
            <Text
              style={[
                styles.hintText,
                { fontFamily: fonts.medium, color: colors.textSecondary },
              ]}
            >
              {currentStep.actionHint}
            </Text>
          </View>
        </ScrollView>

        {/* Footer: Dots + Prev + Next/Finish */}
        <View style={[styles.footerRow, { borderTopColor: colors.borderSubtle }]}>
          <View style={styles.dotsRow}>
            {activeModule.steps.map((s, idx) => (
              <View
                key={s.id}
                style={[
                  styles.dot,
                  {
                    width: idx === currentStepIndex ? 16 : 6,
                    backgroundColor:
                      idx === currentStepIndex
                        ? colors.accentBlue
                        : idx < currentStepIndex
                          ? colors.success
                          : colors.borderActive,
                  },
                ]}
              />
            ))}
          </View>

          <View style={styles.navBtns}>
            {!isFirst ? (
              <Pressable
                testID="tutorial-prev-btn"
                onPress={previousStep}
                accessibilityRole="button"
                accessibilityLabel="Previous step"
                style={({ pressed }) => [
                  styles.prevBtn,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.borderSubtle,
                  },
                  webPointer,
                  pressed && styles.pressed,
                ]}
              >
                <ArrowLeft size={15} color={colors.textPrimary} strokeWidth={2.2} />
              </Pressable>
            ) : null}

            <Pressable
              testID="tutorial-next-btn"
              onPress={nextStep}
              accessibilityRole="button"
              accessibilityLabel={isLast ? 'Finish guide' : 'Next step'}
              style={({ pressed }) => [
                styles.nextBtn,
                { backgroundColor: colors.accentCyan },
                webPointer,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.nextLabel,
                  { fontFamily: fonts.semiBold, color: colors.onAccentCyan },
                ]}
              >
                {isLast ? 'Finish' : 'Next'}
              </Text>
              {isLast ? (
                <Check size={14} color={colors.onAccentCyan} strokeWidth={2.4} />
              ) : (
                <ArrowRight size={14} color={colors.onAccentCyan} strokeWidth={2.4} />
              )}
            </Pressable>
          </View>
        </View>
      </View>

      {spotlight && placeMode === 'above' ? (
        <View
          style={[
            styles.arrowDown,
            { marginLeft: arrowLeft, borderTopColor: glassBorder },
          ]}
        />
      ) : null}
    </View>
  );

  return (
    <View
      testID="interactive-tutorial-overlay"
      style={styles.overlayRoot}
      pointerEvents="box-none"
    >
      {/* 4-panel scrim leaves highlighted element 100% sharp & blocks accidental background taps */}
      {spotlight && !hasPractice ? (
        <>
          <Pressable
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: 0,
                left: 0,
                right: 0,
                height: Math.max(0, spotlight.y),
              },
            ]}
            accessibilityLabel="Tutorial backdrop"
          />
          <Pressable
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: spotlight.y + spotlight.height,
                left: 0,
                right: 0,
                bottom: 0,
              },
            ]}
            accessibilityLabel="Tutorial backdrop"
          />
          <Pressable
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: spotlight.y,
                left: 0,
                width: Math.max(0, spotlight.x),
                height: spotlight.height,
              },
            ]}
            accessibilityLabel="Tutorial backdrop"
          />
          <Pressable
            style={[
              styles.scrimPanel,
              {
                backgroundColor: scrimColor,
                top: spotlight.y,
                left: spotlight.x + spotlight.width,
                right: 0,
                height: spotlight.height,
              },
            ]}
            accessibilityLabel="Tutorial backdrop"
          />
          <Pressable
            testID="tutorial-spotlight-ring"
            onPress={nextStep}
            accessibilityRole="button"
            accessibilityLabel={`Highlighted: ${currentStep.title}. Tap to continue.`}
            style={[
              styles.spotlightRing,
              {
                top: spotlight.y,
                left: spotlight.x,
                width: spotlight.width,
                height: spotlight.height,
                borderRadius: currentStep.borderRadius ?? 20,
                borderColor: colors.accentBlue,
              },
              webSpotlightRing,
            ]}
          />
        </>
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: scrimColor },
          ]}
        />
      )}

      {HAS_ANIMATED && anim.current && !prefersReducedMotion ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: anim.current,
              transform: [
                {
                  translateY: anim.current.interpolate({
                    inputRange: [0, 1],
                    outputRange: [8, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {cardBody}
        </Animated.View>
      ) : (
        cardBody
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFill,
    zIndex: 9995,
    elevation: 9995,
  },
  centeredBackdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 9995,
    elevation: 9995,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrimPanel: {
    position: 'absolute',
  },
  spotlightRing: {
    position: 'absolute',
    borderWidth: 2.5,
    backgroundColor: 'transparent',
  },
  tooltipWrap: {
    position: 'absolute',
  },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  modulePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  modulePillText: {
    fontSize: 11,
  },
  stepCounter: {
    fontSize: 11.5,
  },
  skipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  skipText: {
    fontSize: 12.5,
  },
  scrollInner: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },
  title: {
    fontSize: 16.5,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  description: {
    fontSize: 13,
    lineHeight: 19,
  },
  hintBar: {
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  hintText: {
    fontSize: 12,
    lineHeight: 17,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderTopWidth: 1,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  navBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  prevBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
  },
  nextLabel: {
    fontSize: 12.5,
  },
  arrowUp: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderBottomWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginBottom: -1,
  },
  arrowDown: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginTop: -1,
  },
  completionCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 26,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 12,
  },
  completionIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completionTitle: {
    fontSize: 20,
    lineHeight: 26,
    textAlign: 'center',
  },
  completionDesc: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  completionActions: {
    width: '100%',
    gap: 10,
    marginTop: 4,
  },
  completionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 999,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 14,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    fontSize: 13,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.97 }],
  },
});
