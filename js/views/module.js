// One module: assessments, target, what-if marks and official grade.

import { html, trusted } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { codeChip, colourClass, emptyState, notice, options } from '../ui/parts.js';
import { breakdown, lineChart, pointsBar } from '../ui/charts.js';
import { toast } from '../ui/dialog.js';
import { expectedOptions, gradeOptions, openBulk, openComponent, openCourse, openExam, patchCourse, statusOf } from './course-dialogs.js';
import { fmtAcadYear, SEMESTER_NAMES } from '../core/calendar.js';
import { fmtDate, fmtDateTime, fmtDuration, fmtTime, sgNow, splitDateTime } from '../core/dates.js';
import { componentPercent, fmtNumber, fmtRequired, impactOf, outcomeRange, progressSeries, requiredScore, simulate, summarise, weightOf } from '../core/grades.js';
import { classify, isLetterGrade, isPassFailBasis } from '../core/gpa.js';
import { examList, newId, state } from '../data/store.js';

export const title = 'Module';

// What-if marks for each module, as percentages. They are only kept when saved as a scenario.
const trials = new Map();

function trialFor(course) {
  if (!trials.has(course.id)) trials.set(course.id, { values: {}, focus: '', started: false });
  const trial = trials.get(course.id);
  const { average } = summarise(course.components);
  // Follow the student's own average until a slider is moved. With nothing graded there is no honest starting point.
  if (!trial.started) trial.values = average === null ? {} : Object.fromEntries(ungraded(course).map((c) => [c.id, Math.min(100, Math.round(average))]));
  return trial;
}

const ungraded = (course) => course.components.filter((c) => componentPercent(c) === null);
const maxOf = (component) => (Number(component.max) > 0 ? Number(component.max) : 100);
const toMarks = (component, percent) => Math.round((percent / 100) * maxOf(component) * 10) / 10;

function statsCard(course, s) {
  const trial = trialFor(course);
  const { final, missing } = simulate(course.components, trial.values);
  const open = ungraded(course);
  const estimate = open.length && !missing.length && !s.over && s.unassigned === 0;
  const { shown, status } = classify(course, state.settings.policy);
  return html`
    <section class="card" aria-label="Summary">
      <div class="stats">
        <div class="stat"><span>Average so far</span><strong>${s.average === null ? '–' : `${fmtNumber(s.average)}%`}</strong><small>${s.average === null ? 'nothing graded yet' : `on the ${fmtNumber(s.completedWeight)}% graded`}</small></div>
        <div class="stat"><span>Points earned</span><strong>${s.average === null ? '–' : html`${fmtNumber(s.earned, 2)}<em> of ${fmtNumber(s.completedWeight)}</em>`}</strong><small>towards 100</small></div>
        <div class="stat"><span>${s.complete ? 'Final mark' : 'Estimated final'}</span><strong>${s.complete ? `${fmtNumber(s.earned)}%` : estimate ? `${fmtNumber(final)}%` : '–'}</strong><small>${s.complete ? 'before any moderation' : estimate ? 'from your what-if marks' : s.unassigned > 0 ? `${fmtNumber(s.unassigned)}% not entered yet` : 'set what-if marks to see it'}</small></div>
        <div class="stat"><span>Official grade</span><strong>${course.grade || '–'}</strong><small>${status === 'su' ? `counts as ${shown}` : course.grade ? 'entered by you' : course.expected ? `you expect ${course.expected}` : 'not released'}</small></div>
      </div>
      ${s.count && !s.over ? pointsBar(s, { target: course.target }) : ''}
    </section>`;
}

