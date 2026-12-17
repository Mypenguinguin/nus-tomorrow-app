// First Monday of Week 1 for each semester.
// Source: NUSMods academic calendar (MIT licence, (c) NUSModifications).
// 1 and 2 are the main semesters, 3 and 4 are Special Terms I and II.
export const SEMESTER_STARTS = {
  '2022-2023': { 1: '2022-08-08', 2: '2023-01-09', 3: '2023-05-08', 4: '2023-06-19' },
  '2023-2024': { 1: '2023-08-14', 2: '2024-01-15', 3: '2024-05-13', 4: '2024-06-24' },
  '2024-2025': { 1: '2024-08-12', 2: '2025-01-13', 3: '2025-05-12', 4: '2025-06-23' },
  '2025-2026': { 1: '2025-08-11', 2: '2026-01-12', 3: '2026-05-11', 4: '2026-06-22' },
  '2026-2027': { 1: '2026-08-10', 2: '2027-01-11', 3: '2027-05-10', 4: '2027-06-21' },
};

// Source: Ministry of Manpower public holiday list, page dated 19 June 2026.
// Includes the Monday off when a holiday falls on a Sunday.
export const PUBLIC_HOLIDAYS = {
  '2025-08-09': 'National Day',
  '2025-10-20': 'Deepavali',
  '2025-12-25': 'Christmas Day',
  '2026-01-01': "New Year's Day",
  '2026-02-17': 'Chinese New Year',
  '2026-02-18': 'Chinese New Year',
  '2026-03-21': 'Hari Raya Puasa',
  '2026-04-03': 'Good Friday',
  '2026-05-01': 'Labour Day',
  '2026-05-27': 'Hari Raya Haji',
  '2026-05-31': 'Vesak Day',
  '2026-06-01': 'Vesak Day (in lieu)',
  '2026-08-09': 'National Day',
  '2026-08-10': 'National Day (in lieu)',
  '2026-11-08': 'Deepavali',
  '2026-11-09': 'Deepavali (in lieu)',
  '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day",
  '2027-02-06': 'Chinese New Year',
  '2027-02-07': 'Chinese New Year',
  '2027-02-08': 'Chinese New Year (in lieu)',
  '2027-03-10': 'Hari Raya Puasa',
  '2027-03-26': 'Good Friday',
  '2027-05-01': 'Labour Day',
  '2027-05-17': 'Hari Raya Haji',
  '2027-05-20': 'Vesak Day',
  '2027-08-09': 'National Day',
  '2027-10-28': 'Deepavali',
  '2027-12-25': 'Christmas Day',
};
