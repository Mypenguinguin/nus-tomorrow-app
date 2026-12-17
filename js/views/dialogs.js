// Dialogs opened from more than one screen.

import { html, trusted } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { confirmDialog, openDialog, toast } from '../ui/dialog.js';
import { codeChip, directionsButton, notice, options, placeFor, timeRange } from '../ui/parts.js';
import { DEFAULT_SHARE_LINK } from '../config.js';
import { directionsUrl, estimateWalk } from '../core/citymapper.js';
import { buildingCode, hasLocation, parseCoordinates, searchVenues } from '../core/venues.js';
import { acadYearFrom, fmtAcadYear, guessAcadYear, SEMESTER_NAMES } from '../core/calendar.js';
import { addDays, fmtDate, parseHHMM, sgNow, splitDateTime, toHHMM } from '../core/dates.js';
import { daySchedule, describeChange, describeWeeks, shortType } from '../core/timetable.js';
import { PRIORITIES, TASK_TYPES } from '../core/tasks.js';
import {
  courseId, courseList, getCalendar, newId, remove, save, scheduleContext, startPlaces, state, timetableList,
} from '../data/store.js';
import { applyImport, previewImport } from '../data/sync.js';

const text = (data, name) => String(data.get(name) ?? '').trim();

/** Module codes to offer in pickers. */
export function moduleCodes() {
  return [...new Set([
    ...timetableList().flatMap((t) => t.modules.map((m) => m.code)),
    ...courseList().map((c) => c.code),
  ])].sort();
}

export const changeList = (changes) => html`
  <ul class="changes">${changes.map(describeChange).map((c) => html`<li><strong>${c.title}</strong><span>${c.detail}</span></li>`)}</ul>`;

// Import

