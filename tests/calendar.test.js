const test = require('node:test');
const assert = require('node:assert');

const {
  buildDynamicMonthGrid,
  getPrevMonthKey,
  getNextMonthKey,
  getDaysInMonth,
  calculateNonOverlappingBookedMinutes,
  calculateBookedAndFreeHours,
  calculateEventDurationMinutes,
  parseTimeToMinutes,
  detectOverlappingEvents,
  WEEKDAY_HEADERS_MONDAY_FIRST,
} = require('../build-tests/src/utils/dateUtils');

test('Calendar Date & Time Architecture Suite', async (t) => {
  await t.test('buildDynamicMonthGrid: correctly generates September 2024 including September 30', () => {
    const grid = buildDynamicMonthGrid('2024-09');
    const septDays = grid.filter((cell) => cell.inCurrentMonth);
    assert.strictEqual(septDays.length, 30, 'September must have exactly 30 days');

    const day30 = septDays.find((cell) => cell.dayNumber === 30);
    assert.ok(day30, 'September 30 must exist in the grid (HIGH-03 resolved)');
    assert.strictEqual(day30.dateStr, '2024-09-30');
  });

  await t.test('buildDynamicMonthGrid: handles leap years correctly (Feb 2024 vs Feb 2025)', () => {
    // 2024 is a leap year (29 days)
    const feb2024 = buildDynamicMonthGrid('2024-02');
    const feb2024Days = feb2024.filter((cell) => cell.inCurrentMonth);
    assert.strictEqual(feb2024Days.length, 29, 'February 2024 must have 29 days');
    assert.ok(feb2024Days.some((c) => c.dayNumber === 29 && c.dateStr === '2024-02-29'));

    // 2025 is not a leap year (28 days)
    const feb2025 = buildDynamicMonthGrid('2025-02');
    const feb2025Days = feb2025.filter((cell) => cell.inCurrentMonth);
    assert.strictEqual(feb2025Days.length, 28, 'February 2025 must have 28 days');
    assert.ok(!feb2025Days.some((c) => c.dayNumber === 29));
  });

  await t.test('buildDynamicMonthGrid: maintains Monday-first 7-column matrix alignment', () => {
    const grid = buildDynamicMonthGrid('2024-10');
    // Total cells must be a multiple of 7
    assert.strictEqual(grid.length % 7, 0, 'Grid cell count must be a multiple of 7');
    assert.strictEqual(WEEKDAY_HEADERS_MONDAY_FIRST[0], 'M');
    assert.strictEqual(WEEKDAY_HEADERS_MONDAY_FIRST[6], 'S');
  });

  await t.test('Month Navigation: correctly transitions across year boundaries', () => {
    // Transition from Dec 2024 to Jan 2025
    assert.strictEqual(getNextMonthKey('2024-12'), '2025-01');
    // Transition from Jan 2025 to Dec 2024
    assert.strictEqual(getPrevMonthKey('2025-01'), '2024-12');
    // Normal month transitions
    assert.strictEqual(getNextMonthKey('2024-10'), '2024-11');
    assert.strictEqual(getPrevMonthKey('2024-10'), '2024-09');
  });

  await t.test('Overlapping Event Interval Merging: overlapping durations are not double-counted (MED-04 resolved)', () => {
    const overlappingEvents = [
      {
        id: 'ev-1',
        title: 'Meeting A',
        startTime: '10:00 AM',
        endTime: '11:00 AM', // 60 mins: 600 - 660
        durationMinutes: 60,
      },
      {
        id: 'ev-2',
        title: 'Meeting B (Overlapping)',
        startTime: '10:30 AM',
        endTime: '11:30 AM', // 60 mins: 630 - 690
        durationMinutes: 60,
      },
    ];

    const { totalMinutes, hasOverlaps } = calculateNonOverlappingBookedMinutes(overlappingEvents);
    // Raw sum = 60 + 60 = 120 minutes. Merged interval = 10:00 to 11:30 = 90 minutes.
    assert.strictEqual(hasOverlaps, true);
    assert.strictEqual(totalMinutes, 90, 'Merged interval from 10:00 to 11:30 should be exactly 90 minutes, not 120');

    const hours = calculateBookedAndFreeHours(overlappingEvents, 9.0);
    assert.strictEqual(hours.bookedHours, 1.5);
    assert.strictEqual(hours.bookedHoursFormatted, '1.5');
    assert.strictEqual(hours.freeHours, 7.5);
    assert.strictEqual(hours.freeHoursFormatted, '7.5');
  });

  await t.test('Tennis Event e-4 duration fix: 6:30 PM to 7:30 PM is 60 minutes, not 120 minutes', () => {
    const tennisEvent = {
      id: 'e-4',
      title: 'Tennis with Marcus',
      startTime: '6:30 PM',
      endTime: '7:30 PM',
      durationMinutes: 60,
    };

    const duration = calculateEventDurationMinutes(
      tennisEvent.startTime,
      tennisEvent.endTime,
      tennisEvent.durationMinutes
    );
    assert.strictEqual(duration, 60, 'Tennis event e-4 duration must calculate to 60 minutes');
  });

  await t.test('parseTimeToMinutes handles AM/PM and 24h formats correctly', () => {
    assert.strictEqual(parseTimeToMinutes('09:00 AM'), 540);
    assert.strictEqual(parseTimeToMinutes('12:00 PM'), 720);
    assert.strictEqual(parseTimeToMinutes('01:30 PM'), 810);
    assert.strictEqual(parseTimeToMinutes('06:30 PM'), 1110);
    assert.strictEqual(parseTimeToMinutes('07:45 PM'), 1185);
    assert.strictEqual(parseTimeToMinutes('12:00 AM'), 0);
  });
});
