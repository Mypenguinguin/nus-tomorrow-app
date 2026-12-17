import { toast } from '../ui/dialog.js';

let installPrompt = null;
const listeners = new Set();
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  listeners.forEach((l) => l());
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  listeners.forEach((l) => l());
});

export const onInstallChange = (listener) => listeners.add(listener);
export const canInstall = () => Boolean(installPrompt);
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export async function install() {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  listeners.forEach((l) => l());
}

const offerReload = () => toast('A new version is ready', { action: 'Reload', onAction: () => location.reload(), duration: 0 });

export async function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'app-updated') offerReload();
    if (event.data?.type === 'open' && typeof event.data.url === 'string' && event.data.url.startsWith('#/')) location.hash = event.data.url;
  });
  try {
    await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  } catch (error) {
    console.warn('Offline support is unavailable', error);
  }
}

/** Asks the service worker to compare the saved app with the published one. */
export async function checkForUpdate() {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration?.active) return 'unavailable';
  await registration.update().catch(() => {});
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => resolve('offline'), 20000);
    port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
    registration.active.postMessage({ type: 'check-update' }, [port2]);
  });
}
