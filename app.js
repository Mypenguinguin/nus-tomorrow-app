// ---------- Config ----------
// Edit these two defaults any time, or override live via the "Timetable Source" card,
// or by opening the page with ?share=...&year=2026-2027 in the URL.
const DEFAULT_SHARE_LINK = "https://nusmods.com/timetable/sem-1/share?CS1101S=REC:15D,TUT:04A,LEC:1&CS1231S=TUT:24A,LEC:2&GEA1000=TUT:D60&MA1521=LEC:1&MA1522=LEC:2";
const DEFAULT_ACAD_YEAR = computeDefaultAcadYear(); // e.g. "2026-2027"

const LESSON_TYPE_ABBREV = {
  DLEC: "Design Lecture", LEC: "Lecture", LAB: "Laboratory",
  PLEC: "Packaged Lecture", PTUT: "Packaged Tutorial", REC: "Recitation",
  SEC: "Sectional Teaching", SEM: "Seminar-Style Module Class",
  TUT: "Tutorial", TUT2: "Tutorial Type 2", TUT3: "Tutorial Type 3", WS: "Workshop",
};
const DAY_NAMES = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

let state = { lessons: [], moduleTitles: {}, selectedDayIdx: new Date().getDay() };
let notifiedToday = null; // in-memory only, resets on reload

function computeDefaultAcadYear() {
  const d = new Date();
  const y = d.getFullYear();
  // NUS academic year starts ~August
  return d.getMonth() >= 6 ? `${y}-${y+1}` : `${y-1}-${y}`;
}

function fmtTime(t) { // "1330" -> "1:30 PM"
  const h = parseInt(t.slice(0,2),10), m = t.slice(2);
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${m} ${ap}`;
}

function parseShareLink(url) {
  const u = new URL(url);
  const semMatch = u.pathname.match(/sem-(\d)/i);
  const semester = semMatch ? parseInt(semMatch[1], 10) : 1;
  const modules = [];
  for (const [moduleCode, val] of u.searchParams.entries()) {
    if (!val) continue;
    const picks = val.split(",").map(s => s.trim()).filter(Boolean).map(pair => {
      const [abbrev, classNo] = pair.split(":");
      return { lessonType: LESSON_TYPE_ABBREV[abbrev] || abbrev, classNo };
    });
    modules.push({ moduleCode, picks });
  }
  return { semester, modules };
}

async function fetchModule(acadYear, moduleCode) {
  const res = await fetch(`https://api.nusmods.com/v2/${acadYear}/modules/${moduleCode}.json`);
  if (!res.ok) throw new Error(`${moduleCode} not found for ${acadYear}`);
  return res.json();
}

async function loadTimetable(shareLink, acadYearInput) {
  const loadStatus = document.getElementById("loadStatus");
  loadStatus.className = "status"; loadStatus.textContent = "Fetching your modules…";
  const { semester, modules } = parseShareLink(shareLink);
  if (!modules.length) throw new Error("Couldn't find any modules in that share link.");

  const yearCandidates = [acadYearInput, DEFAULT_ACAD_YEAR, prevAcadYear(DEFAULT_ACAD_YEAR)]
    .filter((v, i, a) => v && a.indexOf(v) === i);

  let lastErr;
  for (const acadYear of yearCandidates) {
    try {
      const lessons = [];
      const titles = {};
      for (const mod of modules) {
        const data = await fetchModule(acadYear, mod.moduleCode);
        titles[mod.moduleCode] = data.title || mod.moduleCode;
        const semData = (data.semesterData || []).find(s => s.semester === semester);
        if (!semData) continue;
        for (const pick of mod.picks) {
          const matches = (semData.timetable || []).filter(
            l => l.lessonType === pick.lessonType && String(l.classNo) === String(pick.classNo)
          );
          matches.forEach(l => lessons.push({ ...l, moduleCode: mod.moduleCode }));
        }
      }
      if (!lessons.length) throw new Error("No matching lessons found — check the share link or academic year.");
      loadStatus.className = "status ok";
      loadStatus.textContent = `Loaded ${modules.length} modules for AY ${acadYear}, Semester ${semester}.`;
      document.getElementById("acadYear").value = acadYear;
      return { lessons, titles };
    } catch (e) { lastErr = e; }
  }
  loadStatus.className = "status err";
  loadStatus.textContent = lastErr ? lastErr.message : "Couldn't load timetable.";
  throw lastErr;
}

