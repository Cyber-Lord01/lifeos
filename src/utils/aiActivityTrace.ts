import {
  AIActionType,
  CopilotPendingActionState,
  CopilotPendingActionStatus,
} from '../types';
import type { AITaskComposerState } from './aiTaskComposer';

export type AIActivityStatus =
  | 'pending'
  | 'active'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AIActivityItemType = 'step' | 'reasoning' | 'search' | 'tool';

export interface AIActivitySourceRef {
  id: string;
  title: string;
  domain?: string;
  url?: string;
}

export interface AIActivitySafeMetadata {
  provider?: string;
  model?: string;
  latencyMs?: number;
  privacySanitized?: boolean;
  ephemeralMode?: boolean;
  actionType?: AIActionType;
  actionStatus?: CopilotPendingActionStatus;
  toolName?: string;
  searchQuery?: string;
  filesAccessed?: string[];
  commandsExecuted?: string[];
  outcomeLabel?: string;
  awaitingConfirmation?: boolean;
}

export interface AIActivityItem {
  id: string;
  operationId: string;
  type: AIActivityItemType;
  title: string;
  description?: string;
  status: AIActivityStatus;
  startedAtMs?: number;
  completedAtMs?: number;
  metadata?: AIActivitySafeMetadata;
  sources?: AIActivitySourceRef[];
}

export type AIOperationLifecycleStatus =
  | 'active'
  | 'awaiting_confirmation'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AIOperationTrace {
  operationId: string;
  requestId?: string;
  afterUserMessageId?: string;
  messageId?: string;
  status: AIOperationLifecycleStatus;
  statusLabel: string;
  summaryText?: string;
  startedAtMs: number;
  completedAtMs?: number;
  durationMs?: number;
  items: AIActivityItem[];
}

/**
 * Format elapsed duration with 0.1s precision (`12.4s`, or `1m 12.4s` at >= 60s).
 */
export function formatElapsedDuration(elapsedMs: number): string {
  const safeMs = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const totalTenths = Math.floor(safeMs / 100);
  if (totalTenths < 600) {
    return `${(totalTenths / 10).toFixed(1)}s`;
  }
  const minutes = Math.floor(totalTenths / 600);
  const remainingTenths = totalTenths % 600;
  return `${minutes}m ${(remainingTenths / 10).toFixed(1)}s`;
}

/**
 * Format settled thinking summary using actual measured operation duration.
 */
export function formatThoughtSummary(durationMs: number): string {
  const safeMs = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  const totalTenths = Math.floor(safeMs / 100);
  if (totalTenths < 600) {
    return `Thought for ${(totalTenths / 10).toFixed(1)} seconds`;
  }
  const minutes = Math.floor(totalTenths / 600);
  const remainingTenths = totalTenths % 600;
  return `Thought for ${minutes}m ${(remainingTenths / 10).toFixed(1)}s`;
}

export function isSafeHttpUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getActionTypeDisplayLabel(actionType: AIActionType): string {
  switch (actionType) {
    case 'create_task':
      return 'Create task';
    case 'complete_task':
      return 'Complete task';
    case 'create_calendar_event':
      return 'Create calendar event';
    case 'update_calendar_event':
      return 'Update calendar event';
    case 'delete_calendar_event':
      return 'Delete calendar event';
    default:
      return 'Assistant action';
  }
}

export function describePendingActionTarget(
  pendingAction: CopilotPendingActionState
): string {
  if (pendingAction.proposedTask?.title) {
    return `"${pendingAction.proposedTask.title}"`;
  }
  if (pendingAction.proposedCompletion?.title) {
    return `"${pendingAction.proposedCompletion.title}"`;
  }
  if (pendingAction.proposedCalendarEvent?.title) {
    return `"${pendingAction.proposedCalendarEvent.title}"`;
  }
  if (pendingAction.proposedCalendarEventUpdate?.after?.title) {
    return `"${pendingAction.proposedCalendarEventUpdate.after.title}"`;
  }
  if (pendingAction.proposedCalendarEventDelete?.event?.title) {
    return `"${pendingAction.proposedCalendarEventDelete.event.title}"`;
  }
  return getActionTypeDisplayLabel(pendingAction.actionType);
}

