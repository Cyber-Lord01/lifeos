/**
 * Task Composer Validation, Normalization, Serialization, and Ephemeral Sanitization Utilities
 *
 * Aligns strictly with backend Pydantic contracts in `backend/app/schemas/ai_task.py`:
 * - Canonical priority: low | medium | high | urgent
 * - Canonical domain: work | personal | health | finance | growth
 * - Canonical ritual_time: morning | afternoon | evening | anytime
 * - Canonical schedule_bucket: today | upcoming | someday
 * - Independent date-only YYYY-MM-DD `due_date` and 24-hour HH:MM `time_slot`
 */

export type TaskComposerPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskComposerDomain = 'work' | 'personal' | 'health' | 'finance' | 'growth';
export type TaskComposerRitualTime = 'morning' | 'afternoon' | 'evening' | 'anytime';
export type TaskComposerScheduleBucket = 'today' | 'upcoming' | 'someday';

export const TASK_COMPOSER_MAX_TITLE_LENGTH = 120;
export const TASK_COMPOSER_MAX_DESCRIPTION_LENGTH = 500;
export const TASK_COMPOSER_MAX_CATEGORY_LENGTH = 50;
export const TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH = 100;
export const TASK_COMPOSER_MAX_PAYLOAD_BYTES = 4096;

export const TASK_COMPOSER_PRIORITIES: readonly TaskComposerPriority[] = Object.freeze([
  'low',
  'medium',
  'high',
  'urgent',
]);

export const TASK_COMPOSER_DOMAINS: readonly TaskComposerDomain[] = Object.freeze([
  'work',
  'personal',
  'health',
  'finance',
  'growth',
]);

export const TASK_COMPOSER_RITUAL_TIMES: readonly TaskComposerRitualTime[] = Object.freeze([
  'morning',
  'afternoon',
  'evening',
  'anytime',
]);

export const TASK_COMPOSER_SCHEDULE_BUCKETS: readonly TaskComposerScheduleBucket[] = Object.freeze([
  'today',
  'upcoming',
  'someday',
]);

export type AITaskComposerStatus =
  | 'editing'
  | 'submitting'
  | 'submitted'
  | 'cancelled'
  | 'error';

export interface AITaskComposerDraftPayload {
  draft_id: string;
  title: string | null;
  description: string | null;
  due_date: string | null;
  time_slot: string | null;
  priority: TaskComposerPriority;
  category: string;
  domain: TaskComposerDomain;
  project_tag: string;
  ritual_time: TaskComposerRitualTime;
  schedule_bucket: TaskComposerScheduleBucket;
  missing_required_fields: string[];
}

export interface AIActiveTaskDraftPayload {
  title: string | null;
  description: string | null;
  due_date: string | null;
  time_slot: string | null;
  priority: TaskComposerPriority;
  category: string;
  domain: TaskComposerDomain;
  project_tag: string;
  ritual_time: TaskComposerRitualTime;
  schedule_bucket: TaskComposerScheduleBucket;
}

export interface AITaskComposerProposeRequestPayload {
  title: string;
  description: string | null;
  due_date: string | null;
  time_slot: string | null;
  priority: TaskComposerPriority;
  category: string;
  domain: TaskComposerDomain;
  project_tag: string;
  ritual_time: TaskComposerRitualTime;
  schedule_bucket: TaskComposerScheduleBucket;
}

export interface AITaskComposerEditableFields {
  title: string;
  description: string;
  dueDate: string;
  timeSlot: string;
  priority: TaskComposerPriority;
  category: string;
  domain: TaskComposerDomain;
  projectTag: string;
  ritualTime: TaskComposerRitualTime;
  scheduleBucket: TaskComposerScheduleBucket;
}

export interface AITaskComposerState extends AITaskComposerEditableFields {
  draftId: string;
  missingRequiredFields: string[];
  status: AITaskComposerStatus;
  dismissReason?: 'cancelled' | 'superseded';
  submittedActionId?: string;
  errorMessage?: string;
  sourceRequestId?: string;
  sessionGeneration?: number;
  ownerUserId?: number | null;
}

export interface TaskComposerFieldErrors {
  title?: string;
  description?: string;
  dueDate?: string;
  timeSlot?: string;
  category?: string;
  projectTag?: string;
  payload?: string;
}

