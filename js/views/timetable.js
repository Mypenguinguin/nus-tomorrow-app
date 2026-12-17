import { html, trusted } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { colourClass, emptyState, itemName, notice } from '../ui/parts.js';
import { cancelledNote, columns, dayRibbon, scheduleList } from '../ui/schedule.js';
import { changeList, openEvent, openImport, removeTimetable } from './dialogs.js';
import { toast } from '../ui/dialog.js';
import { addDays, dayName, fmtDate, fmtDayMonth, fmtShortDate, fmtTime, fromEpoch, isDate, mondayOf, relativeDay, sgNow } from '../core/dates.js';
import { SEMESTER_NAMES, fmtAcadYear } from '../core/calendar.js';
import { daySchedule, findClashes, nextUp, shortType } from '../core/timetable.js';
import { getCalendar, saveMany, scheduleContext, state, timetableList, updateSettings } from '../data/store.js';
import { changeLog, refreshAll } from '../data/sync.js';

export const title = 'Timetable';
const HOUR = 52;
let busy = false;

export const go = (date, replace = false) => {
  const hash = `#/timetable?date=${date}`;
  if (replace) location.replace(hash);
  else location.hash = hash;
};

/** What to show first: today, or the first week of the next timetable when today is out of term. */
function defaultDate(today) {
  const { next, current } = nextUp(sgNow().epoch, scheduleContext(), 45);
  const info = getCalendar().info(today);
  return ['vacation', 'orientation'].includes(info.phase) && next && !current ? next.date : today;
}

export const isWeekView = () => (state.settings.timetableView === 'auto' ? matchMedia('(min-width: 720px)').matches : state.settings.timetableView === 'week');

export function ago(epoch) {
  const minutes = Math.round((Date.now() - epoch) / 60000);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  const at = fromEpoch(epoch);
  return `${relativeDay(at.date, sgNow().date).toLowerCase() === 'yesterday' ? 'yesterday' : fmtDayMonth(at.date)}, ${fmtTime(at.minutes)}`;
}

function weekGrid(days, now) {
  const items = days.flatMap((d) => d.items);
  const from = Math.min(540, ...items.map((i) => Math.floor(i.start / 60) * 60));
  const to = Math.max(1080, ...items.map((i) => Math.ceil(i.end / 60) * 60));
  const hours = [];
  for (let h = from; h < to; h += 60) hours.push(h);
  const y = (m) => ((m - from) / 60) * HOUR;
  return html`
    <div class="week" style="--days:${days.length};--height:${y(to)}px">
      <div class="week-head"><span></span>${days.map((d) => html`
        <a href="#/timetable?date=${d.date}" data-act="pick-day" data-date="${d.date}" class="${d.date === now.date ? 'today' : ''}" aria-label="${fmtDate(d.date)}${d.date === now.date ? ', today' : ''}">
          <span>${fmtDate(d.date, { weekday: 'short' })}</span><b>${Number(d.date.slice(8))}</b></a>`)}</div>
      <div class="week-body">
        <div class="week-hours" aria-hidden="true">${hours.map((h) => html`<span style="top:${y(h)}px">${fmtTime(h).replace(' ', '')}</span>`)}</div>
        ${days.map((d) => html`
          <div class="week-day${d.holiday ? ' off' : ''}" data-key="${d.date}">
            ${d.holiday ? html`<span class="off-label">${d.holiday}</span>` : ''}
            ${columns(d.items).map(({ item, column, count }) => html`
              <button type="button" class="block ${colourClass(item.code)} ${item.kind}${item.end - item.start <= 60 ? ' short' : ''}" data-key="${item.key}" data-act="open-item" data-item="${item.key}" data-date="${item.date}"
                style="top:${y(item.start)}px;height:${y(item.end) - y(item.start) - 2}px;left:${(column / count) * 100}%;width:calc(${100 / count}% - 2px)"
                aria-label="${[item.code, itemName(item), fmtTime(item.start), 'to', fmtTime(item.end), item.venue].filter(Boolean).join(' ')}">
                <strong>${item.code || item.title}</strong>${item.code || item.kind !== 'lesson' ? html`<span>${item.code ? itemName(item) : ''}</span>` : ''}<span>${item.venue}</span></button>`)}
            ${d.date === now.date && now.minutes >= from && now.minutes <= to ? html`<span class="now-line" style="top:${y(now.minutes)}px"></span>` : ''}
          </div>`)}
      </div>
    </div>`;
}

