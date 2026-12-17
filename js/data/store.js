// The app's state. Screens read from memory, and every change is written to IndexedDB.

import { readAll, STORES, writeAll } from './db.js';
import { PUBLIC_HOLIDAYS, SEMESTER_STARTS } from './calendar.data.js';
import { createCalendar, parseRemoteCalendar } from '../core/calendar.js';
import { DEFAULT_REMINDERS } from '../core/reminders.js';
import { DEFAULT_POLICY } from '../core/gpa.js';
import { dateTimeToEpoch, fromEpoch, sgNow, toHHMM } from '../core/dates.js';
import { BACKUP_STORES } from '../core/backup.js';
import { componentPercent } from '../core/grades.js';

export const DEFAULT_SETTINGS = {
  name: '',
  theme: 'system',
  timetableView: 'auto',
  reminders: DEFAULT_REMINDERS,
  policy: DEFAULT_POLICY,
  planner: { dayStart: 540, dayEnd: 1260, minimum: 60, session: 90, perDay: 180 },
  semesterOverrides: {},
  noClassDates: {},
  gpaGoal: { target: '', units: 20 },
};

const emptyState = () => ({
  ready: false, persistent: true, settings: structuredClone(DEFAULT_SETTINGS), meta: {},
  timetables: {}, courses: {}, tasks: {}, events: {}, places: {}, changes: {},
});

export const state = emptyState();
const listeners = new Set();
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('nus-tomorrow') : null;
let calendar = null;

export const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/** Fills in defaults for settings added in later versions. */
function withDefaults(saved = {}) {
  const merged = { ...structuredClone(DEFAULT_SETTINGS), ...saved };
  for (const key of ['reminders', 'policy', 'planner']) merged[key] = { ...DEFAULT_SETTINGS[key], ...(saved[key] || {}) };
  return merged;
}

function hydrate(rows) {
  for (const store of STORES) {
    if (store === 'kv') continue;
    state[store] = Object.fromEntries((rows[store] || []).map((row) => [row.id, row]));
  }
  const kv = Object.fromEntries((rows.kv || []).map((row) => [row.id, row.value]));
  state.settings = withDefaults(kv.settings);
  state.meta = { ...(kv.meta || {}) };
  // The service worker records reminders it has shown, so they are not repeated here.
  state.meta.shown = { ...state.meta.shown, ...kv.shown };
  calendar = null;
}

export async function loadStore() {
  try {
    hydrate(await readAll());
  } catch (error) {
    console.warn('Storage is unavailable', error);
    state.persistent = false;
  }
  state.ready = true;
  channel?.addEventListener('message', async () => {
    // Another tab saved something, so show the same data here.
    try {
      hydrate(await readAll());
      notify();
    } catch { /* keep what we have */ }
  });
}

export const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const notify = () => listeners.forEach((listener) => listener());

let onSaveError = () => {};
export const setSaveErrorHandler = (handler) => { onSaveError = handler; };

async function commit(operations) {
  notify();
  if (!state.persistent) return;
  try {
    await writeAll(operations);
    channel?.postMessage('changed');
  } catch (error) {
    console.error('Could not save', error);
    onSaveError(error);
  }
}

/** Saves several records at once: [['tasks', task], ['courses', course]] */
export function saveMany(entries) {
  for (const [store, record] of entries) state[store] = { ...state[store], [record.id]: record };
  return commit(entries.map(([store, put]) => ({ store, put })));
}
export const save = (store, record) => saveMany([[store, record]]);

export function remove(store, id) {
  const { [id]: gone, ...rest } = state[store];
  state[store] = rest;
  return commit([{ store, remove: id }]).then(() => gone);
}

export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  calendar = null;
  return commit([{ store: 'kv', put: { id: 'settings', value: state.settings } }]);
}

export function updateMeta(patch) {
  state.meta = { ...state.meta, ...patch };
  calendar = null;
  return commit([{ store: 'kv', put: { id: 'meta', value: state.meta } }]);
}

/** Written for the service worker, which cannot load the app's code. Does not redraw the screen. */
export async function saveForWorker(id, value) {
  if (!state.persistent) return;
  try {
    await writeAll([{ store: 'kv', put: { id, value } }]);
  } catch (error) {
    console.warn('Could not save reminders for the background check', error);
  }
}

