export type AIRecommendationCategory =
  | 'calendar'
  | 'finance'
  | 'tasks'
  | 'focus'
  | 'wellness'
  | 'general';

export type AIRecommendationActionMode = 'accept' | 'configure';

export type AIRecommendationStatus =
  | 'idle'
  | 'submitting'
  | 'proposed'
  | 'dismissed'
  | 'error';

export interface AIRecommendationSignal {
  id: string;
  label: string;
  value?: string;
}

export interface AIRecommendationAlternative {
  id: string;
  title: string;
  summary?: string;
  actionLabel?: string;
}

export interface AIRecommendationState {
  id: string;
  category: AIRecommendationCategory;
  categoryLabel?: string;
  title: string;
  recommendation: string;
  rationale?: string;
  expectedImpact?: string;
  /** Validated 0..100 confidence score; omitted/undefined if not supplied by backend. */
  confidence?: number;
  signals: AIRecommendationSignal[];
  alternatives: AIRecommendationAlternative[];
  actionMode: AIRecommendationActionMode;
  primaryActionLabel?: string;
  secondaryActionLabel?: string;
  selectedAlternativeId?: string;
  status: AIRecommendationStatus;
  errorMessage?: string;
  sourceRequestId?: string;
  /** Optional safe reference URL; disallowed schemes are stripped during parsing. */
  referenceUrl?: string;
}

export type AIApprovalQuestionType = 'single_choice' | 'multiple_choice' | 'text';

export interface AIApprovalOption {
  id: string;
  label: string;
  description?: string;
}

export interface AIApprovalQuestion {
  id: string;
  prompt: string;
  helperText?: string;
  type: AIApprovalQuestionType;
  required: boolean;
  options?: AIApprovalOption[];
  placeholder?: string;
  allowCustomText?: boolean;
  customTextLabel?: string;
  customTextPlaceholder?: string;
}

export interface AIApprovalAnswerValue {
  selectedOptionIds?: string[];
  text?: string;
  skipped?: boolean;
}

export type AIApprovalAnswersMap = Record<string, AIApprovalAnswerValue>;

export type AIApprovalStatus = 'collecting' | 'submitting' | 'submitted' | 'dismissed' | 'error';

export interface AIApprovalPromptState {
  id: string;
  title: string;
  subtitle?: string;
  questions: AIApprovalQuestion[];
  answers: AIApprovalAnswersMap;
  currentStepIndex: number;
  status: AIApprovalStatus;
  submitLabel?: string;
  errorMessage?: string;
  sourceRequestId?: string;
}

const VALID_CATEGORIES = new Set<AIRecommendationCategory>([
  'calendar',
  'finance',
  'tasks',
  'focus',
  'wellness',
  'general',
]);

const VALID_REC_STATUSES = new Set<AIRecommendationStatus>([
  'idle',
  'submitting',
  'proposed',
  'dismissed',
  'error',
]);

const VALID_APPROVAL_STATUSES = new Set<AIApprovalStatus>([
  'collecting',
  'submitting',
  'submitted',
  'dismissed',
  'error',
]);

export const MAX_APPROVAL_TEXT_LENGTH = 500;

function allocateUniqueId(
  candidate: unknown,
  fallbackPrefix: string,
  index: number,
  seenIds: Set<string>
): string {
  const base = cleanString(candidate, 64) ?? `${fallbackPrefix}-${index}`;
  if (!seenIds.has(base)) {
    seenIds.add(base);
    return base;
  }
  let suffix = 1;
  let resolved = `${base}-${suffix}`;
  while (seenIds.has(resolved)) {
    suffix += 1;
    resolved = `${base}-${suffix}`;
  }
  seenIds.add(resolved);
  return resolved;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function cleanString(value: unknown, maxLength = 500): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, maxLength);
}

/**
 * Only permit explicit https/http URLs so rendered links/buttons cannot accept
 * javascript:, data:, file:, or arbitrary custom schemes from untrusted payloads.
 */