function prevAcadYear(ay) {
  const [a, b] = ay.split("-").map(Number);
  return `${a-1}-${b-1}`;
}

// ---------- Rendering ----------
function renderLessonRow(l, titles) {
  const div = document.createElement("div");
  div.className = "lesson";
  div.innerHTML = `
    <div class="time">${fmtTime(l.startTime)}<br>${fmtTime(l.endTime)}</div>
    <div class="info">
      <div class="mod">${l.moduleCode} — ${titles[l.moduleCode] || ""}</div>
      <div class="meta">${l.lessonType} · ${l.venue || "Venue TBA"}</div>
    </div>`;
  return div;
}

function renderTomorrow() {
  const now = new Date();
  const tmr = new Date(now); tmr.setDate(now.getDate() + 1);
  document.getElementById("dateLine").textContent = now.toLocaleDateString(undefined,{weekday:"long", month:"long", day:"numeric"});
  document.getElementById("tomorrowLabel").textContent = `Tomorrow · ${DAY_NAMES[tmr.getDay()]}`;
  renderDayInto("tomorrowList", DAY_NAMES[tmr.getDay()]);
}

function renderDayInto(containerId, dayName) {
  const container = document.getElementById(containerId);
  container.innerHTML = "";
  const todays = state.lessons
    .filter(l => l.day === dayName)
    .sort((a,b) => a.startTime.localeCompare(b.startTime));
  if (!todays.length) {
    container.innerHTML = `<div class="empty">No classes 🎉</div>`;
    return;
  }
  todays.forEach(l => container.appendChild(renderLessonRow(l, state.moduleTitles)));
}

function renderWeek() {
  const tabs = document.getElementById("weekTabs");
  tabs.innerHTML = "";
  const today = new Date();
  const startOfWeek = new Date(today); startOfWeek.setDate(today.getDate() - today.getDay()); // Sunday
  for (let i = 0; i < 7; i++) {
    const d = new Date(startOfWeek); d.setDate(startOfWeek.getDate() + i);
    const dayName = DAY_NAMES[i];
    const hasClasses = state.lessons.some(l => l.day === dayName);
    const btn = document.createElement("div");
    btn.className = "daybtn" + (i === state.selectedDayIdx ? " active" : "") + (hasClasses ? " has" : "");
    btn.innerHTML = `${dayName.slice(0,3)}<br>${d.getDate()}<span class="dot"></span>`;
    btn.onclick = () => { state.selectedDayIdx = i; renderWeek(); renderDayInto("dayList", dayName); };
    tabs.appendChild(btn);
  }
  renderDayInto("dayList", DAY_NAMES[state.selectedDayIdx]);
}

// ---------- Notifications (best-effort, while app/tab is open) ----------
function tomorrowSummary() {
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
  const dayName = DAY_NAMES[tmr.getDay()];
  const todays = state.lessons.filter(l => l.day === dayName).sort((a,b)=>a.startTime.localeCompare(b.startTime));
  if (!todays.length) return "No classes tomorrow 🎉";
  return todays.map(l => `${fmtTime(l.startTime)} ${l.moduleCode} (${l.lessonType})`).join("\n");
}

function fireReminder() {
  if (Notification.permission !== "granted") return;
  new Notification("Tomorrow's NUS schedule", { body: tomorrowSummary(), icon: "icon.svg" });
  notifiedToday = new Date().toDateString();
}

function checkReminderLoop() {
  const [hh, mm] = (document.getElementById("remindTime").value || "20:00").split(":").map(Number);
  const now = new Date();
  const target = new Date(); target.setHours(hh, mm, 0, 0);
  const todayKey = now.toDateString();
  if (now >= target && notifiedToday !== todayKey) fireReminder();
}