export function openImport({ link = '', acadYear = '' } = {}) {
  const today = sgNow().date;
  const thisYear = Number(guessAcadYear(today).slice(0, 4));
  const years = [1, 0, -1, -2, -3].map((n) => acadYearFrom(thisYear + n));
  const hasTimetable = timetableList().length > 0;
  const form = {
    link: link || (hasTimetable ? '' : DEFAULT_SHARE_LINK),
    year: years.includes(acadYear) ? acadYear : years[1],
  };
  const suggested = !link && !hasTimetable && Boolean(DEFAULT_SHARE_LINK);
  let step = 'link';
  let error = '';
  let preview = null;

  const linkStep = () => html`
    <p>${hasTimetable
      ? 'Changed your timetable in NUSMods? Paste a new link to update it here. Your grades and tasks are kept.'
      : 'Paste your NUSMods link to bring in your modules, classes and exam dates.'}</p>
    <label class="field" for="import-link"><span>NUSMods share link</span>
      <textarea id="import-link" name="link" rows="4" spellcheck="false" autocapitalize="off" placeholder="https://nusmods.com/timetable/sem-2/share?…">${form.link}</textarea></label>
    ${suggested ? html`<p class="hint">This is the link the app was set up with. Replace it if it is not yours.</p>` : ''}
    <div class="row">
      ${navigator.clipboard?.readText ? html`<button type="button" class="btn btn-small" data-act="paste">Paste from clipboard</button>` : ''}
      <a class="btn btn-small" href="https://nusmods.com/timetable" target="_blank" rel="noopener">Open NUSMods</a>
    </div>
    <label class="field" for="import-year"><span>Academic year</span>
      <select id="import-year" name="year">${options(years.map((y) => [y, fmtAcadYear(y)]), form.year)}</select>
      <span class="hint">NUSMods links do not say which year they are for.</span></label>
    ${error ? notice('error', error) : ''}
    <details class="more"><summary>Where do I find the link?</summary>
      <ol class="steps"><li>Open your timetable on nusmods.com.</li><li>Choose <b>Share/Sync</b> below the timetable.</li><li>Copy the full link, not the shortened one.</li></ol>
      <p class="hint">On Android, once this app is installed, you can also share the link straight to NUS Tomorrow.</p></details>`;

  const groupsText = (m) => Object.entries(m.groups).map(([type, g]) => `${shortType(type)} ${g.classNos.join(', ')}`).join(', ') || 'No lessons chosen';

  const reviewStep = () => {
    const { timetable, existing, changes, problems } = preview;
    return html`
      <p class="lead">${SEMESTER_NAMES[timetable.semester]}, ${fmtAcadYear(timetable.acadYear)}</p>
      ${problems.length ? notice('warn', html`<p>${problems.length === 1 ? 'One thing needs your attention.' : 'Some things need your attention.'}</p>
        <ul>${problems.map((p) => html`<li>${p}</li>`)}</ul>`) : ''}
      ${existing
        ? html`<h3>${changes.length ? 'What will change' : 'No changes'}</h3>
          ${changes.length ? changeList(changes) : html`<p>This link matches the timetable you already have.</p>`}`
        : html`<ul class="plain-list">${timetable.modules.map((m) => html`<li><span>${codeChip(m.code)} ${m.title}</span><span class="hint">${groupsText(m)}</span></li>`)}</ul>`}`;
  };

  const finishLabel = () => (!preview.existing ? 'Save timetable' : preview.changes.length ? 'Update timetable' : 'Done');

  return openDialog({
    title: () => (step === 'review' ? 'Review your timetable' : hasTimetable ? 'Update from NUSMods' : 'Import from NUSMods'),
    body: () => (step === 'review' ? reviewStep() : linkStep()),
    footer: () => (step === 'review'
      ? html`<button type="button" class="btn" data-act="back">Back</button>
        <button type="submit" class="btn btn-primary">${finishLabel()}</button>`
      : html`<button type="button" class="btn" data-act="close">Cancel</button>
        <button type="submit" class="btn btn-primary"${step === 'loading' ? trusted(' disabled') : ''}>${step === 'loading' ? 'Loading modules…' : 'Continue'}</button>`),
    initialFocus: form.link ? 'button[type=submit]' : '#import-link',
    onInput: (el) => { if (el.name === 'link') form.link = el.value; },
    onChange: (el) => { if (el.name === 'year') form.year = el.value; },
    actions: {
      back: (_, api) => { step = 'link'; api.update(); },
      paste: async (_, api) => {
        try {
          form.link = (await navigator.clipboard.readText()).trim();
          error = '';
        } catch {
          error = 'Your browser did not allow reading the clipboard. Paste the link into the box instead.';
        }
        api.update();
      },
    },
    onSubmit: async (api) => {
      if (step === 'loading') return;
      if (step === 'review') {
        api.close();
        await applyImport(preview);
        toast(preview.existing ? 'Timetable updated' : 'Timetable saved');
        const { start } = getCalendar().semesterStart(preview.timetable.acadYear, preview.timetable.semester);
        if (!preview.existing) location.hash = start > today ? `#/timetable?date=${start}` : '#/home';
        return;
      }
      step = 'loading';
      error = '';
      api.update();
      try {
        preview = await previewImport(form.link, form.year);
        step = 'review';
      } catch (e) {
        error = e.message;
        step = 'link';
      }
      if (!api.element.open) return;
      api.update();
      api.element.querySelector(error ? '#import-link' : 'h2')?.focus();
    },
  });
}

// Lessons, places and events

