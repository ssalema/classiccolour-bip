import { env } from '../config/env.js';

const pad2 = (n) => String(n).padStart(2, '0');

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: env.APP_TIMEZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** Calendar year, month (1-12) and day of a date in the app timezone. */
function toYearMonth(date) {
  const parts = Object.fromEntries(partsFormatter.formatToParts(new Date(date)).map((p) => [p.type, p.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

export const currentYear = () => toYearMonth(new Date()).year;

/** Offset (ms) of the app timezone from UTC at `date`. */
function zoneOffsetMs(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: env.APP_TIMEZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant of local midnight on year-month-day in the app timezone. */
export function zonedMidnight(year, month, day = 1) {
  const guess = new Date(Date.UTC(year, month - 1, day));
  return new Date(guess.getTime() - zoneOffsetMs(guess));
}

/** Local midnight (app timezone) of the day `date` falls on: compare calendar days, not instants. */
export function startOfAppDay(date) {
  const { year, month, day } = toYearMonth(date);
  return zonedMidnight(year, month, day);
}

/** Start and end (inclusive) of today in the app timezone. */
export function todayRange(now = new Date()) {
  const { year, month, day } = toYearMonth(now);
  const start = zonedMidnight(year, month, day);
  const next = zonedMidnight(year, month, day + 1);
  return { from: start, to: new Date(next.getTime() - 1) };
}

/** Start and end of the calendar month containing `now`. */
export function monthRange(now = new Date()) {
  const { year, month } = toYearMonth(now);
  const start = zonedMidnight(year, month, 1);
  const next = month === 12 ? zonedMidnight(year + 1, 1, 1) : zonedMidnight(year, month + 1, 1);
  return { from: start, to: new Date(next.getTime() - 1) };
}

/**
 * Financial year of a date in the app timezone. Indian businesses run 1 April – 31 March.
 * e.g. Sep 2026 with startMonth 4 → { label: "26-27", startYear: 2026, from, to }
 */
export function financialYear(date, startMonth = 4) {
  const { year, month } = toYearMonth(date);
  const startYear = month >= startMonth ? year : year - 1;
  const endYear = startMonth === 1 ? startYear : startYear + 1;
  const label = startMonth === 1 ? String(startYear) : `${pad2(startYear % 100)}-${pad2(endYear % 100)}`;
  const from = zonedMidnight(startYear, startMonth, 1);
  const next = startMonth === 1 ? zonedMidnight(startYear + 1, 1, 1) : zonedMidnight(startYear + 1, startMonth, 1);
  return { label, startYear, from, to: new Date(next.getTime() - 1) };
}