// Show current permission state on load so it's obvious when it's already denied
window.addEventListener("DOMContentLoaded", () => {
  const statusEl = document.getElementById("notifStatus");
  if (!("Notification" in window)) { statusEl.textContent = "Notifications aren't supported in this browser."; return; }
  if (Notification.permission === "denied") {
    statusEl.className = "status err";
    statusEl.textContent = "Notifications are blocked for this site. In Chrome: ⋮ menu → site settings (or the 🔒/ⓘ icon next to the address bar) → Notifications → Allow.";
  } else if (Notification.permission === "granted") {
    statusEl.className = "status ok";
    statusEl.textContent = "Notifications already allowed — tap Enable to start the reminder loop.";
  }
});

document.getElementById("enableNotif").addEventListener("click", async () => {
  const statusEl = document.getElementById("notifStatus");
  if (!("Notification" in window)) { statusEl.textContent = "Notifications aren't supported in this browser."; return; }
  if (!window.isSecureContext) {
    statusEl.className = "status err";
    statusEl.textContent = "This page must be served over https:// (e.g. GitHub Pages) for notifications to work — local files won't allow it.";
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === "granted") {
    statusEl.className = "status ok";
    statusEl.textContent = "Enabled — reminders fire while this app is open (or freshly reopened) past your chosen time.";
    setInterval(checkReminderLoop, 30000);
    checkReminderLoop();
  } else {
    statusEl.className = "status err";
    statusEl.textContent = "Permission denied. Enable notifications for this site in your browser settings to use reminders.";
  }
});

document.getElementById("reload").addEventListener("click", boot);

async function boot() {
  const shareInput = document.getElementById("shareLink");
  const yearInput = document.getElementById("acadYear");
  const params = new URLSearchParams(location.search);
  if (!shareInput.value) shareInput.value = params.get("share") || DEFAULT_SHARE_LINK;
  if (!yearInput.value) yearInput.value = params.get("year") || DEFAULT_ACAD_YEAR;

  // Warn loudly if we're not in a secure context (file:// or plain http://) —
  // notifications and service workers will not work correctly here.
  if (!window.isSecureContext) {
    document.getElementById("dateLine").textContent = "⚠️ Open this via an https:// link (e.g. GitHub Pages) — notifications won't work from a local file.";
    const ns = document.getElementById("notifStatus");
    ns.className = "status err";
    ns.textContent = "Not a secure (https) context — notifications are blocked here. Host this on GitHub Pages first.";
  }

  document.getElementById("tomorrowList").innerHTML = `<div class="empty">Loading…</div>`;
  try {
    const { lessons, titles } = await loadTimetable(shareInput.value, yearInput.value);
    state.lessons = lessons; state.moduleTitles = titles;
    renderTomorrow();
    renderWeek();
  } catch (e) {
    console.error(e);
    document.getElementById("dateLine").textContent = "Couldn't load your timetable — see error below.";
    document.getElementById("tomorrowList").innerHTML = `<div class="empty">${(e && e.message) || "Unknown error"}</div>`;
    const loadStatus = document.getElementById("loadStatus");
    loadStatus.className = "status err";
    loadStatus.textContent = (e && e.message) || "Failed to load timetable. Check your internet connection and that this page is hosted over https.";
  }
}

boot();

// ---------- Service worker (offline + best-effort background check) ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("sw.js");
      const swStatus = document.getElementById("swStatus");
      if ("periodicSync" in reg) {
        try {
          const status = await navigator.permissions.query({ name: "periodic-background-sync" });
          if (status.state === "granted") {
            await reg.periodicSync.register("daily-schedule-check", { minInterval: 12 * 60 * 60 * 1000 });
            swStatus.textContent = "Background daily check registered (support varies by device).";
          }
        } catch (_) {}
      }
    } catch (e) { console.warn("SW registration failed", e); }
  });
}