export function openItem(key, date) {
  const day = daySchedule(date, scheduleContext());
  const index = day.items.findIndex((i) => i.key === key);
  const item = day.items[index];
  if (!item) return;
  if (item.eventId) {
    openEvent(state.events[item.eventId], date);
    return;
  }
  const place = placeFor(item.venue);
  const previous = day.items.slice(0, index).reverse()
    .find((i) => i.venue && i.venue !== item.venue && hasLocation(placeFor(i.venue)));
  const course = state.courses[courseId(...item.timetableId.split(':'), item.code)];
  const arriveBy = item.startAt > Date.now() ? item.startAt : null;
  let position = null;
  let locating = '';

  const locationText = () => {
    switch (place.status) {
      case 'room': return `${place.room || place.name}${place.floor ? `, level ${place.floor}` : ''}`;
      case 'building': return `${place.name}. This room is not on the NUSMods map, so directions go to the building.`;
      case 'saved': return `${place.name} (your saved location)`;
      case 'online': return 'This class is online.';
      case 'unknown': return 'NUSMods has no map location for this venue. Set it once and it will be remembered.';
      default: return item.kind === 'exam' ? 'NUSMods does not list exam venues. Check EduRec or your exam timetable.' : 'NUSMods has no venue for this class yet.';
    }
  };

  const routes = () => {
    if (!hasLocation(place)) return '';
    const route = (from, label) => {
      const walk = estimateWalk(from, place);
      const url = directionsUrl({ to: { ...place, name: place.venue || place.name }, from, arriveBy });
      return html`<li><a href="${url}" target="_blank" rel="noopener">${label}${icon('arrow', 16)}</a>
        ${walk ? html`<span class="hint">About ${walk.minutes} min on foot, estimated from distance</span>` : ''}</li>`;
    };
    return html`<h3>Start from somewhere else</h3><ul class="route-list">
      ${previous ? route({ ...placeFor(previous.venue), name: previous.venue }, `Your ${previous.code || 'earlier'} class at ${previous.venue}`) : ''}
      ${startPlaces().map((p) => route(p, p.name))}
      ${position
        ? route(position, 'Where I am now')
        : html`<li><button type="button" class="link-btn" data-act="locate">How far am I from here?</button>${locating ? html`<span class="hint">${locating}</span>` : ''}</li>`}
    </ul>`;
  };

  openDialog({
    title: `${item.code} ${item.kind === 'exam' ? 'exam' : shortType(item.lessonType).toLowerCase()}`,
    body: () => html`
      <p class="lead">${item.title}</p>
      <dl class="facts">
        <div><dt>When</dt><dd>${fmtDate(item.date)}<br>${timeRange(item)}</dd></div>
        ${item.kind === 'lesson' ? html`
          <div><dt>Group</dt><dd>${item.classNo}${item.isTa ? ' (teaching)' : ''}</dd></div>
          <div><dt>Runs</dt><dd>${describeWeeks(item.weeks)}</dd></div>` : ''}
        <div><dt>Where</dt><dd>${item.venue ? html`<strong>${item.venue}</strong><br>` : ''}${locationText()}</dd></div>
      </dl>
      ${place.doubtful ? notice('warn', 'This room is far from the rest of its building on the map, so the location may be out of date. Check it before you leave.') : ''}
      <div class="row">
        ${directionsButton(item, { label: 'Open in Citymapper', className: 'btn btn-primary' })}
        ${item.venue && hasLocation(place) ? html`<button type="button" class="btn" data-act="set-venue" data-venue="${item.venue}">Correct location</button>` : ''}
        ${course ? html`<a class="btn" href="#/academics/${encodeURIComponent(course.id)}">Grades</a>` : ''}
      </div>
      ${routes()}`,
    actions: {
      'set-venue': (el, api) => { api.close(); openVenue(el.dataset.venue); },
      locate: (_, api) => {
        if (!navigator.geolocation) {
          locating = 'This browser cannot share your location.';
          api.update();
          return;
        }
        locating = 'Finding you…';
        api.update();
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            position = { name: 'My location', lat: coords.latitude, lng: coords.longitude };
            api.update();
          },
          (e) => {
            locating = e.code === 1
              ? 'Location access was not allowed. Citymapper can still find you when it opens.'
              : 'Your location could not be found.';
            api.update();
          },
          { timeout: 10000, maximumAge: 60000 },
        );
      },
    },
  });
}

