// Палитра команд (⌘K / Ctrl+K): навигация, действия и поиск по данным.

import { h, replace, trapFocus } from './dom.js';
import { icon } from './icons.js';

export function createPalette(getItems) {
  let overlay = null;

  function open(initialQuery = '') {
    if (overlay) return;
    const previous = document.activeElement;
    let active = 0;
    let results = [];
    const input = h('input', {
      class: 'palette-input', type: 'text', placeholder: 'Команда или поиск…', value: initialQuery,
      'aria-label': 'Команда или поиск', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list', autocomplete: 'off', spellcheck: 'false',
    });
    const list = h('div', { class: 'palette-list', id: 'palette-list', role: 'listbox' });
    const panel = h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Палитра команд' },
      h('div', { class: 'palette-search' }, icon('search'), input, h('kbd', null, 'Esc')),
      list,
      h('div', { class: 'palette-foot' },
        h('span', null, h('kbd', null, '↑'), h('kbd', null, '↓'), ' выбор'),
        h('span', null, h('kbd', null, 'Enter'), ' выполнить'),
      ),
    );
    overlay = h('div', { class: 'overlay overlay-palette', onMousedown: (e) => { if (e.target === overlay) close(); } }, panel);

    function close() {
      if (!overlay) return;
      const o = overlay;
      overlay = null;
      o.classList.add('leaving');
      input.blur();
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => o.remove(), 120);
      previous?.focus?.();
    }

    function run(item) {
      close();
      setTimeout(() => item.run(), 0);
    }

    function score(item, q) {
      if (!q) return 1;
      const text = `${item.title} ${item.keywords ?? ''} ${item.group}`.toLowerCase();
      const title = item.title.toLowerCase();
      if (title.startsWith(q)) return 3;
      if (title.includes(q)) return 2;
      return q.split(/\s+/).every((part) => text.includes(part)) ? 1 : 0;
    }

    function render() {
      const q = input.value.trim().toLowerCase();
      const scored = getItems(q).map((item, i) => ({ item, i, s: score(item, q) })).filter((x) => x.s > 0);
      // Группы не перемешиваются: сначала группа с лучшим совпадением, внутри — по релевантности
      const groupBest = new Map();
      scored.forEach((x) => groupBest.set(x.item.group, Math.max(groupBest.get(x.item.group) ?? 0, x.s)));
      const groupOrder = [...groupBest.keys()];
      results = scored
        .sort((a, b) => (q
          ? groupBest.get(b.item.group) - groupBest.get(a.item.group) || groupOrder.indexOf(a.item.group) - groupOrder.indexOf(b.item.group) || b.s - a.s || a.i - b.i
          : (a.item.order ?? 50) - (b.item.order ?? 50)))
        .slice(0, 40)
        .map((x) => x.item);
      active = Math.min(active, Math.max(0, results.length - 1));
      if (!results.length) {
        replace(list, h('div', { class: 'palette-empty' }, 'Ничего не найдено. Попробуйте другое слово.'));
        return;
      }
      const nodes = [];
      let group = null;
      results.forEach((item, i) => {
        if (item.group !== group) {
          group = item.group;
          nodes.push(h('div', { class: 'palette-group', role: 'presentation' }, group));
        }
        nodes.push(h('div', {
          class: ['palette-item', i === active && 'active'], role: 'option', id: `pi-${i}`, 'aria-selected': String(i === active),
          onMousemove: () => { if (active !== i) { active = i; highlight(); } },
          onClick: () => run(item),
        },
        icon(item.icon ?? 'chevronRight'),
        h('span', { class: 'palette-title' }, item.title),
        item.hint && h('span', { class: 'palette-hint' }, item.hint),
        item.shortcut && h('span', { class: 'palette-shortcut' }, item.shortcut.split(' ').map((k) => h('kbd', null, k))),
        ));
      });
      replace(list, nodes);
      input.setAttribute('aria-activedescendant', `pi-${active}`);
    }

    function highlight() {
      list.querySelectorAll('.palette-item').forEach((el, i) => {
        el.classList.toggle('active', i === active);
        el.setAttribute('aria-selected', String(i === active));
      });
      input.setAttribute('aria-activedescendant', `pi-${active}`);
      list.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
    }

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % Math.max(1, results.length); highlight(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + results.length) % Math.max(1, results.length); highlight(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (results[active]) run(results[active]); }
      else trapFocus(panel, e);
    }

    input.addEventListener('input', () => { active = 0; render(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    render();
    requestAnimationFrame(() => { input.focus(); input.select(); });
  }

  return { open, isOpen: () => Boolean(overlay) };
}