export function sanitizeSafeHttpUrl(raw: unknown): string | undefined {
  const str = cleanString(raw, 1024);
  if (!str) {
    return undefined;
  }
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Backend contract: `confidence` must be an explicit integer percentage in `[0, 100]`.
 * Ratios (e.g. `0.85`), floats (e.g. `50.5`), strings, negative numbers, values > 100,
 * `NaN`, and `Infinity` are rejected and omitted cleanly rather than silently scaled.
 * Future backend producers must emit integer `0..100` percentages directly.
 */
export function normalizeConfidenceScore(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    return undefined;
  }
  if (raw < 0 || raw > 100) {
    return undefined;
  }
  return raw;
}

function parseSignals(raw: unknown): AIRecommendationSignal[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: AIRecommendationSignal[] = [];
  const seenIds = new Set<string>();
  for (let idx = 0; idx < raw.length && result.length < 8; idx += 1) {
    const item = raw[idx];
    if (typeof item === 'string') {
      const label = cleanString(item, 180);
      if (label) {
        const id = allocateUniqueId(undefined, 'signal', idx, seenIds);
        result.push({ id, label });
      }
      continue;
    }
    const obj = asRecord(item);
    if (!obj) {
      continue;
    }
    const label = cleanString(obj.label ?? obj.text ?? obj.name, 140);
    if (!label) {
      continue;
    }
    const value = cleanString(obj.value ?? obj.detail, 120);
    const id = allocateUniqueId(obj.id, 'signal', idx, seenIds);
    result.push({ id, label, ...(value ? { value } : {}) });
  }
  return result;
}

function parseAlternatives(raw: unknown): AIRecommendationAlternative[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: AIRecommendationAlternative[] = [];
  const seenIds = new Set<string>();
  for (let idx = 0; idx < raw.length && result.length < 6; idx += 1) {
    const item = raw[idx];
    if (typeof item === 'string') {
      const title = cleanString(item, 160);
      if (title) {
        const id = allocateUniqueId(undefined, 'alt', idx, seenIds);
        result.push({ id, title });
      }
      continue;
    }
    const obj = asRecord(item);
    if (!obj) {
      continue;
    }
    const title = cleanString(obj.title ?? obj.label ?? obj.name, 160);
    if (!title) {
      continue;
    }
    const id = allocateUniqueId(obj.id, 'alt', idx, seenIds);
    const summary = cleanString(obj.summary ?? obj.description ?? obj.rationale, 240);
    const actionLabel = cleanString(obj.actionLabel ?? obj.action_label, 48);
    result.push({
      id,
      title,
      ...(summary ? { summary } : {}),
      ...(actionLabel ? { actionLabel } : {}),
    });
  }
  return result;
}

