// Charts made of HTML with one stretched SVG for lines, so text keeps its size on every screen.
// Values are always readable without hovering: as labels beside the marks, or in "Show as a table".

import { html, trusted } from './html.js';
import { componentPercent, fmtNumber, weightOf } from '../core/grades.js';

const pct = (value) => `${Math.round(value * 1000) / 1000}%`;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Tooltip text: a heading, then one "hue|value|label" line per value. */
const tip = (heading, rows) => [heading, ...rows.map((r) => `${r.hue ?? ''}|${r.value}|${r.label}`)].join('\n');

const asTable = (caption, head, rows) => html`
  <details class="more table-view"><summary>Show as a table</summary>
    <div class="table-scroll"><table><caption class="sr">${caption}</caption><thead><tr>${head.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead>
      <tbody>${rows.map((row) => html`<tr>${row.map((cell, i) => (i ? html`<td>${cell}</td>` : html`<th scope="row">${cell}</th>`))}</tr>`)}</tbody></table></div></details>`;

/** How the 100 points of a module are split: earned, lost, still to come, and weight not entered. */
export function pointsBar(summary, { target = null, legend = true } = {}) {
  const { earned, completedWeight, remainingWeight, unassigned, over } = summary;
  if (over) return '';
  const shownEarned = clamp(earned, 0, 100);
  const parts = [
    ['earned', 'Earned', shownEarned],
    ['lost', 'Lost', Math.max(0, completedWeight - earned)],
    ['left', 'Still to come', Math.max(0, remainingWeight - unassigned)],
    ['unknown', 'Not entered yet', unassigned],
  ].filter(([, , value]) => value > 0.0001);
  const goal = Number(target);
  const hasGoal = goal > 0 && goal <= 100;
  const spoken = parts.map(([, label, value]) => `${label.toLowerCase()} ${fmtNumber(value)}`).join(', ');
  return html`
    <div class="points">
      <div class="points-bar" role="img" aria-label="Out of 100 points: ${spoken}${hasGoal ? `. Target ${fmtNumber(goal)}` : ''}">
        <div class="points-track">${parts.map(([kind, label, value]) => html`<span class="seg seg-${kind}" style="flex-grow:${value}" data-tip="${tip(label, [{ value: `${fmtNumber(value, 2)} points`, label: 'out of 100' }])}"></span>`)}</div>
        ${hasGoal ? html`<span class="goal" style="left:${pct(goal)}" data-tip="${tip('Target', [{ value: `${fmtNumber(goal)}%`, label: 'overall' }])}"></span>` : ''}
      </div>
      ${legend ? html`<ul class="legend">${parts.map(([kind, label, value]) => html`<li><i class="key seg-${kind}"></i>${label} <b>${fmtNumber(value, 2)}</b></li>`)}${hasGoal ? html`<li><i class="key key-goal"></i>Target <b>${fmtNumber(goal)}%</b></li>` : ''}</ul>` : ''}
    </div>`;
}

/** One bar per assessment. Length is its weight, and the filled part is the mark. */
export function breakdown(components) {
  const widest = Math.max(1, ...components.map(weightOf));
  return html`
    <ul class="bars">${components.map((c) => {
      const percent = componentPercent(c);
      const weight = weightOf(c);
      return html`<li class="bar-row" data-key="bar-${c.id}">
        <span class="bar-name">${c.name}</span>
        <span class="bar-line"><span class="bar-track${percent === null ? ' open' : ''}" style="width:${pct((weight / widest) * 100)}" data-tip="${tip(c.name, [
          { value: percent === null ? 'Not graded' : `${fmtNumber(percent)}%`, label: 'mark' }, { value: `${fmtNumber(weight)}%`, label: 'weight' },
          ...(percent === null ? [] : [{ value: fmtNumber((percent / 100) * weight, 2), label: 'points earned' }]),
        ])}"><span class="bar-fill" style="width:${pct(clamp(percent ?? 0, 0, 100))}"></span></span></span>
        <span class="bar-value"><b>${percent === null ? '–' : `${fmtNumber(percent)}%`}</b> of ${fmtNumber(weight)}%</span></li>`;
    })}</ul>
    <p class="hint">A longer bar is worth more of the module. The filled part is your mark.</p>`;
}

/**
 * Lines over evenly spaced steps.
 * series: [{ name, hue, values, line = true }] with one value (or null) per label.
 */