/** Set or correct the map location of a venue, or save a place to start journeys from. */
export function openVenue(venue, { kind = 'venue', place = null } = {}) {
  const isStart = kind === 'start';
  const code = String(venue || '').toUpperCase();
  const building = isStart ? '' : buildingCode(venue);
  const canChooseScope = Boolean(building) && building !== code;
  let query = building;
  let point = place ? { name: place.name, lat: place.lat, lng: place.lng } : null;
  let error = '';
  const form = { name: place?.name || '', scope: canChooseScope ? 'building' : 'room' };

  const results = () => {
    const pasted = parseCoordinates(query);
    const list = pasted
      ? [{ code: 'Pasted location', name: venue || 'Pasted location', detail: `${pasted.lat}, ${pasted.lng}`, ...pasted }]
      : searchVenues(query, 6);
    return html`
      <ul class="pick-list">${list.map((r) => html`
        <li><button type="button" data-act="pick" data-lat="${r.lat}" data-lng="${r.lng}" data-name="${r.name}" aria-pressed="${String(Boolean(point && point.lat === r.lat && point.lng === r.lng))}">
          <strong>${r.code}</strong><span class="hint">${r.name !== r.code && r.detail === 'Building' ? r.name : r.detail}</span></button></li>`)}</ul>
      ${query && !list.length ? html`<p class="hint">Nothing found. You can also paste coordinates copied from a map app, such as 1.2948, 103.7749.</p>` : ''}`;
  };

  openDialog({
    title: isStart ? (place ? 'Edit starting place' : 'Add a starting place') : `Where is ${venue}?`,
    body: () => html`
      ${isStart ? html`<label class="field" for="place-name"><span>Name</span><input id="place-name" type="text" name="name" value="${form.name}" placeholder="Home, hall or MRT station" maxlength="60"></label>` : ''}
      <label class="field" for="place-search"><span>${isStart ? 'Find a campus building, or paste map coordinates' : 'Search for the building, or paste map coordinates'}</span>
        <input id="place-search" type="text" name="query" value="${query}" autocomplete="off" placeholder="COM3, LT27 or 1.2948, 103.7749"></label>
      ${results()}
      <button type="button" class="btn btn-small" data-act="here">${icon('directions', 16)}Use where I am now</button>
      ${point ? html`<p class="picked">${icon('check', 16)}${point.name} chosen (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)})</p>` : ''}
      ${canChooseScope ? html`<fieldset class="field"><legend>Use this location for</legend>
        <label class="radio"><input type="radio" name="scope" value="building"${form.scope === 'building' ? trusted(' checked') : ''}> every room starting with ${building}</label>
        <label class="radio"><input type="radio" name="scope" value="room"${form.scope === 'room' ? trusted(' checked') : ''}> only ${venue}</label></fieldset>` : ''}
      ${error ? notice('error', error) : ''}`,
    footer: html`<button type="button" class="btn" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">Save location</button>`,
    initialFocus: isStart ? '#place-name' : '#place-search',
    onInput: (el, api) => {
      if (el.name === 'name') form.name = el.value;
      if (el.name === 'query') {
        query = el.value;
        api.update();
      }
    },
    onChange: (el) => { if (el.name === 'scope') form.scope = el.value; },
    actions: {
      pick: (el, api) => {
        point = { name: el.dataset.name, lat: Number(el.dataset.lat), lng: Number(el.dataset.lng) };
        error = '';
        api.update();
      },
      here: (_, api) => {
        if (!navigator.geolocation) {
          error = 'This browser cannot share your location.';
          api.update();
          return;
        }
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            point = { name: 'Current location', lat: coords.latitude, lng: coords.longitude };
            error = '';
            api.update();
          },
          () => {
            error = 'Your location could not be read. Search for the building instead.';
            api.update();
          },
          { enableHighAccuracy: true, timeout: 10000 },
        );
      },
    },
    onSubmit: async (api) => {
      if (!point) error = 'Choose a location first.';
      else if (isStart && !form.name.trim()) error = 'Give this place a name.';
      else error = '';
      if (error) {
        api.update();
        return;
      }
      const key = isStart ? '' : form.scope === 'building' ? building : code;
      const name = isStart ? form.name.trim() : point.name === 'Current location' ? venue : point.name;
      api.close();
      await save('places', { id: place?.id || (isStart ? newId() : `venue:${key}`), kind, key, name, lat: point.lat, lng: point.lng });
      toast('Location saved');
    },
  });
}