export interface TaskComposerValidationResult {
  valid: boolean;
  errors: TaskComposerFieldErrors;
  summaryError: string | null;
  normalizedTimeSlot: string | null;
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_GLOBAL_RE = /[\x00-\x1f\x7f]+/g;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK_12H_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?m\.?$/i;
const CLOCK_24H_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

const PRIORITY_SET: ReadonlySet<string> = new Set(TASK_COMPOSER_PRIORITIES);
const DOMAIN_SET: ReadonlySet<string> = new Set(TASK_COMPOSER_DOMAINS);
const RITUAL_SET: ReadonlySet<string> = new Set(TASK_COMPOSER_RITUAL_TIMES);
const BUCKET_SET: ReadonlySet<string> = new Set(TASK_COMPOSER_SCHEDULE_BUCKETS);

export function hasTaskControlChars(value: string): boolean {
  return CONTROL_CHAR_RE.test(value);
}

export function stripTaskControlChars(value: string): string {
  return value.replace(CONTROL_CHAR_GLOBAL_RE, ' ');
}

function measureUtf8JsonBytes(value: unknown): number {
  const json = JSON.stringify(value);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  return unescape(encodeURIComponent(json)).length;
}

/**
 * Validate a strict ASCII YYYY-MM-DD calendar date without UTC conversion drift.
 */
export function isValidIsoCalendarDate(rawValue: string): boolean {
  if (typeof rawValue !== 'string') return false;
  const cleaned = rawValue.trim();
  const match = cleaned.match(ISO_DATE_RE);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const constructed = new Date(year, month - 1, day);
  return (
    constructed.getFullYear() === year &&
    constructed.getMonth() === month - 1 &&
    constructed.getDate() === day
  );
}

/**
 * Format a Date instance using local calendar components as YYYY-MM-DD (no UTC shift).
 */
export function formatLocalDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Compute a local calendar date offset by `offsetDays` from `baseDate` as YYYY-MM-DD.
 */
export function getLocalOffsetDateIso(offsetDays: number, baseDate: Date = new Date()): string {
  const copy = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + offsetDays
  );
  return formatLocalDateIso(copy);
}

/**
 * Normalize 12-hour ('10:00 AM', '2:30 p.m.') or 24-hour ('9:05', '14:30', '14:30:00')
 * clock strings into canonical 24-hour 'HH:MM'. Returns '' for blank input and `null`
 * for invalid clock syntax (matching backend `validate_task_time_slot_24h`).
 */
export function normalizeTaskComposerTimeSlot(rawValue: unknown): string | null {
  if (rawValue === null || rawValue === undefined) {
    return '';
  }
  if (typeof rawValue !== 'string') {
    return null;
  }
  if (CONTROL_CHAR_RE.test(rawValue)) {
    return null;
  }
  const cleaned = rawValue.trim();
  if (!cleaned) {
    return '';
  }
  if (cleaned.length > 20) {
    return null;
  }

  const m12 = cleaned.match(CLOCK_12H_RE);
  if (m12) {
    const hour = Number(m12[1]);
    const minute = Number(m12[2]);
    const secStr = m12[3];
    const meridiem = m12[4].toLowerCase();
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) {
      return null;
    }
    if (secStr !== undefined && Number(secStr) !== 0) {
      return null;
    }
    let hour24 = hour === 12 ? 0 : hour;
    if (meridiem === 'p') {
      hour24 += 12;
    }
    return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  const m24 = cleaned.match(CLOCK_24H_RE);
  if (m24) {
    const hour24 = Number(m24[1]);
    const minute = Number(m24[2]);
    const secStr = m24[3];
    if (hour24 < 0 || hour24 > 23 || minute < 0 || minute > 59) {
      return null;
    }
    if (secStr !== undefined && Number(secStr) !== 0) {
      return null;
    }
    return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  return null;
}

function cleanOptionalText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  if (CONTROL_CHAR_RE.test(value)) {
    return stripTaskControlChars(value).trim().slice(0, maxLength);
  }
  return value.trim().slice(0, maxLength);
}

function cleanDefaultedText(value: unknown, maxLength: number, fallback: string): string {
  const cleaned = cleanOptionalText(value, maxLength);
  return cleaned || fallback;
}

export function normalizeComposerPriority(value: unknown): TaskComposerPriority {
  if (typeof value === 'string') {
    const cleaned = value.trim().toLowerCase();
    if (PRIORITY_SET.has(cleaned)) {
      return cleaned as TaskComposerPriority;
    }
  }
  return 'medium';
}

export function normalizeComposerDomain(value: unknown): TaskComposerDomain {
  if (typeof value === 'string') {
    const cleaned = value.trim().toLowerCase();
    if (DOMAIN_SET.has(cleaned)) {
      return cleaned as TaskComposerDomain;
    }
  }
  return 'work';
}