function partsCard(course, s, today) {
  const add = html`<div class="row"><button type="button" class="btn btn-small" data-act="bulk">Add several</button><button type="button" class="btn btn-small btn-primary" data-act="add-part">${icon('plus', 16)}Assessment</button></div>`;
  return html`
    <section class="card" aria-labelledby="parts-title">
      <div class="card-head"><h2 id="parts-title">Assessments</h2>${s.count ? add : ''}</div>
      ${s.over ? notice('warn', `These weights add up to ${fmtNumber(s.totalWeight)}%. Change them so they total 100%, and the calculations will return.`) : ''}
      ${s.aboveMax ? notice('info', 'At least one mark is above full marks. That is fine if it includes bonus marks.') : ''}
      ${s.count ? html`<ul class="parts">${course.components.map((c) => {
        const percent = componentPercent(c);
        return html`
        <li data-key="${c.id}"><button type="button" class="part" data-act="edit-part" data-id="${c.id}">
          <span class="part-main"><b>${c.name}</b><span class="hint">${[c.type !== c.name ? c.type : '', percent === null ? statusOf(c) : '', c.due ? `${percent === null ? 'due ' : ''}${fmtDateTime(c.due, today)}` : ''].filter(Boolean).join(', ') || 'Graded'}</span>${c.notes ? html`<span class="hint">${c.notes}</span>` : ''}</span>
          <span class="part-mark num">${percent === null ? html`<span class="hint">Add mark</span>` : html`<b>${fmtNumber(percent)}%</b><span class="hint">${fmtNumber(Number(c.marks))} / ${fmtNumber(Number(c.max))}</span>`}</span>
          <span class="part-weight num"><b>${fmtNumber(weightOf(c))}%</b><span class="hint">weight</span></span>
        </button></li>`;
      })}</ul>
        ${!s.over && s.unassigned > 0 ? html`<p class="hint">${fmtNumber(s.unassigned)}% of this module is not entered yet.</p>` : ''}`
        : emptyState({ title: 'No assessments yet', text: 'Copy the weightings from your syllabus, then add marks as you get them.', action: add })}
    </section>`;
}

/** One plain sentence about what is needed, or why that cannot be said. */
function targetAnswer(course, s, trial) {
  const open = ungraded(course);
  if (course.target === '' || course.target === null || course.target === undefined) return 'Enter the overall mark you are aiming for.';
  const goal = Number(course.target);
  if (!(goal >= 0 && goal <= 100)) return 'A target is between 0 and 100%.';
  const focus = open.find((c) => c.id === trial.focus);
  const result = requiredScore(course.components, goal, focus ? { focusId: focus.id, assumed: trial.values } : {});
  if (result.status === 'over-weight') return 'Fix the weights above 100% first.';
  if (result.status === 'invalid') return 'Enter a target from 0 to 100%.';
  if (result.needsAssumption?.length) {
    const names = result.needsAssumption.map((id) => (id === 'unassigned' ? `the ${fmtNumber(s.unassigned)}% not entered yet` : course.components.find((c) => c.id === id)?.name));
    return `To work out ${focus.name} alone, first set ${result.needsAssumption.includes('unassigned') ? 'up' : 'what-if marks for'} ${names.join(' and ')}.`;
  }
  if (result.status === 'none-left') return result.reached ? html`Everything is graded. You finished with <strong>${fmtNumber(result.final)}%</strong>, so you reached your target.` : html`Everything is graded. You finished with <strong>${fmtNumber(result.final)}%</strong>, which is ${fmtNumber(goal - result.final)} below your target.`;
  if (result.status === 'secured') return html`You already have <strong>${fmtNumber(goal)}%</strong>, whatever happens in ${focus ? focus.name : `the remaining ${fmtNumber(result.weight)}%`}.`;
  if (result.status === 'impossible') return html`${fmtNumber(goal)}% is out of reach${focus ? ` with ${focus.name} alone` : ''}. The most you can finish with is <strong>${fmtNumber(result.best)}%</strong>.`;
  const only = focus || (open.length === 1 && s.unassigned === 0 ? open[0] : null);
  const marks = only && maxOf(only) !== 100 ? ` (${Math.ceil((result.required / 100) * maxOf(only) * 10 - 1e-6) / 10} out of ${fmtNumber(maxOf(only))})` : '';
  return only
    ? html`You need at least <strong>${fmtRequired(result.required)}%</strong>${marks} on ${only.name} to finish with ${fmtNumber(goal)}%.`
    : html`You need an average of at least <strong>${fmtRequired(result.required)}%</strong> across the remaining ${fmtNumber(result.weight)}% to finish with ${fmtNumber(goal)}%.`;
}

