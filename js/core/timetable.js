import { LESSON_TYPES, parseLessonId } from './sharelink.js';
import { DAY_NAMES, addDays, dayName, diffDays, fmtDayMonth, fmtTime, fromEpoch, parseHHMM, toEpoch, weekday } from './dates.js';

export const timetableId = (ay, semester) => `${ay}:${semester}`;

const SHORT_TYPES = {
  'Seminar-Style Module Class': 'Seminar',
  'Sectional Teaching': 'Sectional',
  Laboratory: 'Lab',
  'Packaged Laboratory': 'Packaged lab',
  'Packaged Lecture': 'Packaged lecture',
  'Packaged Tutorial': 'Packaged tutorial',
  'Design Lecture': 'Design lecture',
  'Tutorial Type 2': 'Tutorial 2',
  'Tutorial Type 3': 'Tutorial 3',
};
export const shortType = (type) => SHORT_TYPES[type] || type;

/** API lesson to the shape stored in the app. */
function toLesson(raw) {
  return {
    lessonType: raw.lessonType,
    classNo: String(raw.classNo),
    day: raw.day,
    start: parseHHMM(raw.startTime),
    end: parseHHMM(raw.endTime),
    venue: raw.venue || '',
    weeks: raw.weeks,
  };
}

const slotKey = (l) => `${l.classNo}|${l.day}|${l.start}`;
const weeksKey = (weeks) =>
  Array.isArray(weeks)
    ? weeks.join(',')
    : [weeks?.start, weeks?.end, weeks?.weekInterval ?? '', (weeks?.weeks || []).join(',')].join('~');
const sameWeeks = (a, b) => weeksKey(a) === weeksKey(b);

/** The compact weeks text used in v3 links, for exact matching. */
function linkWeeks(weeks) {
  if (Array.isArray(weeks)) return weeks.length ? weeks.join('_') : '_';
  const base = [weeks.start, weeks.end, weeks.weekInterval ?? 0].join('_');
  return weeks.weeks ? `${base}_${weeks.weeks.length ? weeks.weeks.join('_') : '_'}` : base;
}

/**
 * Turns the picks in a share link into lessons, using published module data.
 * The result stores group numbers, so later refreshes do not need the link.
 */
export function resolvePicks(published, picks, isTa = false) {
  const all = published.map(toLesson);
  const groups = {};
  const problems = [];

  for (const [lessonType, entries] of Object.entries(picks)) {
    const ofType = all.filter((l) => l.lessonType === lessonType);
    const chosen = new Set();
    const missing = [];
    for (const entry of entries) {
      let matches = [];
      if (entry.kind === 'class') matches = ofType.filter((l) => l.classNo === entry.classNo);
      else if (entry.kind === 'index') {
        // Positions are only meaningful if the list has not been reordered since.
        const lesson = all[entry.index];
        if (lesson?.lessonType === lessonType) matches = [lesson];
      } else if (entry.kind === 'lesson') {
        matches = ofType.filter((l) => l.classNo === entry.classNo && l.day === entry.day && l.start === entry.start);
        const exact = matches.filter((l) => l.end === entry.end && l.venue === entry.venue && linkWeeks(l.weeks) === entry.weeksKey);
        if (exact.length) matches = exact;
      }
      if (matches.length) matches.forEach((l) => chosen.add(l));
      else missing.push(entry.classNo || null);
    }

    if (isTa) {
      const slots = [...chosen].map(slotKey);
      if (slots.length) groups[lessonType] = { classNos: [...new Set([...chosen].map((l) => l.classNo))], slots };
    } else if (chosen.size) {
      // All entries for a normal module belong to a single group.
      const classNo = [...chosen][0].classNo;
      const whole = ofType.filter((l) => l.classNo === classNo);
      const consistent = entries[0].kind !== 'index' || (chosen.size === whole.length && whole.every((l) => chosen.has(l)));
      if (consistent) groups[lessonType] = { classNos: [classNo] };
      else problems.push({ lessonType, reason: 'ambiguous' });
    }
    if (missing.length && !(groups[lessonType] && !isTa)) {
      problems.push({ lessonType, classNo: missing.find(Boolean) || null, reason: 'not-published' });
    }
  }
  return { groups, problems };
}

/** Lessons for stored groups. Groups that are no longer published are reported, not dropped. */
export function lessonsForGroups(published, groups) {
  const all = published.map(toLesson);
  const lessons = [];
  const missing = [];
  for (const [lessonType, group] of Object.entries(groups)) {
    let found = all.filter((l) => l.lessonType === lessonType && group.classNos.includes(l.classNo));
    if (group.slots) {
      const exact = found.filter((l) => group.slots.includes(slotKey(l)));
      if (exact.length) found = exact;
    }
    if (found.length) lessons.push(...found);
    else missing.push(lessonType);
  }
  return { lessons, missing };
}

