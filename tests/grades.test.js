import test from 'node:test';
import assert from 'node:assert/strict';
import {
  componentIssues, componentPercent, fmtRequired, impactOf, outcomeRange, parseWeights, progressSeries, requiredScore, simulate, summarise,
} from '../js/core/grades.js';

const example = [
  { id: 'a', name: 'Assignments', weight: 20, marks: 18, max: 20 },
  { id: 'm', name: 'Midterm', weight: 30, marks: 24, max: 30 },
  { id: 'f', name: 'Final', weight: 50, marks: null, max: 100 },
];

test('the worked example: 50% done, 42 points earned, 84% average', () => {
  const s = summarise(example);
  assert.equal(s.completedWeight, 50);
  assert.equal(s.earned, 42);
  assert.equal(s.average, 84);
  assert.equal(s.remainingWeight, 50);
  assert.equal(s.unassigned, 0);
  assert.equal(s.complete, false);
});

test('the worked target: 76% on the final for 80% overall', () => {
  const r = requiredScore(example, 80);
  assert.equal(r.status, 'possible');
  assert.equal(r.required, 76);
  assert.equal(requiredScore(example, 80, { focusId: 'f' }).required, 76);
});

test('ungraded work is never counted as zero', () => {
  assert.equal(componentPercent({ marks: '', max: 100 }), null);
  assert.equal(componentPercent({ marks: null, max: 100 }), null);
  assert.equal(componentPercent({ marks: 0, max: 100 }), 0, 'a real zero still counts');
  assert.equal(summarise([{ weight: 40, marks: '', max: 10 }]).average, null);
  assert.equal(summarise([{ weight: 40, marks: 0, max: 10 }, { weight: 60 }]).average, 0);
});

test('zero and invalid maximum marks', () => {
  for (const max of [0, -5, '', null, 'abc']) assert.equal(componentPercent({ marks: 5, max }), null, String(max));
  assert.equal(componentPercent({ marks: -1, max: 10 }), null);
  assert.deepEqual(componentIssues({ weight: 10, marks: 5, max: 0 }), ['Maximum marks must be more than zero.']);
  assert.deepEqual(componentIssues({ weight: -1, marks: -2, max: 10 }), ['Weight cannot be negative.', 'Marks cannot be negative.']);
  assert.deepEqual(componentIssues({ weight: 10, marks: '', max: 0 }), []);
});

test('weights that do not add up to 100%', () => {
  const over = summarise([...example, { id: 'x', weight: 10 }]);
  assert.equal(over.over, true);
  assert.equal(over.totalWeight, 110);
  assert.equal(requiredScore([...example, { id: 'x', weight: 10 }], 80).status, 'over-weight');
  const under = summarise(example.slice(0, 2));
  assert.equal(under.unassigned, 50);
  assert.equal(under.remainingWeight, 50);
  assert.equal(under.complete, false);
});

test('impossible, secured and finished targets', () => {
  const hard = requiredScore(example, 95);
  assert.equal(hard.status, 'impossible');
  assert.equal(hard.best, 92);
  assert.equal(requiredScore(example, 92).status, 'possible');
  assert.equal(requiredScore(example, 92).required, 100);
  assert.equal(requiredScore(example, 40).status, 'secured');
  const done = example.map((c) => ({ ...c, marks: c.marks ?? 80 }));
  assert.deepEqual(requiredScore(done, 80), { status: 'none-left', final: 82, reached: true });
  assert.equal(requiredScore(example, 'abc').status, 'invalid');
});

test('one component can be solved for with guesses for the rest', () => {
  const parts = [example[0], { ...example[1], marks: null }, example[2]];
  const open = requiredScore(parts, 80, { focusId: 'f' });
  assert.deepEqual(open.needsAssumption, ['m']);
  const guessed = requiredScore(parts, 80, { focusId: 'f', assumed: { m: 80 } });
  assert.equal(guessed.required, 76);
  assert.deepEqual(guessed.needsAssumption, []);
});

test('what-if results', () => {
  assert.equal(simulate(example, { f: 65 }).final, 74.5);
  assert.equal(simulate(example, { f: 85 }).final, 84.5);
  assert.deepEqual(simulate(example, {}).missing, ['f']);
  assert.deepEqual(outcomeRange(example), { worst: 42, best: 92 });
  assert.equal(impactOf(example[2], 10), 5);
});

test('no floating point noise', () => {
  const s = summarise([{ weight: 0.1, marks: 1, max: 3 }, { weight: 0.2, marks: 1, max: 3 }, { weight: 99.7, marks: 1, max: 3 }]);
  assert.equal(s.totalWeight, 100);
  assert.equal(s.over, false);
  assert.equal(fmtRequired(76), '76');
  assert.equal(fmtRequired(75.01), '75.1', 'rounds up so the advice is always enough');
});

test('progress follows the order work was graded', () => {
  const series = progressSeries([{ ...example[1], gradedOn: '2026-10-01' }, { ...example[0], gradedOn: '2026-09-01' }, example[2]]);
  assert.deepEqual(series.map((p) => p.name), ['Assignments', 'Midterm']);
  assert.deepEqual(series.map((p) => p.average), [90, 84]);
});

test('pasted weightings are read line by line', () => {
  const { items, unread } = parseWeights('- Quiz 1: 10%\n\nMidterm test (25%)\nProject \u2013 15.5\r\nFinal exam 50 %\nattendance');
  assert.deepEqual(items.map((i) => [i.name, i.weight, i.type]), [['Quiz 1', 10, 'Quiz'], ['Midterm test', 25, 'Midterm'], ['Project', 15.5, 'Project'], ['Final exam', 50, 'Final exam']]);
  assert.deepEqual(unread, ['attendance']);
  assert.deepEqual(parseWeights('Bonus 150%').items, [], 'a weight cannot be over 100%');
});
