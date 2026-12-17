import { html, render } from './html.js';
import { icon } from './icons.js';

let serial = 0;

/**
 * Opens a dialog (a sheet on phones). Returns { close, update, element }.
 * `body` is markup or a function returning markup. Handlers run on elements with data-act.
 */
export function openDialog({ title, body, footer = null, actions = {}, onInput, onChange, onSubmit, onClose, wide = false, initialFocus = null }) {
  const dialog = document.createElement('dialog');
  const titleId = `dialog-title-${(serial += 1)}`;
  dialog.className = wide ? 'dialog dialog-wide' : 'dialog';
  dialog.setAttribute('aria-labelledby', titleId);
  const opener = document.activeElement;
  const value = (part) => (typeof part === 'function' ? part() : part);

  const update = () => render(dialog, html`
    <form class="dialog-form" novalidate>
      <header class="dialog-head">
        <h2 id="${titleId}" tabindex="-1">${value(title)}</h2>
        <button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('close')}</button>
      </header>
      <div class="dialog-body">${value(body)}</div>
      ${footer ? html`<footer class="dialog-foot">${value(footer)}</footer>` : ''}
    </form>`);

  const close = (result) => {
    if (!dialog.open) return;
    dialog.close();
    dialog.remove();
    onClose?.(result);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  const api = { close, update, element: dialog, data: () => new FormData(dialog.querySelector('form')) };

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      // Only close from the backdrop when nothing has been typed.
      if (!dialog.querySelector('input[type=text], textarea, input[type=number], input[type=url]')) close();
      return;
    }
    const target = event.target.closest('[data-act]');
    if (!target || target.disabled) return;
    if (target.dataset.act === 'close') close();
    else actions[target.dataset.act]?.(target, api, event);
  });
  dialog.addEventListener('input', (event) => onInput?.(event.target, api));
  dialog.addEventListener('change', (event) => {
    const { change } = event.target.dataset;
    if (change) actions[change]?.(event.target, api, event);
    onChange?.(event.target, api);
  });
  dialog.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit?.(api);
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });

  document.body.append(dialog);
  update();
  dialog.showModal();
  const focusTarget = initialFocus ? dialog.querySelector(initialFocus) : dialog.querySelector('h2');
  focusTarget?.focus();
  return api;
}

/** Asks before something that cannot be undone. Resolves to true or false. */
export function confirmDialog({ title, message, confirmLabel, danger = true }) {
  return new Promise((resolve) => {
    openDialog({
      title,
      body: html`<p>${message}</p>`,
      footer: html`
        <button type="button" class="btn" data-act="close">Cancel</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="confirm">${confirmLabel}</button>`,
      actions: { confirm: (_, api) => api.close(true) },
      onClose: (result) => resolve(Boolean(result)),
    });
  });
}

let toastTimer;
/** A short message at the bottom of the screen, with an optional action such as Undo. */
export function toast(message, { action = null, onAction = null, duration = 5000 } = {}) {
  const region = document.getElementById('toasts');
  clearTimeout(toastTimer);
  render(region, html`<div class="toast"><span>${message}</span>${action ? html`<button type="button" class="toast-btn">${action}</button>` : ''}</div>`);
  const hide = () => render(region, '');
  const button = region.querySelector('.toast-btn');
  if (button) button.onclick = () => { hide(); onAction?.(); };
  // Stay above an open dialog, which sits in the browser's top layer.
  if (region.showPopover) {
    if (region.matches(':popover-open')) region.hidePopover();
    region.showPopover();
  }
  if (duration) toastTimer = setTimeout(hide, action ? Math.max(duration, 7000) : duration);
}
