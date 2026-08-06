const CACHE = "nus-tomorrow-v1";
const ASSETS = ["./index.html", "./app.js", "./manifest.json", "./icon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  if (e.request.url.includes("api.nusmods.com")) return; // always go to network for live data
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});

// Duplicated (kept minimal) from app.js so the SW can run without the page open.
// Keep DEFAULT_SHARE_LINK / DEFAULT_ACAD_YEAR in sync with app.js if you change your modules.
const DEFAULT_SHARE_LINK = "https://nusmods.com/timetable/sem-1/share?CS1101S=REC:15D,TUT:04A,LEC:1&CS1231S=TUT:24A,LEC:2&GEA1000=TUT:D60&MA1521=LEC:1&MA1522=LEC:2";
const LESSON_TYPE_ABBREV = {
  DLEC: "Design Lecture", LEC: "Lecture", LAB: "Laboratory",
  PLEC: "Packaged Lecture", PTUT: "Packaged Tutorial", REC: "Recitation",
  SEC: "Sectional Teaching", SEM: "Seminar-Style Module Class",
  TUT: "Tutorial", TUT2: "Tutorial Type 2", TUT3: "Tutorial Type 3", WS: "Workshop",
};
const DAY_NAMES = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

function fmtTime(t){ const h=parseInt(t.slice(0,2),10), m=t.slice(2); const ap=h>=12?"PM":"AM"; const h12=((h+11)%12)+1; return `${h12}:${m} ${ap}`; }

async function checkTomorrowAndNotify() {
  try {
    const u = new URL(DEFAULT_SHARE_LINK);
    const semester = parseInt((u.pathname.match(/sem-(\d)/i) || [,"1"])[1], 10);
    const now = new Date();
    const y = now.getFullYear();
    const acadYear = now.getMonth() >= 6 ? `${y}-${y+1}` : `${y-1}-${y}`;
    const tmr = new Date(); tmr.setDate(now.getDate() + 1);
    const dayName = DAY_NAMES[tmr.getDay()];

    const lessons = [];
    for (const [moduleCode, val] of u.searchParams.entries()) {
      if (!val) continue;
      const res = await fetch(`https://api.nusmods.com/v2/${acadYear}/modules/${moduleCode}.json`);
      if (!res.ok) continue;
      const data = await res.json();
      const semData = (data.semesterData || []).find(s => s.semester === semester);
      if (!semData) continue;
      const picks = val.split(",").map(s => s.trim()).map(p => {
        const [ab, classNo] = p.split(":"); return { lessonType: LESSON_TYPE_ABBREV[ab] || ab, classNo };
      });
      for (const pick of picks) {
        (semData.timetable || [])
          .filter(l => l.lessonType === pick.lessonType && String(l.classNo) === String(pick.classNo) && l.day === dayName)
          .forEach(l => lessons.push({ ...l, moduleCode }));
      }
    }
    lessons.sort((a,b) => a.startTime.localeCompare(b.startTime));
    const body = lessons.length
      ? lessons.map(l => `${fmtTime(l.startTime)} ${l.moduleCode} (${l.lessonType})`).join("\n")
      : "No classes tomorrow 🎉";
    await self.registration.showNotification("Tomorrow's NUS schedule", { body, icon: "icon.svg" });
  } catch (err) {
    console.warn("SW schedule check failed", err);
  }
}

self.addEventListener("periodicsync", (e) => {
  if (e.tag === "daily-schedule-check") e.waitUntil(checkTomorrowAndNotify());
});