function targetCard(course, s) {
  const trial = trialFor(course);
  const open = ungraded(course);
  return html`
    <section class="card" aria-labelledby="target-title">
      <div class="card-head"><h2 id="target-title">Target</h2></div>
      <div class="field-row">
        <label class="field" for="target"><span>Overall mark I want (%)</span><input id="target" type="number" min="0" max="100" step="any" inputmode="decimal" value="${course.target ?? ''}" data-input="target" placeholder="80"></label>
        ${open.length > 1 ? html`<label class="field" for="focus"><span>Work it out for</span><select id="focus" data-change="focus">${options([['', 'Everything left'], ...open.map((c) => [c.id, c.name])], trial.focus)}</select></label>` : ''}
      </div>
      <p class="answer" role="status">${targetAnswer(course, s, trial)}</p>
      ${trial.focus && open.length > 1 ? html`<p class="hint">For the other assessments, this uses your what-if marks.</p>` : ''}
      <p class="hint">This is a mark, not a letter grade. NUS decides grade boundaries for each module.</p>
    </section>`;
}

function whatIfCard(course, s) {
  const open = ungraded(course);
  if (!open.length || s.over) return '';
  const trial = trialFor(course);
  const { final, missing } = simulate(course.components, trial.values);
  const { worst, best } = outcomeRange(course.components);
  const covered = 100 - s.unassigned;
  return html`
    <section class="card" aria-labelledby="whatif-title">
      <div class="card-head"><h2 id="whatif-title">What if</h2>
        <div class="row">${s.average !== null ? html`<button type="button" class="btn btn-small" data-act="fill" data-percent="${Math.min(100, Math.round(s.average))}">My average</button>` : ''}<button type="button" class="btn btn-small" data-act="fill" data-percent="100">Full marks</button><button type="button" class="btn btn-small" data-act="fill" data-percent="0">Zero</button></div></div>
      <ul class="sliders">${open.map((c) => {
        const value = trial.values[c.id];
        const max = maxOf(c);
        const per = max >= 10 ? 10 : 1;
        return html`
        <li data-key="try-${c.id}">
          <div class="slider-top"><label for="slide-${c.id}"><b>${c.name}</b> <span class="hint">${fmtNumber(weightOf(c))}%</span></label>
            <span class="slider-mark"><input type="number" id="mark-${c.id}" min="0" max="${max}" step="any" inputmode="decimal" value="${value === undefined ? '' : toMarks(c, value)}" data-input="try-marks" data-id="${c.id}" aria-label="What-if marks for ${c.name}, out of ${fmtNumber(max)}"><span>/ ${fmtNumber(max)}</span></span></div>
          <input type="range" id="slide-${c.id}" min="0" max="100" step="1" value="${value ?? 50}" class="${value === undefined ? 'unset' : ''}" data-input="try" data-id="${c.id}" aria-valuetext="${value === undefined ? 'Not set' : `${fmtNumber(value)}%`}">
          <p class="hint">${per === 10 ? '10 more marks add' : 'Each mark adds'} ${fmtNumber(impactOf(c, (per / max) * 100), 2)} to your final mark</p>
        </li>`;
      })}</ul>
      <p class="answer" role="status">${missing.length
        ? `Set ${missing.length === open.length ? 'a mark for each assessment' : `a mark for ${missing.map((id) => course.components.find((c) => c.id === id).name).join(' and ')}`} to see the result.`
        : html`You would finish with <strong>${fmtNumber(final)}%</strong>${s.unassigned > 0 ? html` out of the ${fmtNumber(covered)}% entered so far` : ''}.`}</p>
      <p class="hint">At worst ${fmtNumber(worst)}%, with zero on everything left. At best ${fmtNumber(best)}%, with full marks.</p>
      ${missing.length ? '' : html`
      <form class="inline-form" data-submit="save-trial">
        <label class="field grow"><span class="sr">Scenario name</span><input type="text" name="name" maxlength="40" placeholder="Name this scenario" autocomplete="off"></label>
        <button type="submit" class="btn">Save scenario</button>
      </form>`}
      ${course.scenarios?.length ? html`
      <h3>Saved scenarios</h3>
      <ul class="item-list">${course.scenarios.map((sc) => {
        const result = simulate(course.components, sc.values);
        return html`<li class="item-row" data-key="${sc.id}"><div><button type="button" class="link-btn" data-act="load-trial" data-id="${sc.id}">${sc.name}</button>
          <span class="hint">${open.filter((c) => sc.values[c.id] !== undefined).map((c) => `${c.name} ${fmtNumber(sc.values[c.id])}%`).join(', ') || 'Everything in it is now graded'}</span></div>
          <b class="num">${result.missing.length ? '–' : `${fmtNumber(result.final)}%`}</b>
          <button type="button" class="icon-btn" data-act="delete-trial" data-id="${sc.id}" aria-label="Delete ${sc.name}">${icon('trash', 18)}</button></li>`;
      })}</ul>` : ''}
    </section>`;
}