function dayView(days, date, now) {
  const day = days.find((d) => d.date === date);
  const next = date === now.date ? nextUp(now.epoch, scheduleContext(), 1).next : null;
  return html`
    <div class="day-strip" role="group" aria-label="Days of this week">${days.map((d) => html`
      <button type="button" data-act="day" data-date="${d.date}" aria-pressed="${String(d.date === date)}" class="${d.date === now.date ? 'today' : ''}" aria-label="${fmtDate(d.date)}, ${d.items.length} ${d.items.length === 1 ? 'item' : 'items'}">
        <span>${fmtDate(d.date, { weekday: 'short' })}</span><b>${Number(d.date.slice(8))}</b><i class="${d.items.length ? 'has' : ''}"></i></button>`)}</div>
    <section class="card">
      <div class="card-head"><h2>${relativeDay(date, now.date) === fmtShortDate(date) ? fmtDate(date) : `${relativeDay(date, now.date)}, ${fmtDayMonth(date)}`}</h2></div>
      ${day.items.length ? html`${dayRibbon(day, date === now.date ? now.minutes : null)}${scheduleList(day, { now: date === now.date ? now.epoch : null, nextKey: next?.key })}`
        : html`<p class="quiet">${day.info.phase !== 'teaching' && !day.holiday ? `${day.info.label}. ` : ''}Nothing scheduled.</p>`}
      ${cancelledNote(day)}
    </section>`;
}

function sourceCard(timetable) {
  const start = getCalendar().semesterStart(timetable.acadYear, timetable.semester);
  const missing = timetable.modules.flatMap((m) => (m.missing || []).map((type) => `${m.code} ${shortType(type).toLowerCase()} ${m.groups[type]?.classNos.join(', ')}`));
  const clashes = findClashes(timetable, getCalendar());
  return html`
    <section class="card" data-key="${timetable.id}">
      <div class="card-head"><div><h2>${SEMESTER_NAMES[timetable.semester]}, ${fmtAcadYear(timetable.acadYear)}</h2>
        <p class="hint">${timetable.modules.length} modules, ${timetable.modules.reduce((n, m) => n + m.units, 0)} units. Last checked ${ago(timetable.checkedAt)}.${start.source === 'estimated' ? ' Semester dates are estimated.' : ''}</p></div>
        <button type="button" class="icon-btn" data-act="remove-timetable" data-id="${timetable.id}" aria-label="Remove ${SEMESTER_NAMES[timetable.semester]} timetable">${icon('trash', 18)}</button></div>
      ${missing.length ? notice('warn', html`<p>No longer published on NUSMods: ${missing.join(', ')}. The last known times are still shown. If you changed group, update from NUSMods.</p>`) : ''}
      ${clashes.length ? notice('warn', html`<p>These classes overlap:</p><ul>${clashes.map((c) => html`<li>${c.a.code} ${shortType(c.a.lessonType).toLowerCase()} and ${c.b.code} ${shortType(c.b.lessonType).toLowerCase()}, ${dayName(c.dates[0])}s (${c.dates.length} ${c.dates.length === 1 ? 'week' : 'weeks'})</li>`)}</ul>`) : ''}
      <ul class="module-toggles">${timetable.modules.map((m) => html`
        <li><label class="check-row"><input type="checkbox" data-change="toggle-module" data-id="${timetable.id}" data-code="${m.code}"${m.hidden ? '' : trusted(' checked')}><span class="dot ${colourClass(m.code)}"></span><span><strong>${m.code}</strong> ${m.title}</span></label></li>`)}</ul>
    </section>`;
}