/**
 * Create a new correlated trace when an AI chat request starts.
 */
export function startChatOperationTrace(
  operationId: string,
  afterUserMessageId: string,
  nowMs: number = Date.now()
): AIOperationTrace {
  return {
    operationId,
    afterUserMessageId,
    status: 'active',
    statusLabel: 'Thinking...',
    startedAtMs: nowMs,
    items: [
      {
        id: `${operationId}:request`,
        operationId,
        type: 'step',
        title: 'Requesting LifeOS Copilot',
        description: 'Sending prompt to LifeOS AI service.',
        status: 'active',
        startedAtMs: nowMs,
      },
      {
        id: `${operationId}:summary`,
        operationId,
        type: 'reasoning',
        title: 'Activity summary',
        description: 'Processing prompt under active session privacy controls.',
        status: 'active',
        startedAtMs: nowMs,
      },
    ],
  };
}

export interface CompleteChatTraceInput {
  messageId: string;
  requestId?: string;
  provider?: string;
  model?: string;
  latencyMs?: number;
  privacySanitized?: boolean;
  ephemeralMode?: boolean;
  pendingAction?: CopilotPendingActionState | null;
  taskComposer?: AITaskComposerState | null;
}

/**
 * Transition an active chat trace after the backend response arrives.
 * Distinguishes completed responses from proposed actions awaiting confirmation.
 */
export function completeChatOperationTrace(
  trace: AIOperationTrace,
  input: CompleteChatTraceInput,
  nowMs: number = Date.now()
): AIOperationTrace {
  if (trace.status === 'cancelled' || trace.status === 'failed') {
    return trace;
  }

  const durationMs = Math.max(0, nowMs - trace.startedAtMs);
  const providerSummary = input.provider
    ? `${input.provider}${input.model ? ` (${input.model})` : ''}`
    : 'LifeOS AI';
  const latencyLabel =
    typeof input.latencyMs === 'number' && Number.isFinite(input.latencyMs)
      ? ` in ${formatElapsedDuration(input.latencyMs)}`
      : '';
  const privacySuffix = input.privacySanitized ? ' · privacy minimized' : '';
  const summaryText = formatThoughtSummary(durationMs);

  const nextItems: AIActivityItem[] = trace.items.map((item) => {
    if (item.id === `${trace.operationId}:request`) {
      return {
        ...item,
        title: 'Received LifeOS Copilot response',
        description: `Completed via ${providerSummary}${latencyLabel}.`,
        status: 'completed',
        completedAtMs: nowMs,
        metadata: {
          ...item.metadata,
          provider: input.provider,
          model: input.model,
          latencyMs: input.latencyMs,
          privacySanitized: input.privacySanitized,
          ephemeralMode: input.ephemeralMode,
        },
      };
    }
    if (item.id === `${trace.operationId}:summary`) {
      return {
        ...item,
        description: `Response generated via ${providerSummary}${latencyLabel}${privacySuffix}.`,
        status: 'completed',
        completedAtMs: nowMs,
        metadata: {
          ...item.metadata,
          provider: input.provider,
          model: input.model,
          latencyMs: input.latencyMs,
          privacySanitized: input.privacySanitized,
          ephemeralMode: input.ephemeralMode,
        },
      };
    }
    return item;
  });

  if (input.pendingAction) {
    const actionLabel = getActionTypeDisplayLabel(input.pendingAction.actionType);
    const targetDesc = describePendingActionTarget(input.pendingAction);
    nextItems.push({
      id: `${trace.operationId}:proposal:${input.pendingAction.actionId}`,
      operationId: trace.operationId,
      type: 'tool',
      title: `Proposed action: ${actionLabel}`,
      description: `${targetDesc} — waiting for your confirmation before executing.`,
      status: 'pending',
      startedAtMs: nowMs,
      metadata: {
        toolName: input.pendingAction.actionType,
        actionType: input.pendingAction.actionType,
        actionStatus: input.pendingAction.status,
        awaitingConfirmation: true,
        outcomeLabel: 'Waiting for your confirmation',
      },
    });

    return {
      ...trace,
      requestId: input.requestId ?? trace.requestId,
      messageId: input.messageId,
      status: 'awaiting_confirmation',
      statusLabel: 'Waiting for your confirmation',
      summaryText,
      completedAtMs: nowMs,
      durationMs,
      items: nextItems,
    };
  }

  if (input.taskComposer) {
    const draftTitle = input.taskComposer.title?.trim()
      ? `"${input.taskComposer.title.trim()}"`
      : 'Task Composer draft';
    nextItems.push({
      id: `${trace.operationId}:composer:${input.taskComposer.draftId}`,
      operationId: trace.operationId,
      type: 'tool',
      title: 'Prepared Task Composer draft',
      description: `${draftTitle} — ready for you to review and edit before submitting.`,
      status: 'pending',
      startedAtMs: nowMs,
      metadata: {
        toolName: 'prepare_task_composer',
        actionType: 'create_task',
        awaitingConfirmation: true,
        outcomeLabel: 'Draft ready for review',
      },
    });

    return {
      ...trace,
      requestId: input.requestId ?? trace.requestId,
      messageId: input.messageId,
      status: 'awaiting_confirmation',
      statusLabel: 'Draft ready for review',
      summaryText,
      completedAtMs: nowMs,
      durationMs,
      items: nextItems,
    };
  }

  return {
    ...trace,
    requestId: input.requestId ?? trace.requestId,
    messageId: input.messageId,
    status: 'completed',
    statusLabel: summaryText,
    summaryText,
    completedAtMs: nowMs,
    durationMs,
    items: nextItems,
  };
}