export function normalizeComposerRitualTime(value: unknown): TaskComposerRitualTime {
  if (typeof value === 'string') {
    const cleaned = value.trim().toLowerCase();
    if (RITUAL_SET.has(cleaned)) {
      return cleaned as TaskComposerRitualTime;
    }
  }
  return 'anytime';
}

export function normalizeComposerScheduleBucket(value: unknown): TaskComposerScheduleBucket {
  if (typeof value === 'string') {
    const cleaned = value.trim().toLowerCase();
    if (BUCKET_SET.has(cleaned)) {
      return cleaned as TaskComposerScheduleBucket;
    }
  }
  return 'today';
}

/**
 * Parse and validate an explicit backend `AIChatResponse.task_composer` object into
 * frontend editable draft state. Returns `undefined` when missing or structurally invalid.
 */
export function parseBackendTaskComposer(
  rawComposer: unknown,
  fallbackRequestId?: string
): AITaskComposerState | undefined {
  if (!rawComposer || typeof rawComposer !== 'object' || Array.isArray(rawComposer)) {
    return undefined;
  }

  const c = rawComposer as Record<string, unknown>;
  const rawDraftId = typeof c.draft_id === 'string' ? c.draft_id.trim() : '';
  if (!rawDraftId || rawDraftId.length > 64 || CONTROL_CHAR_RE.test(rawDraftId)) {
    return undefined;
  }

  const title = cleanOptionalText(c.title, TASK_COMPOSER_MAX_TITLE_LENGTH);
  const description = cleanOptionalText(c.description, TASK_COMPOSER_MAX_DESCRIPTION_LENGTH);

  let dueDate = '';
  if (typeof c.due_date === 'string' && c.due_date.trim()) {
    const candidateDate = c.due_date.trim();
    if (isValidIsoCalendarDate(candidateDate)) {
      dueDate = candidateDate;
    }
  }

  let timeSlot = '';
  if (typeof c.time_slot === 'string' && c.time_slot.trim()) {
    const normalizedTime = normalizeTaskComposerTimeSlot(c.time_slot);
    if (normalizedTime) {
      timeSlot = normalizedTime;
    }
  }

  const priority = normalizeComposerPriority(c.priority);
  const category = cleanDefaultedText(c.category, TASK_COMPOSER_MAX_CATEGORY_LENGTH, 'General');
  const domain = normalizeComposerDomain(c.domain);
  const projectTag = cleanDefaultedText(
    c.project_tag,
    TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH,
    'General'
  );
  const ritualTime = normalizeComposerRitualTime(c.ritual_time);
  const scheduleBucket = normalizeComposerScheduleBucket(c.schedule_bucket);

  const missingRequiredFields: string[] = [];
  if (!title) {
    missingRequiredFields.push('title');
  } else if (Array.isArray(c.missing_required_fields)) {
    for (const item of c.missing_required_fields) {
      if (typeof item === 'string' && item.trim() === 'title' && !title) {
        missingRequiredFields.push('title');
      }
    }
  }

  return {
    draftId: rawDraftId,
    title,
    description,
    dueDate,
    timeSlot,
    priority,
    category,
    domain,
    projectTag,
    ritualTime,
    scheduleBucket,
    missingRequiredFields,
    status: 'editing',
    ...(fallbackRequestId ? { sourceRequestId: fallbackRequestId } : {}),
  };
}

/**
 * Validate editable Task Composer fields before submitting to `POST /api/v1/ai/actions/propose-task`.
 */
