import { html, trusted } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { codeChip, colourClass, emptyState, notice, options, tabs } from '../ui/parts.js';
import { openDialog, toast } from '../ui/dialog.js';
import { deadlineRow } from './home.js';
import { moduleCodes, openEvent, openTask } from './dialogs.js';
import { courseUrl, openExam } from './course-dialogs.js';
import { addDays, diffDays, fmtDate, fmtDateTime, fmtDuration, fmtRange, fmtTime, relativeDay, sgNow, splitDateTime, toEpoch } from '../core/dates.js';
import { fmtNumber, summarise } from '../core/grades.js';
import { filterTasks, groupTasks, isOverdue, parseQuickAdd, upcomingDeadlines } from '../core/tasks.js';
import { freeTime, studyDemand, suggestSessions } from '../core/planner.js';
import { daySchedule } from '../core/timetable.js';
import { courseList, currentTerm, examList, newId, save, saveMany, scheduleContext, state, taskList } from '../data/store.js';

export const title = 'Tasks';

const TABS = [['#/tasks', 'To do'], ['#/tasks/plan', 'Study plan'], ['#/tasks/exams', 'Exams']];
const filter = { code: '', status: 'open' };
let quickText = '';

export function view(_, detail) {
  const current = TABS.some(([href]) => href === `#/tasks/${detail}`) ? `#/tasks/${detail}` : '#/tasks';
  return html`
    <header class="page-head split"><h1>Tasks</h1><button type="button" class="btn btn-small" data-act="add-task">${icon('plus', 16)}Task</button></header>
    ${tabs(TABS, current, 'Tasks')}
    ${current.endsWith('plan') ? planView() : current.endsWith('exams') ? examsView() : listView()}`;
}

// To do

const readQuick = () => parseQuickAdd(quickText, { today: sgNow().date, codes: moduleCodes() });

function quickAdd(now) {
  const parsed = quickText.trim() ? readQuick() : null;
  const codes = moduleCodes();
  return html`
    <form class="quick" data-submit="quick-add">
      <label class="sr" for="quick">Add a task</label>
      <input id="quick" type="text" name="quick" value="${quickText}" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="${codes[0] || 'CS1231S'} problem set fri 11:59pm" data-input="quick">
      <button type="submit" class="btn btn-primary">Add</button>
    </form>
    ${parsed ? html`<p class="hint quick-hint" role="status">${[parsed.code, `“${parsed.title}”`, parsed.due ? `due ${fmtDateTime(parsed.due, now.date)}` : 'no due date', parsed.priority !== 'medium' ? `${parsed.priority} priority` : ''].filter(Boolean).join(', ')}. <button type="button" class="link-btn" data-act="quick-more">More details</button></p>` : ''}`;
}

function taskRow(task, now) {
  const late = isOverdue(task, now.epoch);
  const due = splitDateTime(task.due);
  return html`
    <li class="due ${late ? 'late' : !task.done && due && toEpoch(due.date, due.minutes) - now.epoch < 2 * 86400000 ? 'soon' : ''}${task.done ? ' finished' : ''}" data-key="task-${task.id}">
      <button type="button" class="check${task.done ? ' checked' : ''}" data-act="toggle-task" data-id="${task.id}" aria-pressed="${String(Boolean(task.done))}" aria-label="${task.done ? `Mark ${task.title} not done` : `Mark ${task.title} complete`}">${task.done ? icon('check', 14) : ''}</button>
      <button type="button" class="due-main" data-act="edit-task" data-id="${task.id}">
        <span class="due-title">${task.code ? codeChip(task.code) : ''}<span>${task.title}</span></span>
        <span class="due-meta">${[task.type, task.priority === 'high' ? 'high priority' : '', task.estimate ? `about ${fmtDuration(task.estimate)}` : ''].filter(Boolean).join(', ')}</span>
        ${task.description ? html`<span class="due-meta clip">${task.description}</span>` : ''}</button>
      <span class="due-when">${task.due ? fmtDateTime(task.due, now.date) : ''}</span>
    </li>`;
}

