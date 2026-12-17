// Dialogs for modules, assessments and exams.

import { html } from '../ui/html.js';
import { confirmDialog, openDialog, toast } from '../ui/dialog.js';
import { notice, options } from '../ui/parts.js';
import { COMPONENT_TYPES, componentIssues, componentPercent, fmtNumber, guessType, parseWeights, summarise, weightOf } from '../core/grades.js';
import { acadYearFrom, fmtAcadYear, guessAcadYear, SEMESTER_NAMES } from '../core/calendar.js';
import { isPassFailBasis, LETTER_GRADES, OTHER_GRADES } from '../core/gpa.js';
import { isModuleCode } from '../core/sharelink.js';
import { sgNow, splitDateTime, toHHMM } from '../core/dates.js';
import { courseId, currentTerm, examList, newId, remove, save, state } from '../data/store.js';
import { lookupModule } from '../data/sync.js';

const text = (data, name) => String(data.get(name) ?? '').trim();
const LETTER_BASIS = 'Graded';
const PASS_FAIL_BASIS = 'Completed Satisfactory/Unsatisfactory';

export const gradeOptions = (selected, empty = 'None yet') => options([['', empty], ...LETTER_GRADES, ...Object.entries(OTHER_GRADES).map(([code, g]) => [code, `${code} (${g.name.toLowerCase()})`])], selected);
export const expectedOptions = (selected, empty = 'Not sure') => options([['', empty], ...LETTER_GRADES], selected);

export const patchCourse = (id, patch) => save('courses', { ...state.courses[id], ...patch });

export const courseUrl = (id) => `#/academics/${encodeURIComponent(id)}`;

/** Add a module by hand, or edit its details. */
export function openCourse(course = null, defaults = {}) {
  const term = currentTerm();
  const draft = course ? { ...course } : { code: '', title: '', units: 4, acadYear: term.ay, semester: term.semester, gradingBasis: LETTER_BASIS, grade: '', ...defaults };
  const locked = Boolean(course?.fromTimetable);
  const thisYear = Number(guessAcadYear(sgNow().date).slice(0, 4));
  const years = [...new Set([...Array.from({ length: 8 }, (_, i) => acadYearFrom(thisYear + 1 - i)), draft.acadYear])].sort().reverse();
  let error = '';
  let finding = '';

  const read = (api) => {
    const data = api.data();
    if (!locked) {
      Object.assign(draft, {
        code: text(data, 'code').toUpperCase().replace(/\s+/g, ''), acadYear: text(data, 'acadYear'), semester: Number(text(data, 'semester')),
        gradingBasis: text(data, 'basis') === 'pass' ? PASS_FAIL_BASIS : LETTER_BASIS,
      });
    }
    draft.title = text(data, 'title');
    draft.units = text(data, 'units');
    if (data.has('grade')) draft.grade = text(data, 'grade');
  };

  const find = async (api) => {
    read(api);
    if (!isModuleCode(draft.code)) {
      error = 'Enter a module code first, such as CS2040S.';
      api.update();
      return;
    }
    error = '';
    finding = 'Looking it up…';
    api.update();
    const found = await lookupModule(draft.acadYear, draft.code);
    if (!api.element.open) return;
    finding = found.error ? '' : 'Filled in from NUSMods.';
    if (found.error) error = `${found.error} You can still type the details yourself.`;
    else Object.assign(draft, found);
    api.update();
  };

  const store = async (api, another) => {
    read(api);
    const units = Number(draft.units);
    if (!isModuleCode(draft.code)) error = 'Enter a module code, such as CS2040S.';
    else if (draft.units === '' || !(units >= 0 && units <= 40)) error = 'Units must be a number from 0 to 40.';
    else error = '';
    const id = locked ? course.id : courseId(draft.acadYear, draft.semester, draft.code);
    if (!error && id !== course?.id && state.courses[id]) error = `${draft.code} is already in ${SEMESTER_NAMES[draft.semester]}, ${fmtAcadYear(draft.acadYear)}.`;
    if (error) {
      api.update();
      return;
    }
    const record = {
      components: [], scenarios: [], target: '', expected: '', su: false, excluded: false, confidence: 3, addedAt: Date.now(), fromTimetable: false, suEligible: null,
      ...draft, id, units, unitsEdited: locked ? course.unitsEdited || units !== course.units : true,
    };
    await save('courses', record);
    if (course && id !== course.id) await remove('courses', course.id);
    if (another) {
      toast(`${record.code} added`);
      Object.assign(draft, { code: '', title: '', units: 4, grade: '', gradingBasis: LETTER_BASIS, suEligible: null });
      finding = '';
      api.element.querySelector('form').reset();
      document.activeElement?.blur();
      api.update();
      api.element.querySelector('#course-code').focus();
      return;
    }
    api.close();
    toast(course ? 'Module saved' : `${record.code} added`);
    if (course && id !== course.id) location.hash = courseUrl(id);
  };

  openDialog({
    title: course ? `Edit ${course.code}` : 'Add a module',
    body: () => html`
      ${locked ? html`<p class="hint">The code and semester come from your timetable.</p>` : html`
      <div class="inline-form tight">
        <label class="field grow" for="course-code"><span>Module code</span><input id="course-code" type="text" name="code" value="${draft.code}" maxlength="12" autocapitalize="characters" spellcheck="false" placeholder="CS2040S"></label>
        <button type="button" class="btn" data-act="find">Look up</button>
      </div>
      <div class="field-row">
        <label class="field" for="course-year"><span>Academic year</span><select id="course-year" name="acadYear">${options(years.map((y) => [y, fmtAcadYear(y)]), draft.acadYear)}</select></label>
        <label class="field" for="course-sem"><span>Semester</span><select id="course-sem" name="semester">${options(Object.entries(SEMESTER_NAMES), draft.semester)}</select></label>
      </div>`}
      <label class="field" for="course-title"><span>Name</span><input id="course-title" type="text" name="title" value="${draft.title}" maxlength="160"></label>
      ${finding ? html`<p class="hint" role="status">${finding}</p>` : ''}
      <div class="field-row">
        <label class="field" for="course-units"><span>Units</span><input id="course-units" type="number" name="units" min="0" max="40" step="1" inputmode="decimal" value="${draft.units}"></label>
        ${locked ? '' : html`<label class="field" for="course-basis"><span>Grading</span><select id="course-basis" name="basis">${options([['letter', 'Letter grade'], ['pass', 'Pass or fail (CS/CU)']], isPassFailBasis(draft.gradingBasis) ? 'pass' : 'letter')}</select></label>`}
        ${course ? '' : html`<label class="field" for="course-grade"><span>Official grade, if released</span><select id="course-grade" name="grade">${gradeOptions(draft.grade)}</select></label>`}
      </div>
      ${error ? notice('error', error) : ''}`,
    footer: html`
      ${course ? html`<button type="button" class="btn btn-quiet-danger push" data-act="delete">Delete</button>` : html`<button type="button" class="btn push" data-act="another">Save and add another</button>`}
      <button type="button" class="btn hide-small" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">Save</button>`,
    initialFocus: course ? null : '#course-code',
    actions: {
      find: (_, api) => find(api),
      another: (_, api) => store(api, true),
      delete: async (_, api) => {
        api.close();
        await deleteCourse(course.id);
      },
    },
    onSubmit: (api) => store(api, false),
  });
}