export function validateTaskComposerDraft(
  draft: AITaskComposerEditableFields
): TaskComposerValidationResult {
  const errors: TaskComposerFieldErrors = {};

  const rawTitle = typeof draft.title === 'string' ? draft.title : '';
  const trimmedTitle = rawTitle.trim();
  if (!trimmedTitle) {
    errors.title = 'Task title is required.';
  } else if (hasTaskControlChars(rawTitle)) {
    errors.title = 'Task title cannot contain line breaks or control characters.';
  } else if (trimmedTitle.length > TASK_COMPOSER_MAX_TITLE_LENGTH) {
    errors.title = `Title must be ${TASK_COMPOSER_MAX_TITLE_LENGTH} characters or fewer.`;
  }

  const rawDesc = typeof draft.description === 'string' ? draft.description : '';
  if (rawDesc.trim()) {
    if (hasTaskControlChars(rawDesc)) {
      errors.description = 'Description cannot contain line breaks or control characters.';
    } else if (rawDesc.trim().length > TASK_COMPOSER_MAX_DESCRIPTION_LENGTH) {
      errors.description = `Description must be ${TASK_COMPOSER_MAX_DESCRIPTION_LENGTH} characters or fewer.`;
    }
  }

  const rawDueDate = typeof draft.dueDate === 'string' ? draft.dueDate.trim() : '';
  if (rawDueDate && !isValidIsoCalendarDate(rawDueDate)) {
    errors.dueDate = 'Use YYYY-MM-DD calendar format (for example, 2026-11-20).';
  }

  const normalizedTimeSlot = normalizeTaskComposerTimeSlot(draft.timeSlot);
  if (normalizedTimeSlot === null) {
    errors.timeSlot = 'Enter a valid clock time such as 09:30 or 2:30 PM.';
  }

  const rawCategory = typeof draft.category === 'string' ? draft.category : '';
  if (rawCategory.trim()) {
    if (hasTaskControlChars(rawCategory)) {
      errors.category = 'Category cannot contain line breaks or control characters.';
    } else if (rawCategory.trim().length > TASK_COMPOSER_MAX_CATEGORY_LENGTH) {
      errors.category = `Category must be ${TASK_COMPOSER_MAX_CATEGORY_LENGTH} characters or fewer.`;
    }
  }

  const rawProjectTag = typeof draft.projectTag === 'string' ? draft.projectTag : '';
  if (rawProjectTag.trim()) {
    if (hasTaskControlChars(rawProjectTag)) {
      errors.projectTag = 'Project tag cannot contain line breaks or control characters.';
    } else if (rawProjectTag.trim().length > TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH) {
      errors.projectTag = `Project tag must be ${TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH} characters or fewer.`;
    }
  }

  if (Object.keys(errors).length === 0) {
    const candidatePayload: AITaskComposerProposeRequestPayload = {
      title: trimmedTitle,
      description: rawDesc.trim() || null,
      due_date: rawDueDate || null,
      time_slot: normalizedTimeSlot || null,
      priority: normalizeComposerPriority(draft.priority),
      category: rawCategory.trim() || 'General',
      domain: normalizeComposerDomain(draft.domain),
      project_tag: rawProjectTag.trim() || 'General',
      ritual_time: normalizeComposerRitualTime(draft.ritualTime),
      schedule_bucket: normalizeComposerScheduleBucket(draft.scheduleBucket),
    };
    if (measureUtf8JsonBytes(candidatePayload) > TASK_COMPOSER_MAX_PAYLOAD_BYTES) {
      errors.payload = `Task draft exceeds maximum allowed payload size (${TASK_COMPOSER_MAX_PAYLOAD_BYTES} bytes).`;
    }
  }

  const firstError =
    errors.title ||
    errors.dueDate ||
    errors.timeSlot ||
    errors.description ||
    errors.category ||
    errors.projectTag ||
    errors.payload ||
    null;

  return {
    valid: firstError === null,
    errors,
    summaryError: firstError,
    normalizedTimeSlot,
  };
}

/**
 * Build the strict `AITaskComposerProposeRequest` payload for `POST /api/v1/ai/actions/propose-task`.
 * Throws if validation fails; never emits forbidden ownership, draft, status, or provenance keys.
 */
export function buildTaskComposerProposePayload(
  draft: AITaskComposerEditableFields
): AITaskComposerProposeRequestPayload {
  const validation = validateTaskComposerDraft(draft);
  if (!validation.valid || validation.normalizedTimeSlot === null) {
    throw new Error(validation.summaryError || 'Task composer draft failed validation.');
  }

  const trimmedDue = draft.dueDate.trim();
  return {
    title: draft.title.trim(),
    description: draft.description.trim() || null,
    due_date: trimmedDue || null,
    time_slot: validation.normalizedTimeSlot || null,
    priority: normalizeComposerPriority(draft.priority),
    category: draft.category.trim() || 'General',
    domain: normalizeComposerDomain(draft.domain),
    project_tag: draft.projectTag.trim() || 'General',
    ritual_time: normalizeComposerRitualTime(draft.ritualTime),
    schedule_bucket: normalizeComposerScheduleBucket(draft.scheduleBucket),
  };
}

/**
 * Build the bounded, strict `AIActiveTaskDraftInput` payload sent via `AIChatRequest.active_task_draft`
 * for conversational refinement. Excludes `draft_id`, ownership, and lifecycle keys.
 */
