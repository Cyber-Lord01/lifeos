import { AIPendingTaskProposal } from '../types';

/**
 * Normalizes an optional string value, trimming surrounding whitespace and returning
 * `undefined` if the input is not a string or is blank after trimming.
 */
export function normalizeOptionalActionString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Checks whether an ISO expiration timestamp is missing/unparseable or at/past `nowMs`.
 */
export function isPendingActionExpired(
  expiresAt?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (typeof expiresAt !== 'string' || !expiresAt.trim()) {
    return true;
  }
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) {
    return true;
  }
  return parsed <= nowMs;
}

/**
 * Formats proposed due date and time slot for preview UI without UTC calendar-day shifting.
 */
export function formatPendingTaskDueSummary(
  proposedTask: Pick<AIPendingTaskProposal, 'due_date' | 'time_slot'>
): string | null {
  const parts: string[] = [];
  const rawDue = normalizeOptionalActionString(proposedTask.due_date);

  if (rawDue) {
    const dateOnlyMatch = rawDue.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T00:00:00)/);
    if (dateOnlyMatch) {
      const year = Number(dateOnlyMatch[1]);
      const month = Number(dateOnlyMatch[2]);
      const day = Number(dateOnlyMatch[3]);
      const localDate = new Date(year, month - 1, day);
      if (!Number.isNaN(localDate.getTime())) {
        parts.push(
          localDate.toLocaleDateString([], {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        );
      } else {
        parts.push(rawDue.slice(0, 10));
      }
    } else {
      const parsed = new Date(rawDue);
      if (!Number.isNaN(parsed.getTime())) {
        parts.push(
          parsed.toLocaleDateString([], {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        );
      } else {
        parts.push(rawDue);
      }
    }
  }

  const timeSlot = normalizeOptionalActionString(proposedTask.time_slot);
  if (timeSlot) {
    parts.push(timeSlot);
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}
