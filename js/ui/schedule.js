// The day ribbon and the lesson list, used by Home and Timetable.

import { html, trusted } from './html.js';
import { icon } from './icons.js';
import { colourClass, itemName, placeFor, venueLabel } from './parts.js';
import { fmtDuration, fmtTime } from '../core/dates.js';
import { estimateWalk } from '../core/citymapper.js';

/** The shape of a day on one line: blocks for lessons, gaps for free time, a marker for now. */
export function dayRibbon(day, nowMinutes = null) {
  const from = Math.min(480, ...day.items.map((i) => Math.floor(i.start / 60) * 60));
  const to = Math.max(1200, ...day.items.map((i) => Math.ceil(i.end / 60) * 60));
  const at = (minutes) => `${(((minutes - from) / (to - from)) * 100).toFixed(2)}%`;
  const ticks = [];
  for (let m = from; m <= to; m += 120) ticks.push(m);
  return html`
    <div class="ribbon" aria-hidden="true">
      <div class="ribbon-track">
        ${day.items.map((item) => html`<span class="ribbon-block ${colourClass(item.code)} ${item.kind}" style="left:${at(item.start)};width:calc(${at(from + item.end - item.start)} - 2px)"></span>`)}
        ${nowMinutes !== null && nowMinutes >= from && nowMinutes <= to ? html`<span class="ribbon-now" style="left:${at(nowMinutes)}"></span>` : ''}
      </div>
      <div class="ribbon-ticks">${ticks.map((m) => html`<span style="left:${at(m)}">${fmtTime(m).replace(' ', '')}</span>`)}</div>
    </div>`;
}

/** Walking estimate between two classes when the gap is short enough to matter. */
export function transfer(previous, next) {
  if (!previous?.venue || !next?.venue || previous.venue === next.venue) return null;
  const gap = next.start - previous.end;
  if (gap < 0 || gap > 60) return null;
  const walk = estimateWalk(placeFor(previous.venue), placeFor(next.venue));
  return walk && walk.minutes >= 4 ? { ...walk, gap, tight: walk.minutes > gap } : null;
}

const STATUS_TEXT = { done: 'Finished', now: 'Now', next: 'Next' };

function slot(item, { now, nextKey }) {
  let status = '';
  if (now !== null) {
    if (item.endAt <= now) status = 'done';
    else if (item.startAt <= now) status = 'now';
    else if (item.key === nextKey) status = 'next';
  }
  let meta = item.venue || (item.kind === 'study' ? 'Study session' : 'Personal');
  if (item.kind === 'lesson') meta = venueLabel(item.venue);
  if (item.kind === 'exam') meta = item.venue ? venueLabel(item.venue) : 'Check your venue in EduRec';
  return html`
    <li class="slot ${status} ${colourClass(item.code)}" data-key="${item.key}">
      <button type="button" class="slot-btn" data-act="open-item" data-item="${item.key}" data-date="${item.date}"${status === 'now' ? trusted(' aria-current="time"') : ''}>
        <span class="slot-time">${fmtTime(item.start)}<span>${fmtTime(item.end)}</span></span>
        <span class="slot-bar"></span>
        <span class="slot-main">
          <span class="slot-title">${item.code ? html`<strong>${item.code}</strong> ` : ''}${itemName(item)}</span>
          <span class="slot-meta">${meta}</span>
        </span>
        ${item.conflict && status !== 'done' ? html`<span class="tag tag-warn">${icon('warning', 14)}Clash</span>` : ''}
        ${status ? html`<span class="tag tag-${status}">${STATUS_TEXT[status]}</span>` : ''}
      </button>
    </li>`;
}

export function scheduleList(day, { now = null, nextKey = null } = {}) {
  const rows = [];
  day.items.forEach((item, i) => {
    const previous = day.items[i - 1];
    const gap = previous ? item.start - Math.max(...day.items.slice(0, i).map((x) => x.end)) : 0;
    const walk = transfer(previous, item);
    if (gap >= 30 || walk) {
      rows.push(html`
        <li class="gap" data-key="gap-${item.key}">
          <span>${gap >= 30 ? `${fmtDuration(gap)} free` : gap > 0 ? `${fmtDuration(gap)} between classes` : 'Straight after'}</span>
          ${walk ? html`<span class="${walk.tight ? 'gap-warn' : ''}">${icon(walk.tight ? 'warning' : 'walk', 14)}about ${walk.minutes} min on foot</span>` : ''}
        </li>`);
    }
    rows.push(slot(item, { now, nextKey }));
  });
  return html`<ol class="slots">${rows}</ol>`;
}

export function cancelledNote(day) {
  if (!day.holiday || !day.cancelled.length) return '';
  const count = day.cancelled.length;
  return html`<p class="hint">${count === 1 ? 'One lesson does' : `${count} lessons do`} not take place because of ${day.holiday}. Check with your lecturers about make-up classes.</p>`;
}

/** Side-by-side columns for items that overlap. */
export function columns(items) {
  const placed = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const count = Math.max(0, ...cluster.map((p) => p.column + 1));
    cluster.forEach((p) => { p.count = count; });
    cluster = [];
  };
  for (const item of items) {
    if (item.start >= clusterEnd) flush();
    const taken = cluster.filter((p) => p.item.end > item.start).map((p) => p.column);
    let column = 0;
    while (taken.includes(column)) column += 1;
    const entry = { item, column, count: 1 };
    cluster.push(entry);
    placed.push(entry);
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return placed;
}