/** One module entry in a stored timetable. */
export function buildModule(data, semester, { groups, hidden = false, isTa = false }) {
  const term = (data.semesterData || []).find((s) => s.semester === semester);
  const { lessons, missing } = lessonsForGroups(term?.timetable || [], groups);
  const examStart = term?.examDate ? Date.parse(term.examDate) : NaN;
  return {
    code: data.moduleCode,
    title: data.title || data.moduleCode,
    units: Number(data.moduleCredit) || 0,
    gradingBasis: data.gradingBasisDescription || 'Graded',
    suEligible: Boolean(data.attributes?.su),
    exam: Number.isFinite(examStart) ? { start: examStart, minutes: term.examDuration || 120, hasDuration: Boolean(term.examDuration) } : null,
    offered: Boolean(term),
    hidden,
    isTa,
    groups,
    lessons: sortLessons(lessons),
    missing,
  };
}

const dayOrder = (day) => (DAY_NAMES.indexOf(day) + 6) % 7;
export const sortLessons = (lessons) =>
  [...lessons].sort((a, b) => dayOrder(a.day) - dayOrder(b.day) || a.start - b.start || a.lessonType.localeCompare(b.lessonType));

/**
 * Merges freshly published data into a stored timetable.
 * Anything that failed to load, or is no longer published, keeps its last known lessons.
 */
export function refreshTimetable(timetable, publishedByCode, now) {
  const failed = [];
  const modules = timetable.modules.map((old) => {
    const data = publishedByCode[old.code];
    if (!data) {
      failed.push(old.code);
      return old;
    }
    const next = buildModule(data, timetable.semester, old);
    const kept = old.lessons.filter((l) => next.missing.includes(l.lessonType));
    return { ...next, lessons: sortLessons([...next.lessons, ...kept]) };
  });
  return { timetable: { ...timetable, modules, checkedAt: failed.length === modules.length ? timetable.checkedAt : now }, failed };
}

// Comparing timetables

const classLabel = (group) => (group?.classNos || []).join(', ');

export function diffTimetables(before, after) {
  const changes = [];
  const old = new Map((before?.modules || []).map((m) => [m.code, m]));
  const current = new Map(after.modules.map((m) => [m.code, m]));

  for (const [code, m] of current) if (!old.has(code)) changes.push({ kind: 'module-added', code, title: m.title });
  for (const [code, m] of old) if (!current.has(code)) changes.push({ kind: 'module-removed', code, title: m.title });

  for (const [code, next] of current) {
    const prev = old.get(code);
    if (!prev) continue;
    const types = new Set([...Object.keys(prev.groups), ...Object.keys(next.groups)]);
    for (const lessonType of types) {
      const a = prev.lessons.filter((l) => l.lessonType === lessonType);
      const b = next.lessons.filter((l) => l.lessonType === lessonType);
      const base = { code, lessonType };
      if (!prev.groups[lessonType]) changes.push({ ...base, kind: 'type-added', classNo: classLabel(next.groups[lessonType]), to: b });
      else if (!next.groups[lessonType]) changes.push({ ...base, kind: 'type-removed', classNo: classLabel(prev.groups[lessonType]), from: a });
      else if (classLabel(prev.groups[lessonType]) !== classLabel(next.groups[lessonType])) {
        changes.push({
          ...base, kind: 'group', from: a, to: b,
          fromClass: classLabel(prev.groups[lessonType]), toClass: classLabel(next.groups[lessonType]),
        });
      } else changes.push(...diffSlots(base, a, b));
    }
    if ((prev.exam?.start ?? null) !== (next.exam?.start ?? null)) {
      changes.push({ kind: 'exam', code, from: prev.exam, to: next.exam });
    }
  }
  return changes;
}

function diffSlots(base, before, after) {
  const changes = [];
  const a = [...before];
  const b = [...after];
  const pair = (matches, onPair) => {
    for (let i = a.length - 1; i >= 0; i -= 1) {
      const j = b.findIndex((l) => matches(a[i], l));
      if (j < 0) continue;
      const [from] = a.splice(i, 1);
      const [to] = b.splice(j, 1);
      onPair(from, to);
    }
  };
  const sameTime = (x, y) => x.day === y.day && x.start === y.start && x.end === y.end;
  pair((x, y) => sameTime(x, y) && x.venue === y.venue && sameWeeks(x.weeks, y.weeks), () => {});
  pair((x, y) => sameTime(x, y) && (x.venue === y.venue || sameWeeks(x.weeks, y.weeks)), (from, to) => {
    changes.push({ ...base, kind: from.venue !== to.venue ? 'venue' : 'weeks', from, to });
  });
  pair(() => true, (from, to) => changes.push({ ...base, kind: sameTime(from, to) ? 'venue' : 'time', from, to }));
  a.forEach((from) => changes.push({ ...base, kind: 'slot-removed', from }));
  b.forEach((to) => changes.push({ ...base, kind: 'slot-added', to }));
  return changes;
}

