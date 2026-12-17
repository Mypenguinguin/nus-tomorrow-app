// Calendar export. A phone's own calendar can alert you when this app is closed,
// which a website without a server cannot do.

import { addDays, dateTimeToEpoch } from './dates.js';
import { daySchedule, shortType } from './timetable.js';

const stamp = (epoch) => new Date(epoch).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapeText = (text) => String(text ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lines over 75 bytes must be folded. */
function fold(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts = [];
  let current = '';
  for (const char of line) {
    const limit = parts.length ? 74 : 75;
    if (encoder.encode(current + char).length > limit) {
      parts.push(current);
      current = char;
    } else current += char;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

export function buildCalendar(events, now) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NUS Tomorrow//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:NUS Tomorrow'];
  for (const event of events) {
    lines.push('BEGIN:VEVENT', `UID:${escapeText(event.uid)}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(event.start)}`, `DTEND:${stamp(event.end)}`, `SUMMARY:${escapeText(event.title)}`);
    if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    if (event.alarm >= 0) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(event.title)}`, `TRIGGER:-PT${Math.round(event.alarm)}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

const uidOf = (text) => `${text.replace(/[^A-Za-z0-9-]+/g, '-')}@nus-tomorrow`;

/** Every lesson as its own event, so skipped weeks and holidays are simply absent. */
export function timetableEvents(timetable, calendar, { classAlarm = 15, examAlarm = 1440, exams = null } = {}) {
  const events = [];
  const { start } = calendar.semesterStart(timetable.acadYear, timetable.semester);
  const seen = new Set();
  for (let i = -7; i < (timetable.semester <= 2 ? 119 : 49); i += 1) {
    for (const item of daySchedule(addDays(start, i), { timetables: [timetable], calendar }).items) {
      if (item.kind !== 'lesson') continue;
      const uid = uidOf(`${item.code}|${item.lessonType}|${item.classNo}|${item.date}|${item.start}`);
      if (seen.has(uid)) continue;
      seen.add(uid);
      events.push({
        uid, start: item.startAt, end: item.endAt, title: `${item.code} ${shortType(item.lessonType)}`,
        location: item.venue, description: `${item.title}\nGroup ${item.classNo}`, alarm: classAlarm,
      });
    }
  }
  const sat = exams ? exams.filter((e) => e.timetableId === timetable.id)
    : timetable.modules.filter((m) => m.exam && !m.hidden && !m.isTa).map((m) => ({ code: m.code, title: m.title, at: m.exam.start, minutes: m.exam.minutes }));
  for (const exam of sat) {
    events.push({
      uid: uidOf(`exam|${timetable.id}|${exam.code}`), start: exam.at, end: exam.at + exam.minutes * 60000,
      title: `${exam.code} exam`, location: exam.venue, description: exam.title, alarm: examAlarm,
    });
  }
  return events;
}

export function taskEvents(tasks, { alarm = 1440 } = {}) {
  return tasks.filter((t) => !t.done && t.due).map((task) => {
    const due = dateTimeToEpoch(task.due);
    return {
      uid: uidOf(`task|${task.id}`), start: due - 30 * 60000, end: due, title: `Due: ${[task.code, task.title].filter(Boolean).join(' ')}`,
      description: task.description, alarm: task.reminder ?? alarm,
    };
  });
}