export function openEvent(event = null, date = sgNow().date, defaults = {}) {
  const draft = event
    ? { ...event }
    : { title: '', date, start: 840, end: 900, repeat: '', until: '', kind: 'personal', code: '', venue: '', ...defaults };
  let error = '';
  openDialog({
    title: event ? 'Edit event' : draft.kind === 'study' ? 'Plan a study session' : 'Add an event',
    body: () => html`
      <label class="field" for="ev-title"><span>Title</span><input id="ev-title" type="text" name="title" value="${draft.title}" maxlength="120"></label>
      <div class="field-row three">
        <label class="field" for="ev-date"><span>Date</span><input id="ev-date" type="date" name="date" value="${draft.date}"></label>
        <label class="field" for="ev-start"><span>From</span><input id="ev-start" type="time" name="start" value="${draft.start === null ? '' : toHHMM(draft.start)}"></label>
        <label class="field" for="ev-end"><span>To</span><input id="ev-end" type="time" name="end" value="${draft.end === null ? '' : toHHMM(draft.end)}"></label>
      </div>
      <div class="field-row">
        <label class="field" for="ev-kind"><span>Kind</span><select id="ev-kind" name="kind">${options([['personal', 'Personal'], ['study', 'Study session']], draft.kind)}</select></label>
        <label class="field" for="ev-code"><span>Module</span><select id="ev-code" name="code">${options([['', 'None'], ...moduleCodes()], draft.code)}</select></label>
      </div>
      <details class="more"${draft.repeat || draft.venue ? trusted(' open') : ''}><summary>Repeat and place</summary>
        <div class="field-row">
          <label class="field" for="ev-repeat"><span>Repeat</span><select id="ev-repeat" name="repeat">${options([['', 'Does not repeat'], ['weekly', 'Every week']], draft.repeat)}</select></label>
          <label class="field" for="ev-until"><span>Repeat until</span><input id="ev-until" type="date" name="until" value="${draft.until || ''}"></label>
        </div>
        <label class="field" for="ev-venue"><span>Place</span><input id="ev-venue" type="text" name="venue" value="${draft.venue || ''}" maxlength="80"></label>
      </details>
      ${error ? notice('error', error) : ''}`,
    footer: html`
      ${event ? html`<button type="button" class="btn btn-quiet-danger push" data-act="delete">Delete</button>` : ''}
      <button type="button" class="btn" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">Save</button>`,
    initialFocus: event ? null : '#ev-title',
    actions: {
      delete: async (_, api) => {
        api.close();
        const gone = await remove('events', event.id);
        toast('Event deleted', { action: 'Undo', onAction: () => save('events', gone) });
      },
    },
    onSubmit: async (api) => {
      const data = api.data();
      Object.assign(draft, {
        title: text(data, 'title'), date: text(data, 'date'), start: parseHHMM(text(data, 'start')), end: parseHHMM(text(data, 'end')),
        kind: text(data, 'kind'), code: text(data, 'code'), repeat: text(data, 'repeat'), until: text(data, 'until'), venue: text(data, 'venue'),
      });
      if (!draft.title) error = 'Give the event a title.';
      else if (!splitDateTime(draft.date)) error = 'Choose a date.';
      else if (draft.start === null || draft.end === null) error = 'Choose a start and end time.';
      else if (draft.end <= draft.start) error = 'The end time must be after the start time.';
      else if (draft.repeat && draft.until && draft.until < draft.date) error = 'The repeat must end after the first date.';
      else error = '';
      if (error) {
        api.update();
        return;
      }
      api.close();
      await save('events', { ...draft, id: event?.id || newId() });
      toast(draft.kind === 'study' ? 'Study session saved' : 'Event saved');
    },
  });
}

// Tasks

const REMINDER_CHOICES = [
  ['', 'My usual setting'], ['-1', 'No reminder'], ['0', 'When it is due'], ['60', '1 hour before'], ['180', '3 hours before'],
  ['1440', '1 day before'], ['4320', '3 days before'], ['10080', '1 week before'],
];

