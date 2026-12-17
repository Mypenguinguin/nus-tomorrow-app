// Importing and refreshing timetables from the public NUSMods API.

import { NUSMODS_API, REMOTE_CALENDAR_URL, AUTO_REFRESH_HOURS } from '../config.js';
import { parseShareLink } from '../core/sharelink.js';
import { buildModule, diffTimetables, refreshTimetable, resolvePicks, shortType, timetableId } from '../core/timetable.js';
import { parseRemoteCalendar } from '../core/calendar.js';
import { sgNow } from '../core/dates.js';
import { coursesFromTimetable, getCalendar, newId, saveMany, state, timetableList, updateMeta } from './store.js';

const TIMEOUT_MS = 15000;

async function getJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (response.status === 404) return { notFound: true };
    if (!response.ok) return { error: `NUSMods replied with an error (${response.status}).` };
    return { data: await response.json() };
  } catch {
    return { error: navigator.onLine === false ? 'You are offline.' : 'NUSMods could not be reached.' };
  } finally {
    clearTimeout(timer);
  }
}

/** Loads modules together, a few at a time. */
async function fetchModules(acadYear, codes) {
  const results = {};
  const queue = [...codes];
  const worker = async () => {
    for (let code = queue.shift(); code; code = queue.shift()) {
      const result = await getJson(`${NUSMODS_API}/${acadYear}/modules/${encodeURIComponent(code)}.json`, { cache: 'no-cache' });
      results[code] = result.data && Array.isArray(result.data.semesterData) && result.data.moduleCode === code ? result
        : result.data ? { error: 'NUSMods sent data this app does not understand.' } : result;
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, codes.length) }, worker));
  return results;
}

/** Title, units and grading basis for one module, so they do not have to be typed. */
export async function lookupModule(acadYear, code) {
  const result = (await fetchModules(acadYear, [code]))[code];
  if (!result.data) return { error: result.error || 'NUSMods has no module with that code in that year.' };
  const m = buildModule(result.data, 1, { groups: {} });
  return { title: m.title, units: m.units, gradingBasis: m.gradingBasis, suEligible: m.suEligible };
}

/**
 * Reads a share link and prepares an import without saving it, so it can be reviewed.
 * Throws ShareLinkError for links that cannot work.
 */
export async function previewImport(text, acadYear) {
  const link = parseShareLink(text);
  const results = await fetchModules(acadYear, link.modules.map((m) => m.code));
  const problems = [...link.warnings];
  const modules = [];
  let networkError = null;
  let notFound = 0;

  for (const pick of link.modules) {
    const result = results[pick.code];
    if (result.error) {
      networkError = result.error;
      problems.push(`${pick.code} could not be loaded. ${result.error}`);
      continue;
    }
    if (result.notFound) {
      notFound += 1;
      problems.push(`${pick.code} is not in NUSMods for this academic year.`);
      continue;
    }
    const term = result.data.semesterData.find((s) => s.semester === link.semester);
    if (!term) problems.push(`${pick.code} is not offered this semester, so it has no lessons.`);
    const { groups, problems: missing } = resolvePicks(term?.timetable || [], pick.picks, pick.isTa);
    if (term) {
      for (const m of missing) {
        const type = shortType(m.lessonType).toLowerCase();
        problems.push(m.reason === 'ambiguous'
          ? `${pick.code} ${type}: this older link no longer matches one group. Copy a new link from NUSMods.`
          : `${pick.code} ${type}${m.classNo ? ` group ${m.classNo}` : ''} is not published for this semester.`);
      }
    }
    modules.push(buildModule(result.data, link.semester, { groups, hidden: pick.hidden, isTa: pick.isTa }));
  }

  if (!modules.length) {
    if (networkError) throw new Error(`${networkError} Your saved timetable has not been changed.`);
    throw new Error(notFound ? 'None of these modules are in NUSMods for that academic year. Try a different year.' : 'No modules could be read from that link.');
  }

  const id = timetableId(acadYear, link.semester);
  const existing = state.timetables[id] || null;
  const now = Date.now();
  // A module that failed to load is kept from the saved timetable, rather than looking removed.
  if (existing) {
    for (const pick of link.modules) {
      const saved = existing.modules.find((m) => m.code === pick.code);
      if (results[pick.code].error && saved) modules.push(saved);
    }
  }
  const timetable = {
    id, acadYear, semester: link.semester, shareUrl: link.url, format: link.format, modules,
    importedAt: now, checkedAt: networkError ? existing?.checkedAt || now : now,
  };
  return {
    timetable, existing, problems, incomplete: Boolean(networkError),
    changes: existing ? diffTimetables(existing, timetable) : [],
  };
}

