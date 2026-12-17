// Pieces shared by several screens.

import { html, trusted } from './html.js';
import { icon } from './icons.js';
import { directionsUrl } from '../core/citymapper.js';
import { hasLocation, resolveVenue } from '../core/venues.js';
import { fmtRange } from '../core/dates.js';
import { shortType } from '../core/timetable.js';
import { courseList, savedVenues, state, timetableList } from '../data/store.js';

// A module keeps one colour on every screen. Colours are handed out within each semester, in the order modules first
// appeared, so modules taken together never share one (up to eight).
let colours = new Map();
let coloursFor = [];
export function moduleColour(code) {
  if (!code) return 0;
  if (coloursFor[0] !== state.timetables || coloursFor[1] !== state.courses) {
    coloursFor = [state.timetables, state.courses];
    colours = new Map();
    const terms = {};
    for (const t of timetableList()) for (const m of t.modules) (terms[t.id] ||= new Set()).add(m.code);
    for (const c of courseList()) (terms[`${c.acadYear}:${c.semester}`] ||= new Set()).add(c.code);
    for (const key of Object.keys(terms).sort()) [...terms[key]].forEach((c, i) => colours.set(c, (i % 8) + 1));
  }
  return colours.get(code) || 0;
}
export const colourClass = (code) => `hue-${moduleColour(code)}`;

export const codeChip = (code) => (code ? html`<span class="code ${colourClass(code)}">${code}</span>` : '');

export const itemName = (item) => (item.kind === 'lesson' ? shortType(item.lessonType) : item.kind === 'exam' ? 'Exam' : item.title);

export const placeFor = (venue) => resolveVenue(venue, savedVenues());

/** Directions link, or a way to set the location when it is not known. */
export function directionsButton(item, { label = 'Directions', className = 'btn', from = null } = {}) {
  const place = placeFor(item.venue);
  if (place.status === 'online') return '';
  if (!hasLocation(place)) {
    return item.venue
      ? html`<button type="button" class="${className}" data-act="set-venue" data-venue="${item.venue}">${icon('directions', 18)}Set location</button>`
      : '';
  }
  const url = directionsUrl({ to: { ...place, name: place.venue || place.name }, from, arriveBy: item.startAt > Date.now() ? item.startAt : null });
  return html`<a class="${className}" href="${url}" target="_blank" rel="noopener" data-act="directions">${icon('directions', 18)}${label}</a>`;
}

export function venueLabel(venue) {
  const place = placeFor(venue);
  if (place.status === 'none') return 'Venue not set';
  if (place.status === 'online') return 'Online';
  return place.room ? `${venue}, ${place.room}` : venue;
}

export const emptyState = ({ title, text = '', action = '' }) => html`
  <div class="empty"><p class="empty-title">${title}</p>${text ? html`<p>${text}</p>` : ''}${action}</div>`;

export const notice = (kind, body, action = '') => html`
  <div class="notice notice-${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${icon(kind === 'info' ? 'info' : 'warning', 18)}<div class="notice-body">${body}</div>${action}</div>`;

export const switchField = ({ name, label, hint = '', checked, act }) => html`
  <label class="switch-row"><span><span class="switch-label">${label}</span>${hint ? html`<span class="hint">${hint}</span>` : ''}</span>
    <input type="checkbox" role="switch" name="${name}" data-change="${act}"${checked ? trusted(' checked') : ''}></label>`;

export const options = (list, selected) => list.map((entry) => {
  const [value, label] = Array.isArray(entry) ? entry : [entry, entry];
  return html`<option value="${value}"${String(value) === String(selected ?? '') ? trusted(' selected') : ''}>${label}</option>`;
});

export const tabs = (items, current, label) => html`
  <nav class="tabs" aria-label="${label}">${items.map(([href, text]) => html`<a href="${href}"${href === current ? trusted(' aria-current="page"') : ''}>${text}</a>`)}</nav>`;

export const timeRange = (item) => fmtRange(item.start, item.end);