/**
 * Mark an operation failed without ever fabricating a completion summary.
 */
export function failChatOperationTrace(
  trace: AIOperationTrace,
  errorMessage: string,
  nowMs: number = Date.now()
): AIOperationTrace {
  const durationMs = Math.max(0, nowMs - trace.startedAtMs);
  const safeError = errorMessage.trim() || 'AI request failed.';

  const nextItems: AIActivityItem[] = trace.items.map((item) => {
    if (item.status === 'active') {
      return {
        ...item,
        status: 'failed',
        completedAtMs: nowMs,
        description: item.type === 'step' ? safeError : item.description,
      };
    }
    return item;
  });

  return {
    ...trace,
    status: 'failed',
    statusLabel: `Failed after ${formatElapsedDuration(durationMs)}`,
    summaryText: undefined,
    completedAtMs: nowMs,
    durationMs,
    items: nextItems,
  };
}

/**
 * Mark an operation cancelled without marking unfinished items completed.
 */
export function cancelChatOperationTrace(
  trace: AIOperationTrace,
  reason: string = 'Request cancelled before completion.',
  nowMs: number = Date.now()
): AIOperationTrace {
  const durationMs = Math.max(0, nowMs - trace.startedAtMs);

  const nextItems: AIActivityItem[] = trace.items.map((item) => {
    if (item.status === 'active' || item.status === 'pending') {
      return {
        ...item,
        status: 'cancelled',
        completedAtMs: nowMs,
        metadata: item.metadata
          ? {
              ...item.metadata,
              awaitingConfirmation: false,
              outcomeLabel:
                item.type === 'tool' ? 'Cancelled' : item.metadata.outcomeLabel,
            }
          : undefined,
      };
    }
    return item;
  });

  return {
    ...trace,
    status: 'cancelled',
    statusLabel: `Cancelled after ${formatElapsedDuration(durationMs)}`,
    summaryText: reason,
    completedAtMs: nowMs,
    durationMs,
    items: nextItems,
  };
}