const slotText = (l) => `${l.day.slice(0, 3)} ${fmtTime(l.start)}`;
const slotsText = (lessons) => lessons.map(slotText).join(', ') || 'no set time';
const venueText = (venue) => venue || 'venue not set';

export function describeWeeks(weeks) {
  if (!Array.isArray(weeks)) {
    if (!weeks?.start) return 'Dates not set';
    if (weeks.start === weeks.end) return `${fmtDayMonth(weeks.start)} only`;
    const count = weeks.weeks?.length;
    return `${fmtDayMonth(weeks.start)} to ${fmtDayMonth(weeks.end)}${count ? `, ${count} sessions` : ''}`;
  }
  if (!weeks.length) return 'Weeks not set';
  if (weeks.length === 13) return 'Every week';
  const all = weeks.every((w, i) => i === 0 || w === weeks[i - 1] + 2);
  if (all && weeks.length >= 5) return weeks[0] % 2 ? 'Odd weeks' : 'Even weeks';
  const runs = [];
  for (const week of weeks) {
    const last = runs[runs.length - 1];
    if (last && week === last[1] + 1) last[1] = week;
    else runs.push([week, week]);
  }
  const text = runs.map(([x, y]) => (x === y ? `${x}` : y === x + 1 ? `${x}, ${y}` : `${x} to ${y}`)).join(', ');
  return `${weeks.length === 1 ? 'Week' : 'Weeks'} ${text}`;
}

/** Plain-language description of one change. */
export function describeChange(change) {
  const name = change.lessonType ? `${change.code} ${shortType(change.lessonType).toLowerCase()}` : change.code;
  const examText = (exam) => {
    if (!exam) return 'no exam listed';
    const at = fromEpoch(exam.start);
    return `${fmtDayMonth(at.date)}, ${fmtTime(at.minutes)}`;
  };
  switch (change.kind) {
    case 'module-added': return { title: `${change.code} added`, detail: change.title };
    case 'module-removed': return { title: `${change.code} removed`, detail: change.title };
    case 'type-added': return { title: `${name} added`, detail: `Group ${change.classNo}, ${slotsText(change.to)}` };
    case 'type-removed': return { title: `${name} removed`, detail: `Was group ${change.classNo}, ${slotsText(change.from)}` };
    case 'group': return { title: `${name}: group ${change.fromClass} to ${change.toClass}`, detail: `${slotsText(change.from)} → ${slotsText(change.to)}` };
    case 'time': return { title: `${name}: new time`, detail: `${slotText(change.from)} → ${slotText(change.to)}${change.from.venue !== change.to.venue ? `, now at ${venueText(change.to.venue)}` : ''}` };
    case 'venue': return { title: `${name}: new venue`, detail: `${slotText(change.to)}: ${venueText(change.from.venue)} → ${venueText(change.to.venue)}` };
    case 'weeks': return { title: `${name}: different weeks`, detail: `${slotText(change.to)}: ${describeWeeks(change.from.weeks)} → ${describeWeeks(change.to.weeks)}` };
    case 'slot-added': return { title: `${name}: extra session`, detail: `${slotText(change.to)} at ${venueText(change.to.venue)}` };
    case 'slot-removed': return { title: `${name}: session removed`, detail: slotText(change.from) };
    case 'exam': return { title: `${change.code}: exam changed`, detail: `${examText(change.from)} → ${examText(change.to)}` };
    default: return { title: name, detail: '' };
  }
}

// What happens on a date

/** Whether a lesson is scheduled on a date, before public holidays are considered. */
export function lessonRunsOn(lesson, date, timetable, calendar) {
  if (dayName(date) !== lesson.day) return false;
  const { weeks } = lesson;
  if (Array.isArray(weeks)) {
    const week = calendar.teachingWeek(timetable.acadYear, timetable.semester, date);
    return week !== null && weeks.includes(week);
  }
  if (!weeks?.start || date < weeks.start || date > weeks.end) return false;
  // Date ranges count weeks from their own start date, including recess week.
  const first = addDays(weeks.start, (weekday(date) - weekday(weeks.start) + 7) % 7);
  const week = diffDays(first, date) / 7 + 1;
  if (weeks.weeks) return weeks.weeks.includes(week);
  return (week - 1) % (weeks.weekInterval || 1) === 0;
}

