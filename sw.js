// Offline support and the occasional background reminder check.
//
// How updates work: the app opens instantly from the saved copy, then this worker compares every
// file with the published one. If anything changed, it saves a complete new copy and tells the page,
// which offers a reload. There is no version number to remember to change.
//
// NUSMods data is never cached here. The app keeps its own copy with the time it was last checked.

const SHELL = 'nus-tomorrow-shell-';
const META = 'nus-tomorrow-meta';

// Every file the app needs. tests/assets.test.js fails if one is missing.
const ASSETS = [
  './', 'index.html', 'manifest.json', 'icon.svg', 'css/styles.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/badge.png',
  'js/config.js', 'js/main.js',
  'js/core/backup.js', 'js/core/calendar.js', 'js/core/citymapper.js', 'js/core/dates.js', 'js/core/gpa.js', 'js/core/grades.js',
  'js/core/ics.js', 'js/core/planner.js', 'js/core/reminders.js', 'js/core/sharelink.js', 'js/core/tasks.js', 'js/core/timetable.js', 'js/core/venues.js',
  'js/data/calendar.data.js', 'js/data/db.js', 'js/data/native.js', 'js/data/notify.js', 'js/data/pwa.js', 'js/data/store.js', 'js/data/sync.js', 'js/data/venues.data.js',
  'js/ui/charts.js', 'js/ui/dialog.js', 'js/ui/html.js', 'js/ui/icons.js', 'js/ui/parts.js', 'js/ui/schedule.js',
  'js/views/academics.js', 'js/views/course-dialogs.js', 'js/views/dialogs.js', 'js/views/home.js', 'js/views/module.js', 'js/views/settings.js', 'js/views/tasks.js', 'js/views/timetable.js',
];

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

async function getPointer(key) {
  const response = await (await caches.open(META)).match(scopeUrl(`__${key}`));
  return response ? response.text() : null;
}
async function setPointer(key, value) {
  const cache = await caches.open(META);
  if (value === null) await cache.delete(scopeUrl(`__${key}`));
  else await cache.put(scopeUrl(`__${key}`), new Response(value));
}

/** Downloads every file. Throws if any is missing, so a half-finished copy is never used. */
async function download(mode) {
  return Promise.all(ASSETS.map(async (path) => {
    const response = await fetch(scopeUrl(path), { cache: mode });
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return [scopeUrl(path), response];
  }));
}

async function saveCopy(files) {
  const name = SHELL + Date.now();
  const cache = await caches.open(name);
  await Promise.all(files.map(([url, response]) => cache.put(url, response)));
  return name;
}

async function deleteOldCopies(keep) {
  // A copy another worker has just downloaded is still needed.
  const kept = [keep, META, await getPointer('pending')];
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith('nus-tomorrow') && !kept.includes(name)).map((name) => caches.delete(name)));
}

const tellPages = async (message) => {
  for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage(message);
};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await setPointer('pending', await saveCopy(await download('reload')));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const pending = await getPointer('pending');
    const previous = await getPointer('current');
    // The first version of this app used one fixed cache and never updated itself.
    const replacesOriginal = (await caches.keys()).includes('nus-tomorrow-v1');
    if (pending) {
      await setPointer('current', pending);
      await setPointer('pending', null);
      await deleteOldCopies(pending);
    }
    await self.clients.claim();
    if (replacesOriginal) {
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url).catch(() => {});
    } else if (previous) await tellPages({ type: 'app-updated' });
  })());
});

let lastCheck = 0;
let checking = null;

/** Returns 'updated', 'current' or 'offline'. */
function checkForUpdate({ force = false } = {}) {
  if (!force && Date.now() - lastCheck < 5 * 60000) return Promise.resolve('current');
  checking ||= (async () => {
    try {
      const files = await download('no-cache');
      lastCheck = Date.now();
      const current = await getPointer('current');
      const cache = current && (await caches.has(current)) ? await caches.open(current) : null;
      let changed = !cache;
      for (const [url, response] of files) {
        if (changed) break;
        const saved = await cache.match(url);
        changed = !saved || (await saved.text()) !== (await response.clone().text());
      }
      if (!changed) {
        await deleteOldCopies(current);
        return 'current';
      }
      const name = await saveCopy(files);
      await setPointer('current', name);
      await deleteOldCopies(name);
      await tellPages({ type: 'app-updated' });
      return 'updated';
    } catch {
      return 'offline';
    } finally {
      checking = null;
    }
  })();
  return checking;
}

async function fromCopy(request, url) {
  const current = await getPointer('current');
  const cache = current && (await caches.has(current)) ? await caches.open(current) : null;
  const saved = cache && (await cache.match(url, { ignoreSearch: true }));
  return saved || fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (request.mode === 'navigate') {
    const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
    if (path !== '' && path !== 'index.html') return;
    event.respondWith(fromCopy(request, scopeUrl('index.html')));
    event.waitUntil(checkForUpdate());
    return;
  }
  event.respondWith((async () => {
    // The test page must check the published files, not the saved copy.
    const client = event.clientId && (await self.clients.get(event.clientId));
    return client && client.url.startsWith(scopeUrl('tests/')) ? fetch(request) : fromCopy(request, url.href);
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'check-update') event.waitUntil(checkForUpdate({ force: true }).then((result) => event.ports[0]?.postMessage(result)));
});

// Background reminders. The app leaves a ready-made list in storage, so no timetable logic is repeated here.

function openStorage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('nus-tomorrow');
    // Never create the database from here. Only the app knows its structure.
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const read = (db, id) => new Promise((resolve, reject) => {
  const request = db.transaction('kv').objectStore('kv').get(id);
  request.onsuccess = () => resolve(request.result?.value);
  request.onerror = () => reject(request.error);
});
const write = (db, id, value) => new Promise((resolve, reject) => {
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put({ id, value });
  tx.oncomplete = resolve;
  tx.onerror = () => reject(tx.error);
});

async function backgroundReminders() {
  const db = await openStorage();
  try {
    const now = Date.now();
    const list = (await read(db, 'reminders'))?.list || [];
    const shown = (await read(db, 'shown')) || {};
    const due = list.filter((r) => !shown[r.id] && r.until > now && (r.at <= now || (r.earlyFrom && r.earlyFrom <= now))).slice(0, 4);
    if (!due.length) return;
    for (const reminder of due) shown[reminder.id] = now;
    await write(db, 'shown', shown);
    for (const { id, title, body, url } of due) {
      await self.registration.showNotification(title, { body, tag: id, icon: 'icons/icon-192.png', badge: 'icons/badge.png', data: { url } });
    }
  } finally {
    db.close();
  }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'nus-tomorrow-reminders') event.waitUntil(backgroundReminders().catch((e) => console.warn('Background reminders failed', e)));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '#/home';
  event.waitUntil((async () => {
    const [client] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (client) {
      client.postMessage({ type: 'open', url: target });
      await client.focus();
    } else await self.clients.openWindow(scopeUrl(target));
  })());
});