export function startTaskComposerSubmitTrace(
  trace: AIOperationTrace,
  draftId: string,
  targetLabel: string,
  nowMs: number = Date.now()
): AIOperationTrace {
  const composerItemId = `${trace.operationId}:composer:${draftId}`;
  const submitStepId = `${trace.operationId}:composer-submit:${draftId}`;
  let hasSubmitStep = false;

  const updatedItems: AIActivityItem[] = trace.items.map((item) => {
    if (item.id === composerItemId) {
      return {
        ...item,
        status: 'active',
        completedAtMs: undefined,
        metadata: {
          ...item.metadata,
          awaitingConfirmation: false,
          outcomeLabel: 'Submitting proposal...',
        },
      };
    }
    if (item.id === submitStepId) {
      hasSubmitStep = true;
      return {
        ...item,
        status: 'active',
        description: `Validating and submitting ${targetLabel} for confirmation.`,
        startedAtMs: nowMs,
        completedAtMs: undefined,
      };
    }
    return item;
  });

  if (!hasSubmitStep) {
    updatedItems.push({
      id: submitStepId,
      operationId: trace.operationId,
      type: 'step',
      title: 'Submitting task proposal',
      description: `Validating and submitting ${targetLabel} for confirmation.`,
      status: 'active',
      startedAtMs: nowMs,
      metadata: {
        toolName: 'propose_task',
        actionType: 'create_task',
      },
    });
  }

  return {
    ...trace,
    status: 'active',
    statusLabel: 'Submitting task proposal...',
    items: updatedItems,
  };
}

export function completeTaskComposerSubmitTrace(
  trace: AIOperationTrace,
  draftId: string,
  pendingAction: CopilotPendingActionState,
  nowMs: number = Date.now()
): AIOperationTrace {
  const composerItemId = `${trace.operationId}:composer:${draftId}`;
  const submitStepId = `${trace.operationId}:composer-submit:${draftId}`;
  const proposalItemId = `${trace.operationId}:proposal:${pendingAction.actionId}`;
  const targetDesc = describePendingActionTarget(pendingAction);
  const durationMs = Math.max(0, nowMs - trace.startedAtMs);

  const nextItems: AIActivityItem[] = trace.items
    .filter((item) => item.id !== proposalItemId)
    .map((item) => {
      if (item.id === composerItemId) {
        return {
          ...item,
          status: 'completed',
          completedAtMs: nowMs,
          metadata: {
            ...item.metadata,
            awaitingConfirmation: false,
            outcomeLabel: 'Submitted for confirmation',
          },
        };
      }
      if (item.id === submitStepId) {
        return {
          ...item,
          status: 'completed',
          description: `${targetDesc} validated and queued for your confirmation.`,
          completedAtMs: nowMs,
        };
      }
      return item;
    });

  nextItems.push({
    id: proposalItemId,
    operationId: trace.operationId,
    type: 'tool',
    title: 'Proposed action: Create task',
    description: `${targetDesc} — waiting for your confirmation before executing.`,
    status: 'pending',
    startedAtMs: nowMs,
    metadata: {
      toolName: 'create_task',
      actionType: 'create_task',
      actionStatus: pendingAction.status,
      awaitingConfirmation: true,
      outcomeLabel: 'Waiting for your confirmation',
    },
  });

  return {
    ...trace,
    status: 'awaiting_confirmation',
    statusLabel: 'Waiting for your confirmation',
    completedAtMs: nowMs,
    durationMs,
    items: nextItems,
  };
}

export function failTaskComposerSubmitTrace(
  trace: AIOperationTrace,
  draftId: string,
  errorMessage: string,
  nowMs: number = Date.now()
): AIOperationTrace {
  const composerItemId = `${trace.operationId}:composer:${draftId}`;
  const submitStepId = `${trace.operationId}:composer-submit:${draftId}`;
  const safeError = errorMessage.trim() || 'Could not submit task proposal.';
  const durationMs = Math.max(0, nowMs - trace.startedAtMs);

  const nextItems: AIActivityItem[] = trace.items.map((item) => {
    if (item.id === composerItemId) {
      return {
        ...item,
        status: 'pending',
        completedAtMs: undefined,
        metadata: {
          ...item.metadata,
          awaitingConfirmation: true,
          outcomeLabel: 'Draft ready for review',
        },
      };
    }
    if (item.id === submitStepId) {
      return {
        ...item,
        status: 'failed',
        description: safeError,
        completedAtMs: nowMs,
      };
    }
    return item;
  });

  return {
    ...trace,
    status: 'failed',
    statusLabel: 'Proposal submission failed',
    summaryText: safeError,
    completedAtMs: nowMs,
    durationMs,
    items: nextItems,
  };
}

