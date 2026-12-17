import { addDays, diffDays, isDate, mondayOf, weekday } from './dates.js';

export const SEMESTER_NAMES = { 1: 'Semester 1', 2: 'Semester 2', 3: 'Special Term I', 4: 'Special Term II' };
const SEMESTERS = [1, 2, 3, 4];
const WEEKS_PER_TERM = { 1: 17, 2: 17, 3: 6, 4: 6 };

export const fmtAcadYear = (ay) => `AY${ay.slice(0, 4)}/${ay.slice(7)}`;
export const isAcadYear = (ay) => /^\d{4}-\d{4}$/.test(ay || '') && Number(ay.slice(5)) === Number(ay.slice(0, 4)) + 1;
export const acadYearFrom = (year) => `${year}-${year + 1}`;

/**
 * Semester dates for a year NUS has not published to us yet, following the usual pattern:
 * orientation starts on the first Monday of August and teaching starts a week later.
 */
export function estimateStart(ay, semester) {
  const year = Number(ay.slice(0, 4));
  const firstOfAugust = `${year}-08-01`;
  const monday = mondayOf(firstOfAugust);
  const orientation = monday === firstOfAugust ? monday : addDays(monday, 7);
  return addDays(orientation, { 1: 7, 2: 161, 3: 280, 4: 322 }[semester]);
}

/** Accepts the NUSMods calendar file and returns only entries that make sense. */
export function parseRemoteCalendar(json) {
  const result = {};
  for (const [key, terms] of Object.entries(json || {})) {
    const ay = key.replace('/', '-');
    if (!isAcadYear(ay) || typeof terms !== 'object') continue;
    for (const semester of SEMESTERS) {
      const start = terms?.[semester]?.start;
      if (!Array.isArray(start) || start.length !== 3) continue;
      const date = start.map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');
      const plausible = isDate(date) && Math.abs(diffDays(estimateStart(ay, semester), date)) <= 60;
      if (plausible) (result[ay] ||= {})[semester] = date;
    }
  }
  return result;
}

/**
 * @param semesters official start dates, { '2026-2027': { 1: '2026-08-10' } }
 * @param overrides start dates set by the user, same shape
 * @param holidays { date: name }
 * @param noClassDates extra days without classes set by the user, { date: reason }
 */
export function createCalendar({ semesters = {}, overrides = {}, holidays = {}, noClassDates = {} } = {}) {
  function semesterStart(ay, semester) {
    const custom = overrides?.[ay]?.[semester];
    if (isDate(custom)) return { start: mondayOf(custom), source: 'custom' };
    const official = semesters?.[ay]?.[semester];
    if (isDate(official)) return { start: official, source: 'published' };
    return { start: estimateStart(ay, semester), source: 'estimated' };
  }

  /** Teaching week number used in NUSMods data, or null in recess, reading and exam weeks. */
  function teachingWeek(ay, semester, date) {
    const offset = Math.floor(diffDays(semesterStart(ay, semester).start, date) / 7);
    if (offset < 0) return null;
    if (semester > 2) return offset < 6 ? offset + 1 : null;
    if (offset < 6) return offset + 1;
    if (offset > 6 && offset <= 13) return offset;
    return null;
  }

  /** The Monday of a teaching week. */
  function mondayOfWeek(ay, semester, week) {
    const offset = semester <= 2 && week > 6 ? week : week - 1;
    return addDays(semesterStart(ay, semester).start, offset * 7);
  }

  function listAround(date) {
    const year = Number(date.slice(0, 4));
    return [year - 1, year, year + 1].flatMap((y) =>
      SEMESTERS.map((semester) => {
        const ay = acadYearFrom(y);
        return { ay, semester, ...semesterStart(ay, semester) };
      }),
    );
  }

  /** The next main semester or special term starting after a date. */
  function nextSemester(date, { mainOnly = false } = {}) {
    const next = listAround(date).find((s) => s.start > date && (!mainOnly || s.semester <= 2));
    return next ? { ...next, days: diffDays(date, next.start) } : null;
  }

  function info(date) {
    const all = listAround(date);
    let current = all.filter((s) => s.start <= date).pop();
    const upcoming = all.find((s) => s.start > date);
    if (upcoming?.semester === 1 && diffDays(date, upcoming.start) <= 7) {
      return describe({ ...upcoming, phase: 'orientation', week: null, label: 'Orientation week' });
    }
    const days = diffDays(current.start, date);
    const offset = Math.floor(days / 7);
    const isWeekend = weekday(date) === 0 || weekday(date) === 6;

    if (offset >= WEEKS_PER_TERM[current.semester] || (current.semester <= 2 && days >= 118)) {
      // Special Term I runs straight into Special Term II, so this only covers real breaks.
      return describe({ ...current, phase: 'vacation', week: null, label: 'Vacation' });
    }
    if (current.semester > 2) {
      return describe({ ...current, phase: 'teaching', week: offset + 1, label: `Week ${offset + 1}` });
    }
    // Official recess, reading and exam periods begin on the Saturday before.
    const period = isWeekend ? offset + 1 : offset;
    if (period === 6 || offset === 6) return describe({ ...current, phase: 'recess', week: null, label: 'Recess week' });
    if (offset === 14 && !isWeekend) return describe({ ...current, phase: 'reading', week: null, label: 'Reading week' });
    if (offset === 13 && isWeekend) return describe({ ...current, phase: 'reading', week: null, label: 'Reading week' });
    if (offset >= 14) {
      const week = days < 112 ? 1 : 2;
      return describe({ ...current, phase: 'exam', week, label: `Exam week ${week}` });
    }
    const week = offset < 6 ? offset + 1 : offset;
    return describe({ ...current, phase: 'teaching', week, label: `Week ${week}` });
  }

  function describe(entry) {
    return { ...entry, semesterName: SEMESTER_NAMES[entry.semester], ayName: fmtAcadYear(entry.ay) };
  }

  /** Why there are no classes on a date, or null. */
  function holiday(date) {
    return noClassDates[date] || holidays[date] || null;
  }

  return { semesterStart, teachingWeek, mondayOfWeek, nextSemester, info, holiday, listAround };
}

/** The academic year a share link most likely belongs to. NUSMods moves to the new year in July. */
export function guessAcadYear(date) {
  const year = Number(date.slice(0, 4));
  return acadYearFrom(Number(date.slice(5, 7)) >= 7 ? year : year - 1);
}
