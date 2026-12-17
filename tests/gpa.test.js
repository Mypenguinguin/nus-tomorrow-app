import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGpa, classify, DEFAULT_POLICY, fmtGpa, gpaHistory, gradeDistribution, isPassFailBasis, projectGpa, requiredGpa, roundGpa, suImpact, suUnitsUsed,
} from '../js/core/gpa.js';

const course = (code, grade, units = 4, extra = {}) => ({ id: code, code, grade, units, acadYear: '2026-2027', semester: 1, ...extra });

// Every number in the next three tests is from the NUS School of Computing briefing, 14 July 2026.
const briefing = [
  course('CS1101S', 'A'), course('CS1231S', 'B-'), course('ES1103', 'B-'), course('MA1521', 'B'), course('IS2101', 'D+'), course('GEA1000', 'S'),
];

test('NUS worked example: semester GPA 3.20', () => {
  const r = calculateGpa(briefing);
  assert.equal(r.units, 20);
  assert.equal(r.points, 64);
  assert.equal(fmtGpa(r.gpa), '3.20');
  assert.equal(r.earned, 24, 'an S still earns its units');
});

test('NUS worked example: cumulative GPA 3.60', () => {
  const first = Array.from({ length: 5 }, (_, i) => course(`X${i}`, 'B+', 4, { semester: 1 }));
  first.push(course('SU', 'S', 4, { semester: 1 }));
  const history = gpaHistory([...briefing.map((c) => ({ ...c, semester: 2 })), ...first]);
  assert.deepEqual(history.map((t) => fmtGpa(t.gpa)), ['4.00', '3.20']);
  assert.equal(fmtGpa(history[1].cumulative), '3.60');
});

test('NUS worked examples: average needed for a target GPA', () => {
  assert.equal(fmtGpa(requiredGpa({ gpa: 3.35, units: 142, target: 3.5, futureUnits: 20 }).required), '4.57');
  assert.equal(fmtGpa(requiredGpa({ gpa: 1.49, units: 40, target: 2, futureUnits: 20 }).required), '3.02');
  assert.equal(requiredGpa({ gpa: 3, units: 140, target: 4.5, futureUnits: 20 }).status, 'impossible');
  assert.equal(requiredGpa({ gpa: 5, units: 100, target: 2, futureUnits: 4 }).status, 'secured');
  assert.equal(requiredGpa({ gpa: 5, units: 100, target: 2, futureUnits: 0 }).status, 'invalid');
});

test('S/U removes a grade from the GPA only when the student marks it', () => {
  const list = [course('A', 'A'), course('B', 'C', 4, { suEligible: true })];
  assert.equal(calculateGpa(list).gpa, 3.5);
  const marked = list.map((c) => (c.id === 'B' ? { ...c, su: true } : c));
  assert.equal(calculateGpa(marked).gpa, 5);
  assert.equal(calculateGpa(marked).earned, 8);
  assert.equal(suUnitsUsed(marked), 4);
  assert.deepEqual(suImpact(list, 'B'), { keep: 3.5, su: 5 });
});

test('the lowest grade that becomes an S can be changed', () => {
  const d = course('B', 'D', 4, { su: true });
  assert.equal(classify(d).shown, 'S', '2026 rule: D and above');
  assert.equal(classify(d, { ...DEFAULT_POLICY, suMinimum: 'C' }).shown, 'U', 'older rule: C and above');
  assert.equal(classify(d, { ...DEFAULT_POLICY, suMinimum: 'C' }).earned, 0);
  assert.equal(classify(course('B', 'F', 4, { su: true })).shown, 'U');
});

test('F counts as zero, while CS, CU, W and excluded modules do not count', () => {
  assert.equal(calculateGpa([course('A', 'A'), course('B', 'F')]).gpa, 2.5);
  for (const grade of ['CS', 'CU', 'W', 'IP', 'EXE', 'S', 'U']) assert.equal(calculateGpa([course('A', 'A'), course('B', grade)]).gpa, 5, grade);
  assert.equal(calculateGpa([course('A', 'A'), course('B', 'D', 4, { excluded: true })]).gpa, 5);
});

test('units weight the average', () => {
  assert.equal(roundGpa(calculateGpa([course('A', 'A', 8), course('B', 'C', 4)]).gpa), 4);
  assert.equal(calculateGpa([]).gpa, null);
  assert.equal(calculateGpa([course('A', 'A', 0)]).gpa, null);
  assert.equal(fmtGpa(null), '–');
  assert.equal(roundGpa(3.455), 3.46);
});

test('no projected GPA until every module has a grade or an expectation', () => {
  const list = [course('A', 'A'), course('B', ''), course('C', '', 4, { expected: 'B+' }), course('D', '', 4, { gradingBasis: 'Completed Satisfactory/Unsatisfactory' })];
  const partial = projectGpa(list);
  assert.equal(partial.ready, false);
  assert.equal(partial.gpa, null);
  assert.deepEqual(partial.missing.map((c) => c.id), ['B']);
  const ready = projectGpa(list.map((c) => (c.id === 'B' ? { ...c, expected: 'B' } : c)));
  assert.equal(ready.ready, true);
  assert.equal(ready.official, false);
  assert.equal(fmtGpa(ready.gpa), '4.17');
  assert.equal(projectGpa([]).ready, false);
});

test('grading basis text from NUSMods', () => {
  assert.equal(isPassFailBasis('Graded'), false);
  assert.equal(isPassFailBasis('Completed Satisfactory/Unsatisfactory'), true);
  assert.equal(isPassFailBasis('Pass/Fail'), true);
  assert.equal(isPassFailBasis(undefined), false);
});

test('grade distribution leaves out S/U modules', () => {
  const d = gradeDistribution([course('A', 'A'), course('B', 'A'), course('C', 'A', 4, { su: true })]);
  assert.equal(d.find((g) => g.grade === 'A').count, 2);
});