/**
 * Update a trace cleanly when the user confirms or cancels a pending AI action.
 */
export function startPendingActionDecisionTrace(
  trace: AIOperationTrace,
  actionType: AIActionType,
  actionId: string,
  operation: 'confirm' | 'cancel',
  targetLabel: string,
  nowMs: number = Date.now()
): AIOperationTrace {
  const label = getActionTypeDisplayLabel(actionType);
  const stepId = `${trace.operationId}:decision:${operation}:${actionId}`;
  const proposalItemId = `${trace.operationId}:proposal:${actionId}`;
  let hasDecisionStep = false;

  const updatedItems: AIActivityItem[] = trace.items.map((item) => {
    if (item.id === proposalItemId) {
      return {
        ...item,
        status: 'active',
        completedAtMs: undefined,
        metadata: {
          ...item.metadata,
          actionStatus: operation === 'confirm' ? 'confirming' : 'cancelling',
          awaitingConfirmation: false,
          outcomeLabel:
            operation === 'confirm'
              ? 'Executing on backend...'
              : 'Cancelling on backend...',
        },
      };
    }
    if (item.id === stepId) {
      hasDecisionStep = true;
      return {
        ...item,
        status: 'active',
        description:
          operation === 'confirm'
            ? `Sending confirmation for ${targetLabel} to LifeOS backend.`
            : `Cancelling ${targetLabel} on LifeOS backend.`,
        startedAtMs: nowMs,
        completedAtMs: undefined,
        metadata: {
          ...item.metadata,
          actionType,
          actionStatus: operation === 'confirm' ? 'confirming' : 'cancelling',
        },
      };
    }
    return item;
  });

  if (!hasDecisionStep) {
    updatedItems.push({
      id: stepId,
      operationId: trace.operationId,
      type: 'step',
      title:
        operation === 'confirm'
          ? `Confirming & executing: ${label}`
          : `Cancelling proposal: ${label}`,
      description:
        operation === 'confirm'
          ? `Sending confirmation for ${targetLabel} to LifeOS backend.`
          : `Cancelling ${targetLabel} on LifeOS backend.`,
      status: 'active',
      startedAtMs: nowMs,
      metadata: {
        actionType,
        actionStatus: operation === 'confirm' ? 'confirming' : 'cancelling',
      },
    });
  }

  return {
    ...trace,
    status: 'active',
    statusLabel:
      operation === 'confirm'
        ? `Executing ${label.toLowerCase()}...`
        : 'Cancelling proposal...',
    items: updatedItems,
  };
}