export function lineChart({ label, labels, shortLabels = labels, series, min, max, ticks, format = fmtNumber, reference = null, firstColumn }) {
  const count = labels.length;
  const x = (i) => (count === 1 ? 50 : 4 + (i / (count - 1)) * 92);
  const y = (v) => 100 - ((clamp(v, min, max) - min) / (max - min)) * 100;
  const band = count === 1 ? 100 : 92 / (count - 1);
  // The hover zone around each point, kept inside the plot. End points are not in the middle of theirs.
  const from = (i) => Math.max(0, x(i) - band / 2);
  const to = (i) => Math.min(100, x(i) + band / 2);
  const path = (values) => {
    let drawing = false;
    return values.map((v, i) => {
      if (v === null) { drawing = false; return ''; }
      const step = `${drawing ? 'L' : 'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`;
      drawing = true;
      return step;
    }).join('');
  };
  // With many steps, show only some labels so they never overlap.
  const every = Math.ceil(count / 6);
  return html`
    <figure class="chart" aria-label="${label}">
      ${series.length > 1 ? html`<ul class="legend">${series.map((s) => html`<li><i class="key ${s.line === false ? 'key-dot' : 'key-line'} hue-${s.hue}"></i>${s.name}</li>`)}</ul>` : ''}
      <div class="plot">
        ${ticks.map((t) => html`<span class="grid-line" style="top:${pct(y(t))}"><em>${format(t)}</em></span>`)}
        <div class="plot-area">
          ${reference ? html`<span class="ref-line" style="top:${pct(y(reference.value))}"><em>${reference.label}</em></span>` : ''}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${series.filter((s) => s.line !== false).map((s) => html`<path class="hue-${s.hue}" d="${path(s.values)}"/>`)}</svg>
          ${series.map((s) => s.values.map((v, i) => (v === null ? '' : html`<i class="marker hue-${s.hue}" style="left:${pct(x(i))};top:${pct(y(v))}"></i>`)))}
          ${labels.map((name, i) => html`<span class="hit" tabindex="0" role="img" style="left:${pct(from(i))};right:${pct(100 - to(i))};--at:${pct(((x(i) - from(i)) / (to(i) - from(i))) * 100)}" data-at="${(x(i) - from(i)) / (to(i) - from(i))}"
            aria-label="${name}: ${series.filter((s) => s.values[i] !== null).map((s) => `${s.name} ${format(s.values[i])}`).join(', ')}"
            data-tip="${tip(name, series.filter((s) => s.values[i] !== null).map((s) => ({ hue: s.hue, value: format(s.values[i]), label: s.name })))}"></span>`)}
        </div>
        <div class="x-labels" aria-hidden="true">${shortLabels.map((name, i) => (i % every && i !== count - 1 ? '' : html`<span style="left:${pct(x(i))}">${name}</span>`))}</div>
      </div>
      ${asTable(label, [firstColumn, ...series.map((s) => s.name)], labels.map((name, i) => [name, ...series.map((s) => (s.values[i] === null ? '–' : format(s.values[i])))]))}
    </figure>`;
}

/** Number of modules at each letter grade. */
export function gradeColumns(distribution) {
  const most = Math.max(1, ...distribution.map((d) => d.count));
  return html`
    <figure class="columns" aria-label="Number of modules at each grade">
      ${distribution.map((d) => html`<div class="column"${d.count ? html` tabindex="0" role="img" aria-label="${d.grade}: ${d.count}, ${d.codes.join(', ')}" data-tip="${tip(d.grade, [{ hue: 1, value: String(d.count), label: d.codes.join(', ') }])}"` : trusted(' aria-hidden="true"')}>
        <b>${d.count || ''}</b><span class="column-bar hue-1" style="height:${d.count ? pct((d.count / most) * 100) : '0'}"></span><em>${d.grade}</em></div>`)}
    </figure>`;
}

/** Shows details for any element with data-tip, on hover, touch and keyboard focus. */
export function startTooltips() {
  const box = document.createElement('div');
  box.className = 'tooltip';
  box.hidden = true;
  box.setAttribute('aria-hidden', 'true');
  document.body.append(box);
  let target = null;

  const place = (cx, cy) => {
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${clamp(cx - width / 2, 8, innerWidth - width - 8)}px`;
    box.style.top = `${cy - height - 14 < 8 ? cy + 18 : cy - height - 14}px`;
  };
  const show = (el, cx, cy) => {
    if (el !== target) {
      target = el;
      const [heading, ...rows] = el.dataset.tip.split('\n');
      const title = document.createElement('p');
      title.textContent = heading;
      box.replaceChildren(title, ...rows.map((row) => {
        const [hue, value, ...label] = row.split('|');
        const line = document.createElement('div');
        if (hue) line.append(Object.assign(document.createElement('i'), { className: `key key-line hue-${hue}` }));
        line.append(Object.assign(document.createElement('b'), { textContent: value }), Object.assign(document.createElement('span'), { textContent: label.join('|') }));
        return line;
      }));
      box.hidden = false;
    }
    place(cx, cy);
  };
  const hide = () => { target = null; box.hidden = true; };
  const find = (event) => event.target.closest?.('[data-tip]');

  document.addEventListener('pointermove', (event) => {
    const el = find(event);
    if (el) show(el, event.clientX, event.clientY);
    else if (target && target !== document.activeElement) hide();
  });
  const showAt = (el) => {
    const rect = el.getBoundingClientRect();
    show(el, rect.left + rect.width * Number(el.dataset.at ?? 0.5), rect.top + 10);
  };
  document.addEventListener('focusin', (event) => { if (find(event)) showAt(find(event)); });
  document.addEventListener('focusout', hide);
  addEventListener('scroll', () => {
    if (!target) return;
    if (target === document.activeElement) showAt(target);
    else hide();
  }, { passive: true, capture: true });
  addEventListener('hashchange', hide);
}
