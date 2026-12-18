import { html, render, trusted } from './ui/html.js';
import { icon } from './ui/icons.js';
import { toast } from './ui/dialog.js';
import { notice } from './ui/parts.js';
import { startTooltips } from './ui/charts.js';
import * as home from './views/home.js';
import * as timetable from './views/timetable.js';
import * as academics from './views/academics.js';
import * as moduleView from './views/module.js';
import * as tasks from './views/tasks.js';
import * as settings from './views/settings.js';
import { openEvent, openImport, openItem, openTask, openVenue, toggleTask } from './views/dialogs.js';
import { loadStore, setSaveErrorHandler, state, subscribe, timetableList } from './data/store.js';
import { markChangesSeen, refreshAll, refreshCalendar } from './data/sync.js';
import { planReminders, startReminders, updateBadge } from './data/notify.js';
import { startNativeApp } from './data/native.js';
import { startServiceWorker } from './data/pwa.js';

const main = document.getElementById('main');
const nav = document.getElementById('nav');

const SECTIONS = [
  ['home', 'Home', 'home'], ['timetable', 'Timetable', 'calendar'], ['academics', 'Academics', 'chart'], ['tasks', 'Tasks', 'tasks'], ['settings', 'Settings', 'settings'],
];

function route() {
  const [path, query] = (location.hash.replace(/^#\/?/, '') || 'home').split('?');
  const [section, ...rest] = path.split('/');
  const params = new URLSearchParams(query || '');
  const detail = decodeURIComponent(rest.join('/'));
  if (section === 'academics' && detail && detail !== 'gpa') return { section, view: moduleView, params, detail };
  const views = { home, timetable, academics, tasks, settings };
  return views[section] ? { section, view: views[section], params, detail } : { section: 'home', view: home, params, detail: '' };
}

function applyTheme() {
  const { theme } = state.settings;
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const metas = document.querySelectorAll('meta[name=theme-color]');
  const colours = { light: '#f3f5f9', dark: '#0b1220' };
  metas[0].content = colours[theme] || colours.light;
  metas[1].content = colours[theme] || colours.dark;
}

let current = null;

function redraw() {
  if (!state.ready) return;
  current = route();
  applyTheme();
  render(nav, html`
    <a class="brand" href="#/home"><img src="icon.svg" alt="" width="28" height="28"><span>NUS Tomorrow</span></a>
    <ul>${SECTIONS.map(([id, label, name]) => html`<li><a href="#/${id}"${current.section === id ? trusted(' aria-current="page"') : ''}>${icon(name, 22)}<span>${label}</span></a></li>`)}</ul>`);
  let body;
  try {
    body = current.view.view(current.params, current.detail);
  } catch (error) {
    console.error(error);
    body = notice('error', 'This page could not be shown. Your data is safe. Try reloading the app.', html`<button type="button" class="btn btn-small" data-act="reload">Reload</button>`);
  }
  render(main, html`${state.persistent ? '' : notice('warn', 'This browser is blocking storage, so nothing you enter will be kept after you close the page. Leave private browsing, or allow site data.')}${body}`);
  document.title = current.section === 'home' ? 'NUS Tomorrow' : `${current.view.title} – NUS Tomorrow`;
}

// Screens redraw at most once per frame.
let queued = false;
function requestRedraw() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; redraw(); });
}

const shared = {
  import: () => openImport(),
  'open-item': (el) => openItem(el.dataset.item, el.dataset.date),
  'set-venue': (el) => openVenue(el.dataset.venue),
  'add-event': () => openEvent(),
  'add-task': () => openTask(),
  'edit-task': (el) => openTask(state.tasks[el.dataset.id]),
  'toggle-task': (el) => toggleTask(el.dataset.id),
  'seen-changes': () => markChangesSeen(),
  reload: () => location.reload(),
  skip: (_, event) => { event.preventDefault(); main.focus(); },
};

function dispatch(name, el, event) {
  const action = current?.view.actions?.[name] || shared[name];
  return action?.(el, event, redraw);
}

document.addEventListener('click', (event) => {
  if (event.target.closest('dialog, #toasts')) return;
  const el = event.target.closest('[data-act]');
  if (el && !el.disabled) dispatch(el.dataset.act, el, event);
});
document.addEventListener('change', (event) => {
  if (event.target.closest('dialog')) return;
  if (event.target.dataset.change) dispatch(event.target.dataset.change, event.target, event);
});
document.addEventListener('input', (event) => {
  if (event.target.closest('dialog')) return;
  if (event.target.dataset.input) dispatch(event.target.dataset.input, event.target, event);
});
document.addEventListener('submit', (event) => {
  if (event.target.closest('dialog')) return;
  event.preventDefault();
  if (event.target.dataset.submit) dispatch(event.target.dataset.submit, event.target, event);
});

let lastPath = '';
addEventListener('hashchange', () => {
  document.querySelectorAll('dialog[open]').forEach((d) => { d.close(); d.remove(); });
  redraw();
  const path = location.hash.split('?')[0];
  if (path !== lastPath) {
    scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
  lastPath = path;
});

/** Links from the phone's share menu (?title=&text=&url=) and from the original app (?share=&year=). */
function handleIncomingLink() {
  const params = new URLSearchParams(location.search);
  const shared = params.get('share') || [params.get('url'), params.get('text'), params.get('title')].filter(Boolean).find((t) => /nusmods\.com/i.test(t));
  if (![...params.keys()].length) return;
  history.replaceState(null, '', location.pathname + location.hash);
  if (shared) openImport({ link: shared, acadYear: params.get('year') || '' });
}

async function start() {
  await loadStore();
  lastPath = location.hash.split('?')[0];
  setSaveErrorHandler(() => toast('That change could not be saved. Your device may be out of storage space.', { duration: 10000 }));
  subscribe(requestRedraw);
  matchMedia('(min-width: 720px)').addEventListener('change', requestRedraw);
  redraw();
  handleIncomingLink();

  // Keep countdowns honest, and catch up when the app comes back to the front.
  const tick = () => {
    if (document.visibilityState === 'visible') redraw();
  };
  setInterval(tick, 30000);
  document.addEventListener('visibilitychange', () => {
    tick();
    if (document.visibilityState === 'visible') autoRefresh();
  });
  addEventListener('online', autoRefresh);

  startTooltips();
  startServiceWorker();
  startReminders();
  startNativeApp({ onResume: planReminders });
  subscribe(updateBadge);
  updateBadge();
  autoRefresh();
}

async function autoRefresh() {
  if (!timetableList().length || navigator.onLine === false) return;
  await refreshCalendar();
  await refreshAll();
}

start();
