import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES } from './fixtures/modules.js';
import { createCalendar } from '../js/core/calendar.js';
import { PUBLIC_HOLIDAYS, SEMESTER_STARTS } from '../js/data/calendar.data.js';
import { parseShareLink } from '../js/core/sharelink.js';
import {
  buildModule, daySchedule, describeChange, describeWeeks, diffTimetables, findClashes, nextUp, refreshTimetable, resolvePicks,
} from '../js/core/timetable.js';
import { toEpoch } from '../js/core/dates.js';

const calendar = createCalendar({ semesters: SEMESTER_STARTS, holidays: PUBLIC_HOLIDAYS });
const V1 = 'https://nusmods.com/timetable/sem-1/share?CS1101S=REC:11A,TUT:04A,LEC:1&CS1231S=TUT:25B,LEC:2&GEA1000=TUT:D10&MA1521=LEC:1&MA1522=LEC:2';

function importLink(url, data = MODULES) {
  const link = parseShareLink(url);
  const modules = link.modules.map((m) => {
    const published = data[m.code].semesterData.find((s) => s.semester === link.semester)?.timetable || [];
    const { groups } = resolvePicks(published, m.picks, m.isTa);
    return buildModule(data[m.code], link.semester, { groups, hidden: m.hidden, isTa: m.isTa });
  });
  return { id: `2026-2027:${link.semester}`, acadYear: '2026-2027', semester: link.semester, modules };
}
const clone = (value) => JSON.parse(JSON.stringify(value));
const timetable = importLink(V1);
const on = (date, extra = {}) => daySchedule(date, { timetables: [timetable], calendar, ...extra });
const codes = (day) => day.items.map((i) => `${i.code} ${i.kind === 'exam' ? 'exam' : i.lessonType}`);

test('import picks exactly the groups in the link', () => {
  const cs = timetable.modules[0];
  assert.equal(cs.title, 'Programming Methodology');
  assert.equal(cs.units, 4);
  assert.equal(cs.suEligible, true);
  assert.equal(cs.lessons.length, 4);
  assert.deepEqual([...new Set(cs.lessons.map((l) => `${l.lessonType} ${l.classNo}`))].sort(), ['Lecture 1', 'Recitation 11A', 'Tutorial 04A']);
});

test('a normal teaching Thursday', () => {
  assert.deepEqual(codes(on('2026-10-01')), ['CS1101S Recitation', 'CS1231S Lecture', 'GEA1000 Tutorial']);
});

test('lessons only appear in their own weeks', () => {
  assert.deepEqual(codes(on('2026-08-13')), ['CS1231S Lecture'], 'week 1 has no recitation or GEA tutorial');
  assert.deepEqual(codes(on('2026-10-08')), ['CS1101S Recitation', 'CS1231S Lecture'], 'GEA1000 skips even weeks');
});

test('no classes in recess week, reading week or the vacation', () => {
  for (const date of ['2026-09-24', '2026-11-19', '2026-12-18', '2027-01-14']) assert.deepEqual(codes(on(date)), [], date);
});

test('public holidays and personal no-class days cancel lessons', () => {
  const deepavali = on('2026-11-09');
  assert.deepEqual(deepavali.items, []);
  assert.equal(deepavali.holiday, 'Deepavali (in lieu)');
  assert.equal(deepavali.cancelled.length, 3);
  const custom = createCalendar({ semesters: SEMESTER_STARTS, noClassDates: { '2026-10-01': 'Well-being day' } });
  assert.equal(daySchedule('2026-10-01', { timetables: [timetable], calendar: custom }).items.length, 0);
});

test('an exam date the student corrected is used everywhere', () => {
  const exams = [{ timetableId: timetable.id, code: 'GEA1000', title: 'x', at: Date.parse('2026-11-22T10:00:00+08:00'), minutes: 60, venue: 'MPSH1' }];
  const day = (date) => daySchedule(date, { timetables: [timetable], exams, calendar }).items;
  assert.deepEqual(day('2026-11-21'), []);
  assert.deepEqual(day('2026-11-22').map((i) => [i.kind, i.start, i.end, i.venue]), [['exam', 600, 660, 'MPSH1']]);
});

test('exams show on their Singapore date and time', () => {
  const [exam] = on('2026-11-21').items;
  assert.equal(exam.kind, 'exam');
  assert.equal(exam.code, 'GEA1000');
  assert.equal(exam.start, 13 * 60);
  assert.equal(exam.end, 14 * 60 + 30);
});