const GROUPS = [['overdue', 'Overdue'], ['today', 'Today'], ['week', 'Next 7 days'], ['later', 'Later'], ['none', 'No due date'], ['done', 'Done']];

function listView() {
  const now = sgNow();
  const all = taskList();
  const codes = [...new Set(all.map((t) => t.code).filter(Boolean))].sort();
  const shown = filterTasks(all, filter);
  const groups = groupTasks(shown, now.epoch, now.date);
  const fromModules = upcomingDeadlines({ courses: courseList(), now: now.epoch, days: 45 });
  return html`
    <div class="tasks-grid">
      <div>
        ${quickAdd(now)}
        ${all.length ? html`
        <div class="toolbar">
          <div class="segmented" role="group" aria-label="Show">${[['open', 'To do'], ['done', 'Done'], ['all', 'All']].map(([id, label]) => html`<button type="button" data-act="status" data-status="${id}" aria-pressed="${String(filter.status === id)}">${label}</button>`)}</div>
          ${codes.length ? html`<label class="sr" for="task-filter">Module</label><select id="task-filter" class="auto slim" data-change="code">${options([['', 'All modules'], ...codes, ['none', 'No module']], filter.code)}</select>` : ''}
        </div>` : ''}
        ${GROUPS.filter(([id]) => groups[id].length).map(([id, label]) => html`
          <section class="card" data-key="group-${id}"><div class="card-head"><h2${id === 'overdue' ? trusted(' class="bad"') : ''}>${label}</h2><span class="hint">${groups[id].length}</span></div>
            <ul class="dues">${groups[id].slice(0, 60).map((t) => taskRow(t, now))}</ul></section>`)}
        ${shown.length ? '' : html`<section class="card">${all.length
          ? emptyState({ title: filter.status === 'done' ? 'Nothing done yet' : 'All clear', text: filter.code ? 'No tasks match this filter.' : filter.status === 'done' ? '' : 'You have no open tasks.' })
          : emptyState({ title: 'No tasks yet', text: 'Type one above. A module code, a day and a time are picked out for you, so “MA1521 quiz tue 10am” works.' })}</section>`}
      </div>
      ${fromModules.length ? html`
      <section class="card" aria-labelledby="from-modules"><div class="card-head"><h2 id="from-modules">From your modules</h2></div>
        <ul class="dues">${fromModules.slice(0, 8).map((d) => deadlineRow(d, now))}</ul><p class="hint">Assessments with a due date that are not graded yet.</p></section>` : ''}
    </div>`;
}

// Study plan

// The module code is shown beside the title, so it is not repeated in it.
const sessionTitle = ({ kind, code, title }) => (kind === 'exam' ? 'Exam revision' : code && title.startsWith(`${code} `) ? title.slice(code.length + 1) : title);
const sessionName = (s) => [s.code, sessionTitle(s)].filter(Boolean).join(' ');

/** Work ahead, free time and suggestions. All of it comes from dates, weights and the student's own confidence. */
function buildPlan(now) {
  const { planner } = state.settings;
  const context = scheduleContext();
  const term = currentTerm(now.date);
  const courses = courseList();
  const courseFor = (item) => state.courses[item.courseId] || courses.filter((c) => c.code === item.code).sort((a, b) => Number(b.acadYear === term.ay) - Number(a.acadYear === term.ay))[0];
  const ahead = upcomingDeadlines({ tasks: taskList(), courses, exams: examList().filter((e) => !e.graded), now: now.epoch, days: 35, includeOverdue: false });
  const sessions = [];
  const week = Array.from({ length: 7 }, (_, i) => daySchedule(addDays(now.date, i), context));
  // Study sessions up to five weeks ahead count towards the work they were planned for.
  for (let i = 0; i < 35; i += 1) {
    const day = week[i] || daySchedule(addDays(now.date, i), context);
    sessions.push(...day.items.filter((item) => item.kind === 'study' && item.endAt > now.epoch));
  }
  const plannedFor = (id) => sessions.filter((s) => state.events[s.eventId]?.sourceId === id).reduce((n, s) => n + s.end - s.start, 0);
  const demands = ahead.filter((d) => d.type !== 'Reminder').map((d) => studyDemand(d, {
    now: now.epoch, confidence: courseFor(d)?.confidence || 3, estimate: d.kind === 'task' ? state.tasks[d.id].estimate : null, scheduled: plannedFor(d.id),
  }));
  const busyOn = (date) => daySchedule(date, context).items;
  const base = { busyOn, dayStart: planner.dayStart, dayEnd: planner.dayEnd, minimum: planner.minimum, now: now.epoch };
  const free = freeTime({ ...base, startDate: now.date, days: 7 });
  const days = free.map((day, i) => ({ ...day, used: week[i].items.filter((item) => item.kind === 'study').reduce((n, s) => n + s.end - s.start, 0) }));
  const suggestions = suggestSessions(demands, days, { session: planner.session, perDay: planner.perDay, minimum: Math.min(planner.minimum, planner.session), limit: 6 });
  return { ahead, sessions, free, suggestions, base, courses: courses.filter((c) => c.acadYear === term.ay && c.semester === term.semester) };
}

