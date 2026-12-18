// The Android app (android/ in this repository) gives the page a small bridge, window.NativeApp.
// On the website it does not exist, and nothing here runs.

export const nativeApp = globalThis.NativeApp ?? null;

/** An Android phone using the website in a browser, which could use the app instead. */
export const onAndroidWeb = !nativeApp && /Android/i.test(globalThis.navigator?.userAgent || '');

const answer = (event) => new Promise((resolve) => addEventListener(event, (e) => resolve(e.detail), { once: true }));

/** Asks the phone for notification permission. Resolves with 'granted', 'prompt' or 'denied'. */
export function requestNotifications() {
  const result = answer('native-notifications');
  nativeApp.requestNotifications();
  return result;
}

/** Lets the person choose where to save a file. Resolves true once it is saved. */
export function saveFile(name, type, text) {
  const result = answer('native-file-saved');
  nativeApp.saveFile(name, type, text);
  return result.then((detail) => detail === 'saved');
}

/** Matches the phone's status and navigation bars to the page. */
function colourBars() {
  const root = document.documentElement;
  const theme = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  nativeApp.setBars(getComputedStyle(root).getPropertyValue('--bg').trim(), theme === 'dark');
}

/** The back button closes an open dialog first. Returns true when it did. */
function back() {
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (!dialog) return false;
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  return true;
}

export function startNativeApp({ onResume }) {
  if (!nativeApp) return;
  window.nativeBack = back;
  window.nativeResume = onResume;
  colourBars();
  new MutationObserver(colourBars).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', colourBars);
}
