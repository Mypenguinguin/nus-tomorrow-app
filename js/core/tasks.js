import { addDays, dateTimeToEpoch, diffDays, isDate, splitDateTime, weekday } from './dates.js';
import { componentPercent, weightOf } from './grades.js';

export const TASK_TYPES = ['Assignment', 'Quiz', 'Project', 'Presentation', 'Exam', 'Reminder'];
export const PRIORITIES = ['high', 'medium', 'low'];
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

export const isOverdue = (task, now) => {
  const due = dateTimeToEpoch(task.due);
  return !task.done && due !== null && due < now;
};

export function sortTasks(tasks) {
  return [...tasks].sort((a, b) =>
    (dateTimeToEpoch(a.due) ?? Infinity) - (dateTimeToEpoch(b.due) ?? Infinity)
    || (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1)
    || String(a.title).localeCompare(String(b.title)));
}

export function filterTasks(tasks, { code = '', status = 'open' } = {}) {
  return tasks.filter((task) =>
    (!code || (code === 'none' ? !task.code : task.code === code))
    && (status === 'all' || (status === 'done' ? task.done : !task.done)));
}

export function groupTasks(tasks, now, today) {
  const groups = { overdue: [], today: [], week: [], later: [], none: [], done: [] };
  for (const task of sortTasks(tasks)) {
    const due = splitDateTime(task.due);
    if (task.done) groups.done.push(task);
    else if (!due) groups.none.push(task);
    else if (isOverdue(task, now)) groups.overdue.push(task);
    else if (due.date === today) groups.today.push(task);
    else if (diffDays(today, due.date) < 7) groups.week.push(task);
    else groups.later.push(task);
  }
  groups.done.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  return groups;
}

const DAY_PREFIXES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TYPE_WORDS = [
  [/\bquiz(zes)?\b/i, 'Quiz'], [/\bproject\b/i, 'Project'], [/\b(presentation|present)\b/i, 'Presentation'],
  [/\b(assignment|homework|hw|pset|problem set|report|essay)\b/i, 'Assignment'], [/\b(exam|final|finals|midterm|midterms)\b/i, 'Exam'],
];

/**
 * Reads a one-line task such as "CS1231S problem set 5 fri 11:59pm !high".
 * Only words it recognises are removed from the title.
 */
export function parseQuickAdd(text, { today, codes = [] }) {
  let rest = ` ${String(text || '').trim()} `;
  const take = (pattern, use) => {
    const match = pattern.exec(rest);
    if (!match || use(match) === false) return;
    rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
  };
  const task = { title: '', code: '', type: 'Assignment', due: '', priority: 'medium' };

  take(/\s!(high|medium|med|low)(?=\s)/i, (m) => { task.priority = m[1].toLowerCase().replace(/^med$/, 'medium'); });

  for (const code of codes) {
    take(new RegExp(`\\s${code.replace(/[^A-Z0-9]/gi, '')}(?=\\s)`, 'i'), () => { task.code = code; });
    if (task.code) break;
  }

  let minutes = null;
  take(/\s(?:at\s+|by\s+)?(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)(?=\s)/i, (m) => {
    const hour = Number(m[1]);
    const mins = Number(m[2] || 0);
    if (hour < 1 || hour > 12 || mins > 59) return false;
    minutes = ((hour % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0)) * 60 + mins;
    return true;
  });
  if (minutes === null) {
    take(/\s(?:at\s+|by\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/, (m) => { minutes = Number(m[1]) * 60 + Number(m[2]); });
  }

  let date = null;
  take(/\s(?:by\s+|due\s+|on\s+)?(today|tonight|tomorrow|tmr)(?=\s)/i, (m) => {
    date = /^to(day|night)$/i.test(m[1]) ? today : addDays(today, 1);
  });
  if (!date) {
    take(new RegExp(`\\s(?:by\\s+|due\\s+|on\\s+)?(\\d{1,2})\\s?(${MONTHS.join('|')})[a-z]*(?=\\s)`, 'i'), (m) => {
      const month = String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0');
      const build = (year) => `${year}-${month}-${m[1].padStart(2, '0')}`;
      const year = Number(today.slice(0, 4));
      const candidate = build(year) < today ? build(year + 1) : build(year);
      if (!isDate(candidate)) return false;
      date = candidate;
      return true;
    });
  }
  if (!date) {
    take(/\s(?:by\s+|due\s+|on\s+|next\s+)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs?|rsday)?|fri(?:day)?|sat(?:urday)?)(?=\s)/i, (m) => {
      const target = DAY_PREFIXES.indexOf(m[1].slice(0, 3).toLowerCase());
      const gap = (target - weekday(today) + 7) % 7 || 7;
      date = addDays(today, gap);
    });
  }
  if (date || minutes !== null) {
    const at = minutes ?? 1439;
    task.due = `${date || today}T${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
  }

  task.title = rest.replace(/\s+/g, ' ').trim().replace(/^[a-z]/, (c) => c.toUpperCase());
  task.type = TYPE_WORDS.find(([pattern]) => pattern.test(task.title))?.[1] || (task.code ? 'Assignment' : 'Reminder');
  if (!task.title) task.title = task.code ? `${task.code} task` : '';
  return task;
}

/** Open tasks, ungraded assessments and exams in one list, soonest first. */
export function upcomingDeadlines({ tasks = [], courses = [], exams = [], now, days = 14, includeOverdue = true }) {
  const items = [];
  const withExam = new Set(exams.map((e) => e.courseId));
  for (const task of tasks) {
    const at = dateTimeToEpoch(task.due);
    if (task.done || at === null) continue;
    items.push({ kind: 'task', id: task.id, title: task.title, code: task.code, type: task.type, due: task.due, at, priority: task.priority, weight: null });
  }
  for (const course of courses) {
    for (const component of course.components || []) {
      const at = dateTimeToEpoch(component.due);
      if (at === null || componentPercent(component) !== null || component.status === 'submitted') continue;
      // The exam itself is already in the list, with its own date.
      if (component.type === 'Final exam' && withExam.has(course.id)) continue;
      items.push({ kind: 'component', id: component.id, courseId: course.id, title: component.name, code: course.code, type: component.type, due: component.due, at, weight: weightOf(component) });
    }
  }
  for (const exam of exams) {
    items.push({ kind: 'exam', id: exam.id, courseId: exam.courseId, title: `${exam.code} exam`, code: exam.code, type: 'Exam', due: exam.due, at: exam.at, weight: exam.weight ?? null });
  }
  const limit = now + days * 86400000;
  return items
    .filter((item) => item.at <= limit && (item.at >= now || (includeOverdue && item.kind === 'task')))
    .sort((a, b) => a.at - b.at);
}