function insights({ ahead, base, courses }, now) {
  const facts = [];
  const soon = ahead.filter((d) => d.at - now.epoch < 7 * 86400000);
  facts.push(soon.length ? html`<strong>${soon.length}</strong> due in the next 7 days.` : 'Nothing is due in the next 7 days.');
  const open = courses.filter((c) => !c.grade).map((course) => ({ course, s: summarise(course.components) }));
  const heaviest = open.filter(({ s }) => s.count && !s.over && s.remainingWeight > 0).sort((a, b) => b.s.remainingWeight - a.s.remainingWeight)[0];
  if (heaviest) facts.push(html`<a href="${courseUrl(heaviest.course.id)}">${heaviest.course.code}</a> has the most still to come: <strong>${fmtNumber(heaviest.s.remainingWeight)}%</strong> of its marks.`);
  const exam = ahead.find((d) => d.kind === 'exam');
  if (exam) {
    const days = Math.max(1, Math.min(35, diffDays(now.date, splitDateTime(exam.due).date)));
    const minutes = freeTime({ ...base, startDate: now.date, days }).flatMap((d) => d.slots).reduce((n, s) => n + s.minutes, 0);
    facts.push(html`Next exam: <a href="#/tasks/exams">${exam.code}</a>, ${relativeDay(splitDateTime(exam.due).date, now.date)}. You have about <strong>${Math.floor(minutes / 60)} free hours</strong> before that day, between ${fmtTime(base.dayStart)} and ${fmtTime(base.dayEnd)}.`);
  }
  const incomplete = open.filter(({ s }) => !s.count || s.over || s.unassigned > 0);
  if (incomplete.length) facts.push(html`Weightings are missing or do not add up for ${incomplete.map(({ course }, i) => html`${i ? ', ' : ''}<a href="${courseUrl(course.id)}">${course.code}</a>`)}.`);
  return facts;
}

const when = (date, today) => (relativeDay(date, today) === 'Today' || relativeDay(date, today) === 'Tomorrow' ? relativeDay(date, today) : fmtDate(date, { weekday: 'long', day: 'numeric', month: 'short' }));

