# NUS Tomorrow

A daily companion for NUS students: your next class, the day ahead, grades, GPA, deadlines and exam planning in one place.
It imports your timetable from a NUSMods share link, works offline, and keeps everything on your own device.

It is a static site. There is no framework, build step, account or server.

## Get started

1. In NUSMods, open your timetable, choose **Share/Sync** and copy the link.
2. In the app, choose **Import from NUSMods**, paste the link, check the preview and save.
3. Optional: in **Settings**, add your name, a starting place such as your hall, and reminders.

To install it, use **Install** in Settings, or your browser's "Add to Home Screen".

## Android app

[Download NUS Tomorrow for Android](https://mypenguinguin.github.io/nus-tomorrow-app/download/NUS-Tomorrow.apk) (Android 8 or later).
Open the file on your phone and allow installs from your browser when asked. The app is not on Google Play.

The app shows the live website, so it updates itself whenever the site changes, and it works offline after the first start.
What it adds:

- **Reminders while the app is closed.** The phone schedules the next two weeks of reminders each time you open the app.
- **Saving backups and calendar files** to a folder you choose.
- **The back button** closes dialogs and goes back a screen.

Your data in the browser does not move into the app by itself. Save a backup in the browser, then restore it in the app.

### Building the app

The source is in `android/`. It needs JDK 17 or later and the Android SDK (platform 35, build tools 35).

```
cd android
gradlew assembleDebug
```

A release build is signed with a key kept outside this repository. Set `NUS_TOMORROW_SIGNING` to the path of its
`signing.properties` file, then run `gradlew assembleRelease`. Every update must use the same key, or phones will refuse
to install it over the old app. Copy `app/build/outputs/apk/release/app-release.apk` to `download/NUS-Tomorrow.apk`, and
raise `versionCode` in `android/app/build.gradle` for each new release.

Changes to the website never need a new app. Only changes in `android/` do.

## What it does

| Section | What is there |
|---|---|
| **Home** | Current and next class with a countdown and directions, today's timeline, tomorrow, deadlines, and a summary of your grades |
| **Timetable** | Week and day views, personal events, clashes, travel between classes, refresh from NUSMods |
| **Academics** | Assessments and weightings, the mark needed for a target, what-if scenarios, charts, GPA by semester, S/U comparison |
| **Tasks** | Quick add ("MA1521 quiz tue 10am"), filters, study plan from your free time, exam countdown |
| **Settings** | Theme, reminders, calendar export, places, backup and restore, semester dates, study hours, GPA rules |

### Rules it follows

- Classes appear only in the teaching weeks they run. Recess week, reading week, vacations and public holidays are left out.
- Ungraded work is never counted as zero. If you want to see that case, set it yourself in a what-if scenario.
- A percentage is never turned into a letter grade. You enter the grade, or the grade you expect.
- S/U is never applied for you. The app only compares the result.
- Removing a module from your timetable keeps its grades.
- Location is asked for only when you tap a button that needs it, and is read once.

## Run it on your computer

The app uses JavaScript modules, so it needs a web server. Opening `index.html` directly will not work. With Python installed:

```
python -m http.server 8000
```

Then open <http://localhost:8000>.

## Put it online

GitHub Pages can serve the repository as it is: **Settings → Pages → Deploy from a branch → `main`, `/ (root)`**.

You can edit files on the GitHub website. There is no version number to change: the app compares its saved files with the
published ones and offers a reload when they differ. If you add a file that the app loads, also add it to `ASSETS` in
`sw.js`, or it will be missing offline. A test checks this.

### Your timetable link is public

`js/config.js` holds the link that was already in this repository, offered as a suggestion on first use. Anyone can read it,
and it shows those class groups. To remove it, set `DEFAULT_SHARE_LINK` to `''`.

## Tests

Open `/tests/` on your local server or the published site. The tests run in the page.

With Node.js 22 or later, this also checks that every file is available offline:

```
npm test
```

GitHub runs `npm test` on every push (`.github/workflows/test.yml`).

## How it is organised

```
index.html, sw.js, manifest.json   Page, offline support, install details
css/styles.css                     All styles, light and dark
js/config.js                       Settings for whoever hosts the app
js/core/                           Rules and calculations. No page or storage access, so they are easy to test
js/data/                           Storage, NUSMods sync, reminders, and the bundled calendar and venue data
js/ui/                             Shared pieces: safe HTML, dialogs, charts, icons
js/views/                          One file per screen
tests/                             Automated tests
scripts/                           Optional Python tools that rebuild the venue list and the icons
docs/ANALYSIS.md                   What was wrong with the first version, and why this one is built as it is
```

Data is stored in the browser's IndexedDB. Use **Settings → Save a backup** before clearing browser data or changing phones.

## Where the data comes from

| Data | Source |
|---|---|
| Modules, lessons, exam dates | [NUSMods API](https://api.nusmods.com/v2), fetched when you import or refresh |
| Semester dates and venue coordinates | [NUSMods repository](https://github.com/nusmodifications/nusmods), MIT licence |
| Public holidays, 2026 and 2027 | [Ministry of Manpower](https://www.mom.gov.sg/employment-practices/public-holidays) |
| Grade points, GPA formula and S/U rules | [NUS School of Computing briefing, 14 July 2026](https://www.comp.nus.edu.sg/wp-content/uploads/2026/07/260714-faculty-briefing-t2610.pdf) |
| Directions link format | [Citymapper](https://citymapper.com/news/2386) |

`python scripts/update_data.py` rebuilds the venue list. Public holidays are in `js/data/calendar.data.js` and need adding
by hand each year.

## Known limits

- **It cannot follow your NUSMods account.** NUSMods has no way for another app to read it. **Refresh** finds new venues, times
  and exam dates for the groups you already have. If you change groups or modules, paste the new link.
- **Reminders arrive only while the app is open**, including in a background tab. Some installed apps on Android get an occasional
  background check, but the browser decides when. For alerts you can depend on, export your classes to your phone's calendar.
- **The calendar export is a one-off copy.** Export again after your timetable changes.
- **Walking times are estimates from straight-line distance**, and are labelled that way. Citymapper shows the real route.
- **Some venues have no exact position.** Those use the middle of their building, or ask you to set the place.
- **Exam venues are not published on NUSMods.** Check EduRec, then add the venue in the app.
- **GPA is a guide.** The NUS rounding rule is not spelled out in the source above, so the app rounds half up. Older cohorts
  may have different S/U rules, which you can change in Settings. EduRec has your official GPA.
- **Data stays on one device.** There is no sync between devices, only backup files.
- **Not affiliated with NUS, NUSMods or Citymapper.**

## Ideas for later

1. **Alerts when the app is closed.** These need Web Push and a small server that holds each subscription and its schedule.
2. **Sync between devices.** This needs sign-in, per-user access rules on the database, and a way to delete an account.
3. **Campus shuttle arrivals**, if NUS offers an open data source.
