// NUS grade point average.
// Source: NUS School of Computing faculty briefing, 14 July 2026 (grade table, GPA formula, S/U scheme).

export const GRADE_POINTS = {
  'A+': 5, A: 5, 'A-': 4.5, 'B+': 4, B: 3.5, 'B-': 3, 'C+': 2.5, C: 2, 'D+': 1.5, D: 1, F: 0,
};
export const LETTER_GRADES = Object.keys(GRADE_POINTS);

// Records that carry no grade point. `earns` says whether the units are obtained.
export const OTHER_GRADES = {
  S: { name: 'Satisfactory', earns: true },
  U: { name: 'Unsatisfactory', earns: false },
  CS: { name: 'Completed satisfactorily', earns: true },
  CU: { name: 'Completed unsatisfactorily', earns: false },
  EXE: { name: 'Exempted', earns: true },
  IC: { name: 'Incomplete', earns: false },
  IP: { name: 'In progress', earns: false },
  W: { name: 'Withdrawn', earns: false },
};

export const DEFAULT_POLICY = {
  // Lowest grade that becomes an S. The 2026 briefing says D. Older cohorts may have C.
  suMinimum: 'D',
  suUnitLimit: 32,
};

export const isLetterGrade = (grade) => Object.hasOwn(GRADE_POINTS, grade || '');
export const isPassFailBasis = (basis) => /satisf|pass|cs\s*\/\s*cu/i.test(basis || '');

/** How one module counts. Nothing is ever S/U'd unless the student marked it. */
export function classify(course, policy = DEFAULT_POLICY) {
  const units = Number(course.units) || 0;
  const grade = course.grade || '';
  if (!grade) return { status: 'pending', counts: false, units, earned: 0, shown: '' };
  if (!isLetterGrade(grade)) {
    const other = OTHER_GRADES[grade];
    return { status: 'ungraded', counts: false, units, earned: other?.earns ? units : 0, shown: grade };
  }
  const points = GRADE_POINTS[grade];
  if (course.su) {
    const satisfactory = points >= GRADE_POINTS[policy.suMinimum] && grade !== 'F';
    return { status: 'su', counts: false, units, earned: satisfactory ? units : 0, shown: satisfactory ? 'S' : 'U', points };
  }
  if (course.excluded) return { status: 'excluded', counts: false, units, earned: grade === 'F' ? 0 : units, shown: grade, points };
  return { status: 'graded', counts: true, units, earned: grade === 'F' ? 0 : units, shown: grade, points };
}

/** Two decimal places, half rounds up. */
export const roundGpa = (value) => Math.round((value + 1e-9) * 100) / 100;
export const fmtGpa = (value) => (value === null || value === undefined ? '–' : roundGpa(value).toFixed(2));

export function calculateGpa(courses, policy = DEFAULT_POLICY) {
  let points = 0;
  let units = 0;
  let earned = 0;
  let counted = 0;
  for (const course of courses) {
    const result = classify(course, policy);
    earned += result.earned;
    if (!result.counts || !result.units) continue;
    points += result.points * result.units;
    units += result.units;
    counted += 1;
  }
  return { gpa: units ? points / units : null, points, units, earned, counted };
}

const termKey = (c) => `${c.acadYear}:${c.semester}`;

/** Semester and cumulative GPA for each semester, oldest first. */
export function gpaHistory(courses, policy = DEFAULT_POLICY) {
  const terms = [...new Set(courses.map(termKey))].sort();
  const soFar = [];
  return terms.map((key) => {
    const inTerm = courses.filter((c) => termKey(c) === key);
    soFar.push(...inTerm);
    const [acadYear, semester] = key.split(':');
    return {
      key, acadYear, semester: Number(semester), courses: inTerm,
      ...calculateGpa(inTerm, policy),
      cumulative: calculateGpa(soFar, policy).gpa,
    };
  });
}

/**
 * Semester projection from official grades plus grades the student expects.
 * Returns no number until every module that counts has one or the other.
 */
export function projectGpa(courses, policy = DEFAULT_POLICY) {
  const relevant = courses.filter((c) => !c.excluded && !(isPassFailBasis(c.gradingBasis) && !isLetterGrade(c.grade)) && !(c.grade && !isLetterGrade(c.grade)));
  const missing = relevant.filter((c) => !c.grade && !isLetterGrade(c.expected));
  const filled = relevant.map((c) => ({ ...c, grade: c.grade || c.expected }));
  const result = calculateGpa(filled, policy);
  const ready = relevant.length > 0 && missing.length === 0 && result.gpa !== null;
  return { ready, missing, gpa: ready ? result.gpa : null, official: relevant.length > 0 && relevant.every((c) => c.grade) };
}

/** Average grade point needed over future units to reach a cumulative target. */
export function requiredGpa({ gpa, units, target, futureUnits }) {
  if (![gpa, units, target, futureUnits].every(Number.isFinite) || futureUnits <= 0 || units < 0) return { status: 'invalid' };
  const required = ((units + futureUnits) * target - units * gpa) / futureUnits;
  const status = required > 5 + 1e-9 ? 'impossible' : required <= 0 ? 'secured' : 'possible';
  return { status, required: Math.max(0, required), best: (units * gpa + futureUnits * 5) / (units + futureUnits) };
}

/** Cumulative GPA with and without S/U on one module, so the choice can be compared. */
export function suImpact(courses, courseId, policy = DEFAULT_POLICY) {
  const apply = (su) => calculateGpa(courses.map((c) => (c.id === courseId ? { ...c, su } : c)), policy).gpa;
  return { keep: apply(false), su: apply(true) };
}

export const suUnitsUsed = (courses) =>
  courses.filter((c) => c.su && isLetterGrade(c.grade)).reduce((sum, c) => sum + (Number(c.units) || 0), 0);

/** Number of modules at each letter grade, best first. */
export function gradeDistribution(courses) {
  return LETTER_GRADES.map((grade) => {
    const matching = courses.filter((c) => c.grade === grade && !c.su && !c.excluded);
    return { grade, count: matching.length, codes: matching.map((c) => c.code) };
  });
}