function parseRecommendationBase(
  raw: unknown,
  fallbackRequestId?: string
): { state: Omit<AIRecommendationState, 'status' | 'errorMessage'>; rawStatus: unknown; rawErrorMessage: string | undefined } | null {
  const obj = asRecord(raw);
  if (!obj) {
    return null;
  }

  const recommendation = cleanString(
    obj.recommendation ?? obj.summary ?? obj.description ?? obj.body,
    800
  );
  const title = cleanString(obj.title ?? obj.heading, 160) ?? recommendation;
  if (!recommendation || !title) {
    return null;
  }

  const rawCategory = cleanString(obj.category, 32)?.toLowerCase() as
    | AIRecommendationCategory
    | undefined;
  const category: AIRecommendationCategory =
    rawCategory && VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'general';

  const rawActionMode = cleanString(obj.actionMode ?? obj.action_mode, 24)?.toLowerCase();
  const actionMode: AIRecommendationActionMode =
    rawActionMode === 'configure' ? 'configure' : 'accept';

  const confidence = normalizeConfidenceScore(obj.confidence);
  const rationale = cleanString(obj.rationale ?? obj.reason ?? obj.explanation, 500);
  const expectedImpact = cleanString(obj.expectedImpact ?? obj.expected_impact ?? obj.impact, 240);
  const categoryLabel = cleanString(obj.categoryLabel ?? obj.category_label, 48);
  const primaryActionLabel = cleanString(obj.primaryActionLabel ?? obj.primary_action_label, 40);
  const secondaryActionLabel = cleanString(
    obj.secondaryActionLabel ?? obj.secondary_action_label,
    40
  );
  const referenceUrl = sanitizeSafeHttpUrl(obj.referenceUrl ?? obj.reference_url);

  const id =
    cleanString(obj.id, 80) ??
    (fallbackRequestId ? `rec-${fallbackRequestId}` : `rec-${Date.now()}`);

  const alternatives = parseAlternatives(obj.alternatives);
  const rawSelectedAlt = cleanString(obj.selectedAlternativeId ?? obj.selected_alternative_id, 64);
  const selectedAlternativeId =
    rawSelectedAlt && alternatives.some((alt) => alt.id === rawSelectedAlt)
      ? rawSelectedAlt
      : undefined;

  const rawErrorMessage = cleanString(obj.errorMessage ?? obj.error_message, 240);

  return {
    state: {
      id,
      category,
      ...(categoryLabel ? { categoryLabel } : {}),
      title,
      recommendation,
      ...(rationale ? { rationale } : {}),
      ...(expectedImpact ? { expectedImpact } : {}),
      ...(confidence !== undefined ? { confidence } : {}),
      signals: parseSignals(obj.signals ?? obj.evidence),
      alternatives,
      actionMode,
      ...(primaryActionLabel ? { primaryActionLabel } : {}),
      ...(secondaryActionLabel ? { secondaryActionLabel } : {}),
      ...(selectedAlternativeId ? { selectedAlternativeId } : {}),
      ...(cleanString(obj.sourceRequestId ?? fallbackRequestId, 80)
        ? { sourceRequestId: cleanString(obj.sourceRequestId ?? fallbackRequestId, 80) }
        : {}),
      ...(referenceUrl ? { referenceUrl } : {}),
    },
    rawStatus: obj.status,
    rawErrorMessage,
  };
}

/**
 * Parse a fresh network recommendation payload.
 * Never trusts network-supplied lifecycle status ('submitting', 'proposed', 'accepted',
 * 'dismissed', etc.); always initializes to a safe 'idle' state.
 */
export function parseBackendRecommendation(
  raw: unknown,
  fallbackRequestId?: string
): AIRecommendationState | null {
  const parsed = parseRecommendationBase(raw, fallbackRequestId);
  if (!parsed) {
    return null;
  }
  return {
    ...parsed.state,
    status: 'idle',
  };
}

function parseApprovalOptions(raw: unknown): AIApprovalOption[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: AIApprovalOption[] = [];
  const seenIds = new Set<string>();
  for (let idx = 0; idx < raw.length && result.length < 12; idx += 1) {
    const item = raw[idx];
    if (typeof item === 'string') {
      const label = cleanString(item, 140);
      if (label) {
        const id = allocateUniqueId(undefined, 'opt', idx, seenIds);
        result.push({ id, label });
      }
      continue;
    }
    const obj = asRecord(item);
    if (!obj) {
      continue;
    }
    const label = cleanString(obj.label ?? obj.title ?? obj.value, 140);
    if (!label) {
      continue;
    }
    const id = allocateUniqueId(obj.id ?? obj.value, 'opt', idx, seenIds);
    const description = cleanString(obj.description ?? obj.helperText ?? obj.helper_text, 200);
    result.push({
      id,
      label,
      ...(description ? { description } : {}),
    });
  }
  return result;
}