function chartsCard(course) {
  const steps = progressSeries(course.components);
  const goal = Number(course.target);
  return html`
    <section class="card later" aria-labelledby="break-title"><div class="card-head"><h2 id="break-title">Where the marks are</h2></div>${breakdown(course.components)}</section>
    ${steps.length > 1 ? html`
    <section class="card later" aria-labelledby="progress-title"><div class="card-head"><h2 id="progress-title">Progress</h2></div>
      ${lineChart({
        label: `Marks over time in ${course.code}`, firstColumn: 'Assessment', labels: steps.map((p) => p.name), shortLabels: steps.map((p) => (p.name.length > 12 ? `${p.name.slice(0, 11)}…` : p.name)),
        series: [{ name: 'Average so far', hue: 1, values: steps.map((p) => p.average) }, { name: 'Each assessment', hue: 2, line: false, values: steps.map((p) => p.percent) }],
        min: 0, max: 100, ticks: [0, 25, 50, 75, 100], format: (v) => `${fmtNumber(v)}%`,
        reference: goal > 0 && goal <= 100 ? { value: goal, label: `Target ${fmtNumber(goal)}%` } : null,
      })}</section>` : ''}`;
}

function gradeCard(course) {
  const passFail = isPassFailBasis(course.gradingBasis);
  return html`
    <section class="card" aria-labelledby="grade-title">
      <div class="card-head"><h2 id="grade-title">Grade</h2><a class="more-link" href="#/academics/gpa">GPA</a></div>
      <div class="field-row">
        <label class="field" for="grade"><span>Official grade</span><select id="grade" data-change="grade">${gradeOptions(course.grade, 'Not released')}</select></label>
        ${passFail || course.grade ? '' : html`<label class="field" for="expected"><span>Grade I expect</span><select id="expected" data-change="expected">${expectedOptions(course.expected)}</select></label>`}
      </div>
      ${passFail ? html`<p class="hint">Graded as ${course.gradingBasis.toLowerCase()}, so it does not count towards your GPA.</p>` : ''}
      ${isLetterGrade(course.grade) ? html`<label class="check-row"><input type="checkbox" data-change="su"${course.su ? trusted(' checked') : ''}><span>Use S/U for this module</span></label>` : ''}
      <label class="check-row"><input type="checkbox" data-change="exclude"${course.excluded ? trusted(' checked') : ''}><span>Leave this module out of my GPA</span></label>
    </section>`;
}

function examCard(course, now) {
  const exam = examList().find((e) => e.courseId === course.id);
  const at = exam && splitDateTime(exam.due);
  const days = exam ? Math.ceil((exam.at - now.epoch) / 86400000) : null;
  return html`
    <section class="card" aria-labelledby="exam-title">
      <div class="card-head"><h2 id="exam-title">Final exam</h2><button type="button" class="btn btn-small" data-act="edit-exam">${exam ? 'Edit' : 'Add a date'}</button></div>
      ${exam ? html`<p><strong>${fmtDate(at.date)}, ${fmtTime(at.minutes)}</strong></p><p class="quiet">${fmtDuration(exam.minutes)}${exam.venue ? `, ${exam.venue}` : ''}${exam.at > now.epoch ? `. ${days <= 1 ? 'Less than a day to go' : `${days} days to go`}` : '. This has passed'}</p>
        <p class="hint">${exam.source === 'NUSMods' ? 'From NUSMods. Check the final date and venue in EduRec.' : 'Set by you.'}</p>` : html`<p class="quiet">No exam date.</p>`}
      <h3 id="confidence">How confident are you in this module?</h3>
      <div class="segmented wide" role="group" aria-labelledby="confidence">${[[1, 'Low'], [2, 'Shaky'], [3, 'Okay'], [4, 'Good'], [5, 'Strong']].map(([value, label]) => html`<button type="button" data-act="confidence" data-value="${value}" aria-pressed="${String((course.confidence || 3) === value)}">${label}</button>`)}</div>
      <p class="hint">Study planning gives more time to modules you are less sure of.</p>
    </section>`;
}