test('date-range lessons count weeks from their own start date', () => {
  const data = MODULES.GE3247;
  const published = data.semesterData[0].timetable;
  const { groups } = resolvePicks(published, { Tutorial: [{ kind: 'class', classNo: published[0].classNo }] });
  const tt = { id: 'x', acadYear: '2026-2027', semester: data.semesterData[0].semester, modules: [buildModule(data, data.semesterData[0].semester, { groups })] };
  const runs = ['2027-01-25', '2027-02-01', '2027-02-08', '2027-03-01', '2027-03-15', '2027-03-29', '2027-04-12'].filter((d) => daySchedule(d, { timetables: [tt], calendar }).items.length);
  assert.deepEqual(runs, ['2027-01-25', '2027-03-01', '2027-03-15', '2027-03-29', '2027-04-12'], '8 February is a public holiday');
});

test('current and next lesson', () => {
  const context = { timetables: [timetable], calendar };
  const during = nextUp(toEpoch('2026-10-01', 11 * 60 + 30), context);
  assert.equal(during.current.code, 'CS1101S');
  assert.equal(during.next.code, 'CS1231S');
  const beforeRecess = nextUp(toEpoch('2026-09-18', 19 * 60), context);
  assert.equal(beforeRecess.next.date, '2026-09-28', 'skips recess week');
  assert.equal(nextUp(toEpoch('2026-12-17', 600), context).next, null);
});

test('clashes are found with the dates they happen on', () => {
  assert.deepEqual(findClashes(timetable, calendar), []);
  const clashing = clone(timetable);
  clashing.modules[0].lessons.push({ lessonType: 'Laboratory', classNo: '9', day: 'Thursday', start: 930, end: 990, venue: 'LT1', weeks: [3, 4] });
  const clashes = findClashes(clashing, calendar);
  assert.equal(clashes.length, 1);
  assert.deepEqual(clashes[0].dates, ['2026-08-27']);
});

test('personal events appear and overlaps are flagged', () => {
  const events = [{ id: 'e1', title: 'Gym', date: '2026-09-24', start: 690, end: 750, repeat: 'weekly', until: '2026-10-08' }];
  const day = on('2026-10-01', { events });
  assert.equal(day.items.filter((i) => i.conflict).length, 3);
  assert.equal(on('2026-10-15', { events }).items.some((i) => i.title === 'Gym'), false);
});

test('a moved tutorial group is described in plain words', () => {
  const after = importLink(V1.replace('TUT:25B', 'TUT:24A').replace('REC:11A', 'REC:15D'));
  const changes = diffTimetables(timetable, after);
  assert.equal(changes.length, 2);
  const text = changes.map(describeChange).map((c) => `${c.title} | ${c.detail}`);
  assert.ok(text.includes('CS1101S recitation: group 11A to 15D | Thu 11 am → Thu 3 pm'), text.join('\n'));
  assert.ok(text.includes('CS1231S tutorial: group 25B to 24A | Fri 4 pm → Fri 2 pm'), text.join('\n'));
});

test('added and removed modules', () => {
  const after = importLink('https://nusmods.com/timetable/sem-1/share?CS1101S=REC:11A,TUT:04A,LEC:1&MA1521=LEC:1&MA1522=LEC:2&GEA1000=TUT:D10');
  assert.deepEqual(diffTimetables(timetable, after).map((c) => [c.kind, c.code]), [['module-removed', 'CS1231S']]);
  assert.deepEqual(diffTimetables(after, timetable).map((c) => [c.kind, c.code]), [['module-added', 'CS1231S']]);
});

