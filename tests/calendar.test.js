import test from 'node:test';
import assert from 'node:assert/strict';
import { createCalendar, estimateStart, guessAcadYear, parseRemoteCalendar } from '../js/core/calendar.js';
import { PUBLIC_HOLIDAYS, SEMESTER_STARTS } from '../js/data/calendar.data.js';
import { fromEpoch, toEpoch, fmtTime, fmtRange, fmtDuration, relativeDay, isDate, fmtUntil } from '../js/core/dates.js';

const cal = createCalendar({ semesters: SEMESTER_STARTS, holidays: PUBLIC_HOLIDAYS });
const label = (date) => { const i = cal.info(date); return `${i.semester} ${i.label}`; };

test('dates use Singapore time whatever the device time zone', () => {
  assert.deepEqual(fromEpoch(Date.parse('2026-12-17T16:30:00Z')), { date: '2026-12-18', minutes: 30, epoch: Date.parse('2026-12-17T16:30:00Z') });
  assert.equal(toEpoch('2026-12-18', 30), Date.parse('2026-12-17T16:30:00Z'));
});

test('time formatting', () => {
  assert.equal(fmtTime(0), '12 am');
  assert.equal(fmtTime(810), '1:30 pm');
  assert.equal(fmtRange(600, 720), '10 am to 12 pm');
  assert.equal(fmtRange(840, 960), '2 to 4 pm');
  assert.equal(fmtDuration(95), '1 h 35 min');
  assert.equal(fmtUntil(45), 'in 45 min');
  assert.equal(fmtUntil(1440 * 3), 'in 3 days');
  assert.equal(relativeDay('2026-12-18', '2026-12-17'), 'Tomorrow');
  assert.equal(isDate('2026-02-30'), false);
});

test('Semester 1 AY2026/27 weeks', () => {
  assert.equal(label('2026-08-05'), '1 Orientation week');
  assert.equal(label('2026-08-10'), '1 Week 1');
  assert.equal(label('2026-09-18'), '1 Week 6');
  assert.equal(label('2026-09-19'), '1 Recess week');
  assert.equal(label('2026-09-27'), '1 Recess week');
  assert.equal(label('2026-09-28'), '1 Week 7');
  assert.equal(label('2026-11-13'), '1 Week 13');
  assert.equal(label('2026-11-14'), '1 Reading week');
  assert.equal(label('2026-11-20'), '1 Reading week');
  assert.equal(label('2026-11-21'), '1 Exam week 1');
  assert.equal(label('2026-12-05'), '1 Exam week 2');
  assert.equal(label('2026-12-06'), '1 Vacation');
  assert.equal(label('2026-12-17'), '1 Vacation');
});

test('Semester 2 AY2026/27 matches the published recess, reading and exam dates', () => {
  assert.equal(label('2027-01-11'), '2 Week 1');
  assert.equal(label('2027-02-20'), '2 Recess week');
  assert.equal(label('2027-02-28'), '2 Recess week');
  assert.equal(label('2027-03-01'), '2 Week 7');
  assert.equal(label('2027-04-17'), '2 Reading week');
  assert.equal(label('2027-04-23'), '2 Reading week');
  assert.equal(label('2027-04-24'), '2 Exam week 1');
  assert.equal(label('2027-05-08'), '2 Exam week 2');
  assert.equal(label('2027-05-09'), '2 Vacation');
  assert.equal(label('2027-05-10'), '3 Week 1');
  assert.equal(label('2027-06-21'), '4 Week 1');
  assert.equal(label('2027-08-01'), '4 Week 6');
  assert.equal(label('2027-08-02'), '1 Orientation week');
});

test('teaching week numbers skip recess, reading and exam weeks', () => {
  assert.equal(cal.teachingWeek('2026-2027', 1, '2026-09-23'), null);
  assert.equal(cal.teachingWeek('2026-2027', 1, '2026-09-29'), 7);
  assert.equal(cal.teachingWeek('2026-2027', 1, '2026-11-12'), 13);
  assert.equal(cal.teachingWeek('2026-2027', 1, '2026-11-18'), null);
  assert.equal(cal.teachingWeek('2026-2027', 1, '2026-12-17'), null);
  assert.equal(cal.teachingWeek('2026-2027', 2, '2026-12-17'), null);
  assert.equal(cal.mondayOfWeek('2026-2027', 1, 7), '2026-09-28');
});

test('the estimate agrees with every published year', () => {
  for (const [ay, terms] of Object.entries(SEMESTER_STARTS)) {
    for (const [semester, start] of Object.entries(terms)) assert.equal(estimateStart(ay, Number(semester)), start, `${ay} ${semester}`);
  }
});

test('unknown years are marked as estimated and user dates win', () => {
  assert.equal(cal.semesterStart('2030-2031', 1).source, 'estimated');
  assert.equal(cal.semesterStart('2026-2027', 1).source, 'published');
  const custom = createCalendar({ semesters: SEMESTER_STARTS, overrides: { '2026-2027': { 2: '2027-01-20' } } });
  assert.deepEqual(custom.semesterStart('2026-2027', 2), { start: '2027-01-18', source: 'custom' });
});

test('next semester during the vacation', () => {
  const next = cal.nextSemester('2026-12-17');
  assert.equal(next.semester, 2);
  assert.equal(next.start, '2027-01-11');
  assert.equal(next.days, 25);
});

test('the remote calendar is validated', () => {
  const parsed = parseRemoteCalendar({
    '2027/2028': { 1: { start: [2027, 8, 9] }, 2: { start: [1999, 1, 1] }, 3: { start: 'x' } },
    nonsense: { 1: { start: [2027, 8, 9] } },
  });
  assert.deepEqual(parsed, { '2027-2028': { 1: '2027-08-09' } });
  assert.deepEqual(parseRemoteCalendar(null), {});
});

test('academic year guess', () => {
  assert.equal(guessAcadYear('2026-12-17'), '2026-2027');
  assert.equal(guessAcadYear('2027-02-01'), '2026-2027');
  assert.equal(guessAcadYear('2027-07-20'), '2027-2028');
});