function planView() {
  const now = sgNow();
  const plan = buildPlan(now);
  const { planner } = state.settings;
  const key = (s) => `${s.date}|${s.start}|${s.sourceId}`;
  return html`
    <div class="plan-grid">
      <div class="stack">
        <section class="card" aria-labelledby="suggest-title">
          <div class="card-head"><h2 id="suggest-title">Suggested sessions</h2>${plan.suggestions.length > 1 ? html`<button type="button" class="btn btn-small" data-act="accept-all">Add all ${plan.suggestions.length}</button>` : ''}</div>
          ${plan.suggestions.length ? html`<ul class="item-list">${plan.suggestions.map((s) => html`
            <li class="item-row" data-key="${key(s)}"><span class="dot ${colourClass(s.code)}"></span><div><strong>${sessionName(s)}</strong>
              <span class="quiet own-line">${when(s.date, now.date)}, ${fmtRange(s.start, s.end)}</span><span class="hint">${s.reason}</span></div>
              <button type="button" class="btn btn-small" data-act="accept" data-key-of="${key(s)}">Add</button></li>`)}</ul>
            <p class="hint">Work that is due sooner, worth more, or in a module you feel less sure of comes first. These are simple rules, not predictions. Fill in the minutes a task needs to get better-sized sessions.</p>`
            : html`<p class="quiet">${plan.ahead.length ? 'Your upcoming work is already planned, or there is no free time left this week.' : 'Add tasks or assessments with due dates, and study times are suggested here.'}</p>`}
        </section>
        <section class="card" aria-labelledby="planned-title">
          <div class="card-head"><h2 id="planned-title">Planned study</h2><button type="button" class="btn btn-small" data-act="plan-own">${icon('plus', 16)}Session</button></div>
          ${plan.sessions.length ? html`<ul class="item-list">${plan.sessions.slice(0, 12).map((s) => html`
            <li class="item-row" data-key="${s.key}"><span class="dot ${colourClass(s.code)}"></span><div><strong>${sessionName({ code: s.code, title: s.title })}</strong><span class="hint">${when(s.date, now.date)}, ${fmtRange(s.start, s.end)}</span></div>
              <button type="button" class="icon-btn" data-act="open-item" data-item="${s.key}" data-date="${s.date}" aria-label="Edit ${s.title}, ${when(s.date, now.date)}">${icon('edit', 18)}</button></li>`)}</ul>`
            : html`<p class="quiet">No study sessions planned.</p>`}
        </section>
      </div>
      <div class="stack">
        <section class="card" aria-labelledby="week-title"><div class="card-head"><h2 id="week-title">Where things stand</h2></div>
          <ul class="facts-list">${insights(plan, now).map((f) => html`<li>${f}</li>`)}</ul></section>
        <section class="card" aria-labelledby="free-title">
          <div class="card-head"><h2 id="free-title">Free time this week</h2></div>
          <ul class="free-list">${plan.free.map(({ date, slots }) => html`<li data-key="${date}"><b>${when(date, now.date)}</b>
            <div class="row">${slots.length ? slots.map((s) => html`<button type="button" class="chip" data-act="use-slot" data-date="${date}" data-start="${s.start}" data-end="${s.end}" aria-label="Plan study ${when(date, now.date)}, ${fmtRange(s.start, s.end)}">${fmtRange(s.start, s.end)}</button>`) : html`<span class="hint">None</span>`}</div></li>`)}</ul>
          <p class="hint">Gaps of ${fmtDuration(planner.minimum)} or more, from ${fmtTime(planner.dayStart)} to ${fmtTime(planner.dayEnd)}. Choose one to plan study in it. <a href="#/settings">Change these hours</a></p>
        </section>
      </div>
    </div>`;
}

// Exams

function examsView() {
  const now = sgNow();
  const exams = examList();
  const ahead = exams.filter((e) => e.at + e.minutes * 60000 > now.epoch);
  const past = exams.filter((e) => e.at + e.minutes * 60000 <= now.epoch).reverse();
  const row = (e, isPast) => {
    const at = splitDateTime(e.due);
    const days = diffDays(now.date, at.date);
    return html`
      <li class="exam-row" data-key="${e.id}">
        ${isPast ? '' : html`<div class="exam-count"><strong>${days <= 0 ? 'Today' : days}</strong>${days > 0 ? html`<span>${days === 1 ? 'day' : 'days'}</span>` : ''}</div>`}
        <div class="exam-main"><a href="${courseUrl(e.courseId)}">${codeChip(e.code)} <span>${e.title}</span></a>
          <p>${fmtDate(at.date)}, ${fmtRange(at.minutes, at.minutes + e.minutes)}</p>
          <p class="hint">${[e.venue || (isPast ? '' : 'Venue not set'), e.weight ? `${fmtNumber(e.weight)}% of the module` : '', e.source === 'You' ? 'date set by you' : 'date from NUSMods'].filter(Boolean).join(', ')}</p></div>
        ${state.courses[e.courseId] ? html`<button type="button" class="icon-btn" data-act="edit-exam" data-id="${e.courseId}" aria-label="Edit ${e.code} exam">${icon('edit', 18)}</button>` : ''}
      </li>`;
  };
  const close = ahead.filter((e, i) => ahead[i + 1] && ahead[i + 1].at - e.at < 20 * 3600000);
  return html`
    ${close.length ? notice('warn', `Exams close together: ${close.map((e) => `${e.code} and ${ahead[ahead.indexOf(e) + 1].code}`).join(', ')}. Plan revision for the second one early.`) : ''}
    <section class="card">
      <div class="card-head"><h2>Coming up</h2><button type="button" class="btn btn-small" data-act="add-exam">${icon('plus', 16)}Exam</button></div>
      ${ahead.length ? html`<ul class="exam-list">${ahead.map((e) => row(e, false))}</ul><p class="hint">Confirm dates and venues in EduRec. If NUS changes one, edit it here and your version is used.</p>`
        : emptyState({ title: 'No exams coming up', text: 'Exam dates arrive with your NUSMods timetable. You can also add one yourself.' })}
    </section>
    ${past.length ? html`<details class="card fold"><summary><h2>Past exams</h2><span class="hint">${past.length}</span></summary><ul class="exam-list">${past.map((e) => row(e, true))}</ul></details>` : ''}`;
}