export async function deleteCourse(id) {
  const course = state.courses[id];
  const parts = [course.components.length ? `${course.components.length} assessments` : '', course.grade ? 'its official grade' : ''].filter(Boolean);
  const ok = !parts.length || await confirmDialog({
    title: `Delete ${course.code}?`,
    message: `This also deletes ${parts.join(' and ')}.`,
    confirmLabel: `Delete ${course.code}`,
  });
  if (!ok) return;
  if (location.hash.includes(encodeURIComponent(id))) location.hash = '#/academics';
  const gone = await remove('courses', id);
  toast(`${course.code} deleted`, { action: 'Undo', onAction: () => save('courses', gone) });
}

const STATUSES = [['upcoming', 'Not started'], ['progress', 'In progress'], ['submitted', 'Submitted']];
export const statusOf = (component) => (componentPercent(component) !== null ? 'Graded' : (STATUSES.find(([id]) => id === component.status) || STATUSES[0])[1]);

/** Add or edit one assessment. */
export function openComponent(id, componentId = null) {
  const course = state.courses[id];
  const existing = course.components.find((c) => c.id === componentId);
  const draft = existing ? { ...existing } : { name: '', type: 'Assignment', weight: '', marks: '', max: 100, due: '', status: 'upcoming', notes: '' };
  const due = splitDateTime(draft.due);
  const fields = { date: due?.date || '', time: due?.hasTime ? toHHMM(due.minutes) : '' };
  let typeChosen = Boolean(existing);
  let errors = [];

  const others = () => course.components.filter((c) => c.id !== componentId);
  const read = (api) => {
    const data = api.data();
    for (const name of ['name', 'type', 'weight', 'marks', 'max', 'status', 'notes']) draft[name] = text(data, name);
    fields.date = text(data, 'date');
    fields.time = text(data, 'time');
  };
  const percentText = () => {
    const percent = componentPercent(draft);
    if (percent === null) return 'Leave marks empty until you get them.';
    const worth = weightOf(draft) ? `, worth ${fmtNumber((percent / 100) * weightOf(draft), 2)} of ${fmtNumber(weightOf(draft))} points` : '';
    return `${fmtNumber(percent)}%${worth}${percent > 100 ? '. This is above full marks, so check it unless it includes bonus marks.' : ''}`;
  };

  openDialog({
    title: existing ? 'Edit assessment' : 'Add an assessment',
    body: () => {
      const total = summarise([...others(), draft]).totalWeight;
      return html`
      <label class="field" for="part-name"><span>Name</span><input id="part-name" type="text" name="name" value="${draft.name}" maxlength="80" placeholder="Midterm"></label>
      <div class="field-row">
        <label class="field" for="part-type"><span>Type</span><select id="part-type" name="type">${options(COMPONENT_TYPES, draft.type)}</select></label>
        <label class="field" for="part-weight"><span>Weight (%)</span><input id="part-weight" type="number" name="weight" min="0" max="100" step="any" inputmode="decimal" value="${draft.weight}"></label>
      </div>
      <div class="field-row">
        <label class="field" for="part-marks"><span>Your marks</span><input id="part-marks" type="number" name="marks" min="0" step="any" inputmode="decimal" value="${draft.marks}"></label>
        <label class="field" for="part-max"><span>Out of</span><input id="part-max" type="number" name="max" min="0" step="any" inputmode="decimal" value="${draft.max}"></label>
      </div>
      <p class="hint under">${percentText()}</p>
      ${total > 100 ? notice('warn', `The weights of this module would add up to ${fmtNumber(total)}%, which is more than 100%.`) : ''}
      <div class="field-row">
        <label class="field" for="part-date"><span>Due date</span><input id="part-date" type="date" name="date" value="${fields.date}"></label>
        <label class="field" for="part-time"><span>Time</span><input id="part-time" type="time" name="time" value="${fields.time}"></label>
      </div>
      <label class="field" for="part-status"><span>Progress</span><select id="part-status" name="status">${options(STATUSES, draft.status)}</select></label>
      <label class="field" for="part-notes"><span>Notes</span><textarea id="part-notes" name="notes" rows="2">${draft.notes || ''}</textarea></label>
      ${errors.length ? notice('error', html`${errors.map((e) => html`<p>${e}</p>`)}`) : ''}`;
    },
    footer: html`
      ${existing ? html`<button type="button" class="btn btn-quiet-danger push" data-act="delete">Delete</button>` : ''}
      <button type="button" class="btn" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">Save</button>`,
    initialFocus: existing ? '#part-marks' : '#part-name',
    onInput: (el, api) => {
      if (!['name', 'weight', 'marks', 'max'].includes(el.name)) return;
      read(api);
      if (el.name === 'name' && !typeChosen) draft.type = guessType(draft.name) === 'Other' ? draft.type : guessType(draft.name);
      api.update();
    },
    onChange: (el) => { if (el.name === 'type') typeChosen = true; },
    actions: {
      delete: async (_, api) => {
        api.close();
        await patchCourse(id, { components: others() });
        toast(`${existing.name} deleted`, {
          action: 'Undo',
          onAction: () => patchCourse(id, { components: course.components }),
        });
      },
    },
    onSubmit: async (api) => {
      read(api);
      errors = componentIssues(draft);
      if (!draft.name) errors.unshift('Give the assessment a name.');
      if (errors.length) {
        api.update();
        return;
      }
      const graded = componentPercent(draft) !== null;
      const wasGraded = existing && componentPercent(existing) !== null;
      const record = {
        ...draft, id: componentId || newId(),
        weight: draft.weight === '' ? '' : Number(draft.weight), marks: draft.marks === '' ? '' : Number(draft.marks), max: draft.max === '' ? '' : Number(draft.max),
        due: fields.date ? `${fields.date}${fields.time ? `T${fields.time}` : ''}` : '',
        gradedOn: graded ? (wasGraded && existing.gradedOn) || sgNow().date : '',
      };
      api.close();
      const latest = state.courses[id].components;
      await patchCourse(id, { components: existing ? latest.map((c) => (c.id === componentId ? record : c)) : [...latest, record] });
      toast(existing ? 'Assessment saved' : 'Assessment added');
    },
  });
}