function parseApprovalPromptBase(
  raw: unknown,
  fallbackRequestId?: string
): {
  state: Omit<AIApprovalPromptState, 'status' | 'errorMessage'>;
  rawStatus: unknown;
  rawErrorMessage: string | undefined;
} | null {
  const obj = asRecord(raw);
  if (!obj || !Array.isArray(obj.questions)) {
    return null;
  }

  const questions: AIApprovalQuestion[] = [];
  const seenQuestionIds = new Set<string>();

  for (let idx = 0; idx < obj.questions.length && questions.length < 10; idx += 1) {
    const qObj = asRecord(obj.questions[idx]);
    if (!qObj) {
      continue;
    }
    const prompt = cleanString(qObj.prompt ?? qObj.question ?? qObj.title, 280);
    if (!prompt) {
      continue;
    }
    const rawType = cleanString(qObj.type, 32)?.toLowerCase();
    const type: AIApprovalQuestionType =
      rawType === 'multiple_choice' || rawType === 'multi_choice'
        ? 'multiple_choice'
        : rawType === 'text' || rawType === 'free_text'
          ? 'text'
          : 'single_choice';

    const options = parseApprovalOptions(qObj.options ?? qObj.choices);
    if ((type === 'single_choice' || type === 'multiple_choice') && options.length === 0) {
      // Choice questions without options cannot be completed cleanly; degrade or skip invalid item.
      continue;
    }

    const id = allocateUniqueId(qObj.id, 'q', idx, seenQuestionIds);

    const helperText = cleanString(qObj.helperText ?? qObj.helper_text, 220);
    const placeholder = cleanString(qObj.placeholder, 120);
    const allowCustomText = Boolean(qObj.allowCustomText ?? qObj.allow_custom_text);
    const customTextLabel = cleanString(qObj.customTextLabel ?? qObj.custom_text_label, 80);
    const customTextPlaceholder = cleanString(
      qObj.customTextPlaceholder ?? qObj.custom_text_placeholder,
      120
    );

    questions.push({
      id,
      prompt,
      ...(helperText ? { helperText } : {}),
      type,
      required: typeof qObj.required === 'boolean' ? qObj.required : true,
      ...(type !== 'text' ? { options } : {}),
      ...(placeholder ? { placeholder } : {}),
      ...(allowCustomText ? { allowCustomText: true } : {}),
      ...(customTextLabel ? { customTextLabel } : {}),
      ...(customTextPlaceholder ? { customTextPlaceholder } : {}),
    });
  }

  if (questions.length === 0) {
    return null;
  }

  const title = cleanString(obj.title ?? obj.heading, 140) ?? 'Confirm preferences';
  const subtitle = cleanString(obj.subtitle ?? obj.description, 240);
  const submitLabel = cleanString(obj.submitLabel ?? obj.submit_label, 48);
  const id =
    cleanString(obj.id, 80) ??
    (fallbackRequestId ? `approval-${fallbackRequestId}` : `approval-${Date.now()}`);

  const answersObj = asRecord(obj.answers);
  const answers: AIApprovalAnswersMap = {};
  if (answersObj) {
    for (const q of questions) {
      const aObj = asRecord(answersObj[q.id]);
      if (!aObj) {
        continue;
      }
      const validIds = new Set((q.options ?? []).map((opt) => opt.id));
      let selectedOptionIds: string[] | undefined;
      if (Array.isArray(aObj.selectedOptionIds)) {
        const rawEntries = aObj.selectedOptionIds;
        const allValidStrings = rawEntries.every(
          (optId): optId is string => typeof optId === 'string' && validIds.has(optId)
        );
        if (q.type === 'text' || !allValidStrings) {
          // Never silently drop unknown option IDs from an answer or apply choices to a text question.
          selectedOptionIds = undefined;
        } else {
          const uniqueSelected = Array.from(new Set(rawEntries));
          if (q.type === 'single_choice' && uniqueSelected.length > 1) {
            // Never silently pick the first option when a single-choice answer has multiple IDs.
            selectedOptionIds = undefined;
          } else if (uniqueSelected.length > 0) {
            selectedOptionIds = uniqueSelected;
          }
        }
      }

      // Preserve oversized text un-truncated (bounded only for memory safety) so validation
      // explicitly invalidates >500-char answers instead of silently truncating and accepting them.
      const trimmedText = typeof aObj.text === 'string' ? aObj.text.trim() : '';
      const text = trimmedText ? trimmedText.slice(0, 10000) : undefined;
      const skipped = typeof aObj.skipped === 'boolean' ? aObj.skipped : undefined;
      answers[q.id] = {
        ...(selectedOptionIds && selectedOptionIds.length > 0 ? { selectedOptionIds } : {}),
        ...(text ? { text } : {}),
        ...(skipped ? { skipped: true } : {}),
      };
    }
  }

  const rawStep = typeof obj.currentStepIndex === 'number' && Number.isFinite(obj.currentStepIndex)
    ? Math.floor(obj.currentStepIndex)
    : 0;
  const currentStepIndex = Math.max(0, Math.min(rawStep, questions.length - 1));
  const rawErrorMessage = cleanString(obj.errorMessage ?? obj.error_message, 240);

  return {
    state: {
      id,
      title,
      ...(subtitle ? { subtitle } : {}),
      questions,
      answers,
      currentStepIndex,
      ...(submitLabel ? { submitLabel } : {}),
      ...(cleanString(obj.sourceRequestId ?? fallbackRequestId, 80)
        ? { sourceRequestId: cleanString(obj.sourceRequestId ?? fallbackRequestId, 80) }
        : {}),
    },
    rawStatus: obj.status,
    rawErrorMessage,
  };
}

