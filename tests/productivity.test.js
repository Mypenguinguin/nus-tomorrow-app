import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES } from './fixtures/modules.js';
import { createCalendar } from '../js/core/calendar.js';
import { PUBLIC_HOLIDAYS, SEMESTER_STARTS } from '../js/data/calendar.data.js';
import { filterTasks, groupTasks, parseQuickAdd, upcomingDeadlines } from '../js/core/tasks.js';
import { freeSlots, freeTime, studyDemand, suggestSessions } from '../js/core/planner.js';
import { buildReminders, DEFAULT_REMINDERS, dueReminders } from '../js/core/reminders.js';
import { buildCalendar, taskEvents, timetableEvents } from '../js/core/ics.js';
import { createBackup, readBackup } from '../js/core/backup.js';
import { buildModule } from '../js/core/timetable.js';
import { toEpoch } from '../js/core/dates.js';

const calendar = createCalendar({ semesters: SEMESTER_STARTS, holidays: PUBLIC_HOLIDAYS });
const timetable = {
  id: '2026-2027:1', acadYear: '2026-2027', semester: 1,
  modules: [
    buildModule(MODULES.CS1101S, 1, { groups: { Lecture: { classNos: ['1'] }, Recitation: { classNos: ['11A'] } } }),
    buildModule(MODULES.GEA1000, 1, { groups: { Tutorial: { classNos: ['D10'] } } }),
  ],
};
const context = { timetables: [timetable], calendar };
const at = (date, h, m = 0) => toEpoch(date, h * 60 + m);

test('quick add understands module, day, time and priority', () => {
  const add = (text) => parseQuickAdd(text, { today: '2026-12-17', codes: ['CS1231S', 'MA1521'] });
  assert.deepEqual(add('CS1231S problem set 5 fri 11:59pm !high'), { title: 'Problem set 5', code: 'CS1231S', type: 'Assignment', due: '2026-12-18T23:59', priority: 'high' });
  assert.equal(add('quiz 2 tomorrow 2pm').due, '2026-12-18T14:00');
  assert.equal(add('quiz 2 tomorrow 2pm').type, 'Quiz');
  assert.equal(add('Final report 12 jan').due, '2027-01-12T23:59');
  assert.equal(add('Final report 12 jan').type, 'Assignment');
  assert.equal(add('return books').type, 'Reminder', 'no module and no known word');
  assert.equal(add('return books').title, 'Return books');
  assert.equal(add('thu reading').due, '2026-12-24T23:59', 'the same weekday means next week');
  assert.equal(add('Submit by 18:30').due, '2026-12-17T18:30');
});

test('quick add leaves ordinary words alone', () => {
  const add = (text) => parseQuickAdd(text, { today: '2026-12-17', codes: ['CS1231S'] });
  assert.equal(add('Read chapter 5 of Sunlight').title, 'Read chapter 5 of Sunlight');
  assert.equal(add('Read chapter 5 of Sunlight').due, '');
  assert.equal(add('Buy 2 pens').title, 'Buy 2 pens');
  assert.equal(add('31 feb essay').due, '');
  assert.equal(add('   ').title, '');
});

test('tasks are grouped by when they are due', () => {
  const now = at('2026-12-17', 12);
  const tasks = [
    { id: '1', title: 'late', due: '2026-12-17T10:00' }, { id: '2', title: 'today', due: '2026-12-17T23:59' },
    { id: '3', title: 'week', due: '2026-12-20T23:59' }, { id: '4', title: 'later', due: '2027-01-20T23:59' },
    { id: '5', title: 'none' }, { id: '6', title: 'done', due: '2026-12-01T10:00', done: true }, { id: '7', title: 'date only', due: '2026-12-17' },
  ];
  const g = groupTasks(tasks, now, '2026-12-17');
  assert.deepEqual(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map((t) => t.id)])), { overdue: ['1'], today: ['7', '2'], week: ['3'], later: ['4'], none: ['5'], done: ['6'] });
});

test('task filters', () => {
  const tasks = [{ id: 1, code: 'A' }, { id: 2, code: 'B', done: true }, { id: 3 }];
  assert.deepEqual(filterTasks(tasks, { code: 'A', status: 'all' }).map((t) => t.id), [1]);
  assert.deepEqual(filterTasks(tasks, { code: 'none' }).map((t) => t.id), [3]);
  assert.deepEqual(filterTasks(tasks, { status: 'done' }).map((t) => t.id), [2]);
});

