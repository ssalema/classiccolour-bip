import dayjs from 'dayjs';
import { appTime, now } from './appTime';

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

const compactFormatter = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export const formatCurrency = (value) => currencyFormatter.format(Number(value) || 0);

/** Amount without currency symbol, e.g. 12,500.00 (printed bill). */
export const formatAmount = (value) =>
  (Number(value) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatNumber = (value) => numberFormatter.format(Number(value) || 0);

export const formatCompactCurrency = (value) => `₹${compactFormatter.format(Number(value) || 0)}`;

/** Placeholder for missing values, on screen and on printed documents. */
export const EMPTY_VALUE = 'NA';

export const formatDate = (value) => (value ? appTime(value).format('DD MMM YYYY') : EMPTY_VALUE);

export const formatDateTime = (value) => (value ? appTime(value).format('DD MMM YYYY, hh:mm A') : EMPTY_VALUE);

export const formatTime = (value) => (value ? appTime(value).format('hh:mm A') : EMPTY_VALUE);

export const formatChallanDate = (value) => (value ? appTime(value).format('DD/MM/YYYY') : '');

/** Past time in words, e.g. "Just now", "5 minutes ago", "Yesterday", "3 days ago", or a date after a month. */
export const formatRelativeTime = (value) => {
  if (!value) return EMPTY_VALUE;
  const seconds = Math.max(0, Math.floor(now().diff(dayjs(value)) / 1000));
  const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return plural(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 30) return plural(days, 'day');
  return formatDate(value);
};

/** Countdown text, e.g. "29 days left" or "Deleting soon"; `urgent` in the last 3 days. */
export const formatTimeRemaining = (value) => {
  const ms = value ? dayjs(value).diff(now()) : 0;
  if (!value || ms <= 0) return { label: 'Deleting soon', urgent: true, expired: true };

  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const urgent = days < 3;

  if (days >= 1) return { label: `${days} ${days === 1 ? 'day' : 'days'} left`, urgent, expired: false };
  if (hours >= 1) return { label: `${hours} ${hours === 1 ? 'hour' : 'hours'} left`, urgent, expired: false };
  if (minutes >= 1) return { label: `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`, urgent, expired: false };
  return { label: 'Less than a minute left', urgent, expired: false };
};

export const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Symbols are skipped: "Hardware & Tools Traders" → "HT", "(India) Paints" → "IP".
export const initials = (name = '') =>
  name
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+/u, ''))
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?';

/** 10-digit contact number without +91 / 0 prefix, e.g. "9820011223". */
export const toLocalContact = (value = '') => {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length > 10 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

/** Display form of a contact number, e.g. "+91 98200 11223". */
export const formatPhone = (value) => {
  const local = toLocalContact(value);
  if (!local) return '';
  return local.length === 10 ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : `+91 ${local}`;
};

/** Strips characters invalid in file names, plus hidden control chars that can disguise the extension. */
export const safeFileName = (name) =>
  name
    .replace(/[\p{Cc}\p{Cf}]+/gu, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
