import { html, trusted } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { codeChip, colourClass, emptyState, notice, options, tabs } from '../ui/parts.js';
import { gradeColumns, lineChart, pointsBar } from '../ui/charts.js';
import { courseUrl, expectedOptions, gradeOptions, openCourse, patchCourse } from './course-dialogs.js';
import { fmtAcadYear, SEMESTER_NAMES } from '../core/calendar.js';
import { fmtDateTime, sgNow } from '../core/dates.js';
import { componentPercent, fmtNumber, summarise } from '../core/grades.js';
import {
  calculateGpa, classify, fmtGpa, gpaHistory, gradeDistribution, isLetterGrade, isPassFailBasis, projectGpa, requiredGpa, suImpact, suUnitsUsed,
} from '../core/gpa.js';
import { courseList, currentTerm, state, updateSettings } from '../data/store.js';

export const title = 'Academics';

const TABS = [['#/academics', 'Modules'], ['#/academics/gpa', 'GPA']];
const SHORT_SEM = { 1: 'S1', 2: 'S2', 3: 'ST1', 4: 'ST2' };
const termKey = (c) => `${c.acadYear}:${c.semester}`;
const termName = (key) => `${SEMESTER_NAMES[key.split(':')[1]]}, ${fmtAcadYear(key.split(':')[0])}`;

let compareId = '';

export function view(params, detail) {
  return html`
    <header class="page-head split"><h1>Academics</h1><button type="button" class="btn btn-small" data-act="add-course">${icon('plus', 16)}Module</button></header>
    ${tabs(TABS, detail === 'gpa' ? '#/academics/gpa' : '#/academics', 'Academics')}
    ${detail === 'gpa' ? gpaView() : modulesView(params)}`;
}

// Modules

function chosenTerm(params, courses) {
  const keys = [...new Set(courses.map(termKey))].sort().reverse();
  const now = currentTerm();
  const wanted = params.get('term') || `${now.ay}:${now.semester}`;
  return { keys, key: keys.includes(wanted) ? wanted : keys[0] };
}

function moduleCard(course, now) {
  const s = summarise(course.components);
  const next = course.components
    .filter((c) => c.due && componentPercent(c) === null && c.status !== 'submitted' && c.due.slice(0, 10) >= now.date)
    .sort((a, b) => a.due.localeCompare(b.due))[0];
  const status = s.over ? `Weights add up to ${fmtNumber(s.totalWeight)}%`
    : !s.count ? 'No assessments added yet'
      : s.average === null ? 'Nothing graded yet'
        : s.complete ? `All graded, ${fmtNumber(s.earned)} out of 100` : `${fmtNumber(s.average)}% average on the ${fmtNumber(s.completedWeight)}% graded so far`;
  return html`
    <li data-key="${course.id}"><a class="card course-card ${colourClass(course.code)}" href="${courseUrl(course.id)}">
      <span class="course-top"><span>${codeChip(course.code)} <span class="course-title">${course.title}</span></span>
        ${course.grade ? html`<span class="tag tag-next">${course.su && isLetterGrade(course.grade) ? `${course.grade}, S/U` : course.grade}</span>`
          : course.expected ? html`<span class="tag">Expect ${course.expected}</span>` : ''}</span>
      ${s.count && !s.over ? pointsBar(s, { target: course.target, legend: false }) : ''}
      <span class="course-meta${s.over ? ' bad' : ''}">${status}</span>
      ${next ? html`<span class="course-meta">Next: ${next.name}, ${fmtDateTime(next.due, now.date)}</span>` : ''}
    </a></li>`;
}