test('deadlines combine tasks, ungraded assessments and exams without listing an exam twice', () => {
  const now = at('2026-10-01', 9);
  const list = upcomingDeadlines({
    now,
    tasks: [{ id: 't', title: 'Essay', due: '2026-10-02T12:00' }, { id: 'old', title: 'Late', due: '2026-09-01T12:00' }],
    courses: [{ id: 'x', code: 'CS1', components: [
      { id: 'c1', name: 'Essay', weight: 20, due: '2026-10-02T12:00' }, { id: 'c2', name: 'Quiz', weight: 10, due: '2026-10-05T12:00' },
      { id: 'c3', name: 'Done', weight: 10, due: '2026-10-05T12:00', marks: 5, max: 10 }, { id: 'c4', name: 'Sent', weight: 5, due: '2026-10-05T12:00', status: 'submitted' },
      { id: 'c5', name: 'Final', type: 'Final exam', weight: 50, due: '2026-10-08T09:00' },
    ] }],
    exams: [{ id: 'e', courseId: 'x', code: 'CS1', due: '2026-10-08T09:00', at: at('2026-10-08', 9) }, { id: 'far', code: 'CS2', due: '2026-12-08T09:00', at: at('2026-12-08', 9) }],
  });
  assert.deepEqual(list.map((i) => i.id), ['old', 't', 'c1', 'c2', 'e']);
});

test('free slots respect the day window, overlaps and minimum length', () => {
  const busy = [{ start: 600, end: 720 }, { start: 690, end: 780 }, { start: 800, end: 840 }, { start: 1200, end: 1400 }];
  assert.deepEqual(freeSlots(busy, { from: 540, to: 1260, minimum: 60 }).map((s) => [s.start, s.end]), [[540, 600], [840, 1200]]);
  assert.deepEqual(freeSlots([], { from: 540, to: 1260 }).map((s) => s.minutes), [720]);
  assert.deepEqual(freeSlots([{ start: 0, end: 1440 }], { from: 540, to: 1260 }), []);
});

test('free time never offers the past', () => {
  const [today] = freeTime({ startDate: '2026-10-01', days: 1, busyOn: () => [], now: at('2026-10-01', 14, 7) });
  assert.equal(today.slots[0].start, 14 * 60 + 15);
  assert.deepEqual(freeTime({ startDate: '2026-10-01', days: 1, busyOn: () => [], now: at('2026-10-01', 22) })[0].slots, []);
});

test('study sessions fit free time, stay before deadlines and respect daily limits', () => {
  const now = at('2026-10-01', 8);
  const days = freeTime({ startDate: '2026-10-01', days: 5, busyOn: () => [{ start: 600, end: 1080 }], now });
  const demands = [
    studyDemand({ id: 'soon', kind: 'component', title: 'Quiz', code: 'A', weight: 20, at: at('2026-10-02', 12) }, { now }),
    studyDemand({ id: 'later', kind: 'exam', title: 'Exam', code: 'B', weight: 50, at: at('2026-10-20', 9) }, { now, confidence: 1 }),
  ];
  const plan = suggestSessions(demands, days, { perDay: 180 });
  assert.equal(plan[0].sourceId, 'soon');
  assert.ok(plan.some((s) => s.sourceId === 'later'));
  const totals = {};
  for (const s of plan) {
    const day = days.find((d) => d.date === s.date);
    assert.ok(day.slots.some((slot) => slot.start <= s.start && s.end <= slot.end), 'inside a free slot');
    if (s.sourceId === 'soon') assert.ok(toEpoch(s.date, s.end) <= at('2026-10-02', 12));
    totals[s.date] = (totals[s.date] || 0) + s.minutes;
    assert.ok(s.reason.length > 5);
  }
  assert.ok(Object.values(totals).every((m) => m <= 180));
  assert.deepEqual(suggestSessions([], days), []);
  const full = days.map((d) => ({ ...d, used: 180 }));
  assert.deepEqual(suggestSessions(demands, full, { perDay: 180 }), [], 'study already planned counts towards the daily limit');
});

test('low confidence raises the time suggested', () => {
  const base = { id: 'x', kind: 'exam', title: '', weight: 40, at: at('2026-10-10', 9) };
  const now = at('2026-10-01', 9);
  assert.ok(studyDemand(base, { now, confidence: 1 }).effort > studyDemand(base, { now, confidence: 5 }).effort);
  assert.equal(studyDemand(base, { now, estimate: 120, scheduled: 90 }).remaining, 30);
});