const MAX_CHANGE_LOGS = 20;

function logChanges(timetable, changes, source) {
  return ['changes', { id: newId(), timetableId: timetable.id, at: Date.now(), source, changes, seen: source === 'import' }];
}

export async function applyImport({ timetable, existing, changes }) {
  const entries = [['timetables', timetable], ...coursesFromTimetable(timetable).map((c) => ['courses', c])];
  if (existing && changes.length) entries.push(logChanges(timetable, changes, 'import'));
  await saveMany(entries);
  // Ask the browser not to clear this data when space runs low.
  navigator.storage?.persist?.().catch(() => {});
}

let running = null;

/** Checks published data for stored timetables. Only finished semesters are left alone. */
export function refreshAll({ force = false } = {}) {
  running ||= doRefresh(force).finally(() => { running = null; });
  return running;
}

async function doRefresh(force) {
  const today = sgNow().date;
  const now = Date.now();
  const result = { checked: 0, changes: [], failed: [], skipped: 0, error: null };
  const entries = [];

  for (const timetable of timetableList()) {
    const { start } = getCalendar().semesterStart(timetable.acadYear, timetable.semester);
    const daysIn = (Date.parse(today) - Date.parse(start)) / 86400000;
    const finished = daysIn > (timetable.semester <= 2 ? 120 : 45);
    const fresh = now - (timetable.checkedAt || 0) < AUTO_REFRESH_HOURS * 3600000;
    if (!force && (finished || fresh)) {
      result.skipped += 1;
      continue;
    }
    const fetched = await fetchModules(timetable.acadYear, timetable.modules.map((m) => m.code));
    const published = {};
    for (const [code, r] of Object.entries(fetched)) {
      if (r.data) published[code] = r.data;
      if (r.error) result.error = r.error;
    }
    // The user may have imported a new link while this was loading.
    if (state.timetables[timetable.id] !== timetable) continue;
    const { timetable: next, failed } = refreshTimetable(timetable, published, Date.now());
    result.failed.push(...failed);
    if (failed.length === timetable.modules.length) continue;
    result.checked += 1;
    const changes = diffTimetables(timetable, next);
    entries.push(['timetables', next]);
    if (changes.length) {
      result.changes.push(...changes);
      entries.push(logChanges(next, changes, 'refresh'));
      entries.push(...coursesFromTimetable(next).map((c) => ['courses', c]));
    }
  }
  if (entries.length) await saveMany(entries);
  return result;
}

/** Picks up semester dates for new academic years. Failing quietly is fine, because dates ship with the app. */
export async function refreshCalendar() {
  if (Date.now() - (state.meta.calendarCheckedAt || 0) < 7 * 86400000) return;
  const { data } = await getJson(REMOTE_CALENDAR_URL);
  if (data && Object.keys(parseRemoteCalendar(data)).length) await updateMeta({ remoteCalendar: data, calendarCheckedAt: Date.now() });
}

export const changeLog = () => Object.values(state.changes).sort((a, b) => b.at - a.at).slice(0, MAX_CHANGE_LOGS);
export const unseenChanges = () => changeLog().filter((entry) => !entry.seen);
export const markChangesSeen = () => saveMany(unseenChanges().map((entry) => ['changes', { ...entry, seen: true }]));
