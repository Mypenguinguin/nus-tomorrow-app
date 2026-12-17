// Settings for whoever hosts this app.

// Suggested on the first-run screen so setup is one tap. This file is public, and the
// link shows your class groups: set it to '' if you would rather paste it each time.
export const DEFAULT_SHARE_LINK =
  'https://nusmods.com/timetable/sem-1/share?CS1101S=REC:11A,TUT:04A,LEC:1&CS1231S=TUT:25B,LEC:2&GEA1000=TUT:D10&MA1521=LEC:1&MA1522=LEC:2';

export const NUSMODS_API = 'https://api.nusmods.com/v2';

// Newer semester dates are picked up from here, so the app keeps working next year
// without a code change. If it cannot be reached, the dates bundled with the app are used.
export const REMOTE_CALENDAR_URL =
  'https://raw.githubusercontent.com/nusmodifications/nusmods/master/packages/nusmods-academic-calendar/academic-calendar.json';

// How often published lesson data is checked again when the app is opened.
export const AUTO_REFRESH_HOURS = 6;
