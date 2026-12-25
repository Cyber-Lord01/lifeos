import React, { useEffect, useRef, useState } from 'react';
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

const styles = StyleSheet.create({
  card: {
    marginTop: Spacing.sm,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
    backgroundColor: 'rgba(13, 23, 42, 0.94)',
    padding: Spacing.md,
    gap: Spacing.xs + 3,
  },
  dismissedContainer: {
    marginTop: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs + 2,
  },
  dismissedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dismissedText: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: DARK_TEXT_MUTED,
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
    fontFamily: FontFamily.semiBold,
    fontSize: 14.5,
    color: DARK_TEXT_PRIMARY,
    flex: 1,
  },
  stepCounter: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11.5,
    color: Colors.cyanBlue,
  },
  cardSubtitle: {
    fontFamily: FontFamily.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: DARK_TEXT_SECONDARY,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(148, 163, 184, 0.2)',
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.cyanBlue,
  },
  questionBody: {
    gap: Spacing.xs + 3,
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
    fontFamily: FontFamily.medium,
    fontSize: 14,
    lineHeight: 20,
    color: DARK_TEXT_PRIMARY,
  },
  requirementTag: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    color: DARK_TEXT_MUTED,
    paddingTop: 3,
  },
  helperText: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 17,
    color: DARK_TEXT_MUTED,
  },
  optionsList: {
    gap: 7,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  optionCardSelected: {
    borderColor: Colors.cyanBlue,
    backgroundColor: 'rgba(56, 189, 248, 0.13)',
  },
  radioIndicator: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: DARK_TEXT_MUTED,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxIndicator: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: DARK_TEXT_MUTED,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  indicatorSelected: {
    backgroundColor: Colors.cyanBlue,
    borderColor: Colors.cyanBlue,
  },
  optionTextWrap: {
    flex: 1,
    gap: 2,
  },
  optionLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 13.5,
    color: DARK_TEXT_PRIMARY,
  },
  optionLabelSelected: {
    color: Colors.cyanBlue,
  },
  optionDescription: {
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 17,
    color: DARK_TEXT_MUTED,
  },
  textInputSection: {
    gap: 5,
  },
  customTextLabel: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: DARK_TEXT_SECONDARY,
  },
  textInput: {
    minHeight: 68,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontFamily: FontFamily.regular,
    fontSize: 13.5,
    color: DARK_TEXT_PRIMARY,
    textAlignVertical: 'top',
  },
  submittedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: BorderRadius.sm,
    backgroundColor: 'rgba(52, 211, 153, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.25)',
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  submittedText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#A7F3D0',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: BorderRadius.sm,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.28)',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  errorText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12,
    color: '#FCA5A5',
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
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.cyanBlue,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  primaryButtonText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    color: Colors.deepNavy,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  secondaryButtonText: {
    fontFamily: FontFamily.medium,
    fontSize: 12.5,
    color: DARK_TEXT_SECONDARY,
  },
  dismissButton: {
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  dismissButtonText: {
    fontFamily: FontFamily.medium,
    fontSize: 12.5,
    color: DARK_TEXT_MUTED,
  },
});
