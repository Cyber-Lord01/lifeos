interface AsyncStorageLike {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

function getAsyncStorage(): AsyncStorageLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@react-native-async-storage/async-storage');
    const candidate = mod?.default ?? mod ?? null;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      return candidate as AsyncStorageLike;
    }
    return null;
  } catch {
    return null;
  }
}

export const LEARNING_PROGRESS_STORAGE_PREFIX = '@lifeos/learning_progress_v1';
export const LEGACY_APP_TOUR_STORAGE_KEY = '@lifeos/app_tour_seen_v1';

export const TUTORIAL_MODULE_IDS = [
  'dashboard',
  'quick_actions',
  'tasks',
  'calendar',
  'finance',
  'copilot',
  'profile',
] as const;

export type TutorialModuleId = (typeof TUTORIAL_MODULE_IDS)[number];

export type TutorialStatus = 'not_started' | 'in_progress' | 'completed' | 'skipped';

export interface ModuleTutorialProgress {
  status: TutorialStatus;
  currentStepIndex: number;
  completedStepIds: string[];
  updatedAt: string | null;
}

export interface LearningProgressState {
  version: number;
  welcomeSeen: boolean;
  welcomeSkipped: boolean;
  activeTutorialId: TutorialModuleId | null;
  modules: Record<TutorialModuleId, ModuleTutorialProgress>;
  updatedAt: string | null;
}

const CURRENT_LEARNING_SCHEMA_VERSION = 1;

function createEmptyModuleProgress(): ModuleTutorialProgress {
  return {
    status: 'not_started',
    currentStepIndex: 0,
    completedStepIds: [],
    updatedAt: null,
  };
}

function isValidModuleId(value: unknown): value is TutorialModuleId {
  return (
    typeof value === 'string' &&
    (TUTORIAL_MODULE_IDS as readonly string[]).includes(value)
  );
}

function isValidStatus(value: unknown): value is TutorialStatus {
  return (
    value === 'not_started' ||
    value === 'in_progress' ||
    value === 'completed' ||
    value === 'skipped'
  );
}

export function getLearningStorageKey(userId?: number | string | null): string {
  if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
    return `${LEARNING_PROGRESS_STORAGE_PREFIX}:user_${String(userId).trim()}`;
  }
  return `${LEARNING_PROGRESS_STORAGE_PREFIX}:guest`;
}

export function createDefaultLearningProgress(): LearningProgressState {
  const modules = {} as Record<TutorialModuleId, ModuleTutorialProgress>;
  for (const id of TUTORIAL_MODULE_IDS) {
    modules[id] = createEmptyModuleProgress();
  }
  return {
    version: CURRENT_LEARNING_SCHEMA_VERSION,
    welcomeSeen: false,
    welcomeSkipped: false,
    activeTutorialId: null,
    modules,
    updatedAt: null,
  };
}

export function sanitizeLearningProgress(raw: unknown): LearningProgressState {
  const fallback = createDefaultLearningProgress();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }

  const data = raw as Record<string, unknown>;
  const rawModules =
    data.modules && typeof data.modules === 'object' && !Array.isArray(data.modules)
      ? (data.modules as Record<string, unknown>)
      : {};

  const modules = {} as Record<TutorialModuleId, ModuleTutorialProgress>;
  for (const id of TUTORIAL_MODULE_IDS) {
    const candidate = rawModules[id];
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      modules[id] = createEmptyModuleProgress();
      continue;
    }
    const mod = candidate as Record<string, unknown>;
    const rawStep =
      typeof mod.currentStepIndex === 'number' && Number.isFinite(mod.currentStepIndex)
        ? Math.max(0, Math.floor(mod.currentStepIndex))
        : 0;
    const rawCompletedIds = Array.isArray(mod.completedStepIds)
      ? mod.completedStepIds.filter((s): s is string => typeof s === 'string' && s.length > 0)
      : [];
    modules[id] = {
      status: isValidStatus(mod.status) ? mod.status : 'not_started',
      currentStepIndex: rawStep,
      completedStepIds: Array.from(new Set(rawCompletedIds)),
      updatedAt: typeof mod.updatedAt === 'string' ? mod.updatedAt : null,
    };
  }

  return {
    version: CURRENT_LEARNING_SCHEMA_VERSION,
    welcomeSeen: Boolean(data.welcomeSeen),
    welcomeSkipped: Boolean(data.welcomeSkipped),
    activeTutorialId: isValidModuleId(data.activeTutorialId)
      ? data.activeTutorialId
      : null,
    modules,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
  };
}

