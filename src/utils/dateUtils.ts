import { CalendarEvent } from '../types';

/**
 * Standard anchor date used across LifeOS demo scenarios.
 */
export const DEMO_ANCHOR_DATE = '2024-10-24';

/**
 * Standard active workday availability window in hours (9.0 hours = 540 minutes).
 */
export const STANDARD_WORKDAY_HOURS = 9.0;

export interface CalendarGridCell {
  dateStr: string;      // YYYY-MM-DD
  dayNumber: number;
  inCurrentMonth: boolean;
  dots: string[];       // Hex dot colors
}

export interface BookedAndFreeHoursResult {
  bookedHours: number;
  freeHours: number;
  bookedHoursFormatted: string;
  freeHoursFormatted: string;
  totalBookedMinutes: number;
  hasOverlaps: boolean;
}

// LifeOS category dot colors (Electric Azure Blue system)
export const DOT_WORK = '#3B82F6';      // Electric Azure (primary)
export const DOT_PRODUCT = '#60A5FA';   // Bright Azure (secondary)
export const DOT_HEALTH = '#3D8A66';    // Health Green (semantic health domain)
export const DOT_FINANCE = '#4D6B94';   // Finance Accent

// Month and weekday names
export const MONTH_NAMES_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const WEEKDAY_NAMES_FULL = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

export const WEEKDAY_NAMES_SHORT = [
  'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat',
];

export const WEEKDAY_HEADERS_MONDAY_FIRST = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * Converts a 12-hour or 24-hour time string into total minutes from midnight (0–1439).
 * Handles formats like "9:00 AM", "09:00", "11:30 AM", "12:30 PM", "14:00", "3:00 PM", "7:45 PM".
 */
export function parseTimeToMinutes(timeStr?: string): number {
  if (!timeStr) return 0;
  const cleaned = timeStr.trim();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i);
  if (!match) {
    const looseMatch = cleaned.match(/(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i);
    if (!looseMatch) return 0;
    return calculateMinutesFromParts(
      parseInt(looseMatch[1], 10),
      parseInt(looseMatch[2], 10),
      looseMatch[3]
    );
  }

  return calculateMinutesFromParts(
    parseInt(match[1], 10),
    parseInt(match[2], 10),
    match[3]
  );
}

function calculateMinutesFromParts(hours: number, minutes: number, meridian?: string): number {
  let h = isNaN(hours) ? 0 : hours;
  const m = isNaN(minutes) ? 0 : minutes;

  if (meridian) {
    const med = meridian.toUpperCase();
    if (med === 'PM' && h < 12) {
      h += 12;
    } else if (med === 'AM' && h === 12) {
      h = 0;
    }
  }

  return Math.min(1439, Math.max(0, h * 60 + m));
}

/**
 * Calculates event duration in minutes from startTime and endTime.
 * Robustly handles events that cross midnight (e.g. 11:00 PM to 1:00 AM = 120 mins).
 */
export function calculateEventDurationMinutes(
  startTime?: string,
  endTime?: string,
  fallbackMinutes: number = 60
): number {
  if (!startTime || !endTime) return fallbackMinutes;

  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);

  if (endMin < startMin) {
    // Event crosses midnight (e.g. 23:00 to 01:00)
    return (1440 - startMin) + endMin;
  }

  const duration = endMin - startMin;
  return duration > 0 ? duration : fallbackMinutes;
}

/**
 * Returns true if the given Gregorian year is a leap year.
 */
export function isLeapYear(year: number): boolean {
  if (year % 400 === 0) return true;
  if (year % 100 === 0) return false;
  return year % 4 === 0;
}

/**
 * Returns the exact number of days in the specified month of a year (month is 1-12).
 * Correctly accounts for leap-year February (29 days) and 30-day months like September.
 */
export function getDaysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) return 30;
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  if ([4, 6, 9, 11].includes(month)) {
    return 30;
  }
  return 31;
}

/**
 * Formats a JavaScript Date into ISO date string "YYYY-MM-DD" using local components.
 */
export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns today's system date in ISO format "YYYY-MM-DD".
 */
export function getTodayIsoDate(): string {
  return formatIsoDate(new Date());
}

/**
 * Formats a JavaScript Date into month key "YYYY-MM".
 */
export function formatMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Parses an ISO date string "YYYY-MM-DD" into a local Date object.
 */
export function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((v) => parseInt(v, 10));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0); // Midday to prevent timezone boundary jumps
}

/**
 * Formats a month key like "2024-10" into "October 2024".
 */
