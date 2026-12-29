import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import { useLifeOS } from '../context/LifeOSContext';

let OptionalExpoRouter: {
  useRouter?: () => { push?: (route: unknown) => void };
  useSegments?: () => readonly string[];
} | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  OptionalExpoRouter = require('expo-router');
} catch {
  OptionalExpoRouter = null;
}
import {
  LearningProgressState,
  TutorialModuleId,
  advanceTutorialStep,
  createDefaultLearningProgress,
  getLearningCompletionSummary,
  goToPreviousTutorialStep,
  loadLearningProgress,
  markWelcomeComplete,
  replayModuleTutorial,
  resetAllTutorials,
  resolveModuleFromRoute,
  saveLearningProgress,
  skipModuleTutorial,
  startModuleTutorial,
} from '../services/learningService';
import { getNextTutorialModuleId, getTutorialModuleById } from '../data/learningContent';

export interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type HelpCentreTab = 'guides' | 'faq' | 'copilot';

export interface CompletionBannerState {
  moduleId: TutorialModuleId;
  nextModuleId: TutorialModuleId | null;
}

export type TargetMeasureFn = () => Promise<SpotlightRect | null>;

export interface LearningContextValue {
  progress: LearningProgressState;
  isLoaded: boolean;
  currentModule: TutorialModuleId;
  welcomeVisible: boolean;
  helpCentreVisible: boolean;
  helpCentreInitialTab: HelpCentreTab;
  completionBanner: CompletionBannerState | null;
  completedCount: number;
  totalCount: number;
  completionPercentage: number;
  nextRecommendedModuleId: TutorialModuleId;
  registerTarget: (id: string, measureFn: TargetMeasureFn) => void;
  unregisterTarget: (id: string, measureFn?: TargetMeasureFn) => void;
  measureTargetByIds: (targetIds: readonly string[]) => Promise<SpotlightRect | null>;
  openWelcome: () => void;
  dismissWelcome: (skipped?: boolean) => void;
  startFromWelcome: (moduleId?: TutorialModuleId) => void;
  openHelpCentre: (options?: { tab?: HelpCentreTab }) => void;
  closeHelpCentre: () => void;
  startTutorial: (moduleId: TutorialModuleId, options?: { resume?: boolean }) => void;
  nextStep: () => void;
  previousStep: () => void;
  skipTutorial: () => void;
  replayTutorial: (moduleId: TutorialModuleId) => void;
  dismissCompletionBanner: () => void;
  askCopilotQuestion: (prompt: string) => void;
  resetLearningProgress: () => void;
}

const DEFAULT_PROGRESS = createDefaultLearningProgress();

const NOOP_LEARNING_CONTEXT: LearningContextValue = {
  progress: DEFAULT_PROGRESS,
  isLoaded: false,
  currentModule: 'dashboard',
  welcomeVisible: false,
  helpCentreVisible: false,
  helpCentreInitialTab: 'guides',
  completionBanner: null,
  completedCount: 0,
  totalCount: 7,
  completionPercentage: 0,
  nextRecommendedModuleId: 'dashboard',
  registerTarget: () => {},
  unregisterTarget: () => {},
  measureTargetByIds: async () => null,
  openWelcome: () => {},
  dismissWelcome: () => {},
  startFromWelcome: () => {},
  openHelpCentre: () => {},
  closeHelpCentre: () => {},
  startTutorial: () => {},
  nextStep: () => {},
  previousStep: () => {},
  skipTutorial: () => {},
  replayTutorial: () => {},
  dismissCompletionBanner: () => {},
  askCopilotQuestion: () => {},
  resetLearningProgress: () => {},
};

const LearningContext = createContext<LearningContextValue>(NOOP_LEARNING_CONTEXT);