export async function loadLearningProgress(
  userId?: number | string | null
): Promise<LearningProgressState> {
  const storage = getAsyncStorage();
  if (!storage) {
    return createDefaultLearningProgress();
  }
  const key = getLearningStorageKey(userId);
  try {
    const stored = await storage.getItem(key);
    if (stored) {
      const parsed = JSON.parse(stored);
      return sanitizeLearningProgress(parsed);
    }

    // One-time migration from legacy global tour flag if no explicit record exists
    const legacySeen = await storage.getItem(LEGACY_APP_TOUR_STORAGE_KEY);
    if (legacySeen === '1') {
      const migrated = createDefaultLearningProgress();
      migrated.welcomeSeen = true;
      migrated.updatedAt = new Date().toISOString();
      return migrated;
    }

    return createDefaultLearningProgress();
  } catch {
    // Gracefully recover from corrupt JSON or unavailable storage
    return createDefaultLearningProgress();
  }
}

export async function saveLearningProgress(
  state: LearningProgressState,
  userId?: number | string | null
): Promise<boolean> {
  const storage = getAsyncStorage();
  if (!storage) {
    return false;
  }
  const key = getLearningStorageKey(userId);
  try {
    const sanitized = sanitizeLearningProgress(state);
    await storage.setItem(key, JSON.stringify(sanitized));
    return true;
  } catch {
    return false;
  }
}

export async function clearLearningProgress(
  userId?: number | string | null
): Promise<void> {
  const storage = getAsyncStorage();
  if (!storage) {
    return;
  }
  const key = getLearningStorageKey(userId);
  try {
    await storage.removeItem(key);
  } catch {
    // Ignore storage removal errors
  }
}

export function markWelcomeComplete(
  state: LearningProgressState,
  options?: { skipped?: boolean }
): LearningProgressState {
  const now = new Date().toISOString();
  return {
    ...state,
    welcomeSeen: true,
    welcomeSkipped: Boolean(options?.skipped),
    updatedAt: now,
  };
}