const settings = { ...DEFAULT_REMINDERS, enabled: true };

test('reminders follow teaching weeks', () => {
  const list = buildReminders({ now: at('2026-09-17', 12), settings, context, days: 12 });
  assert.ok(list.some((r) => r.id === 'daily|2026-09-18'));
  assert.ok(!list.some((r) => r.id.startsWith('daily|2026-09-2') && r.id < 'daily|2026-09-28'), 'nothing in recess week');
  assert.deepEqual(buildReminders({ now: at('2026-12-17', 12), settings, context }), []);
  assert.deepEqual(buildReminders({ now: at('2026-09-17', 12), settings: { ...settings, enabled: false }, context }), []);
});

test('class reminders arrive before class and expire when it starts', () => {
  const list = buildReminders({ now: at('2026-10-01', 9), settings, context, days: 1 });
  const recitation = list.find((r) => r.id.startsWith('class|') && r.title.startsWith('CS1101S'));
  assert.equal(recitation.at, at('2026-10-01', 10, 45));
  assert.equal(dueReminders(list, {}, at('2026-10-01', 10, 44)).length, 0);
  assert.equal(dueReminders(list, {}, at('2026-10-01', 10, 46)).length, 1);
  assert.equal(dueReminders(list, { [recitation.id]: 1 }, at('2026-10-01', 10, 46)).length, 0, 'never twice');
  assert.equal(dueReminders(list, {}, at('2026-10-01', 11, 1)).length, 0);
});

test('the background check may send tomorrow early, but not in the morning', () => {
  const list = buildReminders({ now: at('2026-09-30', 9), settings, context, days: 3 });
  const daily = (h) => dueReminders(list, {}, at('2026-09-30', h), { early: true }).filter((r) => r.id === 'daily|2026-10-01').length;
  assert.equal(daily(10), 0);
  assert.equal(daily(16), 1);
  assert.equal(dueReminders(list, {}, at('2026-09-30', 16)).filter((r) => r.id === 'daily|2026-10-01').length, 0);
});

test('calendar export has real dates only, in UTC, with alarms', () => {
  const events = timetableEvents(timetable, calendar);
  const lectures = events.filter((e) => e.title === 'CS1101S Lecture');
  assert.equal(lectures.length, 26, '13 weeks of two lectures, none on the recess, reading or holiday dates');
  assert.equal(events.filter((e) => e.title.startsWith('GEA1000 Tutorial')).length, 5);
  assert.equal(events.filter((e) => e.title.endsWith('exam')).length, 2);
  assert.equal(new Set(events.map((e) => e.uid)).size, events.length);
  const ics = buildCalendar(events, 0);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('DTSTART:20261121T050000Z'));
  assert.ok(ics.includes('TRIGGER:-PT15M'));
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
});

test('calendar text is escaped', () => {
  const ics = buildCalendar(taskEvents([{ id: '1', title: 'a;b,c\nEND:VEVENT', due: '2026-12-18T12:00' }]), 0);
  assert.ok(ics.includes('SUMMARY:Due: a\\;b\\,c\\nEND:VEVENT'));
  assert.equal(ics.match(/\r\nEND:VEVENT/g).length, 1);
});

test('backups round-trip and bad files are refused', () => {
  const state = { settings: { name: 'A' }, timetables: { x: timetable }, courses: {}, tasks: { t: { id: 't', title: 'Essay' } }, events: {}, places: {} };
  const restored = readBackup(JSON.stringify(createBackup(state, 0)));
  assert.deepEqual(restored.data.tasks, [{ id: 't', title: 'Essay' }]);
  assert.equal(restored.data.timetables[0].id, '2026-2027:1');
  assert.equal(restored.skipped, 0);
  for (const bad of ['', '{}', '[]', 'null', '{"app":"nus-tomorrow"}']) assert.throws(() => readBackup(bad), /backup/);
  assert.throws(() => readBackup('{"app":"nus-tomorrow","version":99,"data":{}}'), /newer version/);
  const messy = readBackup('{"app":"nus-tomorrow","version":1,"data":{"tasks":[{"id":"a","title":"ok"},{"id":"b"},null,5],"courses":[{"id":"c","code":"X"}]}}');
  assert.equal(messy.data.tasks.length, 1);
  assert.equal(messy.data.courses.length, 0);
  assert.equal(messy.skipped, 4);
});
