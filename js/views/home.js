import { html } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { codeChip, colourClass, directionsButton, emptyState, itemName, notice, timeRange, venueLabel } from '../ui/parts.js';
import { cancelledNote, dayRibbon, scheduleList } from '../ui/schedule.js';
import { changeList } from './dialogs.js';
import { addDays, fmtDate, fmtDateTime, fmtUntil, relativeDay, sgNow } from '../core/dates.js';
import { SEMESTER_NAMES, fmtAcadYear } from '../core/calendar.js';
import { daySchedule, nextUp } from '../core/timetable.js';
import { upcomingDeadlines } from '../core/tasks.js';
import { fmtNumber, summarise } from '../core/grades.js';
import { fmtGpa, projectGpa } from '../core/gpa.js';
import { courseList, currentTerm, examList, getCalendar, scheduleContext, state, taskList, timetableList } from '../data/store.js';
import { unseenChanges } from '../data/sync.js';

const greeting = (minutes) => (minutes < 720 ? 'Good morning' : minutes < 1080 ? 'Good afternoon' : 'Good evening');

/** Where we are in the semester, in a few words. */
function termLine(date) {
  const calendar = getCalendar();
  const info = calendar.info(date);
  if (info.phase === 'vacation' || info.phase === 'orientation') {
    const next = calendar.nextSemester(date);
    return `${info.label}. ${SEMESTER_NAMES[next.semester]} starts ${next.days === 1 ? 'tomorrow' : `in ${next.days} days`}`;
  }
  return `${info.label}, ${info.semesterName}, ${info.ayName}`;
}

function nextClass(now) {
  const context = scheduleContext();
  const { current, next } = nextUp(now.epoch, context, 45);
  if (!next && !current) return { markup: idleCard(now), next: null };
  const item = next || current;
  const minutes = (item.startAt - now.epoch) / 60000;
  const isToday = item.date === now.date;
  const label = item.kind === 'exam' ? 'Next exam' : 'Next class';
  return {
    next,
    markup: html`
      <section class="hero" aria-label="${next ? label : 'Current class'}">
        ${current && next ? html`<p class="hero-now"><span class="pulse"></span>${current.code} ${itemName(current).toLowerCase()} is on now, ends ${fmtUntil((current.endAt - now.epoch) / 60000)}</p>` : ''}
        <div class="hero-top"><span>${next ? label : 'On now'}</span>${next && !isToday ? html`<span>${relativeDay(item.date, now.date)}</span>` : ''}</div>
        <h2>${item.code} <span>${item.title}</span></h2>
        <p class="hero-meta">${itemName(item)}, ${timeRange(item)}<br>${item.kind === 'exam' && !item.venue ? 'Check your venue in EduRec' : venueLabel(item.venue)}</p>
        <div class="hero-foot">
          <p class="hero-count">${next ? (minutes < 1440 && isToday ? html`Starts <strong>${fmtUntil(minutes)}</strong>` : html`<strong>${fmtDate(item.date, { weekday: 'long', day: 'numeric', month: 'long' })}</strong>`) : html`Ends <strong>${fmtUntil((item.endAt - now.epoch) / 60000)}</strong>`}</p>
          <div class="row">${directionsButton(item, { className: 'btn btn-hero' })}<a class="btn btn-hero-quiet" href="#/timetable?date=${item.date}">View timetable</a></div>
        </div>
      </section>`,
  };
}

function idleCard(now) {
  if (!timetableList().length) {
    return html`
      <section class="hero hero-setup">
        <h2>Bring in your timetable</h2>
        <p class="hero-meta">Paste your NUSMods link to see your classes, exam dates and modules here. Everything stays on this device.</p>
        <div class="row"><button type="button" class="btn btn-hero" data-act="import">Import from NUSMods</button><a class="btn btn-hero-quiet" href="#/academics">Add modules by hand</a></div>
      </section>`;
  }
  const next = getCalendar().nextSemester(now.date, { mainOnly: true });
  const imported = next && state.timetables[`${next.ay}:${next.semester}`];
  return html`
    <section class="hero">
      <h2>No classes coming up</h2>
      <p class="hero-meta">${next ? html`${SEMESTER_NAMES[next.semester]}, ${fmtAcadYear(next.ay)} starts on ${fmtDate(next.start)}.${imported ? '' : ' Import that timetable when your classes are confirmed.'}` : ''}</p>
      <div class="row">${imported ? html`<a class="btn btn-hero" href="#/timetable?date=${next.start}">See week 1</a>` : html`<button type="button" class="btn btn-hero" data-act="import">Import ${next ? SEMESTER_NAMES[next.semester] : 'a timetable'}</button>`}</div>
    </section>`;
}

const WHEN = { task: (d) => d.type, component: (d) => `${d.type}${d.weight ? `, ${d.weight}%` : ''}`, exam: () => 'Exam' };

export function deadlineRow(d, now) {
  const late = d.at < now.epoch;
  const days = (d.at - now.epoch) / 86400000;
  const main = html`<span class="due-title">${d.code ? codeChip(d.code) : ''}<span>${d.title}</span></span>
    <span class="due-meta">${WHEN[d.kind](d)}${d.priority === 'high' ? ', high priority' : ''}</span>`;
  return html`
    <li class="due ${late ? 'late' : days < 2 ? 'soon' : ''}" data-key="due-${d.kind}-${d.id}">
      ${d.kind === 'task' ? html`<button type="button" class="check" data-act="toggle-task" data-id="${d.id}" aria-label="Mark ${d.title} complete"></button>` : html`<span class="due-dot ${colourClass(d.code)}"></span>`}
      ${d.kind === 'task' ? html`<button type="button" class="due-main" data-act="edit-task" data-id="${d.id}">${main}</button>` : html`<a class="due-main" href="${d.kind === 'exam' ? '#/tasks/exams' : `#/academics/${encodeURIComponent(d.courseId)}`}">${main}</a>`}
      <span class="due-when">${late ? html`<b>Overdue</b>` : ''}${fmtDateTime(d.due, now.date)}</span>
    </li>`;
}

