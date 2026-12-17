// Assessment maths. Percentages here describe marks entered by the student.
// They are never converted to a letter grade, because NUS modules may be moderated.

export const COMPONENT_TYPES = [
  'Assignment', 'Quiz', 'Midterm', 'Final exam', 'Project', 'Presentation', 'Tutorial', 'Participation', 'Lab', 'Other',
];

const EPSILON = 1e-9;
const num = (value) => (value === '' || value === null || value === undefined ? null : Number(value));
const clean = (value) => Math.round(value * 1e6) / 1e6;

/** Percentage for one component, or null when there is no usable mark. */
export function componentPercent(component) {
  const marks = num(component.marks);
  const max = num(component.max);
  if (marks === null || max === null || !Number.isFinite(marks) || !Number.isFinite(max) || max <= 0 || marks < 0) return null;
  return clean((marks / max) * 100);
}

export const weightOf = (component) => {
  const weight = num(component.weight);
  return Number.isFinite(weight) && weight > 0 ? weight : 0;
};

/** Problems with one component that the student should see. */
export function componentIssues(component) {
  const issues = [];
  const marks = num(component.marks);
  const max = num(component.max);
  const weight = num(component.weight);
  if (weight !== null && (!Number.isFinite(weight) || weight < 0)) issues.push('Weight cannot be negative.');
  if (weight > 100) issues.push('Weight cannot be more than 100%.');
  if (marks !== null && !Number.isFinite(marks)) issues.push('Marks must be a number.');
  if (marks !== null && marks < 0) issues.push('Marks cannot be negative.');
  if (marks !== null && (max === null || !(max > 0))) issues.push('Maximum marks must be more than zero.');
  return issues;
}

export function summarise(components = []) {
  let totalWeight = 0;
  let completedWeight = 0;
  let earned = 0;
  let gradedCount = 0;
  let aboveMax = false;
  for (const component of components) {
    const weight = weightOf(component);
    const percent = componentPercent(component);
    totalWeight += weight;
    if (percent === null) continue;
    gradedCount += 1;
    completedWeight += weight;
    earned += (percent / 100) * weight;
    if (percent > 100) aboveMax = true;
  }
  totalWeight = clean(totalWeight);
  completedWeight = clean(completedWeight);
  earned = clean(earned);
  const over = totalWeight > 100 + EPSILON;
  const unassigned = over ? 0 : clean(100 - totalWeight);
  return {
    count: components.length,
    gradedCount,
    totalWeight,
    completedWeight,
    earned,
    average: completedWeight > 0 ? clean((earned / completedWeight) * 100) : null,
    remainingWeight: clean(Math.max(0, (over ? totalWeight : 100) - completedWeight)),
    unassigned,
    over,
    aboveMax,
    complete: components.length > 0 && !over && unassigned < EPSILON && gradedCount === components.length,
  };
}

/**
 * What is needed on the remaining assessments to reach a target overall percentage.
 * With `focusId`, the other ungraded components use `assumed[id]` percentages.
 */
export function requiredScore(components, target, { focusId = null, assumed = {} } = {}) {
  const goal = num(target);
  if (goal === null || !Number.isFinite(goal) || goal < 0) return { status: 'invalid' };
  const summary = summarise(components);
  if (summary.over) return { status: 'over-weight', totalWeight: summary.totalWeight };

  let have = summary.earned;
  let weight = summary.remainingWeight;
  const needsAssumption = [];
  if (focusId) {
    const focus = components.find((c) => c.id === focusId);
    if (!focus) return { status: 'invalid' };
    weight = weightOf(focus);
    for (const component of components) {
      if (component.id === focusId || componentPercent(component) !== null) continue;
      const guess = num(assumed[component.id]);
      if (guess === null) needsAssumption.push(component.id);
      else have += (guess / 100) * weightOf(component);
    }
    if (summary.unassigned > EPSILON) needsAssumption.push('unassigned');
  }
  if (weight <= EPSILON) {
    return { status: 'none-left', final: clean(have), reached: have >= goal - EPSILON };
  }
  const required = clean(((goal - have) / weight) * 100);
  const best = clean(have + weight);
  let status = 'possible';
  if (required <= EPSILON) status = 'secured';
  else if (required > 100 + EPSILON) status = 'impossible';
  return { status, required: Math.max(0, required), weight, have: clean(have), best, target: goal, needsAssumption };
}

/** Overall result if ungraded components get these percentages. */
export function simulate(components, predictions = {}) {
  let final = 0;
  const missing = [];
  for (const component of components) {
    const actual = componentPercent(component);
    const guess = num(predictions[component.id]);
    const percent = actual ?? (Number.isFinite(guess) ? guess : null);
    if (percent === null) {
      missing.push(component.id);
      continue;
    }
    final += (percent / 100) * weightOf(component);
  }
  return { final: clean(final), missing };
}

/** Lowest and highest possible overall results from here. */
export function outcomeRange(components) {
  const { earned, remainingWeight } = summarise(components);
  return { worst: earned, best: clean(earned + remainingWeight) };
}

/** How many overall points a change in one component is worth. */
export const impactOf = (component, percentagePoints = 10) => clean((weightOf(component) * percentagePoints) / 100);

/** Running average over completed components, oldest first, for the progress chart. */
export function progressSeries(components) {
  const graded = components
    .map((component, order) => ({ component, order, percent: componentPercent(component), date: component.gradedOn || (component.due || '').slice(0, 10) }))
    .filter((entry) => entry.percent !== null && weightOf(entry.component) > 0)
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.order - b.order);
  let earned = 0;
  let weight = 0;
  return graded.map(({ component, percent, date }) => {
    weight += weightOf(component);
    earned += (percent / 100) * weightOf(component);
    return { id: component.id, name: component.name, date, percent, average: clean((earned / weight) * 100), weight: clean(weight) };
  });
}

export function fmtNumber(value, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  const factor = 10 ** digits;
  return String(Math.round((value + Number.EPSILON) * factor) / factor);
}

/** Rounds up, so that following the advice is always enough to reach the target. */
export function fmtRequired(value) {
  return String(Math.ceil((value - 1e-6) * 10) / 10);
}

const TYPE_HINTS = [
  [/mid-?\s?term/i, 'Midterm'], [/final|exam/i, 'Final exam'], [/quiz|test/i, 'Quiz'], [/present/i, 'Presentation'], [/project/i, 'Project'],
  [/lab|practical/i, 'Lab'], [/participation|attendance/i, 'Participation'], [/tutorial/i, 'Tutorial'], [/assignment|homework|essay|report|mission|pset|problem/i, 'Assignment'],
];
export const guessType = (name) => TYPE_HINTS.find(([pattern]) => pattern.test(name))?.[1] || 'Other';

/** Reads pasted weightings, one per line, such as "Midterm 30%" or "Quiz 1: 5". */
export function parseWeights(text) {
  const items = [];
  const unread = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const match = /^(.*?)[\s:,\-–—(\t]+(\d+(?:\.\d+)?)\s*%?\s*\)?$/.exec(line);
    const weight = match ? Number(match[2]) : NaN;
    const name = match ? match[1].replace(/^[-*•\s]+/, '').trim() : '';
    if (!name || !(weight >= 0 && weight <= 100)) unread.push(line);
    else items.push({ name, weight, type: guessType(name) });
  }
  return { items, unread };
}
