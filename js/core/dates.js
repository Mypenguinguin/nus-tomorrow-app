// All times in this app are Singapore time, wherever the phone happens to be.
// Dates are 'YYYY-MM-DD' strings and times are minutes after midnight.

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n) => String(n).padStart(2, '0');
const utc = (date) => Date.parse(`${date}T00:00:00Z`);

export function fromEpoch(epoch) {
  const iso = new Date(epoch + SGT_OFFSET_MS).toISOString();
  const minutes = Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
  return { date: iso.slice(0, 10), minutes, epoch };
}

export const sgNow = (epoch = Date.now()) => fromEpoch(epoch);

export const toEpoch = (date, minutes = 0) => utc(date) - SGT_OFFSET_MS + minutes * 60000;

export function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const time = utc(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export const addDays = (date, n) => new Date(utc(date) + n * DAY_MS).toISOString().slice(0, 10);
export const diffDays = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS);
export const weekday = (date) => new Date(utc(date)).getUTCDay();
export const dayName = (date) => DAY_NAMES[weekday(date)];
export const mondayOf = (date) => addDays(date, -((weekday(date) + 6) % 7));

/** '1330' to 810 */
export function parseHHMM(text) {
  const match = /^(\d{2}):?(\d{2})$/.exec(String(text || '').trim());
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[2]) < 60 && minutes <= 1440 ? minutes : null;
}

export const toHHMM = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** 810 to '1:30 pm' */
export function fmtTime(minutes) {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${((h + 11) % 12) + 1}${m ? `:${pad(m)}` : ''} ${h >= 12 ? 'pm' : 'am'}`;
}

export function fmtRange(start, end) {
  const a = fmtTime(start);
  const b = fmtTime(end);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
}

const formatters = new Map();
export function fmtDate(date, options = { weekday: 'long', day: 'numeric', month: 'long' }) {
  const key = JSON.stringify(options);
  if (!formatters.has(key)) {
    formatters.set(key, new Intl.DateTimeFormat('en-SG', { ...options, timeZone: 'UTC' }));
  }
  return formatters.get(key).format(new Date(utc(date)));
}

export const fmtShortDate = (date) => fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDayMonth = (date) => fmtDate(date, { day: 'numeric', month: 'short' });

export function relativeDay(date, today) {
  const days = diffDays(today, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 1 && days < 7) return dayName(date);
  return fmtShortDate(date);
}

export function fmtDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Plain-language gap such as 'in 45 min' or 'in 3 days'. */
export function fmtUntil(minutes) {
  if (minutes < 1) return 'now';
  if (minutes < 1440) return `in ${fmtDuration(minutes)}`;
  const days = Math.round(minutes / 1440);
  return `in ${days} day${days === 1 ? '' : 's'}`;
}

/** '2026-12-17T23:59' to { date, minutes }. A missing time means the end of that day. */
export function splitDateTime(value) {
  if (!value) return null;
  const [date, time] = String(value).split('T');
  if (!isDate(date)) return null;
  return { date, minutes: time ? parseHHMM(time.slice(0, 5)) ?? 1439 : 1439, hasTime: Boolean(time) };
}

export function dateTimeToEpoch(value) {
  const parts = splitDateTime(value);
  return parts ? toEpoch(parts.date, parts.minutes) : null;
}

export function fmtDateTime(value, today) {
  const parts = splitDateTime(value);
  if (!parts) return '';
  const day = today ? relativeDay(parts.date, today) : fmtShortDate(parts.date);
  return parts.hasTime ? `${day}, ${fmtTime(parts.minutes)}` : day;
}
