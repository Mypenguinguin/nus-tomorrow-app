// Showing reminders. While the app is open a timer checks every 30 seconds.
// When it is closed, only an installed app in a Chromium browser may get an occasional
// background check, so the app says so plainly and offers a calendar export instead.

import { buildReminders, dueReminders } from '../core/reminders.js';
import { upcomingDeadlines } from '../core/tasks.js';
import { courseList, examList, saveForWorker, scheduleContext, state, subscribe, taskList, updateMeta, updateSettings } from './store.js';
import { describeChange } from '../core/timetable.js';
import { changeLog } from './sync.js';
import { nativeApp, requestNotifications } from './native.js';

export function notificationSupport() {
  if (nativeApp) {
    const status = nativeApp.notificationStatus();
    if (status === 'denied') return { ok: false, denied: true, native: true, reason: 'Notifications are turned off for NUS Tomorrow. Turn them on in your phone’s settings, then come back.' };
    return { ok: true, native: true, granted: status === 'granted' };
  }
  if (!('Notification' in globalThis) || !('serviceWorker' in navigator)) {
    const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
    return { ok: false, reason: isIos ? 'On iPhone and iPad, add this app to your Home Screen first, then open it from there.' : 'This browser does not support notifications.' };
  }
  if (!isSecureContext) return { ok: false, reason: 'Notifications only work when the app is opened from an https:// address.' };
  if (Notification.permission === 'denied') return { ok: false, denied: true, reason: 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.' };
  return { ok: true, granted: Notification.permission === 'granted' };
}

export async function enableReminders() {
  const support = notificationSupport();
  if (!support.ok) return support;
  const permission = support.granted ? 'granted' : nativeApp ? await requestNotifications() : await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'Notifications were not allowed, so reminders stay off.' };
  await updateSettings({ reminders: { ...state.settings.reminders, enabled: true } });
  if (!nativeApp) await registerBackgroundCheck();
  return { ok: true };
}

export async function registerBackgroundCheck() {
  try {
    const registration = await navigator.serviceWorker.ready;
    if (!('periodicSync' in registration)) return false;
    await registration.periodicSync.unregister('daily-schedule-check'); // Used by the first version of this app.
    const permission = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (permission.state !== 'granted') return false;
    await registration.periodicSync.register('nus-tomorrow-reminders', { minInterval: 6 * 3600000 });
    return true;
  } catch {
    return false;
  }
}

const deadlines = (now) => upcomingDeadlines({ tasks: taskList(), courses: courseList(), exams: examList().filter((e) => !e.graded), now, days: 15, includeOverdue: false })
  .map((d) => (d.kind === 'task' ? { ...d, reminder: state.tasks[d.id]?.reminder ?? null } : d));

function currentReminders(now, days) {
  return buildReminders({ now, settings: state.settings.reminders, context: scheduleContext(), deadlines: deadlines(now), days });
}

async function show({ id, title, body, url }) {
  if (nativeApp) {
    nativeApp.notifyNow(JSON.stringify({ id, title, body, url }));
    return;
  }
  // Android only allows notifications that come from the service worker.
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification(title, { body, tag: id, icon: 'icons/icon-192.png', badge: 'icons/badge.png', data: { url } });
}

let checking = false;
async function check() {
  const { reminders } = state.settings;
  if (checking || !reminders.enabled || !notificationSupport().granted) return;
  checking = true;
  try {
    const now = Date.now();
    const shown = Object.fromEntries(Object.entries(state.meta.shown || {}).filter(([, at]) => now - at < 14 * 86400000));
    // In the Android app the phone itself shows these, even when the app is closed.
    const due = nativeApp ? [] : dueReminders(currentReminders(now), shown, now);
    if (reminders.changes) {
      for (const entry of changeLog()) {
        if (entry.seen || entry.source === 'import' || shown[entry.id]) continue;
        due.push({ id: entry.id, title: 'Your timetable changed', body: entry.changes.slice(0, 3).map((c) => describeChange(c).title).join('\n'), url: '#/home' });
      }
    }
    if (!due.length) return;
    for (const reminder of due) shown[reminder.id] = now;
    // Record first, so a reminder is never repeated by another tab or the background check.
    await updateMeta({ shown });
    await saveForWorker('shown', shown);
    for (const reminder of due.slice(0, 4)) await show(reminder);
  } catch (error) {
    console.warn('Reminder check failed', error);
  } finally {
    checking = false;
  }
}

/** In the Android app, hands the next two weeks of reminders to the phone, which shows them on time. */
function planOnPhone() {
  const now = Date.now();
  const list = notificationSupport().granted ? currentReminders(now, 14) : [];
  nativeApp.setReminders(JSON.stringify(list.map(({ id, at, until, title, body, url }) => ({ id, at, until, title, body, url }))));
}

let syncTimer;
/** Leaves the next week of reminders where the service worker can read them. */
function syncWorker() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => (nativeApp ? planOnPhone() : saveForWorker('reminders', { savedAt: Date.now(), list: currentReminders(Date.now()) })), 1500);
}

/** For the Android app, which calls it each time it comes back to the screen. */
export const planReminders = () => syncWorker();

export function startReminders() {
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', check);
  subscribe(syncWorker);
  syncWorker();
  check();
  if (!nativeApp && state.settings.reminders.enabled && notificationSupport().granted) registerBackgroundCheck();
}

export async function sendTest() {
  await show({ id: 'test', title: 'Reminders are working', body: 'This is how class and deadline reminders will look.', url: '#/settings' });
}

/** Number of overdue and due-today items on the app icon, where the browser supports it. */
export function updateBadge() {
  if (!('setAppBadge' in navigator)) return;
  const now = Date.now();
  const count = upcomingDeadlines({ tasks: taskList(), now, days: 1 }).length;
  (count ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {});
}