export function restoreBackup({ settings, data }, { replace }) {
  const operations = [];
  for (const store of BACKUP_STORES) {
    const incoming = Object.fromEntries(data[store].map((row) => [row.id, row]));
    state[store] = replace ? incoming : { ...state[store], ...incoming };
    if (replace) operations.push({ store, clear: true });
    operations.push(...data[store].map((put) => ({ store, put })));
  }
  if (settings && replace) {
    // Notification permission belongs to this device, so it does not come from a file.
    state.settings = withDefaults({ ...settings, reminders: { ...settings.reminders, enabled: state.settings.reminders.enabled } });
    operations.push({ store: 'kv', put: { id: 'settings', value: state.settings } });
  }
  calendar = null;
  return commit(operations);
}

export function eraseEverything() {
  Object.assign(state, emptyState(), { ready: true, persistent: state.persistent });
  calendar = null;
  return commit(STORES.map((store) => ({ store, clear: true })));
}

// Values worked out from the state

export function getCalendar() {
  calendar ||= createCalendar({
    semesters: { ...SEMESTER_STARTS, ...parseRemoteCalendar(state.meta.remoteCalendar) },
    overrides: state.settings.semesterOverrides,
    holidays: PUBLIC_HOLIDAYS,
    noClassDates: state.settings.noClassDates,
  });
  return calendar;
}

export const timetableList = () => Object.values(state.timetables).sort((a, b) => a.id.localeCompare(b.id));
export const courseList = () => Object.values(state.courses).sort((a, b) =>
  a.acadYear.localeCompare(b.acadYear) || a.semester - b.semester || a.code.localeCompare(b.code));
export const taskList = () => Object.values(state.tasks);

export const scheduleContext = () => ({ timetables: timetableList(), events: Object.values(state.events), exams: examList(), calendar: getCalendar() });

/** The semester people mean right now: the current one, or the next main one during the vacation if it has data. */
export function currentTerm(date = sgNow().date) {
  const info = getCalendar().info(date);
  if (info.phase === 'vacation') {
    const next = getCalendar().nextSemester(date, { mainOnly: true });
    if (next && state.timetables[`${next.ay}:${next.semester}`]) return { ay: next.ay, semester: next.semester };
  }
  return { ay: info.ay, semester: info.semester };
}

export const courseId = (ay, semester, code) => `${ay}:${semester}:${code}`;

/** Creates or updates academic records for a timetable. Existing grades are never changed or removed. */
export function coursesFromTimetable(timetable) {
  return timetable.modules.filter((m) => !m.isTa).map((m) => {
    const id = courseId(timetable.acadYear, timetable.semester, m.code);
    const existing = state.courses[id];
    const details = { title: m.title, units: m.units, gradingBasis: m.gradingBasis, suEligible: m.suEligible };
    if (existing) return { ...existing, ...details, units: existing.unitsEdited ? existing.units : m.units };
    return {
      id, acadYear: timetable.acadYear, semester: timetable.semester, code: m.code, ...details,
      components: [], scenarios: [], target: '', grade: '', expected: '', su: false, excluded: false,
      confidence: 3, addedAt: Date.now(), fromTimetable: true,
    };
  });
}

/** Exams from timetables, with the student's own date or venue on top. */
export function examList() {
  const exams = new Map();
  for (const timetable of timetableList()) {
    for (const module of timetable.modules) {
      if (!module.exam || module.hidden || module.isTa) continue;
      const id = courseId(timetable.acadYear, timetable.semester, module.code);
      const at = fromEpoch(module.exam.start);
      exams.set(id, {
        id, courseId: id, timetableId: timetable.id, code: module.code, title: module.title, at: module.exam.start, minutes: module.exam.minutes,
        due: `${at.date}T${toHHMM(at.minutes)}`, venue: '', source: 'NUSMods',
      });
    }
  }
  for (const course of courseList()) {
    const own = course.exam;
    const final = course.components.find((c) => c.type === 'Final exam');
    const base = exams.get(course.id);
    if (own?.due) {
      const at = dateTimeToEpoch(own.due);
      if (at === null) continue;
      exams.set(course.id, {
        ...(base || { id: course.id, courseId: course.id, timetableId: `${course.acadYear}:${course.semester}`, code: course.code, title: course.title }),
        at, due: own.due, minutes: own.minutes || base?.minutes || 120, venue: own.venue || '', source: 'You',
      });
    }
    const exam = exams.get(course.id);
    if (exam && final) exams.set(course.id, { ...exam, weight: Number(final.weight) || null, graded: componentPercent(final) !== null });
  }
  return [...exams.values()].sort((a, b) => a.at - b.at);
}

/** Saved corrections for the venue resolver, keyed by venue or building code. */
export const savedVenues = () => Object.fromEntries(
  Object.values(state.places).filter((p) => p.kind === 'venue').map((p) => [p.key, p]));
export const startPlaces = () => Object.values(state.places).filter((p) => p.kind === 'start').sort((a, b) => a.name.localeCompare(b.name));
