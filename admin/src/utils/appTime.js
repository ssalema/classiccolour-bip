import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import customParseFormat from 'dayjs/plugin/customParseFormat';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

/** Business timezone, so every device shows the same day. Must match the server's APP_TIMEZONE. */
const CONFIGURED_TIMEZONE = import.meta.env.VITE_APP_TIMEZONE || 'Asia/Kolkata';

function resolveTimezone(zone) {
  try {
    dayjs().tz(zone);
    return zone;
  } catch {
    // Zone unknown to this engine (very old browser): fall back to the device zone.
    return dayjs.tz.guess();
  }
}

const APP_TIMEZONE = resolveTimezone(CONFIGURED_TIMEZONE);

/** An instant (ISO string / Date / dayjs) expressed in the app timezone. */
export const appTime = (value) =>
  value === undefined || value === null ? dayjs().tz(APP_TIMEZONE) : dayjs(value).tz(APP_TIMEZONE);

export const now = () => dayjs().tz(APP_TIMEZONE);

/** Parses a zone-less string ("2026-09-01", "22/09/2026") as a date in the app timezone. */
export const appWall = (text, format) => {
  if (!format) return dayjs.tz(text, APP_TIMEZONE);
  // Parse strictly first so "32/13/2026" is rejected instead of rolling over.
  const parsed = dayjs(text, format, true);
  return parsed.isValid() ? dayjs.tz(parsed.format('YYYY-MM-DD HH:mm:ss'), APP_TIMEZONE) : parsed;
};

/**
 * A chosen calendar day stamped with the current time (app timezone), as ISO.
 * Keeps today's entries in the order they were made and files back-dated ones under the right day.
 */
export const atCurrentTime = (day) => {
  const at = now();
  return now().date(1).year(day.year()).month(day.month()).date(day.date())
    .hour(at.hour()).minute(at.minute()).second(at.second()).millisecond(0)
    .toISOString();
};

/** True when `value` is a usable date in any of the accepted shapes. */
export const isValidDate = (value) => Boolean(value) && dayjs(value).isValid();
