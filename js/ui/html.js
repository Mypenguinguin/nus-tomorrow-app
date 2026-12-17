// Safe templates. Every value placed in html`...` is escaped unless it is itself an html`...` result,
// so text from a link, a backup file or the API can never become markup.

class Markup {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);

function toText(value) {
  if (value === null || value === undefined || value === false || value === true) return '';
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(toText).join('');
  return escapeHtml(value);
}

export function html(strings, ...values) {
  return new Markup(strings.reduce((out, part, i) => out + part + (i < values.length ? toText(values[i]) : ''), ''));
}

/** Only for markup written in this project, such as icons. */
export const trusted = (text) => new Markup(text);

function sameNode(a, b) {
  return a.nodeType === b.nodeType && a.nodeName === b.nodeName
    && (a.nodeType !== 1 || (a.getAttribute('data-key') === b.getAttribute('data-key') && a.id === b.id));
}

function morphNode(from, to) {
  if (from.nodeType !== 1) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name) && !(name === 'open' && from.nodeName === 'DETAILS')) from.removeAttribute(name);
  for (const { name, value } of to.attributes) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  const editing = from === document.activeElement;
  if (from.nodeName === 'INPUT' && !editing) {
    from.value = to.getAttribute('value') ?? '';
    from.checked = to.hasAttribute('checked');
  }
  if (from.nodeName === 'TEXTAREA') {
    if (!editing) from.value = to.textContent;
    return;
  }
  morphChildren(from, to);
  if (from.nodeName === 'SELECT' && !editing) {
    const selected = [...from.options].findIndex((option) => option.hasAttribute('selected'));
    from.selectedIndex = Math.max(0, selected);
  }
}

function morphChildren(from, to) {
  let current = from.firstChild;
  for (const next of [...to.childNodes]) {
    let match = current;
    if (match && !sameNode(match, next)) {
      // Look ahead for a keyed element that moved, otherwise insert.
      const keyed = next.nodeType === 1 && (next.id || next.getAttribute('data-key'));
      match = null;
      if (keyed) for (let n = current; n; n = n.nextSibling) if (sameNode(n, next)) { match = n; break; }
    }
    if (!match) {
      from.insertBefore(next, current);
      continue;
    }
    if (match !== current) from.insertBefore(match, current);
    else current = current.nextSibling;
    morphNode(match, next);
  }
  while (current) {
    const next = current.nextSibling;
    current.remove();
    current = next;
  }
}

/** Updates an element to match new markup, keeping focus, scroll position and typed text. */
export function render(element, markup) {
  const template = document.createElement('template');
  template.innerHTML = toText(markup);
  const target = element.cloneNode(false);
  target.append(template.content);
  morphChildren(element, target);
}