function modulesView(params) {
  const courses = courseList();
  if (!courses.length) {
    return html`<section class="card">${emptyState({
      title: 'No modules yet',
      text: 'Import your NUSMods timetable and its modules appear here, or add them by hand.',
      action: html`<div class="row"><button type="button" class="btn btn-primary" data-act="import">Import from NUSMods</button><button type="button" class="btn" data-act="add-course">Add a module</button></div>`,
    })}</section>`;
  }
  const now = sgNow();
  const { keys, key } = chosenTerm(params, courses);
  const inTerm = courses.filter((c) => termKey(c) === key);
  const sums = inTerm.map((c) => summarise(c.components));
  const gpa = projectGpa(inTerm, state.settings.policy);
  const graded = sums.reduce((n, s) => n + s.gradedCount, 0);
  const total = sums.reduce((n, s) => n + s.count, 0);
  const anyBars = sums.some((s) => s.count && !s.over);
  return html`
    <div class="toolbar">
      <label class="sr" for="term">Semester</label>
      <select id="term" class="auto" data-change="term">${options(keys.map((k) => [k, termName(k)]), key)}</select>
      <p class="hint">${inTerm.length} ${inTerm.length === 1 ? 'module' : 'modules'}, ${fmtNumber(inTerm.reduce((n, c) => n + Number(c.units || 0), 0))} units${total ? `, ${graded} of ${total} assessments graded` : ''}${gpa.ready ? `, ${gpa.official ? 'GPA' : 'projected GPA'} ${fmtGpa(gpa.gpa)}` : ''}</p>
    </div>
    ${anyBars ? html`<ul class="legend bar-legend"><li><i class="key seg-earned"></i>Points earned</li><li><i class="key seg-lost"></i>Points lost</li><li><i class="key seg-left"></i>Still to come</li><li><i class="key key-goal"></i>Your target</li></ul>` : ''}
    <ul class="course-grid">${inTerm.map((c) => moduleCard(c, now))}</ul>`;
}

// GPA

function gradeRow(course) {
  const official = isLetterGrade(course.grade);
  const passFail = isPassFailBasis(course.gradingBasis);
  const { status, shown } = classify(course, state.settings.policy);
  const note = status === 'su' ? `Counts as ${shown}, not in your GPA` : status === 'excluded' ? 'Left out of your GPA' : status === 'ungraded' ? 'No grade points' : passFail && !course.grade ? 'Pass or fail' : '';
  return html`
    <li class="grade-row" data-key="${course.id}">
      <div class="grade-name"><a href="${courseUrl(course.id)}">${codeChip(course.code)} <span>${course.title}</span></a>
        <span class="hint">${fmtNumber(Number(course.units) || 0)} units${note ? `. ${note}` : ''}</span></div>
      <label><span>Official</span><select data-change="grade" data-id="${course.id}" aria-label="Official grade for ${course.code}">${gradeOptions(course.grade, '–')}</select></label>
      <label class="${course.grade || passFail ? 'na' : ''}"><span>Expected</span><select data-change="expected" data-id="${course.id}" aria-label="Expected grade for ${course.code}"${course.grade || passFail ? trusted(' disabled') : ''}>${expectedOptions(course.grade ? '' : course.expected, '–')}</select></label>
      <label class="tick${official ? '' : ' na'}"><input type="checkbox" data-change="su" data-id="${course.id}"${course.su ? trusted(' checked') : ''}${official ? '' : trusted(' disabled')} aria-label="Use S/U for ${course.code}"><span>S/U</span></label>
      <label class="tick"><input type="checkbox" data-change="exclude" data-id="${course.id}"${course.excluded ? trusted(' checked') : ''} aria-label="Leave ${course.code} out of the GPA"><span>Leave out</span></label>
    </li>`;
}

function goalCard(total) {
  const { target, units } = state.settings.gpaGoal;
  const result = target === '' ? null : requiredGpa({ gpa: total.gpa ?? 0, units: total.units, target: Number(target), futureUnits: Number(units) });
  const up = (v) => (Math.ceil(v * 100 - 1e-6) / 100).toFixed(2);
  const sentence = !result ? 'Enter a target to see what you need.'
    : Number(target) > 5 || Number(target) < 0 ? 'A GPA is between 0 and 5.'
      : result.status === 'invalid' ? 'Enter the number of units you still have to take.'
        : result.status === 'impossible' ? html`This is out of reach in ${units} units. Straight As would bring you to <strong>${fmtGpa(result.best)}</strong>.`
          : result.status === 'secured' ? 'You will reach this whatever grades you get.'
            : html`You need an average of <strong>${up(result.required)}</strong> over your next ${units} graded units.`;
  return html`
    <section class="card" aria-labelledby="goal-title">
      <div class="card-head"><h2 id="goal-title">GPA target</h2></div>
      <div class="field-row">
        <label class="field" for="goal-target"><span>Cumulative GPA I want</span><input id="goal-target" type="number" min="0" max="5" step="0.01" inputmode="decimal" name="target" value="${target}" data-input="goal" placeholder="4.50"></label>
        <label class="field" for="goal-units"><span>Graded units still to take</span><input id="goal-units" type="number" min="1" max="200" step="1" inputmode="numeric" name="units" value="${units}" data-input="goal"></label>
      </div>
      <p class="answer" role="status">${sentence}</p>
    </section>`;
}