export function view(params) {
  const now = sgNow();
  const date = isDate(params.get('date')) ? params.get('date') : defaultDate(now.date);
  const monday = mondayOf(date);
  const context = scheduleContext();
  const all = Array.from({ length: 7 }, (_, i) => daySchedule(addDays(monday, i), context));
  const week = isWeekView();
  // Show the weekend only when something is on.
  const days = week ? all.filter((d, i) => i < 5 || d.items.length) : all;
  const info = getCalendar().info(monday);
  const timetables = timetableList();
  const log = changeLog();

  return html`
    <header class="page-head split">
      <div><h1>Timetable</h1><p>${info.label}<span class="sep"></span>${fmtDayMonth(monday)} to ${fmtDayMonth(addDays(monday, 6))}</p></div>
      <div class="row">
        <div class="segmented" role="group" aria-label="View">
          <button type="button" data-act="set-view" data-view="day" aria-pressed="${String(!week)}">Day</button>
          <button type="button" data-act="set-view" data-view="week" aria-pressed="${String(week)}">Week</button>
        </div>
        <div class="row nav-arrows">
          <a class="icon-btn" href="#/timetable?date=${addDays(date, -7)}" aria-label="Previous week">${icon('left')}</a>
          <a class="btn btn-small" href="#/timetable?date=${now.date}">Today</a>
          <a class="icon-btn" href="#/timetable?date=${addDays(date, 7)}" aria-label="Next week">${icon('right')}</a>
        </div>
        <button type="button" class="btn btn-small" data-act="add-event" data-date="${date}" aria-label="Add an event">${icon('plus', 16)}<span class="wide-only">Event</span></button>
      </div>
    </header>
    ${timetables.length ? '' : html`<section class="card">${emptyState({ title: 'No timetable yet', text: 'Import from NUSMods to see your classes.', action: html`<button type="button" class="btn btn-primary" data-act="import">Import from NUSMods</button>` })}</section>`}
    ${week ? html`<section class="card week-card">${weekGrid(days, now)}</section>` : dayView(days, date, now)}
    ${timetables.length ? html`
      <section class="sync" aria-labelledby="sync-title">
        <div class="card-head"><h2 id="sync-title">NUSMods</h2>
          <div class="row"><button type="button" class="btn btn-small" data-act="refresh"${busy ? trusted(' disabled') : ''}>${icon('refresh', 16)}${busy ? 'Checking…' : 'Refresh'}</button>
          <button type="button" class="btn btn-small btn-primary" data-act="import">Update from a new link</button></div></div>
        <p class="hint">Refresh checks for new venues, times and exam dates in the groups you have. If you change groups or modules in NUSMods, update with a new link, because NUSMods does not let other apps read your account.</p>
        <div class="source-grid">${timetables.map(sourceCard)}</div>
        ${log.length ? html`<details class="more"><summary>Past changes</summary>${log.map((entry) => html`<div class="log"><p class="hint">${fmtShortDate(fromEpoch(entry.at).date)}, ${entry.source === 'import' ? 'from your new link' : 'published by NUSMods'}</p>${changeList(entry.changes)}</div>`)}</details>` : ''}
      </section>` : ''}`;
}

export const actions = {
  day: (el) => go(el.dataset.date, true),
  'pick-day': (el, event) => {
    event.preventDefault();
    updateSettings({ timetableView: 'day' });
    go(el.dataset.date);
  },
  'set-view': (el) => updateSettings({ timetableView: el.dataset.view }),
  'add-event': (el) => openEvent(null, el.dataset.date || sgNow().date),
  import: () => openImport(),
  'remove-timetable': (el) => removeTimetable(el.dataset.id),
  'toggle-module': (el) => {
    const timetable = state.timetables[el.dataset.id];
    const modules = timetable.modules.map((m) => (m.code === el.dataset.code ? { ...m, hidden: !el.checked } : m));
    return saveMany([['timetables', { ...timetable, modules }]]);
  },
  refresh: async (_, event, redraw) => {
    busy = true;
    redraw();
    const result = await refreshAll({ force: true });
    busy = false;
    redraw();
    if (result.changes.length) toast(`${result.changes.length} ${result.changes.length === 1 ? 'change' : 'changes'} found. See Home for details.`);
    else if (result.failed.length) toast(`${result.error || 'Some modules could not be checked.'} Your saved timetable is still here.`);
    else toast('Your timetable is up to date');
  },
};