export function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = parseInt(yearStr, 10) || 2024;
  const month = parseInt(monthStr, 10) || 10;
  const monthName = MONTH_NAMES_FULL[month - 1] || 'October';
  return `${monthName} ${year}`;
}

/**
 * Navigates to the previous month key (e.g. "2024-01" -> "2023-12", "2024-10" -> "2024-09").
 */
export function getPrevMonthKey(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  let year = parseInt(yearStr, 10) || 2024;
  let month = parseInt(monthStr, 10) || 10;

  month -= 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Navigates to the next month key (e.g. "2024-12" -> "2025-01", "2024-10" -> "2024-11").
 */
export function getNextMonthKey(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  let year = parseInt(yearStr, 10) || 2024;
  let month = parseInt(monthStr, 10) || 10;

  month += 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Navigates date string by delta days.
 */
export function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  const d = parseIsoDate(dateStr);
  d.setDate(d.getDate() + deltaDays);
  return formatIsoDate(d);
}

export function getPrevDayDate(dateStr: string): string {
  return addDaysToIsoDate(dateStr, -1);
}

export function getNextDayDate(dateStr: string): string {
  return addDaysToIsoDate(dateStr, 1);
}

export function getPrevWeekDate(dateStr: string): string {
  return addDaysToIsoDate(dateStr, -7);
}

export function getNextWeekDate(dateStr: string): string {
  return addDaysToIsoDate(dateStr, 7);
}

/**
 * Derives a 3-letter uppercase month abbreviation from a YYYY-MM-DD date string.
 */
export function getMonthShort(dateStr?: string): string {
  if (!dateStr) return 'OCT';
  const parts = dateStr.split('-');
  if (parts.length >= 2) {
    const monthNum = parseInt(parts[1], 10);
    return (MONTH_NAMES_SHORT[monthNum - 1] || 'Oct').toUpperCase();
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
 * Formats a date string into "Thursday, Oct 24".
 */
export function formatSelectedDateHeading(dateStr: string): string {
  const dateObj = parseIsoDate(dateStr);
  const weekday = WEEKDAY_NAMES_FULL[dateObj.getDay()] || 'Thursday';
  const monthShort = MONTH_NAMES_SHORT[dateObj.getMonth()] || 'Oct';
  const day = dateObj.getDate();
  return `${weekday}, ${monthShort} ${day}`;
}

/**
 * Formats a date string into "Thursday, October 24" for greeting headers.
 */
export function formatGreetingDate(dateStr: string = getTodayIsoDate()): string {
  const dateObj = parseIsoDate(dateStr);
  const weekday = WEEKDAY_NAMES_FULL[dateObj.getDay()] || 'Thursday';
  const month = MONTH_NAMES_FULL[dateObj.getMonth()] || 'October';
  const day = dateObj.getDate();
  return `${weekday}, ${month} ${day}`;
}

/**
 * Formats a date string into "Thursday, October 24, 2024".
 */
export function formatFullDateHeading(dateStr: string): string {
  const dateObj = parseIsoDate(dateStr);
  const weekday = WEEKDAY_NAMES_FULL[dateObj.getDay()] || 'Thursday';
  const monthFull = MONTH_NAMES_FULL[dateObj.getMonth()] || 'October';
  const day = dateObj.getDate();
  const year = dateObj.getFullYear();
  return `${weekday}, ${monthFull} ${day}, ${year}`;
}

/**
 * Formats week range into "Oct 21 – 27, 2024".
 */
export function formatWeekRangeHeading(startDateStr: string, endDateStr: string): string {
  const start = parseIsoDate(startDateStr);
  const end = parseIsoDate(endDateStr);

  const startMonth = MONTH_NAMES_SHORT[start.getMonth()] || 'Oct';
  const endMonth = MONTH_NAMES_SHORT[end.getMonth()] || 'Oct';
  const startDay = start.getDate();
  const endDay = end.getDate();
  const year = end.getFullYear();

  if (start.getMonth() === end.getMonth()) {
    return `${startMonth} ${startDay} – ${endDay}, ${year}`;
  }
  return `${startMonth} ${startDay} – ${endMonth} ${endDay}, ${year}`;
}

/**
 * Returns an array of the 7 ISO date strings ("YYYY-MM-DD") representing the
 * Monday-to-Sunday week that contains the specified target date.
 */
export function getWeekDaysForDate(targetDateStr: string): string[] {
  const target = parseIsoDate(targetDateStr);
  const jsDay = target.getDay(); // 0 = Sun, 1 = Mon, ...
  const mondayOffset = (jsDay + 6) % 7; // Mon = 0, Tue = 1, ..., Sun = 6

  const monday = new Date(target);
  monday.setDate(target.getDate() - mondayOffset);

  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday);
    cur.setDate(monday.getDate() + i);
    days.push(formatIsoDate(cur));
  }
  return days;
}

/**
 * Determines dot color by category according to Stitch color tokens.
 */
export function getCategoryDotColor(category?: CalendarEvent['category']): string {
  switch (category) {
    case 'work':
      return DOT_WORK;
    case 'product':
      return DOT_PRODUCT;
    case 'finance':
    case 'deep-work':
      return DOT_FINANCE;
    case 'health':
    case 'ritual':
    case 'personal':
    default:
      return DOT_HEALTH;
  }
}

/**
 * Builds a dynamic calendar grid for ANY month and year.
 * Resolves HIGH-03:
 * - No hardcoded month boundaries
 * - Includes every day in the month, including September 30
 * - Handles leap-year February correctly
 * - Aligns weekdays properly (Monday-first: M T W T F S S)
 * - Completes rows with trailing days so every row contains exactly 7 cells
 */
export function buildDynamicMonthGrid(
  monthKey: string,
  events: CalendarEvent[] = []
): CalendarGridCell[] {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = parseInt(yearStr, 10) || 2024;
  const month = parseInt(monthStr, 10) || 10;

  const daysInCurrentMonth = getDaysInMonth(year, month);

  // Determine weekday offset for the 1st of the month
  // In JS Date: 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const firstDayJs = new Date(year, month - 1, 1).getDay();
  // Monday-first offset: Mon = 0, Tue = 1, ..., Sun = 6
  const leadingDaysCount = (firstDayJs + 6) % 7;

  // Previous month details
  let prevMonthYear = year;
  let prevMonthNum = month - 1;
  if (prevMonthNum < 1) {
    prevMonthNum = 12;
    prevMonthYear -= 1;
  }
  const daysInPrevMonth = getDaysInMonth(prevMonthYear, prevMonthNum);

  const rawCells: Array<{ dateStr: string; dayNumber: number; inCurrentMonth: boolean }> = [];

  // 1. Leading days from previous month
  for (let i = leadingDaysCount - 1; i >= 0; i--) {
    const day = daysInPrevMonth - i;
    const dateStr = `${prevMonthYear}-${String(prevMonthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    rawCells.push({ dateStr, dayNumber: day, inCurrentMonth: false });
  }

  // 2. Days of the current month (Includes all days: 1 to daysInCurrentMonth)
  for (let d = 1; d <= daysInCurrentMonth; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    rawCells.push({ dateStr, dayNumber: d, inCurrentMonth: true });
  }

  // 3. Trailing days to fill out the last 7-day row
  const remainder = rawCells.length % 7;
  const trailingDaysCount = remainder === 0 ? 0 : 7 - remainder;

  let nextMonthYear = year;
  let nextMonthNum = month + 1;
  if (nextMonthNum > 12) {
    nextMonthNum = 1;
    nextMonthYear += 1;
  }

  for (let d = 1; d <= trailingDaysCount; d++) {
    const dateStr = `${nextMonthYear}-${String(nextMonthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    rawCells.push({ dateStr, dayNumber: d, inCurrentMonth: false });
  }

  // Build category dots for each cell
  return rawCells.map((cell) => {
    const dayEvents = events.filter((e) => e.date === cell.dateStr);

    let dots: string[] = [];
    if (dayEvents.length > 0) {
      dots = dayEvents.slice(0, 4).map((e) => getCategoryDotColor(e.category));
    } else if (cell.dateStr === '2024-10-24') {
      dots = [DOT_WORK, DOT_PRODUCT, DOT_HEALTH, DOT_FINANCE];
    }

    return {
      dateStr: cell.dateStr,
      dayNumber: cell.dayNumber,
      inCurrentMonth: cell.inCurrentMonth,
      dots,
    };
  });
}

/**
 * Calculates non-overlapping booked minutes from an array of calendar events.
 * Resolves MED-04 by merging overlapping and contiguous intervals:
 * If Event A is 10:00 - 11:30 (90m) and Event B is 11:00 - 12:00 (60m),
 * the merged interval is 10:00 - 12:00 (120m), NOT double-counted 150m.
 */
export function calculateNonOverlappingBookedMinutes(events: CalendarEvent[]): {
  totalMinutes: number;
  hasOverlaps: boolean;
} {
  if (!events || events.length === 0) {
    return { totalMinutes: 0, hasOverlaps: false };
  }

  // 1. Build intervals [startMin, endMin]
  const intervals: Array<[number, number]> = [];
  let rawSum = 0;

  for (const ev of events) {
    const start = parseTimeToMinutes(ev.startTime);
    const duration = calculateEventDurationMinutes(ev.startTime, ev.endTime, ev.durationMinutes || 60);
    const end = start + duration;
    intervals.push([start, end]);
    rawSum += duration;
  }

  // 2. Sort intervals by start time ascending
  intervals.sort((a, b) => a[0] - b[0]);

  // 3. Merge overlapping and contiguous intervals
  const merged: Array<[number, number]> = [];
  for (const interval of intervals) {
    if (merged.length === 0) {
      merged.push([interval[0], interval[1]]);
    } else {
      const last = merged[merged.length - 1];
      if (interval[0] <= last[1]) {
        // Overlap or contiguous: merge by extending end
        last[1] = Math.max(last[1], interval[1]);
      } else {
        merged.push([interval[0], interval[1]]);
      }
    }
  }

  // 4. Sum merged interval lengths
  const totalMinutes = merged.reduce((sum, [start, end]) => sum + (end - start), 0);
  const hasOverlaps = totalMinutes < rawSum;

  return { totalMinutes, hasOverlaps };
}

/**
 * Computes booked and free hours for a day, avoiding double-counting of overlaps.
 * Uses a defined daily availability window (standard 9.0 hours = 540 minutes).
 */
export function calculateBookedAndFreeHours(
  events: CalendarEvent[],
  availabilityWindowHours: number = STANDARD_WORKDAY_HOURS
): BookedAndFreeHoursResult {
  const { totalMinutes, hasOverlaps } = calculateNonOverlappingBookedMinutes(events);

  const bookedHours = totalMinutes / 60;
  const freeHours = Math.max(0, availabilityWindowHours - bookedHours);

  const fmt = (val: number) => (Number.isInteger(val) ? `${val}.0` : val.toFixed(1));

  return {
    bookedHours,
    freeHours,
    bookedHoursFormatted: fmt(bookedHours),
    freeHoursFormatted: fmt(freeHours),
    totalBookedMinutes: totalMinutes,
    hasOverlaps,
  };
}

/**
 * Identifies pairs of overlapping events on a given schedule.
 */
export function detectOverlappingEvents(
  events: CalendarEvent[]
): { hasOverlap: boolean; overlappingPairs: Array<[CalendarEvent, CalendarEvent]> } {
  const pairs: Array<[CalendarEvent, CalendarEvent]> = [];

  for (let i = 0; i < events.length; i++) {
    const a = events[i];
    const aStart = parseTimeToMinutes(a.startTime);
    const aDuration = calculateEventDurationMinutes(a.startTime, a.endTime, a.durationMinutes || 60);
    const aEnd = aStart + aDuration;

    for (let j = i + 1; j < events.length; j++) {
      const b = events[j];
      const bStart = parseTimeToMinutes(b.startTime);
      const bDuration = calculateEventDurationMinutes(b.startTime, b.endTime, b.durationMinutes || 60);
      const bEnd = bStart + bDuration;

      // Overlap condition: max(aStart, bStart) < min(aEnd, bEnd)
      if (Math.max(aStart, bStart) < Math.min(aEnd, bEnd)) {
        pairs.push([a, b]);
      }
    }
  }

  return {
    hasOverlap: pairs.length > 0,
    overlappingPairs: pairs,
  };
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
  currentMinutes: number = 600
): {
  nextMeeting: CalendarEvent | undefined;
  focusBlock: CalendarEvent | undefined;
} {
  // 1. Try targetDate
  let dayEvents = sortEventsChronologically(
    events.filter((e) => e.date === targetDate)
  );

  // 2. If no events on targetDate, check future dates (date >= targetDate)
  if (dayEvents.length === 0) {
    dayEvents = sortEventsChronologically(events.filter((e) => e.date >= targetDate));
  }

  // 3. If still empty, fall back to demo anchor date if present
  if (dayEvents.length === 0 && targetDate !== DEMO_ANCHOR_DATE) {
    dayEvents = sortEventsChronologically(
      events.filter((e) => e.date === DEMO_ANCHOR_DATE)
    );
  }

  // Find next collaborative meeting (non-deep-work)
  const meetings = dayEvents.filter((e) => !e.isDeepWork);
  const nextMeeting =
    meetings.find((e) => parseTimeToMinutes(e.startTime) >= currentMinutes) ||
    meetings[0];

  // Find next deep work / focus block
  const focusBlocks = dayEvents.filter((e) => Boolean(e.isDeepWork));
  const focusBlock =
    focusBlocks.find((e) => parseTimeToMinutes(e.startTime) >= currentMinutes) ||
    focusBlocks[0];

  return { nextMeeting, focusBlock };
}