export function startModuleTutorial(
  state: LearningProgressState,
  moduleId: TutorialModuleId,
  options?: { resume?: boolean }
): LearningProgressState {
  const now = new Date().toISOString();
  const prev = state.modules[moduleId] ?? createEmptyModuleProgress();
  const shouldResume =
    options?.resume !== false &&
    (prev.status === 'in_progress' || prev.status === 'skipped') &&
    prev.currentStepIndex > 0;

  return {
    ...state,
    welcomeSeen: true,
    activeTutorialId: moduleId,
    modules: {
      ...state.modules,
      [moduleId]: {
        ...prev,
        status: 'in_progress',
        currentStepIndex: shouldResume ? prev.currentStepIndex : 0,
        completedStepIds: shouldResume ? prev.completedStepIds : prev.status === 'completed' ? [] : prev.completedStepIds,
        updatedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function advanceTutorialStep(
  state: LearningProgressState,
  moduleId: TutorialModuleId,
  totalSteps: number,
  stepId?: string
): LearningProgressState {
  const now = new Date().toISOString();
  const prev = state.modules[moduleId] ?? createEmptyModuleProgress();
  const safeTotal = Math.max(1, totalSteps);
  const completedStepIds = stepId
    ? Array.from(new Set([...prev.completedStepIds, stepId]))
    : prev.completedStepIds;

  const isLastStep = prev.currentStepIndex >= safeTotal - 1;
  if (isLastStep) {
    return {
      ...state,
      activeTutorialId: null,
      modules: {
        ...state.modules,
        [moduleId]: {
          ...prev,
          status: 'completed',
          currentStepIndex: safeTotal - 1,
          completedStepIds,
          updatedAt: now,
        },
      },
      updatedAt: now,
    };
  }

  return {
    ...state,
    activeTutorialId: moduleId,
    modules: {
      ...state.modules,
      [moduleId]: {
        ...prev,
        status: 'in_progress',
        currentStepIndex: Math.min(safeTotal - 1, prev.currentStepIndex + 1),
        completedStepIds,
        updatedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function goToPreviousTutorialStep(
  state: LearningProgressState,
  moduleId: TutorialModuleId
): LearningProgressState {
  const now = new Date().toISOString();
  const prev = state.modules[moduleId] ?? createEmptyModuleProgress();
  return {
    ...state,
    activeTutorialId: moduleId,
    modules: {
      ...state.modules,
      [moduleId]: {
        ...prev,
        status: 'in_progress',
        currentStepIndex: Math.max(0, prev.currentStepIndex - 1),
        updatedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function skipModuleTutorial(
  state: LearningProgressState,
  moduleId: TutorialModuleId
): LearningProgressState {
  const now = new Date().toISOString();
  const prev = state.modules[moduleId] ?? createEmptyModuleProgress();
  return {
    ...state,
    activeTutorialId: null,
    modules: {
      ...state.modules,
      [moduleId]: {
        ...prev,
        status: prev.status === 'completed' ? 'completed' : 'skipped',
        currentStepIndex: prev.currentStepIndex,
        updatedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function completeModuleTutorial(
  state: LearningProgressState,
  moduleId: TutorialModuleId
): LearningProgressState {
  const now = new Date().toISOString();
  const prev = state.modules[moduleId] ?? createEmptyModuleProgress();
  return {
    ...state,
    activeTutorialId: null,
    modules: {
      ...state.modules,
      [moduleId]: {
        ...prev,
        status: 'completed',
        updatedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function replayModuleTutorial(
  state: LearningProgressState,
  moduleId: TutorialModuleId
): LearningProgressState {
  const now = new Date().toISOString();
  return {
    ...state,
    welcomeSeen: true,
    activeTutorialId: moduleId,
    modules: {
      ...state.modules,
      [moduleId]: {
        status: 'in_progress',
        currentStepIndex: 0,
        completedStepIds: [],
        updatedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function resetAllTutorials(): LearningProgressState {
  return createDefaultLearningProgress();
}

export function getLearningCompletionSummary(state: LearningProgressState): {
  completedCount: number;
  totalCount: number;
  percentage: number;
  nextRecommendedModuleId: TutorialModuleId;
} {
  const totalCount = TUTORIAL_MODULE_IDS.length;
  let completedCount = 0;
  let nextRecommendedModuleId: TutorialModuleId = TUTORIAL_MODULE_IDS[0];
  let foundIncomplete = false;

  for (const id of TUTORIAL_MODULE_IDS) {
    const mod = state.modules[id];
    if (mod?.status === 'completed') {
      completedCount += 1;
    } else if (!foundIncomplete) {
      nextRecommendedModuleId = id;
      foundIncomplete = true;
    }
  }

  return {
    completedCount,
    totalCount,
    percentage: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0,
    nextRecommendedModuleId,
  };
}

export function resolveModuleFromRoute(segments: readonly string[]): TutorialModuleId {
  if (!Array.isArray(segments) || segments.length === 0) {
    return 'dashboard';
  }
  const normalized = segments.map((s) => String(s || '').toLowerCase());
  if (normalized.includes('copilot')) return 'copilot';
  if (normalized.includes('tasks')) return 'tasks';
  if (normalized.includes('calendar')) return 'calendar';
  if (normalized.includes('finance')) return 'finance';
  if (normalized.includes('profile')) return 'profile';
  return 'dashboard';
}
