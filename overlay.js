import { h, trapFocus } from './dom.js';
import { icon } from './icons.js';

// ---------- Уведомления ----------

let toastRoot;
export function toast(message, { tone = 'neutral', action, timeout = 4200 } = {}) {
  toastRoot ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const el = h('div', { class: `toast toast-${tone}` },
    h('span', { class: 'toast-text' }, message),
    action && h('button', { class: 'toast-action', onClick: () => { action.run(); dismiss(); } }, action.label),
  );
  const dismiss = () => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 160);
  };
  toastRoot.append(el);
  setTimeout(dismiss, timeout);
  return dismiss;
}

// ---------- Модальное окно ----------

/**
 * openModal({ title, body, footer, size }) → { close, el }
 * body и footer могут быть узлами или функциями (close) => узел.
 */
export function openModal({ title, body, footer, size = 'md', onClose, labelledBy } = {}) {
  const previous = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.add('leaving');
    if (dialog.contains(document.activeElement)) document.activeElement.blur();
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => overlay.remove(), 140);
    onClose?.();
    previous?.focus?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else trapFocus(dialog, e);
  };
  const titleId = labelledBy ?? `m-${Math.random().toString(36).slice(2, 8)}`;
  const resolve = (x) => (typeof x === 'function' ? x(close) : x);
  const dialog = h('div', { class: `modal modal-${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('header', { class: 'modal-head' },
      h('h2', { id: titleId }, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Закрыть', onClick: close }, icon('close')),
    ),
    h('div', { class: 'modal-body' }, resolve(body)),
    footer && h('footer', { class: 'modal-foot' }, resolve(footer)),
  );
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => { if (e.target === overlay) close(); } }, dialog);
  document.body.append(overlay);
  document.addEventListener('keydown', onKey, true);
  requestAnimationFrame(() => (dialog.querySelector('[autofocus], input, textarea, select, button.primary') ?? dialog.querySelector('button'))?.focus());
  return { close, el: dialog };
}

export function confirmDialog({ title, message, confirmLabel = 'Удалить', tone = 'danger' }) {
  return new Promise((resolve) => {
    let result = false;
    openModal({
      title,
      size: 'sm',
      body: h('p', { class: 'muted' }, message),
      footer: (close) => [
        h('button', { class: 'btn', onClick: close }, 'Отмена'),
        h('button', { class: `btn ${tone === 'danger' ? 'danger' : 'primary'}`, autofocus: true, onClick: () => { result = true; close(); } }, confirmLabel),
      ],
      onClose: () => resolve(result),
    });
  });
}

// ---------- Боковая панель (drawer) ----------

export function openDrawer({ title, body, footer, onClose }) {
  const previous = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    panel.classList.add('leaving');
    overlay.classList.add('leaving');
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => overlay.remove(), 180);
    onClose?.();
    previous?.focus?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && !e.target.closest?.('select')) { e.stopPropagation(); close(); }
    else trapFocus(panel, e);
  };
  const resolve = (x) => (typeof x === 'function' ? x(close) : x);
  const panel = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', { class: 'drawer-head' },
      h('span', { class: 'drawer-title' }, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Закрыть', onClick: close }, icon('close')),
    ),
    h('div', { class: 'drawer-body' }, resolve(body)),
    footer && h('footer', { class: 'drawer-foot' }, resolve(footer)),
  );
  const overlay = h('div', { class: 'overlay overlay-drawer', onMousedown: (e) => { if (e.target === overlay) close(); } }, panel);
  document.body.append(overlay);
  document.addEventListener('keydown', onKey, true);
  requestAnimationFrame(() => panel.querySelector('input, textarea, select, button:not(.icon-btn)')?.focus());
  return { close, el: panel };
}
