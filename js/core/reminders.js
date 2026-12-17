// Works out which notifications are due. Both the open app and the service worker use
// the list this produces, so they can never disagree about the timetable.

import { addDays, fmtDayMonth, fmtTime, fromEpoch, splitDateTime, toEpoch } from './dates.js';
import { daySchedule, shortType } from './timetable.js';

export const DEFAULT_REMINDERS = {
  enabled: false,
  daily: true, dailyAt: 1200,
  classes: true, classLead: 15,
  deadlines: true, deadlineLead: 1440,
  exams: true,
  study: true,
  changes: true,
};

const line = (item) => {
  const what = item.kind === 'lesson' ? `${item.code} ${shortType(item.lessonType).toLowerCase()}` : item.kind === 'exam' ? `${item.code} exam` : item.title;
  return `${fmtTime(item.start)} ${what}${item.venue ? `, ${item.venue}` : ''}`;
};

export function daySummary(day) {
  if (day.items.length) return day.items.slice(0, 6).map(line).join('\n');
  return day.holiday ? `${day.holiday}. No classes.` : 'No classes.';
}

/**
 * @returns [{ id, at, until, title, body, url }] sorted by time.
 * A reminder is shown once, at the first chance between `at` and `until`.
 */
export function buildReminders({ now, settings, context, deadlines = [], days = 8 }) {
  if (!settings.enabled) return [];
  const list = [];
  const today = fromEpoch(now).date;
  for (let i = 0; i < days; i += 1) {
    const date = addDays(today, i);
    const day = daySchedule(date, context);
    if (settings.daily) {
      const eve = addDays(date, -1);
      const isTerm = ['teaching', 'exam'].includes(day.info.phase);
      if (day.items.length || (isTerm && day.holiday)) {
        list.push({
          id: `daily|${date}`, at: toEpoch(eve, settings.dailyAt), until: toEpoch(date, 0),
          // The background check runs when the browser decides, so it may send this one early.
          earlyFrom: toEpoch(eve, 900),
          title: `Tomorrow, ${fmtDayMonth(date)}`, body: daySummary(day), url: `#/timetable?date=${date}`,
        });
      }
    }
    for (const item of day.items) {
      if (item.kind === 'lesson' && settings.classes) {
        list.push({
          id: `class|${item.key}`, at: item.startAt - settings.classLead * 60000, until: item.startAt,
          title: `${item.code} ${shortType(item.lessonType).toLowerCase()} at ${fmtTime(item.start)}`, body: item.venue || 'Venue not set', url: '#/home',
        });
      }
      if (item.kind === 'study' && settings.study && !item.done) {
        list.push({ id: `study|${item.key}`, at: item.startAt, until: item.endAt, title: `Study: ${[item.code, item.title].filter(Boolean).join(' ')}`, body: `Until ${fmtTime(item.end)}`, url: '#/tasks/plan' });
      }
    }
  }
  for (const deadline of deadlines) {
    if (deadline.kind === 'exam') {
      // The evening summary already lists tomorrow's exams.
      if (!settings.exams || settings.daily) continue;
      const at = fromEpoch(deadline.at);
      list.push({
        id: `exam|${deadline.id}|${deadline.at}`, at: toEpoch(addDays(at.date, -1), settings.dailyAt), until: deadline.at,
        title: `${deadline.title} tomorrow`, body: `${fmtDayMonth(at.date)}, ${fmtTime(at.minutes)}`, url: '#/tasks/exams',
      });
    } else if (settings.deadlines) {
      const lead = deadline.reminder ?? settings.deadlineLead;
      if (lead < 0) continue;
      const due = splitDateTime(deadline.due);
      list.push({
        id: `due|${deadline.id}|${deadline.at}`, at: deadline.at - lead * 60000, until: deadline.at,
        title: `Due ${fmtDayMonth(due.date)}, ${fmtTime(due.minutes)}`, body: [deadline.code, deadline.title].filter(Boolean).join(': '), url: '#/tasks',
      });
    }
  }
  return list.filter((r) => r.until > now).sort((a, b) => a.at - b.at);
}

/** Reminders to show right now. `early` is for background checks that may not run again in time. */
export function dueReminders(list, shown, now, { early = false } = {}) {
  return list.filter((r) => !shown[r.id] && r.until > now && (r.at <= now || (early && r.earlyFrom && r.earlyFrom <= now)));
}