export function finishPendingActionDecisionTrace(
  trace: AIOperationTrace,
  actionType: AIActionType,
  actionId: string,
  outcome: 'executed' | 'cancelled' | 'expired' | 'unavailable' | 'failed',
  detailMessage: string,
  nowMs: number = Date.now()
): AIOperationTrace {
  const proposalItemId = `${trace.operationId}:proposal:${actionId}`;
  const confirmStepId = `${trace.operationId}:decision:confirm:${actionId}`;
  const cancelStepId = `${trace.operationId}:decision:cancel:${actionId}`;
  const label = getActionTypeDisplayLabel(actionType);
  const durationMs = Math.max(0, nowMs - trace.startedAtMs);

  const nextProposalStatus: AIActivityStatus =
    outcome === 'executed'
      ? 'completed'
      : outcome === 'cancelled'
        ? 'cancelled'
        : 'failed';

  const nextOutcomeLabel =
    outcome === 'executed'
      ? 'Executed & synced'
      : outcome === 'cancelled'
        ? 'Cancelled by user'
        : outcome === 'expired'
          ? 'Expired'
          : outcome === 'unavailable'
            ? 'Unavailable'
            : 'Failed';

  const nextItems: AIActivityItem[] = trace.items.map((item) => {
    if (item.id === proposalItemId) {
      return {
        ...item,
        status: nextProposalStatus,
        description: detailMessage,
        completedAtMs: nowMs,
        metadata: {
          ...item.metadata,
          awaitingConfirmation: false,
          actionStatus:
            outcome === 'executed'
              ? 'executed'
              : outcome === 'cancelled'
                ? 'cancelled'
                : outcome === 'expired'
                  ? 'expired'
                  : outcome === 'unavailable'
                    ? 'unavailable'
                    : 'error',
          outcomeLabel: nextOutcomeLabel,
        },
      };
    }
    if (item.id === confirmStepId || item.id === cancelStepId) {
      const stepStatus: AIActivityStatus =
        outcome === 'executed'
          ? 'completed'
          : outcome === 'cancelled' && item.id === cancelStepId
            ? 'cancelled'
            : outcome === 'cancelled'
              ? 'cancelled'
              : 'failed';
      return {
        ...item,
        status: stepStatus,
        description: detailMessage,
        completedAtMs: nowMs,
      };
    }
    return item;
  });

  if (outcome === 'executed') {
    return {
      ...trace,
      status: 'completed',
      statusLabel: `${label} completed`,
      summaryText: `${label} completed (${formatElapsedDuration(durationMs)})`,
      completedAtMs: nowMs,
      durationMs,
      items: nextItems,
    };
  }

  if (outcome === 'cancelled') {
    return {
      ...trace,
      status: 'cancelled',
      statusLabel: 'Proposal cancelled',
      summaryText: detailMessage,
      completedAtMs: nowMs,
      durationMs,
      items: nextItems,
    };
  }

  return {
    ...trace,
    status: 'failed',
    statusLabel:
      outcome === 'expired'
        ? 'Proposal expired'
        : outcome === 'unavailable'
          ? 'Proposal unavailable'
          : `${label} failed`,
    summaryText: detailMessage,
    completedAtMs: nowMs,
    durationMs,
    items: nextItems,
  };
}

/**
 * Correlation-safe updater: guarantees updates for one `operationId` cannot
 * mutate or bleed into any other operation's trace.
 */
export function applyCorrelatedTraceUpdate(
  traces: readonly AIOperationTrace[],
  operationId: string,
  updater: (trace: AIOperationTrace) => AIOperationTrace
): AIOperationTrace[] {
  let changed = false;
  const next = traces.map((trace) => {
    if (trace.operationId !== operationId) {
      return trace;
    }
    const updated = updater(trace);
    if (updated !== trace) {
      changed = true;
    }
    return updated;
  });
  return changed ? next : (traces as AIOperationTrace[]);
}

export const MAX_SETTLED_OPERATION_TRACES = 25;

/**
 * Bound in-memory trace history during long sessions by evicting only the oldest
 * settled traces (`completed`, `failed`, `cancelled`) beyond `maxSettled`, while
 * unconditionally retaining every `active`, `awaiting_confirmation`, or protected trace.
 */
export function pruneOperationTraces(
  traces: readonly AIOperationTrace[],
  options?: {
    maxSettled?: number;
    protectedOperationIds?: ReadonlySet<string>;
  }
): AIOperationTrace[] {
  const maxSettled = options?.maxSettled ?? MAX_SETTLED_OPERATION_TRACES;
  const protectedIds = options?.protectedOperationIds;

  const isPinned = (trace: AIOperationTrace): boolean =>
    trace.status === 'active' ||
    trace.status === 'awaiting_confirmation' ||
    Boolean(protectedIds?.has(trace.operationId));

  let settledCount = 0;
  for (const trace of traces) {
    if (!isPinned(trace)) {
      settledCount += 1;
    }
  }

  if (settledCount <= maxSettled) {
    return traces as AIOperationTrace[];
  }

  let toDrop = settledCount - maxSettled;
  const result: AIOperationTrace[] = [];
  for (const trace of traces) {
    if (toDrop > 0 && !isPinned(trace)) {
      toDrop -= 1;
      continue;
    }
    result.push(trace);
  }
  return result;
}
