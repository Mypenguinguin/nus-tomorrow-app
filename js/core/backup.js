export const BACKUP_VERSION = 1;
export const BACKUP_STORES = ['timetables', 'courses', 'tasks', 'events', 'places'];

export function createBackup(state, now) {
  const data = {};
  for (const store of BACKUP_STORES) data[store] = Object.values(state[store] || {});
  return { app: 'nus-tomorrow', version: BACKUP_VERSION, exportedAt: new Date(now).toISOString(), settings: state.settings, data };
}

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Enough structure for every screen to work with the record. Anything else is skipped.
const CHECKS = {
  timetables: (r) => /^\d{4}-\d{4}:[1-4]$/.test(r.id) && Array.isArray(r.modules)
    && r.modules.every((m) => isRecord(m) && typeof m.code === 'string' && isRecord(m.groups) && Array.isArray(m.lessons)),
  courses: (r) => typeof r.code === 'string' && /^\d{4}-\d{4}$/.test(r.acadYear) && [1, 2, 3, 4].includes(r.semester)
    && Array.isArray(r.components) && r.components.every((c) => isRecord(c) && typeof c.id === 'string'),
  tasks: (r) => typeof r.title === 'string',
  events: (r) => typeof r.title === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(r.start) && Number.isFinite(r.end),
  places: (r) => Number.isFinite(r.lat) && Number.isFinite(r.lng),
};

/** Checks a backup file before anything is written. Throws a message fit to show the user. */
export function readBackup(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('That file is not a NUS Tomorrow backup.');
  }
  if (!isRecord(json) || json.app !== 'nus-tomorrow' || !isRecord(json.data)) throw new Error('That file is not a NUS Tomorrow backup.');
  if (!(json.version <= BACKUP_VERSION)) throw new Error('That backup was made by a newer version of the app. Reload the app to update it, then try again.');
  const data = {};
  let skipped = 0;
  for (const store of BACKUP_STORES) {
    const rows = Array.isArray(json.data[store]) ? json.data[store] : [];
    data[store] = rows.filter((row) => isRecord(row) && typeof row.id === 'string' && row.id && CHECKS[store](row));
    skipped += rows.length - data[store].length;
  }
  return { exportedAt: json.exportedAt, settings: isRecord(json.settings) ? json.settings : null, data, skipped };
}
