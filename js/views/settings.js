import { html, trusted } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { notice, options, switchField } from '../ui/parts.js';
import { confirmDialog, openDialog, toast } from '../ui/dialog.js';
import { openVenue } from './dialogs.js';
import { createBackup, readBackup } from '../core/backup.js';
import { buildCalendar, taskEvents, timetableEvents } from '../core/ics.js';
import { fmtAcadYear, SEMESTER_NAMES } from '../core/calendar.js';
import { LETTER_GRADES } from '../core/gpa.js';
import { fmtDate, fmtShortDate, fmtTime, isDate, parseHHMM, sgNow, toHHMM } from '../core/dates.js';
import {
  currentTerm, eraseEverything, examList, getCalendar, remove, restoreBackup, save, startPlaces, state, taskList, timetableList, updateMeta, updateSettings,
} from '../data/store.js';
import { enableReminders, notificationSupport, sendTest } from '../data/notify.js';
import { canInstall, checkForUpdate, install, isInstalled, onInstallChange } from '../data/pwa.js';
import { nativeApp, onAndroidWeb, saveFile } from '../data/native.js';

export const title = 'Settings';

// Facts that browsers only give asynchronously, looked up the first time this screen opens.
const device = { asked: false, background: false, persisted: null };
let updating = false;

async function askDevice() {
  if (device.asked) return;
  device.asked = true;
  try {
    device.persisted = (await navigator.storage?.persisted?.()) ?? null;
    const registration = await navigator.serviceWorker?.getRegistration();
    device.background = ((await registration?.periodicSync?.getTags()) || []).length > 0;
  } catch { /* These only improve the wording. */ }
  if (location.hash.startsWith('#/settings')) updateMeta({});
}
onInstallChange(() => { if (state.ready && location.hash.startsWith('#/settings')) updateMeta({}); });