test('refresh finds venue, time, week and exam changes', () => {
  const data = clone(MODULES);
  const term = (code) => data[code].semesterData.find((s) => s.semester === 1);
  term('CS1101S').timetable.find((l) => l.classNo === '11A').venue = 'COM3-01-25';
  Object.assign(term('CS1231S').timetable.find((l) => l.classNo === '25B'), { day: 'Thursday', startTime: '1600', endTime: '1800' });
  term('GEA1000').timetable.find((l) => l.classNo === 'D10').weeks = [4, 6, 8, 10, 12];
  term('MA1521').examDate = '2026-11-24T01:00:00.000Z';
  const { timetable: next, failed } = refreshTimetable(timetable, data, 123);
  assert.deepEqual(failed, []);
  assert.equal(next.checkedAt, 123);
  const changes = diffTimetables(timetable, next);
  assert.deepEqual(changes.map((c) => `${c.code} ${c.kind}`).sort(), ['CS1101S venue', 'CS1231S time', 'GEA1000 weeks', 'MA1521 exam']);
  const text = changes.map((c) => { const d = describeChange(c); return `${d.title} | ${d.detail}`; });
  assert.ok(text.includes('CS1101S recitation: new venue | Thu 11 am: venue not set → COM3-01-25'), text.join('\n'));
  assert.ok(text.includes('CS1231S tutorial: new time | Fri 4 pm → Thu 4 pm'), text.join('\n'));
});

test('refresh with nothing new reports nothing', () => {
  assert.deepEqual(diffTimetables(timetable, refreshTimetable(timetable, MODULES, 1).timetable), []);
});

test('a failed or withdrawn module keeps its last known lessons', () => {
  const data = clone(MODULES);
  delete data.MA1521;
  data.CS1231S.semesterData[0].timetable = data.CS1231S.semesterData[0].timetable.filter((l) => l.classNo !== '25B');
  const { timetable: next, failed } = refreshTimetable(timetable, data, 5);
  assert.deepEqual(failed, ['MA1521']);
  assert.equal(next.modules.find((m) => m.code === 'MA1521').lessons.length, 2);
  const cs = next.modules.find((m) => m.code === 'CS1231S');
  assert.equal(cs.lessons.length, 3);
  assert.deepEqual(cs.missing, ['Tutorial']);
  const offline = refreshTimetable({ ...timetable, checkedAt: 7 }, {}, 99).timetable;
  assert.equal(offline.checkedAt, 7, 'the last successful check is not overwritten');
  assert.deepEqual(offline.modules, timetable.modules);
});

test('groups that are not published are reported', () => {
  const published = MODULES.CS1101S.semesterData[0].timetable;
  const { groups, problems } = resolvePicks(published, { Tutorial: [{ kind: 'class', classNo: '99Z' }], Lecture: [{ kind: 'class', classNo: '1' }] });
  assert.deepEqual(Object.keys(groups), ['Lecture']);
  assert.deepEqual(problems, [{ lessonType: 'Tutorial', classNo: '99Z', reason: 'not-published' }]);
});

test('position links are only trusted when they match a whole group', () => {
  const published = MODULES.CS1231S.semesterData[0].timetable;
  const lectures = published.flatMap((l, i) => (l.lessonType === 'Lecture' ? [i] : []));
  const pick = (ids) => resolvePicks(published, { Lecture: ids.map((index) => ({ kind: 'index', index })) });
  assert.deepEqual(pick(lectures).groups, { Lecture: { classNos: ['2'] } });
  assert.equal(pick(lectures.slice(0, 1)).problems[0].reason, 'ambiguous');
});

test('teaching assistants keep only the sessions they chose', () => {
  const link = 'https://nusmods.com/timetable/sem-1/share?CS1231S=TUT:(24A|FRI|1400|1600|COM1-0201|3_4_5_6_7_8_9_10_11_12_13,25B|FRI|1600|1800|COM1-0203|3_4_5_6_7_8_9_10_11_12_13);LEC:(2|THU|1200|1400|E-Learn_C|1_2_3_4_5_6_7_8_9_10_11_12_13)&ta=CS1231S';
  const tt = importLink(link);
  assert.equal(tt.modules[0].lessons.length, 3);
  assert.equal(tt.modules[0].lessons.filter((l) => l.lessonType === 'Lecture').length, 1);
  assert.equal(refreshTimetable(tt, MODULES, 1).timetable.modules[0].lessons.length, 3);
  assert.equal(daySchedule('2026-11-26', { timetables: [tt], calendar }).items.length, 0, 'assistants do not sit the exam');
});

test('week descriptions', () => {
  assert.equal(describeWeeks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]), 'Every week');
  assert.equal(describeWeeks([3, 5, 7, 9, 11]), 'Odd weeks');
  assert.equal(describeWeeks([2, 3, 4, 7, 9, 10]), 'Weeks 2 to 4, 7, 9, 10');
  assert.equal(describeWeeks({ start: '2027-03-23', end: '2027-03-23' }), '23 Mar only');
});