/** Paste a module's weightings in one go. */
export function openBulk(id) {
  const course = state.courses[id];
  let value = '';
  let error = '';
  openDialog({
    title: `Add ${course.code} assessments`,
    body: () => {
      const { items, unread } = parseWeights(value);
      const total = summarise([...course.components, ...items]).totalWeight;
      return html`
        <p>Type or paste one assessment per line, with its weight at the end.</p>
        <label class="field" for="bulk"><span>Assessments</span><textarea id="bulk" name="bulk" rows="6" placeholder="Quiz 10%&#10;Midterm 30%&#10;Final exam 60%">${value}</textarea></label>
        ${items.length ? html`<ul class="plain-list tight">${items.map((i) => html`<li class="split-line"><span>${i.name} <span class="hint">${i.type}</span></span><b>${fmtNumber(i.weight)}%</b></li>`)}</ul>
          <p class="hint">${course.components.length ? 'With the ones you already have, the' : 'The'} weights add up to ${fmtNumber(total)}%.</p>` : ''}
        ${unread.length ? notice('warn', html`<p>No weight was found in:</p><ul>${unread.slice(0, 5).map((l) => html`<li>${l}</li>`)}</ul>`) : ''}
        ${error ? notice('error', error) : ''}`;
    },
    footer: html`<button type="button" class="btn" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">Add</button>`,
    initialFocus: '#bulk',
    onInput: (el, api) => { value = el.value; error = ''; api.update(); },
    onSubmit: async (api) => {
      const { items } = parseWeights(value);
      if (!items.length) {
        error = 'Add at least one line, such as Midterm 30%.';
        api.update();
        return;
      }
      api.close();
      const added = items.map((i) => ({ id: newId(), ...i, marks: '', max: 100, due: '', status: 'upcoming', notes: '', gradedOn: '' }));
      await patchCourse(id, { components: [...state.courses[id].components, ...added] });
      toast(`${added.length} ${added.length === 1 ? 'assessment' : 'assessments'} added`);
    },
  });
}