const THEMES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
const CLASS_LEADS = [[5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'], [45, '45 minutes before'], [60, '1 hour before']];
const DUE_LEADS = [[60, '1 hour before'], [180, '3 hours before'], [720, '12 hours before'], [1440, '1 day before'], [2880, '2 days before'], [4320, '3 days before'], [10080, '1 week before']];

function reminderSection() {
  const r = state.settings.reminders;
  const support = notificationSupport();
  const on = r.enabled && support.granted;
  const pick = (name, list, label) => html`
    <label class="sub-field"><span>${label}</span><select data-change="reminder-number" name="${name}">${options(list, r[name])}</select></label>`;
  return html`
    <section class="card" aria-labelledby="set-reminders">
      <div class="card-head"><h2 id="set-reminders">Reminders</h2>
        ${on ? html`<button type="button" class="btn btn-small" data-act="test-reminder">Send a test</button>` : ''}</div>
      ${support.ok ? switchField({ name: 'enabled', label: 'Notifications on this device', checked: on, act: 'reminders-on' }) : notice('warn', support.reason)}
      ${support.native && support.denied ? html`<div class="row"><button type="button" class="btn btn-small" data-act="phone-settings">Open phone settings</button></div>` : ''}
      ${on ? html`
        ${switchField({ name: 'daily', label: 'Evening summary', hint: 'Tomorrow’s classes, the night before', checked: r.daily, act: 'reminder-switch' })}
        ${r.daily ? html`<label class="sub-field"><span>Time</span><input type="time" name="dailyAt" value="${toHHMM(r.dailyAt)}" data-change="reminder-time"></label>` : ''}
        ${switchField({ name: 'classes', label: 'Before each class', checked: r.classes, act: 'reminder-switch' })}
        ${r.classes ? pick('classLead', CLASS_LEADS, 'When') : ''}
        ${switchField({ name: 'deadlines', label: 'Deadlines', hint: 'A task can have its own time', checked: r.deadlines, act: 'reminder-switch' })}
        ${r.deadlines ? pick('deadlineLead', DUE_LEADS, 'When') : ''}
        ${switchField({ name: 'exams', label: 'The evening before an exam', checked: r.exams, act: 'reminder-switch' })}
        ${switchField({ name: 'study', label: 'Planned study sessions', checked: r.study, act: 'reminder-switch' })}
        ${switchField({ name: 'changes', label: 'Timetable changes', checked: r.changes, act: 'reminder-switch' })}` : ''}
      ${nativeApp ? html`<p class="hint">Reminders are set on this phone for the next two weeks whenever you open the app, and they arrive even when it is closed. Open the app at least once a fortnight to keep them coming.</p>`
        : html`<p class="hint">Reminders arrive while NUS Tomorrow is open, including in a background tab. ${device.background
          ? 'When it is closed, your browser may check a few times a day, but it decides when.'
          : 'When it is closed they cannot arrive, because this app has no server to send them.'}
          For alerts you can depend on, ${onAndroidWeb ? 'use the Android app (see App below), or ' : ''}add your classes to your phone’s calendar below.</p>`}
    </section>`;
}

function calendarSection() {
  const timetables = timetableList();
  const due = taskList().filter((t) => !t.done && t.due).length;
  const r = state.settings.reminders;
  return html`
    <section class="card" aria-labelledby="set-calendar">
      <div class="card-head"><h2 id="set-calendar">Add to your calendar</h2></div>
      <p class="quiet">Download a calendar file and open it on your phone or computer. Your calendar app then alerts you, even when this app is closed. Classes get an alert ${r.classLead} minutes before. Recess week and holidays are left out.</p>
      <div class="row pad-top">
        ${timetables.map((t) => html`<button type="button" class="btn btn-small" data-act="export-classes" data-id="${t.id}">${icon('download', 16)}${SEMESTER_NAMES[t.semester]} classes and exams</button>`)}
        <button type="button" class="btn btn-small" data-act="export-tasks"${due ? '' : trusted(' disabled')}>${icon('download', 16)}${due ? `${due} ${due === 1 ? 'task' : 'tasks'}` : 'No tasks with due dates'}</button>
      </div>
      <p class="hint">The file is a copy. If your timetable changes, download it again.</p>
    </section>`;
}

function placesSection() {
  const starts = startPlaces();
  const venues = Object.values(state.places).filter((p) => p.kind === 'venue').sort((a, b) => a.key.localeCompare(b.key));
  const row = (p, label, detail) => html`
    <li class="item-row" data-key="${p.id}"><div><strong>${label}</strong>${detail ? html`<span class="hint">${detail}</span>` : ''}</div>
      ${p.kind === 'start' ? html`<button type="button" class="icon-btn" data-act="edit-place" data-id="${p.id}" aria-label="Edit ${label}">${icon('edit', 18)}</button>` : ''}
      <button type="button" class="icon-btn" data-act="delete-place" data-id="${p.id}" aria-label="Delete ${label}">${icon('trash', 18)}</button></li>`;
  return html`
    <section class="card" aria-labelledby="set-places">
      <div class="card-head"><h2 id="set-places">Starting places</h2><button type="button" class="btn btn-small" data-act="add-place">${icon('plus', 16)}Place</button></div>
      ${starts.length ? html`<ul class="item-list">${starts.map((p) => row(p, p.name))}</ul>` : html`<p class="quiet">Save your home, hall or MRT station to get directions from there in any class.</p>`}
      ${venues.length ? html`<h3>Venue locations you set</h3><ul class="item-list">${venues.map((p) => row(p, p.key, p.name !== p.key ? p.name : ''))}</ul>` : ''}
    </section>`;
}

function datesSection() {
  const calendar = getCalendar();
  const years = [...new Set([currentTerm().ay, calendar.nextSemester(sgNow().date).ay, ...timetableList().map((t) => t.acadYear)])].sort().reverse();
  const days = Object.entries(state.settings.noClassDates).sort();
  return html`
    <details class="card fold"><summary><h2>Semester dates</h2><span class="hint">Change these only if NUS does</span></summary>
      ${years.map((ay) => html`<h3>${fmtAcadYear(ay)}</h3>
        <ul class="item-list">${[1, 2, 3, 4].map((semester) => {
          const { start, source } = calendar.semesterStart(ay, semester);
          return html`<li class="item-row" data-key="${ay}-${semester}"><div><strong>${SEMESTER_NAMES[semester]}</strong><span class="hint">${{ custom: 'Set by you', published: 'From NUSMods', estimated: 'Estimated from the usual pattern' }[source]}</span></div>
            ${source === 'custom' ? html`<button type="button" class="link-btn" data-act="reset-semester" data-ay="${ay}" data-semester="${semester}">Reset</button>` : ''}
            <input type="date" value="${start}" data-change="semester-start" data-ay="${ay}" data-semester="${semester}" aria-label="First Monday of ${SEMESTER_NAMES[semester]}, ${fmtAcadYear(ay)}"></li>`;
        })}</ul>`)}
      <h3>Days without classes</h3>
      <p class="hint">Public holidays in 2026 and 2027 are already included. Add others here, such as Well-Being Day.</p>
      ${days.length ? html`<ul class="item-list">${days.map(([date, reason]) => html`<li class="item-row" data-key="${date}"><div><strong>${fmtDate(date)}</strong><span class="hint">${reason}</span></div>
        <button type="button" class="icon-btn" data-act="remove-day" data-date="${date}" aria-label="Remove ${fmtDate(date)}">${icon('trash', 18)}</button></li>`)}</ul>` : ''}
      <form class="inline-form" data-submit="add-day">
        <label class="field"><span>Date</span><input type="date" name="date" required></label>
        <label class="field grow"><span>Reason</span><input type="text" name="reason" maxlength="60" placeholder="No classes"></label>
        <button type="submit" class="btn">Add day</button>
      </form>
    </details>`;
}

function rulesSection() {
  const { policy, planner } = state.settings;
  const time = (name) => html`<input type="time" name="${name}" value="${toHHMM(planner[name])}" data-change="planner-time">`;
  const length = (name, list) => html`<select name="${name}" data-change="planner-number">${options(list.map((m) => [m, m % 60 ? `${m} minutes` : `${m / 60} ${m === 60 ? 'hour' : 'hours'}`]), planner[name])}</select>`;
  return html`
    <details class="card fold"><summary><h2>Study planning</h2><span class="hint">${fmtTime(planner.dayStart)} to ${fmtTime(planner.dayEnd)}, up to ${planner.perDay / 60} h a day</span></summary>
      <div class="field-row">
        <label class="field"><span>Earliest study time</span>${time('dayStart')}</label>
        <label class="field"><span>Latest study time</span>${time('dayEnd')}</label>
        <label class="field"><span>Session length</span>${length('session', [45, 60, 90, 120])}</label>
        <label class="field"><span>Shortest useful gap</span>${length('minimum', [30, 45, 60, 90])}</label>
        <label class="field"><span>Most study in a day</span>${length('perDay', [60, 120, 180, 240, 300, 360])}</label>
      </div>
    </details>
    <details class="card fold"><summary><h2>GPA rules</h2><span class="hint">S needs ${policy.suMinimum} or better, ${policy.suUnitLimit} S/U units</span></summary>
      <div class="field-row">
        <label class="field"><span>Lowest grade that becomes an S</span><select name="suMinimum" data-change="policy">${options(LETTER_GRADES.slice(0, -1), policy.suMinimum)}</select></label>
        <label class="field"><span>S/U units allowed</span><input type="number" name="suUnitLimit" min="0" max="80" step="1" inputmode="numeric" value="${policy.suUnitLimit}" data-change="policy"></label>
      </div>
      <p class="hint">The defaults follow an NUS School of Computing briefing from July 2026. Rules differ by cohort and faculty, so check yours with the Registrar’s Office.</p>
    </details>`;
}

function dataSection() {
  return html`
    <section class="card" aria-labelledby="set-data">
      <div class="card-head"><h2 id="set-data">Your data</h2></div>
      <p class="quiet">Your grades, tasks and timetable are kept only on this device, ${nativeApp ? 'in this app. Uninstalling it removes them' : 'in this browser. Clearing site data removes them'}, so save a backup now and then${state.meta.backupAt ? `. Last backup: ${fmtShortDate(sgNow(state.meta.backupAt).date)}` : ''}.</p>
      ${device.persisted === false ? html`<p class="hint">Your browser may clear this data if the device runs out of space. Installing the app makes that less likely.</p>` : ''}
      <div class="row pad-top">
        <button type="button" class="btn btn-small" data-act="export-backup">${icon('download', 16)}Save a backup</button>
        <label class="btn btn-small file-btn">${icon('upload', 16)}Restore a backup<input type="file" accept="application/json,.json" data-change="import-backup"></label>
        <button type="button" class="btn btn-small btn-quiet-danger" data-act="erase">Delete everything</button>
      </div>
    </section>`;
}

function appSection() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  return html`
    <section class="card" aria-labelledby="set-app">
      <div class="card-head"><h2 id="set-app">App</h2></div>
      ${nativeApp ? html`<p class="quiet">This is the Android app, version ${nativeApp.version()}. It shows the latest version of the website, so it updates itself, and it works offline.</p>`
        : onAndroidWeb ? html`<p class="quiet">Get the Android app for reminders that arrive even when it is closed. Your data does not move across by itself: save a backup below, then restore it in the app.</p>
          <div class="row pad-top"><a class="btn btn-small btn-primary" href="download/NUS-Tomorrow.apk">${icon('download', 16)}Download the Android app</a></div>
          <p class="hint">Your phone will ask you to allow installs from your browser. The app is not on Google Play.</p>`
        : isInstalled() ? html`<p class="quiet">Installed on this device. It also works offline.</p>`
        : canInstall() ? html`<p class="quiet">Install it to open it like any other app.</p>`
          : html`<p class="quiet">${ios ? 'To install, choose Share in Safari, then Add to Home Screen.' : 'To install, open your browser’s menu and choose Install app or Add to Home screen.'}</p>`}
      <div class="row pad-top">
        ${canInstall() ? html`<button type="button" class="btn btn-small btn-primary" data-act="install">Install app</button>` : ''}
        <button type="button" class="btn btn-small" data-act="check-update"${updating ? trusted(' disabled') : ''}>${icon('refresh', 16)}${updating ? 'Checking…' : 'Check for updates'}</button>
      </div>
      <p class="hint">Module, class and venue data come from <a href="https://nusmods.com" target="_blank" rel="noopener">NUSMods</a>. Public holidays come from the <a href="https://www.mom.gov.sg/employment-practices/public-holidays" target="_blank" rel="noopener">Ministry of Manpower</a>. Directions open in Citymapper. This is a student project and is not run by NUS.</p>
    </section>`;
}

export function view() {
  askDevice();
  const { name, theme } = state.settings;
  return html`
    <header class="page-head"><h1>Settings</h1></header>
    <div class="settings">
      <section class="card" aria-labelledby="set-you">
        <div class="card-head"><h2 id="set-you">You</h2></div>
        <label class="field" for="set-name"><span>Name</span><input id="set-name" type="text" maxlength="40" value="${name}" autocomplete="given-name" placeholder="Used in the greeting on Home" data-change="name"></label>
        <div class="field last"><span id="set-theme">Appearance</span>
          <div class="segmented" role="group" aria-labelledby="set-theme">${THEMES.map(([id, label]) => html`<button type="button" data-act="theme" data-theme-choice="${id}" aria-pressed="${String(theme === id)}">${label}</button>`)}</div></div>
      </section>
      ${reminderSection()}
      ${calendarSection()}
      ${placesSection()}
      ${dataSection()}
      ${datesSection()}
      ${rulesSection()}
      ${appSection()}
    </div>`;
}

/** Resolves true once the file is saved. In the Android app the person chooses where. */
function download(name, type, text) {
  if (nativeApp) return saveFile(name, type, text);
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return Promise.resolve(true);
}

const setReminder = (patch) => updateSettings({ reminders: { ...state.settings.reminders, ...patch } });
const setPlanner = (patch) => updateSettings({ planner: { ...state.settings.planner, ...patch } });

function setSemester(ay, semester, value) {
  const overrides = structuredClone(state.settings.semesterOverrides);
  if (value) (overrides[ay] ||= {})[semester] = value;
  else {
    delete overrides[ay]?.[semester];
    if (overrides[ay] && !Object.keys(overrides[ay]).length) delete overrides[ay];
  }
  return updateSettings({ semesterOverrides: overrides });
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function chooseRestore(file) {
  let backup;
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('That file is too large to be a backup.');
    backup = readBackup(await file.text());
  } catch (error) {
    toast(error.message, { duration: 8000 });
    return;
  }
  const { data, skipped } = backup;
  const when = isDate(String(backup.exportedAt).slice(0, 10)) ? fmtDate(String(backup.exportedAt).slice(0, 10)) : 'an unknown date';
  const finish = async (api, replace) => {
    api.close();
    const before = { settings: structuredClone(state.settings), data: createBackup(state, Date.now()).data };
    await restoreBackup(backup, { replace });
    toast(replace ? 'Backup restored' : 'Backup added to your data', { action: 'Undo', onAction: () => restoreBackup(before, { replace: true }) });
  };
  openDialog({
    title: 'Restore this backup?',
    body: html`
      <p>Saved on ${when}. It has ${plural(data.timetables.length, 'timetable')}, ${plural(data.courses.length, 'module')}, ${plural(data.tasks.length, 'task')}, ${plural(data.events.length, 'event')} and ${plural(data.places.length, 'place')}.</p>
      ${skipped ? notice('warn', `${plural(skipped, 'record')} could not be read and will be left out.`) : ''}
      <p><strong>Add</strong> keeps what is here, and uses the backup’s copy where both have the same item.<br><strong>Replace</strong> removes what is here first.</p>`,
    footer: html`<button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn" data-act="replace">Replace</button><button type="button" class="btn btn-primary" data-act="merge">Add</button>`,
    actions: { merge: (_, api) => finish(api, false), replace: (_, api) => finish(api, true) },
  });
}

export const actions = {
  name: (el) => updateSettings({ name: el.value.trim() }),
  theme: (el) => updateSettings({ theme: el.dataset.themeChoice }),

  'reminders-on': async (el) => {
    if (!el.checked) {
      await setReminder({ enabled: false });
      return;
    }
    const result = await enableReminders();
    device.asked = false;
    if (!result.ok) toast(result.reason, { duration: 8000 });
    updateMeta({});
  },
  'reminder-switch': (el) => setReminder({ [el.name]: el.checked }),
  'reminder-number': (el) => setReminder({ [el.name]: Number(el.value) }),
  'reminder-time': (el) => {
    const minutes = parseHHMM(el.value);
    if (minutes !== null) setReminder({ [el.name]: minutes });
  },
  'test-reminder': () => sendTest().catch(() => toast('The test could not be shown. Check that notifications are allowed for this site.')),

  'export-classes': (el) => {
    const timetable = state.timetables[el.dataset.id];
    const events = timetableEvents(timetable, getCalendar(), { classAlarm: state.settings.reminders.classLead, exams: examList() });
    download(`nus-${timetable.acadYear}-sem${timetable.semester}.ics`, 'text/calendar', buildCalendar(events, Date.now()));
    toast(`${plural(events.length, 'event')} saved to a calendar file`);
  },
  'export-tasks': () => download('nus-tasks.ics', 'text/calendar', buildCalendar(taskEvents(taskList(), { alarm: state.settings.reminders.deadlineLead }), Date.now())),

  'add-place': () => openVenue('', { kind: 'start' }),
  'edit-place': (el) => openVenue('', { kind: 'start', place: state.places[el.dataset.id] }),
  'delete-place': async (el) => {
    const gone = await remove('places', el.dataset.id);
    toast('Place deleted', { action: 'Undo', onAction: () => save('places', gone) });
  },

  'semester-start': (el) => { if (isDate(el.value)) setSemester(el.dataset.ay, Number(el.dataset.semester), el.value); },
  'reset-semester': (el) => setSemester(el.dataset.ay, Number(el.dataset.semester), null),
  'add-day': (form) => {
    const data = new FormData(form);
    const date = String(data.get('date'));
    if (!isDate(date)) return;
    form.reset();
    updateSettings({ noClassDates: { ...state.settings.noClassDates, [date]: String(data.get('reason')).trim() || 'No classes' } });
  },
  'remove-day': (el) => {
    const { [el.dataset.date]: gone, ...rest } = state.settings.noClassDates;
    updateSettings({ noClassDates: rest });
  },

  policy: (el) => {
    const value = el.name === 'suUnitLimit' ? Math.max(0, Math.round(Number(el.value) || 0)) : el.value;
    updateSettings({ policy: { ...state.settings.policy, [el.name]: value } });
  },
  'planner-number': (el) => setPlanner({ [el.name]: Number(el.value) }),
  'planner-time': (el) => {
    const minutes = parseHHMM(el.value);
    if (minutes === null) return;
    const next = { ...state.settings.planner, [el.name]: minutes };
    if (next.dayEnd - next.dayStart < 60) {
      toast('The latest study time must be at least an hour after the earliest.');
      el.value = toHHMM(state.settings.planner[el.name]);
      return;
    }
    setPlanner({ [el.name]: minutes });
  },

  'export-backup': async () => {
    const now = Date.now();
    if (!(await download(`nus-tomorrow-backup-${sgNow(now).date}.json`, 'application/json', JSON.stringify(createBackup(state, now), null, 2)))) return;
    updateMeta({ backupAt: now });
    if (!nativeApp) toast('Backup saved to your downloads');
  },
  'phone-settings': () => nativeApp.openNotificationSettings(),
  'import-backup': (el) => {
    const [file] = el.files;
    el.value = '';
    if (file) chooseRestore(file);
  },
  erase: async () => {
    const ok = await confirmDialog({
      title: 'Delete everything?',
      message: 'This removes every timetable, module, grade, task, event and setting from this device. It cannot be undone. Save a backup first if you might want them again.',
      confirmLabel: 'Delete everything',
    });
    if (!ok) return;
    await eraseEverything();
    toast('Everything was deleted');
    location.hash = '#/home';
  },

  install: () => install(),
  'check-update': async (_, event, redraw) => {
    updating = true;
    redraw();
    const result = await checkForUpdate();
    updating = false;
    redraw();
    if (result === 'current') toast('You have the latest version');
    if (result === 'offline') toast('The update check could not finish. Try again when you are online.');
    if (result === 'unavailable') toast('Offline copies are not available in this browser, so you always get the latest version.');
  },
};