function suCard(courses) {
  const { policy } = state.settings;
  const used = suUnitsUsed(courses);
  const choices = courses.filter((c) => isLetterGrade(c.grade) && !c.excluded).reverse();
  const chosen = choices.find((c) => c.id === compareId);
  const impact = chosen && suImpact(courses, chosen.id, policy);
  const as = chosen && classify({ ...chosen, su: true }, policy).shown;
  const gap = impact && impact.keep !== null && impact.su !== null ? impact.su - impact.keep : null;
  return html`
    <section class="card" aria-labelledby="su-title">
      <div class="card-head"><h2 id="su-title">S/U</h2><span class="hint${used > policy.suUnitLimit ? ' bad' : ''}">${used} of ${policy.suUnitLimit} units used</span></div>
      ${choices.length ? html`
        <label class="field" for="su-pick"><span>See what S/U would do for</span><select id="su-pick" data-change="compare">${options([['', 'Choose a module'], ...choices.map((c) => [c.id, `${c.code}, ${c.grade}`])], compareId)}</select></label>
        ${chosen ? html`
          <dl class="compare"><div><dt>Keep ${chosen.grade}</dt><dd>${fmtGpa(impact.keep)}</dd></div><div><dt>Use S/U (becomes ${as})</dt><dd>${fmtGpa(impact.su)}</dd></div></dl>
          <p class="quiet">${gap === null ? 'No other graded modules, so there would be no GPA to compare.' : Math.abs(gap) < 0.005 ? 'Your cumulative GPA would stay about the same.' : `Your cumulative GPA would go ${gap > 0 ? 'up' : 'down'} by ${Math.abs(gap).toFixed(2)}.`}${as === 'U' ? ' You would not earn the units.' : ''}</p>
          ${chosen.suEligible === false ? notice('warn', 'NUSMods lists this module as not open to S/U. Check before you count on it.') : ''}` : ''}
        <p class="hint">This only compares. S/U is never applied unless you tick it in the list. Check your own eligibility and remaining units in EduRec.</p>`
        : html`<p class="quiet">Once you enter official grades, you can compare your GPA with and without S/U here.</p>`}
    </section>`;
}