export const LearningProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, isOnboardingCompleted, currentUser } = useLifeOS();
  const router =
    typeof OptionalExpoRouter?.useRouter === 'function'
      ? OptionalExpoRouter.useRouter()
      : null;
  const segmentsRaw =
    typeof OptionalExpoRouter?.useSegments === 'function'
      ? OptionalExpoRouter.useSegments()
      : [];
  const segments = Array.isArray(segmentsRaw) ? (segmentsRaw as string[]) : [];

  const userId = currentUser?.id ?? null;
  const currentModule = useMemo(() => resolveModuleFromRoute(segments), [segments]);

  const [progress, setProgress] = useState<LearningProgressState>(() =>
    createDefaultLearningProgress()
  );
  const [isLoaded, setIsLoaded] = useState(false);
  const [welcomeVisible, setWelcomeVisible] = useState(false);
  const [helpCentreVisible, setHelpCentreVisible] = useState(false);
  const [helpCentreInitialTab, setHelpCentreInitialTab] = useState<HelpCentreTab>('guides');
  const [completionBanner, setCompletionBanner] = useState<CompletionBannerState | null>(null);

  const loadGenRef = useRef(0);
  const activeUserIdRef = useRef<number | string | null>(userId);
  activeUserIdRef.current = userId;

  const targetRegistryRef = useRef<Map<string, TargetMeasureFn>>(new Map());

  const persistProgress = useCallback((nextState: LearningProgressState) => {
    const uid = activeUserIdRef.current;
    void saveLearningProgress(nextState, uid);
  }, []);

  // Load/reset learning progress on auth changes and account switching
  useEffect(() => {
    const gen = ++loadGenRef.current;

    if (isLoading) {
      return;
    }

    if (!isAuthenticated) {
      setProgress(createDefaultLearningProgress());
      setIsLoaded(false);
      setWelcomeVisible(false);
      setHelpCentreVisible(false);
      setCompletionBanner(null);
      return;
    }

    setIsLoaded(false);
    setWelcomeVisible(false);
    setHelpCentreVisible(false);
    setCompletionBanner(null);

    loadLearningProgress(userId)
      .then((loaded) => {
        if (loadGenRef.current !== gen) return;
        // Clear any stale activeTutorialId left open on app crash so users aren't trapped unexpectedly,
        // while keeping currentStepIndex & status intact so they can Resume cleanly.
        const cleanLoaded: LearningProgressState = {
          ...loaded,
          activeTutorialId: null,
        };
        setProgress(cleanLoaded);
        setIsLoaded(true);
        if (isOnboardingCompleted && !cleanLoaded.welcomeSeen) {
          setWelcomeVisible(true);
        }
      })
      .catch(() => {
        if (loadGenRef.current !== gen) return;
        const fresh = createDefaultLearningProgress();
        setProgress(fresh);
        setIsLoaded(true);
        if (isOnboardingCompleted) {
          setWelcomeVisible(true);
        }
      });
  }, [isAuthenticated, isLoading, isOnboardingCompleted, userId]);

  // Trigger welcome once onboarding flips to complete for an already-loaded authenticated user
  useEffect(() => {
    if (
      isAuthenticated &&
      !isLoading &&
      isOnboardingCompleted &&
      isLoaded &&
      !progress.welcomeSeen &&
      !progress.activeTutorialId &&
      !helpCentreVisible &&
      !completionBanner
    ) {
      setWelcomeVisible(true);
    }
  }, [
    isAuthenticated,
    isLoading,
    isOnboardingCompleted,
    isLoaded,
    progress.welcomeSeen,
    progress.activeTutorialId,
    helpCentreVisible,
    completionBanner,
  ]);

  const registerTarget = useCallback((id: string, measureFn: TargetMeasureFn) => {
    if (!id) return;
    targetRegistryRef.current.set(id, measureFn);
  }, []);

  const unregisterTarget = useCallback((id: string, measureFn?: TargetMeasureFn) => {
    if (!id) return;
    if (!measureFn || targetRegistryRef.current.get(id) === measureFn) {
      targetRegistryRef.current.delete(id);
    }
  }, []);

  const measureTargetByIds = useCallback(
    async (targetIds: readonly string[]): Promise<SpotlightRect | null> => {
      if (!Array.isArray(targetIds) || targetIds.length === 0) {
        return null;
      }

      // 1. Prefer native/cross-platform registered measureInWindow refs
      for (const id of targetIds) {
        const fn = targetRegistryRef.current.get(id);
        if (fn) {
          try {
            const rect = await fn();
            if (rect && rect.width > 0 && rect.height > 0) {
              return rect;
            }
          } catch {
            // Fall through to next candidate / web DOM lookup
          }
        }
      }

      // 2. Web DOM fallback via data-testid
      if (
        Platform.OS === 'web' &&
        typeof document !== 'undefined' &&
        typeof window !== 'undefined'
      ) {
        for (const id of targetIds) {
          const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
          if (!el) continue;
          const raw = el.getBoundingClientRect();
          if (raw.width > 0 && raw.height > 0) {
            if (raw.top < 16 || raw.bottom > window.innerHeight - 16) {
              try {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              } catch {
                // Ignore scrollIntoView errors
              }
            }
            return {
              x: raw.left,
              y: raw.top,
              width: raw.width,
              height: raw.height,
            };
          }
        }
      }

      return null;
    },
    []
  );

  const navigateSafe = useCallback(
    (route: string) => {
      if (router && typeof router.push === 'function') {
        try {
          router.push(route as never);
        } catch {
          // Ignore navigation errors inside isolated test environments
        }
      }
    },
    [router]
  );

  const openWelcome = useCallback(() => {
    setHelpCentreVisible(false);
    setCompletionBanner(null);
    setWelcomeVisible(true);
  }, []);

  const dismissWelcome = useCallback(
    (skipped = false) => {
      setWelcomeVisible(false);
      setProgress((prev) => {
        const next = markWelcomeComplete(prev, { skipped });
        persistProgress(next);
        return next;
      });
    },
    [persistProgress]
  );

  const startTutorial = useCallback(
    (moduleId: TutorialModuleId, options?: { resume?: boolean }) => {
      setWelcomeVisible(false);
      setHelpCentreVisible(false);
      setCompletionBanner(null);

      setProgress((prev) => {
        const next = startModuleTutorial(prev, moduleId, options);
        persistProgress(next);
        const modDef = getTutorialModuleById(moduleId);
        const stepIdx = next.modules[moduleId]?.currentStepIndex ?? 0;
        const targetStep = modDef.steps[Math.min(stepIdx, modDef.steps.length - 1)];
        if (targetStep?.route) {
          navigateSafe(targetStep.route);
        }
        return next;
      });
    },
    [persistProgress, navigateSafe]
  );

  const startFromWelcome = useCallback(
    (moduleId: TutorialModuleId = 'dashboard') => {
      setWelcomeVisible(false);
      startTutorial(moduleId, { resume: false });
    },
    [startTutorial]
  );

  const openHelpCentre = useCallback((options?: { tab?: HelpCentreTab }) => {
    setCompletionBanner(null);
    setWelcomeVisible(false);
    setHelpCentreInitialTab(options?.tab ?? 'guides');
    setHelpCentreVisible(true);
  }, []);

  const closeHelpCentre = useCallback(() => {
    setHelpCentreVisible(false);
  }, []);

  const nextStep = useCallback(() => {
    setProgress((prev) => {
      const activeId = prev.activeTutorialId;
      if (!activeId) return prev;
      const modDef = getTutorialModuleById(activeId);
      const next = advanceTutorialStep(
        prev,
        activeId,
        modDef.steps.length,
        modDef.steps[prev.modules[activeId]?.currentStepIndex ?? 0]?.id
      );
      persistProgress(next);

      if (!next.activeTutorialId) {
        setCompletionBanner({
          moduleId: activeId,
          nextModuleId: getNextTutorialModuleId(activeId),
        });
      } else {
        const newIdx = next.modules[activeId]?.currentStepIndex ?? 0;
        const nextStepDef = modDef.steps[newIdx];
        if (nextStepDef?.route) {
          navigateSafe(nextStepDef.route);
        }
      }
      return next;
    });
  }, [persistProgress, navigateSafe]);

  const previousStep = useCallback(() => {
    setProgress((prev) => {
      const activeId = prev.activeTutorialId;
      if (!activeId) return prev;
      const next = goToPreviousTutorialStep(prev, activeId);
      persistProgress(next);
      const modDef = getTutorialModuleById(activeId);
      const newIdx = next.modules[activeId]?.currentStepIndex ?? 0;
      const targetStep = modDef.steps[newIdx];
      if (targetStep?.route) {
        navigateSafe(targetStep.route);
      }
      return next;
    });
  }, [persistProgress, navigateSafe]);

  const skipTutorial = useCallback(() => {
    setProgress((prev) => {
      const activeId = prev.activeTutorialId;
      if (!activeId) return prev;
      const next = skipModuleTutorial(prev, activeId);
      persistProgress(next);
      return next;
    });
    setCompletionBanner(null);
  }, [persistProgress]);

  const replayTutorial = useCallback(
    (moduleId: TutorialModuleId) => {
      setWelcomeVisible(false);
      setHelpCentreVisible(false);
      setCompletionBanner(null);

      setProgress((prev) => {
        const next = replayModuleTutorial(prev, moduleId);
        persistProgress(next);
        const modDef = getTutorialModuleById(moduleId);
        if (modDef.steps[0]?.route) {
          navigateSafe(modDef.steps[0].route);
        }
        return next;
      });
    },
    [persistProgress, navigateSafe]
  );

  const dismissCompletionBanner = useCallback(() => {
    setCompletionBanner(null);
  }, []);

  const askCopilotQuestion = useCallback(
    (prompt: string) => {
      const trimmed = prompt.trim();
      if (!trimmed) return;
      setHelpCentreVisible(false);
      setWelcomeVisible(false);
      setCompletionBanner(null);
      setProgress((prev) => {
        if (!prev.activeTutorialId) return prev;
        const next = skipModuleTutorial(prev, prev.activeTutorialId);
        persistProgress(next);
        return next;
      });
      navigateSafe(`/copilot?prompt=${encodeURIComponent(trimmed)}`);
    },
    [navigateSafe, persistProgress]
  );

  const resetLearningProgress = useCallback(() => {
    const fresh = resetAllTutorials();
    setProgress(fresh);
    setCompletionBanner(null);
    persistProgress(fresh);
  }, [persistProgress]);

  const summary = useMemo(() => getLearningCompletionSummary(progress), [progress]);

  const value = useMemo<LearningContextValue>(
    () => ({
      progress,
      isLoaded,
      currentModule,
      welcomeVisible,
      helpCentreVisible,
      helpCentreInitialTab,
      completionBanner,
      completedCount: summary.completedCount,
      totalCount: summary.totalCount,
      completionPercentage: summary.percentage,
      nextRecommendedModuleId: summary.nextRecommendedModuleId,
      registerTarget,
      unregisterTarget,
      measureTargetByIds,
      openWelcome,
      dismissWelcome,
      startFromWelcome,
      openHelpCentre,
      closeHelpCentre,
      startTutorial,
      nextStep,
      previousStep,
      skipTutorial,
      replayTutorial,
      dismissCompletionBanner,
      askCopilotQuestion,
      resetLearningProgress,
    }),
    [
      progress,
      isLoaded,
      currentModule,
      welcomeVisible,
      helpCentreVisible,
      helpCentreInitialTab,
      completionBanner,
      summary,
      registerTarget,
      unregisterTarget,
      measureTargetByIds,
      openWelcome,
      dismissWelcome,
      startFromWelcome,
      openHelpCentre,
      closeHelpCentre,
      startTutorial,
      nextStep,
      previousStep,
      skipTutorial,
      replayTutorial,
      dismissCompletionBanner,
      askCopilotQuestion,
      resetLearningProgress,
    ]
  );

  return <LearningContext.Provider value={value}>{children}</LearningContext.Provider>;
};

export function useLearning(): LearningContextValue {
  return useContext(LearningContext);
}
