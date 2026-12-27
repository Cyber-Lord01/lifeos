import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  SkipForward,
  X,
} from 'lucide-react-native';
import { BorderRadius, Colors, Fonts as FontFamily, Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeColors } from '../../constants/designTokens';
import {
  AIApprovalAnswersMap,
  AIApprovalPromptState,
  MAX_APPROVAL_TEXT_LENGTH,
  validateAllApprovalAnswers,
  validateApprovalQuestionAnswer,
} from '../../utils/aiCards';

const DARK_TEXT_PRIMARY = '#F8FAFC';
const DARK_TEXT_SECONDARY = '#CBD5E1';
const DARK_TEXT_MUTED = '#94A3B8';

export interface AIApprovalCardProps {
  messageId: string;
  approvalPrompt: AIApprovalPromptState;
  isBusy?: boolean;
  onSubmit?: (
    messageId: string,
    approvalId: string,
    answers: AIApprovalAnswersMap
  ) => void;
  onDismiss?: (messageId: string, approvalId: string) => void;
}

export const AIApprovalCard: React.FC<AIApprovalCardProps> = ({
  messageId,
  approvalPrompt,
  isBusy = false,
  onSubmit,
  onDismiss,
}) => {
  const { colors, fonts, radii } = useTheme();
  const styles = useMemo(
    () => createStyles(colors, fonts, radii),
    [colors, fonts, radii]
  );
  const [stepIndex, setStepIndex] = useState<number>(() =>
    Math.max(0, Math.min(approvalPrompt.currentStepIndex, approvalPrompt.questions.length - 1))
  );
  const [answers, setAnswers] = useState<AIApprovalAnswersMap>(
    () => ({ ...(approvalPrompt.answers ?? {}) })
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  const stepFadeAnim = useRef(new Animated.Value(1)).current;
  const prevPromptIdRef = useRef(approvalPrompt.id);
  const prevStepRef = useRef(stepIndex);

  useEffect(() => {
    let mounted = true;
    if (AccessibilityInfo && typeof AccessibilityInfo.isReduceMotionEnabled === 'function') {
      AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (mounted) {
            setReducedMotion(Boolean(enabled));
          }
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, []);

  // Re-initialize only when a genuinely different approval prompt replaces this card.
  useEffect(() => {
    if (prevPromptIdRef.current !== approvalPrompt.id) {
      prevPromptIdRef.current = approvalPrompt.id;
      setAnswers({ ...(approvalPrompt.answers ?? {}) });
      setStepIndex(
        Math.max(0, Math.min(approvalPrompt.currentStepIndex, approvalPrompt.questions.length - 1))
      );
      setValidationError(null);
    }
  }, [approvalPrompt.id, approvalPrompt.answers, approvalPrompt.currentStepIndex, approvalPrompt.questions.length]);

  useEffect(() => {
    if (prevStepRef.current === stepIndex) {
      return;
    }
    prevStepRef.current = stepIndex;
    if (reducedMotion) {
      stepFadeAnim.setValue(1);
      return;
    }
    stepFadeAnim.setValue(0.35);
    const anim = Animated.timing(stepFadeAnim, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [stepIndex, reducedMotion, stepFadeAnim]);

  if (approvalPrompt.status === 'dismissed') {
    return (
      <View
        testID={`ai-approval-dismissed-${approvalPrompt.id}`}
        style={styles.dismissedContainer}
      >
        <View style={styles.dismissedRow}>
          <X size={13} color={DARK_TEXT_MUTED} />
          <Text style={styles.dismissedText}>Input prompt dismissed</Text>
        </View>
      </View>
    );
  }

  const totalSteps = approvalPrompt.questions.length;
  if (totalSteps === 0) {
    return null;
  }

  const safeStepIndex = Math.max(0, Math.min(stepIndex, totalSteps - 1));
  const currentQuestion = approvalPrompt.questions[safeStepIndex];
  const currentAnswer = answers[currentQuestion.id] ?? {};
  const isLastStep = safeStepIndex === totalSteps - 1;
  const progressPercent = Math.round(((safeStepIndex + 1) / totalSteps) * 100);

  const isSubmitting = approvalPrompt.status === 'submitting';
  const isSubmitted = approvalPrompt.status === 'submitted';
  const isError = approvalPrompt.status === 'error';
  const interactionLocked = isSubmitting || isSubmitted || isBusy;
  const liveOversizeError =
    typeof currentAnswer.text === 'string' &&
    currentAnswer.text.length > MAX_APPROVAL_TEXT_LENGTH
      ? `Please keep your response within ${MAX_APPROVAL_TEXT_LENGTH} characters.`
      : null;
  const visibleValidationError = validationError ?? liveOversizeError;

  const updateCurrentQuestionAnswer = (
    updater: (prev: AIApprovalAnswersMap[string]) => AIApprovalAnswersMap[string]
  ) => {
    if (interactionLocked) return;
    setValidationError(null);
    setAnswers((prev) => {
      const prevEntry = prev[currentQuestion.id] ?? {};
      const nextEntry = updater(prevEntry);
      return {
        ...prev,
        [currentQuestion.id]: nextEntry,
      };
    });
  };

  const handleSelectSingle = (optionId: string) => {
    updateCurrentQuestionAnswer((prev) => ({
      ...prev,
      selectedOptionIds: [optionId],
      skipped: false,
    }));
  };

  const handleToggleMulti = (optionId: string) => {
    updateCurrentQuestionAnswer((prev) => {
      const existing = new Set(prev.selectedOptionIds ?? []);
      if (existing.has(optionId)) {
        existing.delete(optionId);
      } else {
        existing.add(optionId);
      }
      return {
        ...prev,
        selectedOptionIds: Array.from(existing),
        skipped: false,
      };
    });
  };

  const handleTextChange = (text: string) => {
    const incoming = typeof text === 'string' ? text : '';
    updateCurrentQuestionAnswer((prev) => {
      const prevText = prev.text ?? '';
      let nextText: string;
      if (prevText.length > MAX_APPROVAL_TEXT_LENGTH) {
        // Allow deliberate shortening of oversized restored answers without silently
        // snapping to 500 chars on the first keystroke, while disallowing growth.
        nextText = incoming.length < prevText.length ? incoming : prevText;
      } else {
        nextText = incoming.slice(0, MAX_APPROVAL_TEXT_LENGTH);
      }
      return {
        ...prev,
        text: nextText,
        skipped: false,
      };
    });
  };

  const trySubmitAnswers = (candidateAnswers: AIApprovalAnswersMap) => {
    if (interactionLocked) return;
    const allCheck = validateAllApprovalAnswers(approvalPrompt.questions, candidateAnswers);
    if (!allCheck.valid) {
      setStepIndex(allCheck.firstInvalidIndex);
      setValidationError(allCheck.error);
      return;
    }
    onSubmit?.(messageId, approvalPrompt.id, candidateAnswers);
  };

  const handleContinueOrSubmit = () => {
    if (interactionLocked) return;
    const stepErr = validateApprovalQuestionAnswer(currentQuestion, currentAnswer);
    if (stepErr) {
      setValidationError(stepErr);
      return;
    }
    setValidationError(null);

    if (!isLastStep) {
      setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
      return;
    }
    trySubmitAnswers(answers);
  };

  const handleSkip = () => {
    if (interactionLocked || currentQuestion.required) return;
    setValidationError(null);
    const nextAnswers: AIApprovalAnswersMap = {
      ...answers,
      [currentQuestion.id]: { skipped: true },
    };
    setAnswers(nextAnswers);
    if (!isLastStep) {
      setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
      return;
    }
    trySubmitAnswers(nextAnswers);
  };

  const handleBack = () => {
    if (isSubmitting || safeStepIndex === 0) return;
    setValidationError(null);
    setStepIndex((prev) => Math.max(0, prev - 1));
  };

  return (
    <View testID={`ai-approval-card-${approvalPrompt.id}`} style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <HelpCircle size={15} color={Colors.cyanBlue} />
          <Text style={styles.cardTitle}>{approvalPrompt.title}</Text>
        </View>
        <Text testID={`ai-approval-step-counter-${approvalPrompt.id}`} style={styles.stepCounter}>
          Step {safeStepIndex + 1} of {totalSteps}
        </Text>
      </View>

      {approvalPrompt.subtitle ? (
        <Text style={styles.cardSubtitle}>{approvalPrompt.subtitle}</Text>
      ) : null}

      <View style={styles.progressTrack} accessibilityRole="progressbar">
        <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
      </View>

      {isSubmitted ? (
        <View testID={`ai-approval-submitted-${approvalPrompt.id}`} style={styles.submittedBanner}>
          <CheckCircle2 size={15} color="#34D399" />
          <Text style={styles.submittedText}>
            Preferences sent to Copilot. Wait for the confirmation card before any action runs.
          </Text>
        </View>
      ) : (
        <Animated.View style={[styles.questionBody, { opacity: stepFadeAnim }]}>
          <View style={styles.promptRow}>
            <Text style={styles.questionPrompt}>{currentQuestion.prompt}</Text>
            <Text style={styles.requirementTag}>
              {currentQuestion.required ? 'Required' : 'Optional'}
            </Text>
          </View>

          {currentQuestion.helperText ? (
            <Text style={styles.helperText}>{currentQuestion.helperText}</Text>
          ) : null}

          {(currentQuestion.type === 'single_choice' ||
            currentQuestion.type === 'multiple_choice') && (
            <View style={styles.optionsList}>
              {(currentQuestion.options ?? []).map((opt) => {
                const selectedIds = currentAnswer.selectedOptionIds ?? [];
                const isSelected = selectedIds.includes(opt.id);
                const isMulti = currentQuestion.type === 'multiple_choice';

                return (
                  <Pressable
                    key={opt.id}
                    testID={`ai-approval-option-${opt.id}`}
                    disabled={interactionLocked}
                    onPress={() =>
                      isMulti ? handleToggleMulti(opt.id) : handleSelectSingle(opt.id)
                    }
                    accessibilityRole={isMulti ? 'checkbox' : 'radio'}
                    accessibilityState={{
                      selected: isSelected,
                      checked: isSelected,
                      disabled: interactionLocked,
                    }}
                    style={[styles.optionCard, isSelected && styles.optionCardSelected]}
                  >
                    <View
                      style={[
                        isMulti ? styles.checkboxIndicator : styles.radioIndicator,
                        isSelected && styles.indicatorSelected,
                      ]}
                    >
                      {isSelected && <Check size={11} color={Colors.deepNavy} />}
                    </View>
                    <View style={styles.optionTextWrap}>
                      <Text
                        style={[styles.optionLabel, isSelected && styles.optionLabelSelected]}
                      >
                        {opt.label}
                      </Text>
                      {opt.description ? (
                        <Text style={styles.optionDescription}>{opt.description}</Text>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          {(currentQuestion.type === 'text' || currentQuestion.allowCustomText) && (
            <View style={styles.textInputSection}>
              {currentQuestion.type !== 'text' && (
                <Text style={styles.customTextLabel}>
                  {currentQuestion.customTextLabel ?? 'Additional details (optional)'}
                </Text>
              )}
              <TextInput
                testID={
                  currentQuestion.type === 'text'
                    ? 'ai-approval-text-input'
                    : 'ai-approval-custom-text-input'
                }
                editable={!interactionLocked}
                value={currentAnswer.text ?? ''}
                maxLength={
                  typeof currentAnswer.text === 'string' &&
                  currentAnswer.text.length > MAX_APPROVAL_TEXT_LENGTH
                    ? currentAnswer.text.length
                    : MAX_APPROVAL_TEXT_LENGTH
                }
                onChangeText={handleTextChange}
                placeholder={
                  currentQuestion.placeholder ??
                  currentQuestion.customTextPlaceholder ??
                  'Type your response...'
                }
                placeholderTextColor={DARK_TEXT_MUTED}
                multiline
                style={styles.textInput}
              />
            </View>
          )}

          {visibleValidationError && (
            <View
              testID={`ai-approval-validation-error-${approvalPrompt.id}`}
              style={styles.errorRow}
            >
              <AlertCircle size={14} color="#FCA5A5" />
              <Text style={styles.errorText}>{visibleValidationError}</Text>
            </View>
          )}

          {isError && approvalPrompt.errorMessage && (
            <View testID={`ai-approval-error-${approvalPrompt.id}`} style={styles.errorRow}>
              <AlertCircle size={14} color="#FCA5A5" />
              <Text style={styles.errorText}>{approvalPrompt.errorMessage}</Text>
            </View>
          )}

          <View style={styles.footerRow}>
            <View style={styles.navLeft}>
              {safeStepIndex > 0 && (
                <Pressable
                  testID="ai-approval-back"
                  disabled={isSubmitting}
                  onPress={handleBack}
                  accessibilityRole="button"
                  style={styles.secondaryButton}
                >
                  <ChevronLeft size={14} color={DARK_TEXT_SECONDARY} />
                  <Text style={styles.secondaryButtonText}>Back</Text>
                </Pressable>
              )}

              {!currentQuestion.required && (
                <Pressable
                  testID="ai-approval-skip"
                  disabled={interactionLocked}
                  onPress={handleSkip}
                  accessibilityRole="button"
                  style={styles.secondaryButton}
                >
                  <SkipForward size={13} color={DARK_TEXT_SECONDARY} />
                  <Text style={styles.secondaryButtonText}>Skip</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.navRight}>
              <Pressable
                testID={`ai-approval-dismiss-${approvalPrompt.id}`}
                disabled={isSubmitting}
                onPress={() => onDismiss?.(messageId, approvalPrompt.id)}
                accessibilityRole="button"
                style={styles.dismissButton}
              >
                <Text style={styles.dismissButtonText}>Cancel</Text>
              </Pressable>

              <Pressable
                testID={isLastStep ? 'ai-approval-submit' : 'ai-approval-continue'}
                disabled={interactionLocked}
                onPress={handleContinueOrSubmit}
                accessibilityRole="button"
                accessibilityState={{ disabled: interactionLocked }}
                style={[styles.primaryButton, interactionLocked && styles.buttonDisabled]}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color={Colors.deepNavy} />
                ) : (
                  <>
                    <Text style={styles.primaryButtonText}>
                      {isLastStep ? approvalPrompt.submitLabel ?? 'Submit to Copilot' : 'Continue'}
                    </Text>
                    {!isLastStep && <ChevronRight size={14} color={Colors.deepNavy} />}
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </Animated.View>
      )}
    </View>
  );
};

function createStyles(
  colors: ThemeColors,
  fonts: { regular: string; medium: string; semiBold: string; bold: string },
  radii: { pill: number; md: number; lg: number }
) {
  return StyleSheet.create({
    card: {
      marginTop: Spacing.sm,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfacePrimary,
      padding: 16,
      gap: 10,
    },
    dismissedContainer: {
      marginTop: Spacing.sm,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceSecondary,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    dismissedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    dismissedText: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: colors.textMuted,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flex: 1,
    },
    cardTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      color: colors.textPrimary,
      flex: 1,
    },
    stepCounter: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      color: colors.accentBlue,
    },
    cardSubtitle: {
      fontFamily: fonts.regular,
      fontSize: 12.5,
      lineHeight: 18,
      color: colors.textSecondary,
    },
    progressTrack: {
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.surfaceSecondary,
      overflow: 'hidden',
    },
    progressFill: {
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.accentBlue,
    },
    questionBody: {
      gap: 9,
      marginTop: 2,
    },
    promptRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 8,
    },
    questionPrompt: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 14,
      lineHeight: 20,
      color: colors.textPrimary,
    },
    requirementTag: {
      fontFamily: fonts.medium,
      fontSize: 11,
      color: colors.textMuted,
      paddingTop: 3,
    },
    helperText: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
    },
    optionsList: {
      gap: 7,
    },
    optionCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceSecondary,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    optionCardSelected: {
      borderColor: colors.accentBlue,
      backgroundColor: colors.blueTint,
    },
    radioIndicator: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 1.5,
      borderColor: colors.borderActive,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    checkboxIndicator: {
      width: 18,
      height: 18,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: colors.borderActive,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    indicatorSelected: {
      backgroundColor: colors.accentBlue,
      borderColor: colors.accentBlue,
    },
    optionTextWrap: {
      flex: 1,
      gap: 2,
    },
    optionLabel: {
      fontFamily: fonts.medium,
      fontSize: 13.5,
      color: colors.textPrimary,
    },
    optionLabelSelected: {
      color: colors.accentBlue,
    },
    optionDescription: {
      fontFamily: fonts.regular,
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
    },
    textInputSection: {
      gap: 5,
    },
    customTextLabel: {
      fontFamily: fonts.medium,
      fontSize: 12,
      color: colors.textSecondary,
    },
    textInput: {
      minHeight: 68,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceSecondary,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontFamily: fonts.regular,
      fontSize: 13.5,
      color: colors.textPrimary,
      textAlignVertical: 'top',
    },
    submittedBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderRadius: 12,
      backgroundColor: colors.successTint,
      borderWidth: 1,
      borderColor: colors.success,
      paddingHorizontal: 10,
      paddingVertical: 9,
    },
    submittedText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 18,
      color: colors.success,
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: 12,
      backgroundColor: colors.dangerTint,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    errorText: {
      flex: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      color: colors.danger,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 4,
    },
    navLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    navRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginLeft: 'auto',
    },
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: radii.pill,
      backgroundColor: colors.accentCyan,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    buttonDisabled: {
      opacity: 0.55,
    },
    primaryButtonText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.onAccentCyan,
    },
    secondaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceSecondary,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },
    secondaryButtonText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.textPrimary,
    },
    dismissButton: {
      paddingHorizontal: 9,
      paddingVertical: 7,
    },
    dismissButtonText: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.textMuted,
    },
  });
}