export function openTask(task = null, defaults = {}) {
  const draft = task
    ? { ...task }
    : { title: '', code: '', type: 'Assignment', description: '', due: '', priority: 'medium', estimate: '', reminder: null, ...defaults };
  const due = splitDateTime(draft.due);
  const fields = { date: due?.date || '', time: due?.hasTime ? toHHMM(due.minutes) : '23:59' };
  const today = sgNow().date;
  const quick = [['Today', today], ['Tomorrow', addDays(today, 1)], ['In a week', addDays(today, 7)]];
  const detailed = Boolean(draft.description || draft.estimate || draft.priority !== 'medium' || (draft.reminder ?? null) !== null);
  let error = '';

  const read = (api) => {
    const data = api.data();
    const reminder = text(data, 'reminder');
    Object.assign(draft, {
      title: text(data, 'title'), code: text(data, 'code'), type: text(data, 'type'), priority: text(data, 'priority'),
      description: text(data, 'description'), estimate: text(data, 'estimate'), reminder: reminder === '' ? null : Number(reminder),
    });
    fields.date = text(data, 'date');
    fields.time = text(data, 'time') || '23:59';
  };

  openDialog({
    title: task ? 'Edit task' : 'New task',
    body: () => html`
      <label class="field" for="task-title"><span>Title</span><input id="task-title" type="text" name="title" value="${draft.title}" maxlength="160"></label>
      <div class="field-row">
        <label class="field" for="task-code"><span>Module</span><select id="task-code" name="code">${options([['', 'None'], ...new Set([...moduleCodes(), ...(draft.code ? [draft.code] : [])])], draft.code)}</select></label>
        <label class="field" for="task-type"><span>Type</span><select id="task-type" name="type">${options(TASK_TYPES, draft.type)}</select></label>
      </div>
      <div class="field-row">
        <label class="field" for="task-date"><span>Due date</span><input id="task-date" type="date" name="date" value="${fields.date}"></label>
        <label class="field" for="task-time"><span>Time</span><input id="task-time" type="time" name="time" value="${fields.time}"></label>
      </div>
      <div class="row">${quick.map(([label, date]) => html`<button type="button" class="btn btn-small" data-act="quick-date" data-date="${date}">${label}</button>`)}</div>
      <details class="more"${detailed ? trusted(' open') : ''}><summary>More details</summary>
        <div class="field-row">
          <label class="field" for="task-priority"><span>Priority</span><select id="task-priority" name="priority">${options(PRIORITIES.map((p) => [p, p[0].toUpperCase() + p.slice(1)]), draft.priority)}</select></label>
          <label class="field" for="task-estimate"><span>Minutes needed</span><input id="task-estimate" type="number" name="estimate" min="0" step="15" inputmode="numeric" value="${draft.estimate || ''}"></label>
        </div>
        <label class="field" for="task-reminder"><span>Reminder</span><select id="task-reminder" name="reminder">${options(REMINDER_CHOICES, draft.reminder ?? '')}</select></label>
        <label class="field" for="task-notes"><span>Notes</span><textarea id="task-notes" name="description" rows="3">${draft.description || ''}</textarea></label>
      </details>
      ${error ? notice('error', error) : ''}`,
    footer: html`
      ${task ? html`<button type="button" class="btn btn-quiet-danger push" data-act="delete">Delete</button>` : ''}
      <button type="button" class="btn" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">Save task</button>`,
    initialFocus: task ? null : '#task-title',
    actions: {
      'quick-date': (el, api) => {
        read(api);
        fields.date = el.dataset.date;
        api.update();
      },
      delete: (_, api) => {
        api.close();
        deleteTask(task.id);
      },
    },
    onSubmit: async (api) => {
      read(api);
      error = draft.title ? '' : 'Give the task a title.';
      if (error) {
        api.update();
        api.element.querySelector('#task-title').focus();
        return;
      }
      const estimate = Number(draft.estimate);
      api.close();
      await save('tasks', {
        done: false, createdAt: Date.now(), ...draft, id: task?.id || newId(),
        due: fields.date ? `${fields.date}T${fields.time}` : '', estimate: estimate > 0 ? estimate : null,
      });
      toast(task ? 'Task saved' : 'Task added');
    },
  });
}

export async function deleteTask(id) {
  const gone = await remove('tasks', id);
  if (gone) toast('Task deleted', { action: 'Undo', onAction: () => save('tasks', gone) });
}

export async function toggleTask(id) {
  const task = state.tasks[id];
  if (!task) return;
  const done = !task.done;
  await save('tasks', { ...task, done, doneAt: done ? Date.now() : null });
  if (done) {
    toast('Task completed', { action: 'Undo', onAction: () => save('tasks', { ...state.tasks[id], done: false, doneAt: null }) });
  }
}

export async function removeTimetable(id) {
  const timetable = state.timetables[id];
  const ok = await confirmDialog({
    title: 'Remove this timetable?',
    message: `${SEMESTER_NAMES[timetable.semester]}, ${fmtAcadYear(timetable.acadYear)} will no longer show in your calendar. Your grades for these modules are kept.`,
    confirmLabel: 'Remove timetable',
  });
  if (!ok) return;
  const gone = await remove('timetables', id);
  toast('Timetable removed', { action: 'Undo', onAction: () => save('timetables', gone) });
}
