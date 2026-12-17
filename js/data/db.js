// A small IndexedDB wrapper. If the browser blocks storage (some private modes do),
// the app still runs from memory and tells the user that nothing will be kept.

const DB_NAME = 'nus-tomorrow';
const DB_VERSION = 1;
export const STORES = ['kv', 'timetables', 'courses', 'tasks', 'events', 'places', 'changes'];

let opening;

function open() {
  opening ||= new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Let a newer version of the app in another tab upgrade the database.
      db.onversionchange = () => { db.close(); opening = null; };
      db.onclose = () => { opening = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Storage is in use by another tab'));
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

export async function readAll() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const result = {};
    const tx = db.transaction(STORES, 'readonly');
    for (const name of STORES) {
      const request = tx.objectStore(name).getAll();
      request.onsuccess = () => { result[name] = request.result; };
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
  });
}

/** Applies several writes together: all of them are saved or none are. */
export async function writeAll(operations) {
  if (!operations.length) return;
  const db = await open();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set(operations.map((op) => op.store))], 'readwrite');
    for (const { store, put, remove, clear } of operations) {
      const target = tx.objectStore(store);
      if (clear) target.clear();
      else if (put) target.put(put);
      else target.delete(remove);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('The change was not saved'));
  });
}