function gpaView() {
  const courses = courseList();
  if (!courses.length) return modulesView(new URLSearchParams());
  const { policy } = state.settings;
  const history = gpaHistory(courses, policy);
  const total = calculateGpa(courses, policy);
  const now = currentTerm();
  const open = courses.filter((c) => !c.grade && !c.excluded && !isPassFailBasis(c.gradingBasis));
  const projectable = open.filter((c) => isLetterGrade(c.expected));
  const projected = projectable.length ? calculateGpa(courses.map((c) => (c.grade ? c : { ...c, grade: isLetterGrade(c.expected) ? c.expected : '' })), policy).gpa : null;
  const withGpa = history.filter((t) => t.gpa !== null);
  const spread = gradeDistribution(courses);
  const lowest = Math.min(...withGpa.flatMap((t) => [t.gpa, t.cumulative]));
  const floor = Math.max(0, Math.min(4, Math.floor(lowest)));
  const step = 5 - floor > 2 ? 1 : 0.5;
  const ticks = Array.from({ length: Math.round((5 - floor) / step) + 1 }, (_, i) => floor + i * step);
  const label = (t) => `${fmtAcadYear(t.acadYear)} ${SEMESTER_NAMES[t.semester]}`;

  return html`
    <section class="card gpa-summary">
      <div class="stats">
        <div class="stat big"><span>Cumulative GPA</span><strong>${fmtGpa(total.gpa)}</strong><small>${total.counted ? `from ${total.counted} official ${total.counted === 1 ? 'grade' : 'grades'}, ${fmtNumber(total.units)} units` : 'Enter official grades below'}</small></div>
        ${projected !== null ? html`<div class="stat"><span>If you get the grades you expect</span><strong>${fmtGpa(projected)}</strong><small>${projectable.length < open.length ? `${open.length - projectable.length} ungraded ${open.length - projectable.length === 1 ? 'module' : 'modules'} not included` : 'includes every ungraded module'}</small></div>` : ''}
        <div class="stat"><span>Units earned</span><strong>${fmtNumber(total.earned)}</strong><small>including S and CS modules</small></div>
      </div>
    </section>
    ${withGpa.length ? html`
    <div class="grid-2 gap-top">
      <section class="card"><div class="card-head"><h2>GPA by semester</h2></div>
        ${lineChart({
          label: 'GPA by semester', firstColumn: 'Semester', labels: withGpa.map(label), shortLabels: withGpa.map((t) => `${t.acadYear.slice(2, 4)}/${t.acadYear.slice(7)} ${SHORT_SEM[t.semester]}`),
          series: [{ name: 'Cumulative', hue: 1, values: withGpa.map((t) => t.cumulative) }, { name: 'Semester', hue: 2, values: withGpa.map((t) => t.gpa) }],
          min: floor, max: 5, ticks, format: (v) => (Number.isInteger(v * 2) && ticks.includes(v) ? v.toFixed(1) : fmtGpa(v)),
        })}</section>
      <section class="card"><div class="card-head"><h2>Grades</h2><span class="hint">Modules that count in your GPA</span></div>${gradeColumns(spread)}</section>
    </div>` : ''}
    ${[...history].reverse().map((t) => {
      const projection = projectGpa(t.courses, policy);
      return html`
      <section class="card gap-top" data-key="${t.key}">
        <div class="card-head"><h2>${termName(t.key)}</h2><span class="hint">${t.gpa !== null ? html`GPA <b class="num">${fmtGpa(t.gpa)}</b>` : ''}${projection.ready && !projection.official ? html`${t.gpa !== null ? ', ' : ''}projected <b class="num">${fmtGpa(projection.gpa)}</b>` : t.key === termKey({ acadYear: now.ay, semester: now.semester }) && !projection.official && projection.missing.length ? `${t.gpa !== null ? ', ' : ''}add ${projection.missing.length} expected ${projection.missing.length === 1 ? 'grade' : 'grades'} to see a projection` : ''}</span></div>
        <ul class="grade-list">${t.courses.map(gradeRow)}</ul>
      </section>`;
    })}
    <div class="grid-2 gap-top">${goalCard(total)}${suCard(courses)}</div>
    <p class="hint">Enter grades exactly as NUS releases them. The app never turns your marks into a letter grade, because NUS modules can be moderated. Grades you expect are your own estimate and are kept apart from official ones. Rounding may differ from your transcript in the last digit.</p>`;
}

export const actions = {
  'add-course': () => {
    const params = new URLSearchParams(location.hash.split('?')[1] || '');
    const [acadYear, semester] = (params.get('term') || '').split(':');
    openCourse(null, acadYear ? { acadYear, semester: Number(semester) } : {});
  },
  term: (el) => { location.hash = `#/academics?term=${encodeURIComponent(el.value)}`; },
  grade: (el) => patchCourse(el.dataset.id, { grade: el.value, ...(isLetterGrade(el.value) ? {} : { su: false }) }),
  expected: (el) => patchCourse(el.dataset.id, { expected: el.value }),
  su: (el) => patchCourse(el.dataset.id, { su: el.checked }),
  exclude: (el) => patchCourse(el.dataset.id, { excluded: el.checked }),
  compare: (el, event, redraw) => { compareId = el.value; redraw(); },
  goal: (el) => updateSettings({ gpaGoal: { ...state.settings.gpaGoal, [el.name]: el.value } }),
};