const examItem = ({ timetableId: id, code, title, at, minutes, venue = '' }) => {
  const { date, minutes: start } = fromEpoch(at);
  const key = `exam|${id}|${code}`;
  return { kind: 'exam', id: key, key, date, code, title, start, end: start + minutes, venue, startAt: at, endAt: at + minutes * 60000, timetableId: id };
};

/**
 * Everything on one day from all stored timetables and personal events, in time order.
 * `exams` replaces the published exam dates, so that dates the student corrected are used everywhere.
 */
export function daySchedule(date, { timetables = [], events = [], exams = null, calendar, includeHidden = false }) {
  const holiday = calendar.holiday(date);
  const items = [];
  const cancelled = [];
  for (const timetable of timetables) {
    for (const module of timetable.modules) {
      if (module.hidden && !includeHidden) continue;
      for (const lesson of module.lessons) {
        if (!lessonRunsOn(lesson, date, timetable, calendar)) continue;
        const item = {
          kind: 'lesson',
          id: `${timetable.id}|${module.code}|${lesson.lessonType}|${slotKey(lesson)}`,
          key: `${timetable.id}|${module.code}|${lesson.lessonType}|${slotKey(lesson)}|${date}`,
          ...lesson,
          date,
          code: module.code,
          title: module.title,
          isTa: module.isTa,
          timetableId: timetable.id,
          startAt: toEpoch(date, lesson.start),
          endAt: toEpoch(date, lesson.end),
        };
        (holiday ? cancelled : items).push(item);
      }
      if (!exams && module.exam && !module.isTa && fromEpoch(module.exam.start).date === date) {
        items.push(examItem({ timetableId: timetable.id, code: module.code, title: module.title, at: module.exam.start, minutes: module.exam.minutes }));
      }
    }
  }
  for (const exam of exams || []) if (fromEpoch(exam.at).date === date) items.push(examItem(exam));
  for (const event of events) {
    if (!eventRunsOn(event, date)) continue;
    items.push({
      kind: event.kind || 'personal', id: event.id, key: `${event.id}|${date}`, eventId: event.id, date, code: event.code || '',
      title: event.title, start: event.start, end: event.end, venue: event.venue || '', done: (event.doneDates || []).includes(date),
      startAt: toEpoch(date, event.start), endAt: toEpoch(date, event.end),
    });
  }
  items.sort((a, b) => a.start - b.start || a.end - b.end);
  items.forEach((item) => {
    item.conflict = items.some((other) => other !== item && other.start < item.end && item.start < other.end);
  });
  return { date, items, cancelled, holiday, info: calendar.info(date) };
}

export function eventRunsOn(event, date) {
  if (event.date === date) return true;
  if (event.repeat !== 'weekly') return false;
  return date > event.date && (!event.until || date <= event.until) && weekday(date) === weekday(event.date);
}

/** The lesson happening now and the next one to start, looking ahead up to `days`. */
export function nextUp(nowEpoch, context, days = 14) {
  const today = fromEpoch(nowEpoch).date;
  let current = null;
  for (let i = 0; i <= days; i += 1) {
    const { items } = daySchedule(addDays(today, i), context);
    for (const item of items) {
      if (item.kind !== 'lesson' && item.kind !== 'exam') continue;
      if (item.startAt <= nowEpoch && item.endAt > nowEpoch) current ||= item;
      else if (item.startAt > nowEpoch) return { current, next: item };
    }
  }
  return { current, next: null };
}

/** Pairs of lessons that clash on at least one date this semester. */
export function findClashes(timetable, calendar) {
  const clashes = new Map();
  const { start } = calendar.semesterStart(timetable.acadYear, timetable.semester);
  const days = (timetable.semester <= 2 ? 15 : 6) * 7;
  for (let i = 0; i < days; i += 1) {
    const { items } = daySchedule(addDays(start, i), { timetables: [timetable], calendar });
    const lessons = items.filter((item) => item.kind === 'lesson');
    lessons.forEach((a, index) => {
      for (const b of lessons.slice(index + 1)) {
        if (a.start < b.end && b.start < a.end) {
          const key = `${a.id}~${b.id}`;
          if (!clashes.has(key)) clashes.set(key, { a, b, dates: [] });
          clashes.get(key).dates.push(a.date);
        }
      }
    });
  }
  return [...clashes.values()];
}

export { LESSON_TYPES, parseLessonId };
