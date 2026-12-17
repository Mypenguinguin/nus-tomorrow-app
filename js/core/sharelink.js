// Reads NUSMods share links. NUSMods has used three formats, and all still appear in the wild:
//   v1  CS2030S=LEC:1,LAB:14B                                   class numbers
//   v2  CS2030S=LEC:(0);LAB:(5)                                 positions in the lesson list
//   v3  CS2030S=LEC:(1|WED|1000|1200|LT26|1_2_3);TUT:(...)      full lesson details
// Reference: website/src/utils/timetables/shareLinks.ts in nusmodifications/nusmods.

import { parseHHMM } from './dates.js';

export const LESSON_TYPES = {
  DLEC: 'Design Lecture',
  LAB: 'Laboratory',
  LEC: 'Lecture',
  PLAB: 'Packaged Laboratory',
  PLEC: 'Packaged Lecture',
  PTUT: 'Packaged Tutorial',
  REC: 'Recitation',
  SEC: 'Sectional Teaching',
  SEM: 'Seminar-Style Module Class',
  TUT: 'Tutorial',
  TUT2: 'Tutorial Type 2',
  TUT3: 'Tutorial Type 3',
  WS: 'Workshop',
};

const DAYS = {
  MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday', FRI: 'Friday', SAT: 'Saturday', SUN: 'Sunday',
};

const SEMESTER_PATHS = { 'sem-1': 1, 'sem-2': 2, 'st-i': 3, 'st-ii': 4 };

const MODULE_CODE = /^[A-Z]{1,8}\d{3,5}[A-Z0-9]{0,6}$/;
export const isModuleCode = (code) => MODULE_CODE.test(code);

export class ShareLinkError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ShareLinkError';
    this.code = code;
  }
}

/** Finds the link in pasted or shared text, which often has other words around it. */
function findUrl(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) throw new ShareLinkError('empty', 'Paste your NUSMods share link first.');
  const match = /(?:https?:\/\/)?(?:www\.|shorten\.)?nusmods\.com[^\s"'<>]*/i.exec(trimmed);
  if (!match) throw new ShareLinkError('not-nusmods', 'That is not a NUSMods link. It should start with nusmods.com/timetable.');
  const raw = /^https?:/i.test(match[0]) ? match[0] : `https://${match[0]}`;
  try {
    return new URL(raw);
  } catch {
    throw new ShareLinkError('not-nusmods', 'That link could not be read. Copy it again from NUSMods.');
  }
}

/** `1|WED|1000|1200|LT26|1_2_3` to lesson details, or null if malformed. */
export function parseLessonId(id) {
  const match = /^(.*)\|(MON|TUE|WED|THU|FRI|SAT|SUN)\|(\d{4})\|(\d{4})\|(.*)\|([0-9_-]+)$/.exec(id);
  if (!match) return null;
  return {
    classNo: match[1],
    day: DAYS[match[2]],
    start: parseHHMM(match[3]),
    end: parseHHMM(match[4]),
    venue: match[5],
    weeksKey: match[6],
  };
}

function parseConfig(value, { isTa, warnings, code }) {
  const picks = {};
  const add = (abbrev, entry) => {
    const lessonType = LESSON_TYPES[abbrev];
    if (!lessonType) {
      warnings.push(`${code}: lesson type "${abbrev}" is not recognised, so it was skipped.`);
      return;
    }
    (picks[lessonType] ||= []).push(...entry);
  };

  if (value.endsWith(')')) {
    for (const part of value.split(';')) {
      const match = /^([A-Z0-9]+):\((.*)\)$/.exec(part);
      if (!match) continue;
      const ids = match[2].split(',').filter(Boolean);
      add(match[1], ids.map((id) => {
        if (/^\d+$/.test(id)) return { kind: 'index', index: Number(id) };
        const details = parseLessonId(id);
        return details ? { kind: 'lesson', id, ...details } : { kind: 'unknown', id };
      }));
    }
  } else {
    for (const part of value.split(',')) {
      const at = part.indexOf(':');
      if (at < 1) continue;
      const classNo = part.slice(at + 1).trim();
      if (classNo) add(part.slice(0, at).trim(), [{ kind: 'class', classNo }]);
    }
    // A normal module has one group per lesson type, so a repeated type means the last one wins.
    if (!isTa) for (const type of Object.keys(picks)) picks[type] = picks[type].slice(-1);
  }
  return picks;
}

const formatOf = (value) => (!value.endsWith(')') ? 1 : value.includes('|') ? 3 : 2);

export function parseShareLink(text) {
  const url = findUrl(text);
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'shorten.nusmods.com') {
    throw new ShareLinkError('short-link', 'This is a shortened link, which other apps cannot read. Open it, then copy the full link from NUSMods.');
  }
  if (host !== 'nusmods.com') {
    throw new ShareLinkError('not-nusmods', 'That is not a NUSMods link. It should start with nusmods.com/timetable.');
  }

  const path = /^\/timetable\/(sem-1|sem-2|st-ii|st-i)(\/share)?\/?$/i.exec(url.pathname);
  if (!path) throw new ShareLinkError('not-share-link', 'That page is not a timetable. In NUSMods, open your timetable and choose Share/Sync.');
  if (!path[2]) {
    throw new ShareLinkError('not-share-link', 'That is the address of your own timetable page, which only you can see. In NUSMods, choose Share/Sync and copy that link instead.');
  }

  const warnings = [];
  const ta = new Set();
  const taConfigs = new Map();
  const taParam = url.searchParams.getAll('ta').pop() || '';
  if (taParam.endsWith(')')) {
    for (const part of taParam.split(/(?<=\)),/)) {
      const match = /^(.*?)\((.*)\)$/.exec(part);
      if (!match) continue;
      ta.add(match[1].toUpperCase());
      taConfigs.set(match[1].toUpperCase(), match[2]);
    }
  } else {
    taParam.split(',').filter(Boolean).forEach((code) => ta.add(code.toUpperCase()));
  }
  const hidden = new Set((url.searchParams.getAll('hidden').pop() || '').split(',').filter(Boolean).map((c) => c.toUpperCase()));

  const modules = new Map();
  let format = 1;
  const codes = [...new Set([...url.searchParams.keys()].filter((key) => key !== 'ta' && key !== 'hidden'))];
  for (const key of [...codes, ...[...taConfigs.keys()].filter((code) => !codes.includes(code))]) {
    const code = key.trim().toUpperCase();
    if (!isModuleCode(code)) {
      warnings.push('One part of the link is not a module code, so it was skipped.');
      continue;
    }
    const isTa = ta.has(code);
    const values = taConfigs.has(code) ? [taConfigs.get(code)] : url.searchParams.getAll(key);
    const picks = {};
    for (const value of values.filter(Boolean)) {
      format = Math.max(format, formatOf(value));
      Object.assign(picks, parseConfig(value, { isTa, warnings, code }));
    }
    modules.set(code, { code, picks, isTa, hidden: hidden.has(code) });
  }

  if (!modules.size) throw new ShareLinkError('no-modules', 'There are no modules in that link. Add some in NUSMods, then copy the link again.');
  return { semester: SEMESTER_PATHS[path[1].toLowerCase()], modules: [...modules.values()], format, warnings, url: url.href };
}