function academicOverview() {
  const term = currentTerm();
  const courses = courseList().filter((c) => c.acadYear === term.ay && c.semester === term.semester);
  if (!courses.length) {
    return emptyState({ title: 'No modules yet', text: 'Modules appear here when you import a timetable.', action: html`<a class="btn btn-small" href="#/academics">Open Academics</a>` });
  }
  const rows = courses.map((course) => ({ course, s: summarise(course.components) }));
  const done = rows.reduce((sum, r) => sum + r.s.gradedCount, 0);
  const total = rows.reduce((sum, r) => sum + r.s.count, 0);
  const gpa = projectGpa(courses, state.settings.policy);
  const attention = rows.flatMap(({ course, s }) => {
    if (course.grade) return [];
    if (s.over) return [{ course, why: `weights add up to ${fmtNumber(s.totalWeight)}%` }];
    if (!s.count) return [{ course, why: 'no assessments added' }];
    if (Number(course.target) > 0 && s.earned + s.remainingWeight < Number(course.target)) return [{ course, why: `target of ${course.target}% is out of reach` }];
    return [];
  });
  return html`
    <div class="stats">
      <div class="stat"><span>${gpa.official ? 'Semester GPA' : 'Projected GPA'}</span><strong>${gpa.ready ? fmtGpa(gpa.gpa) : '–'}</strong>
        <small>${gpa.ready ? (gpa.official ? 'from official grades' : 'from grades you expect') : gpa.missing.length ? `needs ${gpa.missing.length} more ${gpa.missing.length === 1 ? 'grade' : 'grades'}` : 'no graded modules'}</small></div>
      <div class="stat"><span>Assessments graded</span><strong>${done}<em> of ${total}</em></strong><small>${SEMESTER_NAMES[term.semester]}</small></div>
    </div>
    ${attention.length ? html`<h3>Needs attention</h3><ul class="plain-list tight">${attention.slice(0, 4).map(({ course, why }) => html`<li><a href="#/academics/${encodeURIComponent(course.id)}">${codeChip(course.code)} <span>${why}</span></a></li>`)}</ul>` : ''}`;
}

export const title = 'Home';

export function view() {
  const now = sgNow();
  const context = scheduleContext();
  const today = daySchedule(now.date, context);
  const tomorrow = daySchedule(addDays(now.date, 1), context);
  const { markup, next } = nextClass(now);
  const deadlines = upcomingDeadlines({ tasks: taskList(), courses: courseList(), exams: examList().filter((e) => !e.graded), now: now.epoch, days: 14 });
  const changes = unseenChanges();
  const name = state.settings.name.trim();
  const hasTimetable = timetableList().length > 0;

  return html`
    <header class="page-head home-head">
      <h1>${greeting(now.minutes)}${name ? `, ${name}` : ''}</h1>
      <p>${fmtDate(now.date)}<span class="sep"></span>${termLine(now.date)}</p>
    </header>
    ${changes.length ? notice('warn', html`<p><strong>Your timetable changed on NUSMods</strong></p>${changeList(changes.flatMap((c) => c.changes))}`, html`<button type="button" class="btn btn-small" data-act="seen-changes">Got it</button>`) : ''}
    <div class="home-grid">
      <div class="home-main">
        ${markup}
        ${hasTimetable ? html`
        <section class="card">
          <div class="card-head"><h2>Today</h2><button type="button" class="btn btn-small" data-act="add-event">${icon('plus', 16)}Event</button></div>
          ${today.items.length ? html`${dayRibbon(today, now.minutes)}${scheduleList(today, { now: now.epoch, nextKey: next?.key })}` : html`<p class="quiet">${today.holiday || today.info.phase !== 'teaching' ? `${today.holiday || today.info.label}. Nothing scheduled.` : 'No classes today.'}</p>`}
          ${cancelledNote(today)}
        </section>
        <section class="card">
          <div class="card-head"><h2>Tomorrow</h2><span class="hint">${fmtDate(tomorrow.date, { weekday: 'long', day: 'numeric', month: 'short' })}</span></div>
          ${tomorrow.items.length ? html`${dayRibbon(tomorrow)}${scheduleList(tomorrow)}` : html`<p class="quiet">${tomorrow.info.phase !== 'teaching' && !tomorrow.holiday ? `${tomorrow.info.label}. Nothing scheduled.` : 'Nothing scheduled.'}</p>`}
          ${cancelledNote(tomorrow)}
          ${deadlines.filter((d) => d.due.startsWith(tomorrow.date)).length ? html`<h3>Due tomorrow</h3><ul class="dues">${deadlines.filter((d) => d.due.startsWith(tomorrow.date)).map((d) => deadlineRow(d, now))}</ul>` : ''}
        </section>` : ''}
      </div>
      <div class="home-side">
        <section class="card">
          <div class="card-head"><h2>Due soon</h2><button type="button" class="btn btn-small" data-act="add-task">${icon('plus', 16)}Task</button></div>
          ${deadlines.length ? html`<ul class="dues">${deadlines.slice(0, 6).map((d) => deadlineRow(d, now))}</ul>${deadlines.length > 6 ? html`<a class="more-link" href="#/tasks">${deadlines.length - 6} more</a>` : ''}`
            : html`<p class="quiet">Nothing due in the next two weeks.</p>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>Academics</h2><a class="more-link" href="#/academics">All modules</a></div>
          ${academicOverview()}
        </section>
      </div>
    </div>`;
}
