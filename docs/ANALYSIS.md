# Analysis of the original app, and the plan

Written on 17 December 2026, before any code was changed. The original app was five files: `index.html`, `app.js`,
`sw.js`, `manifest.json` and `icon.svg`. Every item marked **confirmed** was reproduced by running the app locally
or against the live NUSMods API.

## What the original app did

1. Read a share link and academic year from two text boxes, from `?share=` and `?year=`, or from a default written into `app.js`.
2. Fetched `https://api.nusmods.com/v2/<year>/modules/<CODE>.json` for each module, one after another, on every visit.
3. Kept lessons whose type and class number matched the link, then showed "Tomorrow" and a seven-day picker.
4. Offered a daily reminder that ran on a 30-second timer, plus a Periodic Background Sync handler in `sw.js`.

## Bugs found

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | High | **Teaching weeks were ignored.** Lessons were matched by weekday only. On 17 December, in the vacation, the app listed three classes "tomorrow". Recess week, reading week, exams, holidays and lessons that run only in some weeks were all wrong in the same way. | Confirmed |
| 2 | High | **Script injection through `?share=`.** The error path wrote the module code from the URL into `innerHTML`, so a crafted link could run code in the page. | Confirmed |
| 3 | High | **App updates never arrived.** The service worker served its cache first under a fixed name, so edits to `app.js` did not reach anyone who had already visited unless `sw.js` changed too. | Confirmed in code |
| 4 | High | **Background reminders described a different timetable.** `sw.js` had its own copy of the default link, with other groups (`REC:15D`, `TUT:24A`, `D60`) than `app.js` (`REC:11A`, `TUT:25B`, `D10`). It also ignored any link the user typed in. | Confirmed in code |
| 5 | High | **Reminders could not fire on Android Chrome.** It does not allow `new Notification()`; a notification must come from the service worker. | Known platform rule |
| 6 | Medium | **Nothing was saved.** The link, the reminder time and the "already reminded today" flag were lost on every reload, and the app was empty offline. | Confirmed |
| 7 | Medium | **Newer share links failed.** NUSMods has three link formats. Only the first was parsed. | Confirmed against NUSMods source |
| 8 | Medium | **Special-term links were read as Semester 1**, because only `sem-1` and `sem-2` were recognised. | Confirmed in code |
| 9 | Medium | **It could silently show last year's timetable.** If any module failed to load, the app retried the whole import with an earlier year. | Confirmed in code |
| 10 | Medium | **One failed module discarded the whole import.** | Confirmed in code |
| 11 | Low | Reminders had to be switched on again on every visit, even when permission was already granted. | Confirmed in code |
| 12 | Low | Dates used the device time zone, so "tomorrow" was wrong for anyone outside Singapore. | Confirmed in code |

**Performance.** Modules were fetched one at a time and nothing was reused between visits.

**Accessibility.** Day buttons were `<div>` elements, so a keyboard or screen reader could not use them. Status messages
were not announced, the active day was shown by colour alone, and there was no light theme.

**Privacy.** The default link in the public repository shows one person's class groups. It is kept, because it is how
the app was set up, but it is now only a suggestion on the first-run screen. See `js/config.js` to remove it.

## What the outside services support

**NUSMods.** There is no account-sync API, no calendar subscription, and no way for another site to read someone's
timetable. The `.ics` export is a one-off file. What is supported:

- *Published lesson data* can be refreshed automatically. Venue, time and week changes to the groups you already chose can be detected.
- *Your own changes* (a different tutorial group, an added module) are only in a new share link. The app therefore needs a quick re-import, with a preview of what changed.

**Citymapper.** Directions links are documented. The self-service routing API has closed, so the app links out and
never shows a Citymapper travel time.

**Notifications.** A static site cannot wake itself up. Dependable background alerts need Web Push, which needs a server.

## Where each rule or dataset came from

| Data | Source |
|---|---|
| Share-link formats, lesson weeks, semester start dates | `nusmodifications/nusmods` source (MIT) |
| Venue coordinates | `website/src/data/venues.json` in the same repository (MIT) |
| Public holidays for 2026 and 2027 | Ministry of Manpower, page dated 19 June 2026 |
| Grade points, GPA formula, S/U rules | NUS School of Computing faculty briefing, 14 July 2026 |
| Citymapper link format | Citymapper's "Launch Citymapper for Directions" page and developer blog post |

The NUS Registrar's own site refuses automated requests, so its calendar PDF could not be read directly. Semester dates
come from NUSMods, and agree with the recess, reading and exam dates quoted in search results for the NUS faculty calendars.

## Plan

The app stays a static site with no framework, no build step and no dependencies. It is deployed on GitHub Pages and
edited through the GitHub website, and a build step would break that.

1. **Foundation.** Split logic into small modules, store data in IndexedDB, and make all rules pure functions with tests.
2. **Interface.** Five sections, a sidebar on desktop and a bottom bar on mobile, light and dark themes.
3. **Integrations.** All three link formats, change detection, the academic calendar, venues and Citymapper.
4. **Academics.** Grade tracker, target calculator, what-if simulator and GPA.
5. **Productivity.** Tasks, exams, free time, study planning and reminders.
6. **Quality.** Automated tests, browser checks on desktop and mobile, and documentation.