export function view(_, id) {
  const course = state.courses[id];
  const back = html`<a class="back" href="${course ? `#/academics?term=${encodeURIComponent(`${course.acadYear}:${course.semester}`)}` : '#/academics'}">${icon('left', 18)}Academics</a>`;
  if (!course) return html`${back}<section class="card">${emptyState({ title: 'This module is not here', text: 'It may have been deleted, or the link is from another device.' })}</section>`;
  const s = summarise(course.components);
  const now = sgNow();
  return html`
    ${back}
    <header class="page-head split ${colourClass(course.code)}">
      <div><h1>${codeChip(course.code)} <span class="light">${course.title}</span></h1>
        <p>${SEMESTER_NAMES[course.semester]}, ${fmtAcadYear(course.acadYear)}<span class="sep"></span>${fmtNumber(Number(course.units) || 0)} units</p></div>
      <div class="row"><a class="btn btn-small" href="https://nusmods.com/courses/${encodeURIComponent(course.code)}" target="_blank" rel="noopener">NUSMods page</a><button type="button" class="btn btn-small" data-act="edit-course">${icon('edit', 16)}Edit</button></div>
    </header>
    <div class="module-grid">
      <div class="stack">
        ${statsCard(course, s)}
        ${partsCard(course, s, now.date)}
        ${s.count && !s.over ? chartsCard(course) : ''}
      </div>
      <div class="stack">
        ${s.count ? targetCard(course, s) : ''}
        ${whatIfCard(course, s)}
        ${gradeCard(course)}
        ${examCard(course, now)}
      </div>
    </div>`;
}

const here = () => decodeURIComponent(location.hash.replace('#/academics/', '').split('?')[0]);
const courseHere = () => state.courses[here()];
const patch = (values) => patchCourse(here(), values);

export const actions = {
  'edit-course': () => openCourse(courseHere()),
  'add-part': () => openComponent(here()),
  'edit-part': (el) => openComponent(here(), el.dataset.id),
  bulk: () => openBulk(here()),
  'edit-exam': () => openExam(here()),
  confidence: (el) => patch({ confidence: Number(el.dataset.value) }),

  target: (el) => patch({ target: el.value === '' ? '' : Number(el.value) }),
  focus: (el, event, redraw) => { trialFor(courseHere()).focus = el.value; redraw(); },

  try: (el, event, redraw) => {
    const trial = trialFor(courseHere());
    trial.started = true;
    trial.values[el.dataset.id] = Number(el.value);
    redraw();
  },
  'try-marks': (el, event, redraw) => {
    const course = courseHere();
    const component = course.components.find((c) => c.id === el.dataset.id);
    const trial = trialFor(course);
    trial.started = true;
    if (el.value === '') delete trial.values[component.id];
    else trial.values[component.id] = Math.min(100, Math.max(0, (Number(el.value) / maxOf(component)) * 100));
    redraw();
  },
  fill: (el, event, redraw) => {
    const course = courseHere();
    const trial = trialFor(course);
    trial.started = true;
    for (const c of ungraded(course)) trial.values[c.id] = Number(el.dataset.percent);
    redraw();
  },
  'save-trial': (form) => {
    const course = courseHere();
    const name = String(new FormData(form).get('name')).trim() || `Scenario ${(course.scenarios?.length || 0) + 1}`;
    const values = Object.fromEntries(ungraded(course).map((c) => [c.id, trialFor(course).values[c.id]]));
    document.activeElement?.blur();
    form.reset();
    patch({ scenarios: [...(course.scenarios || []), { id: newId(), name, values }] });
    toast('Scenario saved');
  },
  'load-trial': (el, event, redraw) => {
    const course = courseHere();
    const trial = trialFor(course);
    trial.started = true;
    trial.values = { ...course.scenarios.find((sc) => sc.id === el.dataset.id).values };
    redraw();
    toast('Scenario loaded into the sliders');
  },
  'delete-trial': (el) => {
    const { scenarios } = courseHere();
    patch({ scenarios: scenarios.filter((sc) => sc.id !== el.dataset.id) });
    toast('Scenario deleted', { action: 'Undo', onAction: () => patch({ scenarios }) });
  },

  grade: (el) => patch({ grade: el.value, ...(isLetterGrade(el.value) ? {} : { su: false }) }),
  expected: (el) => patch({ expected: el.value }),
  su: (el) => patch({ su: el.checked }),
  exclude: (el) => patch({ excluded: el.checked }),
};