export function buildActiveTaskDraftPayload(
  draft: AITaskComposerEditableFields
): AIActiveTaskDraftPayload {
  const cleanTitle = stripTaskControlChars(draft.title || '')
    .trim()
    .slice(0, TASK_COMPOSER_MAX_TITLE_LENGTH);
  const cleanDesc = stripTaskControlChars(draft.description || '')
    .trim()
    .slice(0, TASK_COMPOSER_MAX_DESCRIPTION_LENGTH);
  const cleanCat =
    stripTaskControlChars(draft.category || '')
      .trim()
      .slice(0, TASK_COMPOSER_MAX_CATEGORY_LENGTH) || 'General';
  const cleanTag =
    stripTaskControlChars(draft.projectTag || '')
      .trim()
      .slice(0, TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH) || 'General';
  const trimmedDate = typeof draft.dueDate === 'string' ? draft.dueDate.trim() : '';
  const validDate = isValidIsoCalendarDate(trimmedDate) ? trimmedDate : null;
  const normalizedTime = normalizeTaskComposerTimeSlot(draft.timeSlot);

  const payload: AIActiveTaskDraftPayload = {
    title: cleanTitle || null,
    description: cleanDesc || null,
    due_date: validDate,
    time_slot: normalizedTime || null,
    priority: normalizeComposerPriority(draft.priority),
    category: cleanCat,
    domain: normalizeComposerDomain(draft.domain),
    project_tag: cleanTag,
    ritual_time: normalizeComposerRitualTime(draft.ritualTime),
    schedule_bucket: normalizeComposerScheduleBucket(draft.scheduleBucket),
  };

  if (measureUtf8JsonBytes(payload) > TASK_COMPOSER_MAX_PAYLOAD_BYTES && payload.description) {
    let end = Math.min(payload.description.length, 200);
    while (end > 0) {
      payload.description = payload.description.slice(0, end);
      if (measureUtf8JsonBytes(payload) <= TASK_COMPOSER_MAX_PAYLOAD_BYTES) {
        break;
      }
      end = Math.floor(end / 2);
    }
    if (end === 0) {
      payload.description = null;
    }
  }

  return payload;
}

/**
 * Sanitize any restored composer draft so persistence restoration can never rehydrate
 * submitted action IDs, session ownership bindings, or in-flight/executable authority.
 */
export function sanitizeRestoredTaskComposer(
  rawComposer: unknown
): AITaskComposerState | undefined {
  if (!rawComposer || typeof rawComposer !== 'object' || Array.isArray(rawComposer)) {
    return undefined;
  }
  const candidate = rawComposer as Record<string, unknown>;
  const draftIdRaw =
    typeof candidate.draftId === 'string'
      ? candidate.draftId
      : typeof candidate.draft_id === 'string'
        ? candidate.draft_id
        : '';
  const draftId = draftIdRaw.trim();
  if (!draftId || draftId.length > 64 || CONTROL_CHAR_RE.test(draftId)) {
    return undefined;
  }

  const title = cleanOptionalText(candidate.title, TASK_COMPOSER_MAX_TITLE_LENGTH);
  const description = cleanOptionalText(
    candidate.description,
    TASK_COMPOSER_MAX_DESCRIPTION_LENGTH
  );
  const rawDate =
    typeof candidate.dueDate === 'string'
      ? candidate.dueDate.trim()
      : typeof candidate.due_date === 'string'
        ? candidate.due_date.trim()
        : '';
  const dueDate = rawDate && isValidIsoCalendarDate(rawDate) ? rawDate : '';
  const rawTime =
    typeof candidate.timeSlot === 'string'
      ? candidate.timeSlot
      : typeof candidate.time_slot === 'string'
        ? candidate.time_slot
        : '';
  const normTime = normalizeTaskComposerTimeSlot(rawTime);
  const timeSlot = normTime || '';

  return {
    draftId: `restored_${draftId.slice(0, 50)}`,
    title,
    description,
    dueDate,
    timeSlot,
    priority: normalizeComposerPriority(candidate.priority),
    category: cleanDefaultedText(candidate.category, TASK_COMPOSER_MAX_CATEGORY_LENGTH, 'General'),
    domain: normalizeComposerDomain(candidate.domain),
    projectTag: cleanDefaultedText(
      candidate.projectTag ?? candidate.project_tag,
      TASK_COMPOSER_MAX_PROJECT_TAG_LENGTH,
      'General'
    ),
    ritualTime: normalizeComposerRitualTime(candidate.ritualTime ?? candidate.ritual_time),
    scheduleBucket: normalizeComposerScheduleBucket(
      candidate.scheduleBucket ?? candidate.schedule_bucket
    ),
    missingRequiredFields: title ? [] : ['title'],
    status: 'editing',
  };
}
