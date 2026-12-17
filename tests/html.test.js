import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, html } from '../js/ui/html.js';
import { breakdown, lineChart, pointsBar } from '../js/ui/charts.js';
import { summarise } from '../js/core/grades.js';

test('text from outside can never become markup', () => {
  const attack = '"><img src=x onerror=alert(1)>';
  assert.equal(escapeHtml(attack), '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
  assert.ok(!String(html`<p title="${attack}">${attack}</p>`).includes('<img'));
  assert.ok(!String(html`<ul>${[attack, attack].map((a) => html`<li>${a}</li>`)}</ul>`).includes('<img'));
});

test('nested templates are kept, and empty values show nothing', () => {
  assert.equal(String(html`<b>${html`<i>${1}</i>`}</b>`), '<b><i>1</i></b>');
  assert.equal(String(html`${null}${undefined}${false}${true}${0}`), '0');
});

test('the points bar describes itself in words', () => {
  const parts = [{ weight: 20, marks: 18, max: 20 }, { weight: 30, marks: 24, max: 30 }, { weight: 50 }];
  const text = String(pointsBar(summarise(parts), { target: 80 }));
  assert.ok(text.includes('earned 42, lost 8, still to come 50. Target 80'));
  assert.equal(pointsBar(summarise([...parts, { weight: 10 }])), '', 'nothing is drawn when weights pass 100%');
});

test('charts survive unusual names and single points', () => {
  const text = String(breakdown([{ id: '1', name: '<script>', weight: 10, marks: 5, max: 10 }]));
  assert.ok(!text.includes('<script>'));
  const line = String(lineChart({ label: 'x', firstColumn: 'x', labels: ['a'], series: [{ name: 's', hue: 1, values: [3] }], min: 0, max: 5, ticks: [0, 5] }));
  assert.ok(!/NaN|undefined/.test(line));
});
