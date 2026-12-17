// Free time and study suggestions. These are simple rules, not predictions,
// and every suggestion says why it was made.

import { addDays, fromEpoch, toEpoch } from './dates.js';

/** Gaps between busy blocks on one day. Blocks are { start, end } in minutes. */
export function freeSlots(busy, { from, to, minimum = 60, buffer = 0 }) {
  const slots = [];
  let cursor = from;
  const blocks = busy
    .map((b) => ({ start: b.start - buffer, end: b.end + buffer }))
    .filter((b) => b.end > from && b.start < to)
    .sort((a, b) => a.start - b.start);
  for (const block of blocks) {
    if (block.start - cursor >= minimum) slots.push({ start: cursor, end: block.start });
    cursor = Math.max(cursor, block.end);
  }
  if (to - cursor >= minimum) slots.push({ start: cursor, end: to });
  return slots.map((s) => ({ ...s, minutes: s.end - s.start }));
}

/** Free slots over several days. `busyOn(date)` returns that day's blocks. */
export function freeTime({ startDate, days = 7, busyOn, dayStart = 540, dayEnd = 1260, minimum = 60, buffer = 0, now = null }) {
  const current = now === null ? null : fromEpoch(now);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(startDate, i);
    let from = dayStart;
    if (current && date === current.date) from = Math.max(from, Math.ceil(current.minutes / 15) * 15);
    return { date, slots: from < dayEnd ? freeSlots(busyOn(date), { from, to: dayEnd, minimum, buffer }) : [] };
  });
}

const PRIORITY_STAKE = { high: 25, medium: 15, low: 8 };
const CONFIDENCE_FACTOR = { 1: 1.5, 2: 1.25, 3: 1, 4: 0.8, 5: 0.6 };

/** Turns a deadline into study work with a size and an urgency. */
export function studyDemand(item, { now, confidence = 3, estimate = null, scheduled = 0 }) {
  const stake = item.weight || (item.kind === 'exam' ? 40 : PRIORITY_STAKE[item.priority] || 15);
  const effort = estimate || Math.min(720, Math.max(60, Math.round((stake * 12) / 30) * 30));
  const daysLeft = Math.max(0, (item.at - now) / 86400000);
  const factor = CONFIDENCE_FACTOR[confidence] || 1;
  return {
    ...item, stake, confidence, daysLeft,
    effort: Math.round(effort * factor),
    remaining: Math.max(0, Math.round(effort * factor) - scheduled),
    urgency: (stake * factor) / (daysLeft + 1.5),
  };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function explain(demand) {
  const days = Math.floor(demand.daysLeft);
  const parts = [`${demand.kind === 'exam' ? 'Exam' : 'Due'} ${days < 1 ? 'within a day' : `in ${plural(days, 'day')}`}`];
  if (demand.weight) parts.push(`worth ${demand.weight}%`);
  if (demand.confidence <= 2) parts.push('you rated your confidence low');
  if (demand.confidence >= 4) parts.push('you rated your confidence high');
  return parts.join(', ');
}

/**
 * Places study sessions into free slots, most urgent work first, always before its deadline.
 */
export function suggestSessions(demands, days, { session = 90, perDay = 180, minimum = 45, breakMinutes = 15, limit = 8 } = {}) {
  const work = demands.filter((d) => d.remaining > 0).map((d) => ({ ...d, given: 0 }));
  const suggestions = [];
  for (const { date, slots, used = 0 } of days) {
    let today = used; // Study already planned that day.
    for (const slot of slots) {
      let cursor = slot.start;
      while (slot.end - cursor >= minimum && perDay - today >= minimum && suggestions.length < limit) {
        const room = Math.min(session, slot.end - cursor, perDay - today);
        const startAt = toEpoch(date, cursor);
        const candidates = work
          .filter((d) => d.remaining > 0 && startAt + minimum * 60000 <= d.at)
          .map((d) => ({ d, score: d.urgency / (1 + d.given / 90) }))
          .sort((a, b) => b.score - a.score);
        if (!candidates.length) break;
        const { d } = candidates[0];
        const untilDeadline = Math.floor((d.at - startAt) / 60000);
        const length = Math.min(room, untilDeadline, Math.max(minimum, d.remaining));
        suggestions.push({
          date, start: cursor, end: cursor + length, minutes: length, kind: d.kind, code: d.code, title: d.title,
          sourceId: d.id, reason: explain(d),
        });
        d.remaining -= length;
        d.given += length;
        today += length;
        cursor += length + breakMinutes;
      }
    }
  }
  return suggestions;
}