/**
 * Parse a fresh network approval prompt payload.
 * Never trusts network-supplied lifecycle status ('submitting', 'submitted', 'completed',
 * 'dismissed', etc.); always initializes to a safe 'collecting' state.
 */
export function parseBackendApprovalPrompt(
  raw: unknown,
  fallbackRequestId?: string
): AIApprovalPromptState | null {
  const parsed = parseApprovalPromptBase(raw, fallbackRequestId);
  if (!parsed) {
    return null;
  }
  return {
    ...parsed.state,
    status: 'collecting',
  };
}

/**
 * Sanitize restored recommendation card state from local persistence so an interrupted
 * in-flight submission recovers to 'idle' while preserving valid persisted outcomes.
 */
export function sanitizeRestoredRecommendation(raw: unknown): AIRecommendationState | undefined {
  const parsed = parseRecommendationBase(raw);
  if (!parsed) {
    return undefined;
  }
  const rawStatus = cleanString(parsed.rawStatus, 24) as AIRecommendationStatus | undefined;
  const status: AIRecommendationStatus =
    rawStatus && rawStatus !== 'submitting' && VALID_REC_STATUSES.has(rawStatus)
      ? rawStatus
      : 'idle';
  return {
    ...parsed.state,
    status,
    ...(status === 'error' && parsed.rawErrorMessage ? { errorMessage: parsed.rawErrorMessage } : {}),
  };
}

/**
 * Sanitize restored approval card state from local persistence so an interrupted
 * submission recovers cleanly to 'collecting' with previously entered answers preserved.
 */
export function sanitizeRestoredApprovalPrompt(raw: unknown): AIApprovalPromptState | undefined {
  const parsed = parseApprovalPromptBase(raw);
  if (!parsed) {
    return undefined;
  }
  const rawStatus = cleanString(parsed.rawStatus, 24) as AIApprovalStatus | undefined;
  let status: AIApprovalStatus =
    rawStatus && rawStatus !== 'submitting' && VALID_APPROVAL_STATUSES.has(rawStatus)
      ? rawStatus
      : 'collecting';
  // If restored answers are invalid against the current question schema (e.g. oversized text
  // or cleared single-choice conflict), never preserve a terminal 'submitted' lock.
  if (status === 'submitted') {
    const check = validateAllApprovalAnswers(parsed.state.questions, parsed.state.answers);
    if (!check.valid) {
      status = 'collecting';
    }
  }
  return {
    ...parsed.state,
    status,
    ...(status === 'error' && parsed.rawErrorMessage ? { errorMessage: parsed.rawErrorMessage } : {}),
  };
}