/** Pick a module first, because an exam always belongs to one. */
function chooseExamModule() {
  const term = currentTerm();
  const courses = courseList().filter((c) => !c.grade).sort((a, b) => Number(b.acadYear === term.ay && b.semester === term.semester) - Number(a.acadYear === term.ay && a.semester === term.semester));
  if (!courses.length) {
    toast('Add a module in Academics first, then set its exam date.');
    return;
  }
  openDialog({
    title: 'Which module is the exam for?',
    body: html`<ul class="pick-list">${courses.slice(0, 30).map((c) => html`<li><button type="button" data-act="pick" data-id="${c.id}"><strong>${c.code}</strong><span class="hint">${c.title}</span></button></li>`)}</ul>`,
    actions: { pick: (el, api) => { api.close(); openExam(el.dataset.id); } },
  });
}

const toEvent = (s) => ({
  id: newId(), title: sessionTitle(s), date: s.date, start: s.start, end: s.end, repeat: '', until: '', kind: 'study', code: s.code || '', venue: '', sourceId: s.sourceId,
});

export const actions = {
  quick: (el, event, redraw) => { quickText = el.value; redraw(); },
  'quick-add': async (form) => {
    const task = readQuick();
    const input = form.querySelector('input');
    if (!quickText.trim()) {
      input.focus();
      return;
    }
    quickText = '';
    input.value = '';
    await save('tasks', { ...task, id: newId(), description: '', estimate: null, reminder: null, done: false, createdAt: Date.now() });
    toast(`Added ${task.title}`);
  },
  'quick-more': () => {
    const task = readQuick();
    quickText = '';
    document.getElementById('quick').value = '';
    openTask(null, task);
  },
  status: (el, event, redraw) => { filter.status = el.dataset.status; redraw(); },
  code: (el, event, redraw) => { filter.code = el.value; redraw(); },

  accept: async (el) => {
    const chosen = buildPlan(sgNow()).suggestions.find((s) => `${s.date}|${s.start}|${s.sourceId}` === el.dataset.keyOf);
    if (!chosen) return;
    await save('events', toEvent(chosen));
    toast('Study session added to your timetable');
  },
  'accept-all': async () => {
    const events = buildPlan(sgNow()).suggestions.map(toEvent);
    await saveMany(events.map((e) => ['events', e]));
    toast(`${events.length} study sessions added to your timetable`);
  },
  'use-slot': (el) => {
    const start = Number(el.dataset.start);
    openEvent(null, el.dataset.date, { kind: 'study', title: 'Study', start, end: Math.min(Number(el.dataset.end), start + state.settings.planner.session) });
  },
  'plan-own': () => openEvent(null, sgNow().date, { kind: 'study', title: 'Study' }),
  'edit-exam': (el) => openExam(el.dataset.id),
  'add-exam': () => chooseExamModule(),
};
