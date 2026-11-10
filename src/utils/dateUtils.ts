import { CalendarEvent } from '../types';

/**
 * Standard anchor date used across LifeOS demo scenarios.
 */
export const DEMO_ANCHOR_DATE = '2024-10-24';

/**
 * Converts a 12-hour or 24-hour time string into total minutes from midnight (0–1439).
 * Handles formats like "9:00 AM", "09:00", "11:30 AM", "12:30 PM", "14:00", "3:00 PM", "7:45 PM".
 */
export function parseTimeToMinutes(timeStr?: string): number {
  if (!timeStr) return 0;
  const cleaned = timeStr.trim();
  const match = cleaned.match(/(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
  if (!match) return 0;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10) || 0;
  const meridian = match[3]?.toUpperCase();

  if (meridian === 'PM' && hours < 12) {
    hours += 12;
  } else if (meridian === 'AM' && hours === 12) {
    hours = 0;
  }

  return hours * 60 + minutes;
}

/**
 * Derives a 3-letter uppercase month abbreviation from a YYYY-MM-DD date string.
 */
export function getMonthShort(dateStr?: string): string {
  if (!dateStr) return 'OCT';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const monthNum = parseInt(parts[1], 10);
    const months = [
      'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
      'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
    ];
    return months[monthNum - 1] || 'OCT';
  }
  return 'OCT';
}

/**
 * Extracts a 1- or 2-digit day number string from a YYYY-MM-DD date string.
 */
export function getDayNumber(dateStr?: string): string {
  if (!dateStr) return '24';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const day = parseInt(parts[2], 10);
    return isNaN(day) ? '24' : String(day);
  }
  return '24';
}

/**
 * Sorts calendar events chronologically by date first, then by start time in minutes.
 */
export function sortEventsChronologically(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date.localeCompare(b.date);
    }
    return parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime);
  });
}

/**
 * Derives the upcoming meeting and upcoming focus block for the dashboard dynamically.
 * Completely eliminates hardcoded IDs like 'e-2' or 'e-3'.
 *
 * @param events All calendar events in state
 * @param targetDate The date to inspect (defaults to DEMO_ANCHOR_DATE '2024-10-24')
 * @param currentMinutes Minutes from midnight to filter out already-passed events (defaults to 10:00 AM = 600 mins)
 */
export function deriveUpcomingDashboardEvents(
  events: CalendarEvent[],
  targetDate: string = DEMO_ANCHOR_DATE,
  currentMinutes: number = 600 // 10:00 AM, after morning alignment concludes
): {
  nextMeeting: CalendarEvent | undefined;
  focusBlock: CalendarEvent | undefined;
} {
  // Filter for target date first, then sort chronologically
  const dayEvents = sortEventsChronologically(
    events.filter((e) => e.date === targetDate)
  );

  // Fallback to all future events if target date has no events
  const candidateEvents =
    dayEvents.length > 0
      ? dayEvents
      : sortEventsChronologically(events.filter((e) => e.date >= targetDate));

  // Find next collaborative meeting (non-deep-work)
  const meetings = candidateEvents.filter((e) => !e.isDeepWork);
  // Pick next meeting starting at or after current time, or the earliest meeting if none left
  const nextMeeting =
    meetings.find((e) => parseTimeToMinutes(e.startTime) >= currentMinutes) ||
    meetings[0];

  // Find next deep work / focus block
  const focusBlocks = candidateEvents.filter((e) => Boolean(e.isDeepWork));
  const focusBlock =
    focusBlocks.find((e) => parseTimeToMinutes(e.startTime) >= currentMinutes) ||
    focusBlocks[0];

  return { nextMeeting, focusBlock };
}