export function validateApprovalQuestionAnswer(
  question: AIApprovalQuestion,
  answer: AIApprovalAnswerValue | undefined
): string | null {
  const rawText = typeof answer?.text === 'string' ? answer.text : '';
  if (rawText.length > MAX_APPROVAL_TEXT_LENGTH) {
    return `Please keep your response within ${MAX_APPROVAL_TEXT_LENGTH} characters.`;
  }

  const validOptionIds = new Set((question.options ?? []).map((opt) => opt.id));
  const rawSelected = answer?.selectedOptionIds;
  if (rawSelected !== undefined) {
    if (!Array.isArray(rawSelected)) {
      return 'Selected options format is invalid.';
    }
    if (question.type === 'text' && rawSelected.length > 0) {
      return 'Option selections are not valid for text questions.';
    }
    for (const id of rawSelected) {
      if (typeof id !== 'string' || !validOptionIds.has(id)) {
        return 'One or more selected options are invalid for this question.';
      }
    }
    if (new Set(rawSelected).size !== rawSelected.length) {
      return 'Duplicate option selections are not allowed.';
    }
    if (question.type === 'single_choice' && rawSelected.length > 1) {
      return 'Please select only one option for this question.';
    }
  }

  if (!question.required) {
    return null;
  }
  if (!answer || answer.skipped) {
    return 'Please answer this question before continuing.';
  }

  const selectedCount = (rawSelected ?? []).length;
  const textValue = rawText.trim();

  if (question.type === 'text') {
    return textValue.length > 0 ? null : 'Please enter a response before continuing.';
  }

  if (question.type === 'single_choice') {
    if (selectedCount === 1) {
      return null;
    }
    if (question.allowCustomText && textValue.length > 0) {
      return null;
    }
    return 'Please select an option before continuing.';
  }

  // multiple_choice
  if (selectedCount > 0) {
    return null;
  }
  if (question.allowCustomText && textValue.length > 0) {
    return null;
  }
  return 'Please select at least one option before continuing.';
}

export function validateAllApprovalAnswers(
  questions: AIApprovalQuestion[],
  answers: AIApprovalAnswersMap
): { valid: boolean; firstInvalidIndex: number; error: string | null } {
  for (let idx = 0; idx < questions.length; idx += 1) {
    const q = questions[idx];
    const error = validateApprovalQuestionAnswer(q, answers[q.id]);
    if (error) {
      return { valid: false, firstInvalidIndex: idx, error };
    }
  }
  return { valid: true, firstInvalidIndex: -1, error: null };
}

export function buildRecommendationAcceptPrompt(
  rec: AIRecommendationState,
  alternativeId?: string
): string {
  const chosenAltId = alternativeId ?? rec.selectedAlternativeId;
  const chosenAlt = chosenAltId
    ? rec.alternatives.find((alt) => alt.id === chosenAltId)
    : undefined;

  if (chosenAlt) {
    return rec.actionMode === 'configure'
      ? `Let's configure the alternative recommendation "${chosenAlt.title}" (for "${rec.title}"). Please prepare the proposed action details for my review and confirmation.`
      : `I'd like to use the alternative option "${chosenAlt.title}" for "${rec.title}". Please prepare the exact proposed changes for my confirmation before applying anything.`;
  }

  return rec.actionMode === 'configure'
    ? `Please walk me through configuring "${rec.title}" (${rec.recommendation}) and prepare any proposed action for my confirmation before applying anything.`
    : `Please prepare a confirmation proposal for the recommendation "${rec.title}" (${rec.recommendation}) so I can review and approve it before any changes are applied.`;
}

export function buildApprovalAnswersPrompt(
  approval: AIApprovalPromptState,
  answers: AIApprovalAnswersMap
): string {
  const validation = validateAllApprovalAnswers(approval.questions, answers);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid approval answers.');
  }

  const summaryLines = approval.questions.map((question, idx) => {
    const answer = answers[question.id];
    const optionMap = new Map((question.options ?? []).map((opt) => [opt.id, opt.label]));
    const selectedLabels = (answer?.selectedOptionIds ?? []).map((id) => {
      const label = optionMap.get(id);
      if (label === undefined) {
        throw new Error(`Invalid option ID "${id}" for question "${question.id}".`);
      }
      return label;
    });
    const customText = answer?.text?.trim();

    let formattedAnswer = 'Skipped';
    if (!answer?.skipped) {
      const parts: string[] = [];
      if (selectedLabels.length > 0) {
        parts.push(selectedLabels.join(', '));
      }
      if (customText) {
        parts.push(selectedLabels.length > 0 ? `Note: ${customText}` : customText);
      }
      if (parts.length > 0) {
        formattedAnswer = parts.join(' — ');
      }
    }

    return `${idx + 1}. ${question.prompt}: ${formattedAnswer}`;
  });

  return [
    `Here are my selections for "${approval.title}":`,
    ...summaryLines,
    'Please use these inputs to prepare the proposed action for my final confirmation before making any changes.',
  ].join('\n');
}