/** The student's own exam date or venue, which wins over NUSMods. */
export function openExam(id) {
  const course = state.courses[id];
  const published = examList().find((e) => e.courseId === id && e.source === 'NUSMods');
  const current = examList().find((e) => e.courseId === id);
  const due = splitDateTime(current?.due);
  const draft = { date: due?.date || '', time: due ? toHHMM(due.minutes) : '', minutes: current?.minutes || 120, venue: current?.venue || '' };
  let error = '';
  openDialog({
    title: `${course.code} exam`,
    body: () => html`
      <p>${published ? 'The date came from NUSMods. Changes you make here are kept when the timetable refreshes.' : course.exam ? 'You set these details. They are used instead of NUSMods.' : 'Add the date to see a countdown and plan revision.'}</p>
      <div class="field-row three">
        <label class="field" for="exam-date"><span>Date</span><input id="exam-date" type="date" name="date" value="${draft.date}"></label>
        <label class="field" for="exam-time"><span>Starts</span><input id="exam-time" type="time" name="time" value="${draft.time}"></label>
        <label class="field" for="exam-minutes"><span>Minutes</span><input id="exam-minutes" type="number" name="minutes" min="10" max="600" step="5" inputmode="numeric" value="${draft.minutes}"></label>
      </div>
      <label class="field" for="exam-venue"><span>Venue</span><input id="exam-venue" type="text" name="venue" value="${draft.venue}" maxlength="80" placeholder="MPSH1"></label>
      ${error ? notice('error', error) : ''}`,
    footer: html`
      ${course.exam ? html`<button type="button" class="btn btn-quiet-danger push" data-act="reset">Remove my changes</button>` : ''}
      <button type="button" class="btn" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">Save</button>`,
    initialFocus: '#exam-date',
    actions: {
      reset: async (_, api) => {
        api.close();
        await patchCourse(id, { exam: null });
        toast('Your exam changes were removed', { action: 'Undo', onAction: () => patchCourse(id, { exam: course.exam }) });
      },
    },
    onSubmit: async (api) => {
      const data = api.data();
      for (const name of ['date', 'time', 'minutes', 'venue']) draft[name] = text(data, name);
      const minutes = Number(draft.minutes);
      if (!splitDateTime(draft.date)) error = 'Choose a date.';
      else if (!draft.time) error = 'Choose a start time.';
      else if (!(minutes >= 10 && minutes <= 600)) error = 'The length must be from 10 to 600 minutes.';
      else error = '';
      if (error) {
        api.update();
        return;
      }
      api.close();
      await patchCourse(id, { exam: { due: `${draft.date}T${draft.time}`, minutes, venue: draft.venue } });
      toast('Exam saved');
    },
  });
}
