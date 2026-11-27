// Точка входа клиента: хранилище, оболочка, маршрутизация, палитра команд, горячие клавиши.

import { createStore } from './core/store.js';
import { buildSeed } from './core/seed.js';
import { createActions } from './services/actions.js';
import { fetchConfig } from './services/ai.js';
import { h, replace } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { toast } from './ui/overlay.js';
import { createPalette } from './ui/palette.js';
import { initials } from './ui/format.js';
import { openNewTask } from './views/task-editor.js';

import overview from './views/overview.js';
import chat from './views/chat.js';
import documents from './views/documents.js';
import tasks from './views/tasks.js';
import automations from './views/automations.js';
import prompts from './views/prompts.js';
import history from './views/history.js';
import analytics from './views/analytics.js';
import settings from './views/settings.js';

const VIEWS = { overview, chat, documents, tasks, automations, prompts, history, analytics, settings };

const NAV = [
  { group: 'Работа', items: [['overview', 'Обзор', 'overview', 'o'], ['chat', 'Ассистент', 'chat', 'a'], ['documents', 'Документы', 'document', 'd'], ['tasks', 'Задачи', 'tasks', 't']] },
  { group: 'Инструменты', items: [['automations', 'Автоматизации', 'automation', 'u'], ['prompts', 'Промпты', 'prompt', 'p']] },
  { group: 'Отчёты', items: [['analytics', 'Аналитика', 'analytics', 'n'], ['history', 'История', 'history', 'h']] },
];

// ---------- Состояние ----------

const store = createStore();
if (store.isFresh) store.setState((s) => buildSeed(s));

const ai = {
  config: { reachable: false, mode: 'checking' },
  listeners: new Set(),
  async refresh() {
    this.config = await fetchConfig();
    this.listeners.forEach((fn) => fn(this.config));
    return this.config;
  },
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
};

const actions = createActions(store, {
  onEffect(effect) {
    if (effect.type === 'notify') toast(effect.message);
    if (effect.type === 'webhook') toast(`Демо: вебхук на ${effect.url} записан в историю, но не отправлен`);
  },
});

// ---------- Маршрутизация ----------

function parseHash() {
  const [route, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { route: VIEWS[route] ? route : 'overview', param: rest.length ? decodeURIComponent(rest.join('/')) : null };
}

export function navigate(path) {
  const next = `#/${path}`;
  if (location.hash === next) onRoute();
  else location.hash = next;
}

// ---------- Оболочка ----------

const root = document.getElementById('app');
const viewEl = h('div', { class: 'view', id: 'view', tabindex: '-1' });
const crumbTitle = h('strong');
const navCounts = {};
const navLinks = {};
const statusEl = h('a', { class: 'ai-status', href: '#/settings/connection' });
const wsName = h('span', { class: 'ws-name' });
const wsMark = h('span', { class: 'ws-mark' });
const profileChip = h('a', { class: 'profile-chip', href: '#/settings/profile' });

const sidebar = h('nav', { class: 'sidebar', 'aria-label': 'Основная навигация' },
  h('button', { class: 'ws-switch', onClick: () => navigate('settings/workspace'), title: 'Настройки пространства' }, wsMark, wsName),
  h('button', { class: 'search-trigger', onClick: () => palette.open() }, icon('search'), h('span', null, 'Поиск и команды'), h('kbd', null, isMac() ? '⌘K' : 'Ctrl K')),
  NAV.map(({ group, items }) => h('div', { class: 'nav-group' },
    h('div', { class: 'nav-label' }, group),
    items.map(([id, label, ic]) => {
      navCounts[id] = h('span', { class: 'nav-count' });
      navLinks[id] = h('a', { class: 'nav-item', href: `#/${id}` }, icon(ic), h('span', null, label), navCounts[id]);
      return navLinks[id];
    }),
  )),
  h('div', { class: 'sidebar-foot' },
    statusEl,
    h('a', { class: 'nav-item', href: '#/settings' }, icon('settings'), h('span', null, 'Настройки')),
    profileChip,
  ),
);
navLinks.settings = sidebar.querySelector('a[href="#/settings"]');

const topbar = h('header', { class: 'topbar' },
  h('button', { class: 'icon-btn menu-btn', 'aria-label': 'Открыть меню', onClick: () => root.classList.toggle('nav-open') }, icon('menu')),
  h('div', { class: 'crumbs' }, crumbTitle),
  h('div', { class: 'topbar-actions' },
    h('button', { class: 'btn ghost sm', onClick: () => openNewTask(ctx), title: 'Новая задача (C)' }, icon('plus', { size: 14 }), 'Задача'),
    h('button', { class: 'icon-btn', 'aria-label': 'Палитра команд', onClick: () => palette.open() }, icon('search')),
  ),
);

replace(root, sidebar, h('main', { class: 'main' }, topbar, viewEl));
root.removeAttribute('aria-busy');
root.addEventListener('click', (e) => {
  if (root.classList.contains('nav-open') && (e.target.closest('.nav-item, .profile-chip, .ai-status, .ws-switch') || !e.target.closest('.sidebar'))) {
    if (!e.target.closest('.menu-btn')) root.classList.remove('nav-open');
  }
});

function isMac() {
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

function renderShell(state) {
  wsName.textContent = state.workspace.name || 'Рабочее пространство';
  wsMark.textContent = (state.workspace.name || 'Р').trim()[0]?.toUpperCase() ?? 'Р';
  const open = state.tasks.filter((t) => t.status !== 'done').length;
  navCounts.tasks.textContent = open || '';
  navCounts.documents.textContent = state.documents.length || '';
  navCounts.automations.textContent = state.automations.filter((a) => a.enabled).length || '';
  const p = state.profile;
  replace(profileChip,
    h('span', { class: 'avatar', style: { background: `hsl(${p.avatarHue ?? 210} 28% 40%)` } }, initials(p.name)),
    h('span', { class: 'profile-meta' }, h('span', null, p.name || 'Ваш профиль'), h('span', { class: 'faint' }, p.role || 'Заполните в настройках')),
  );
}

function renderStatus(cfg) {
  const live = cfg.mode === 'live';
  const text = cfg.mode === 'checking' ? 'Проверяем подключение…'
    : live ? `Модель: ${cfg.model}`
      : cfg.reachable ? 'ИИ в демо-режиме' : 'Без сервера: демо-режим';
  replace(statusEl, h('span', { class: ['status-dot', live ? 'live' : cfg.mode === 'checking' ? '' : 'demo'] }), h('span', null, text));
}

// ---------- Виды ----------

let current = null; // { id, instance }

const ctx = {
  store, actions, ai, navigate, toast,
  openPalette: (q) => palette.open(q),
  get state() { return store.getState(); },
};

function onRoute() {
  const { route, param } = parseHash();
  const view = VIEWS[route];
  Object.entries(navLinks).forEach(([id, a]) => (id === route ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  crumbTitle.textContent = view.title;
  document.title = `${view.title} — Graphite`;
  if (current?.id === route && current.instance.setParam) {
    current.instance.setParam(param);
    return;
  }
  current?.instance.destroy?.();
  viewEl.replaceChildren();
  viewEl.classList.remove('view-enter');
  void viewEl.offsetWidth;
  viewEl.classList.add('view-enter');
  viewEl.scrollTop = 0;
  current = { id: route, instance: view.mount(viewEl, ctx, param) ?? {} };
  const active = document.activeElement;
  if (!active || active === document.body || !active.isConnected) viewEl.focus({ preventScroll: true });
}

let frame = 0;
store.subscribe(() => {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const state = store.getState();
    renderShell(state);
    current?.instance.update?.(state);
    if (store.persistError) toast('Не удалось сохранить данные в браузере: закончилось место. Удалите крупные документы.', { tone: 'danger' });
  });
});

ai.subscribe((cfg) => { renderStatus(cfg); current?.instance.onConfig?.(cfg); });

// ---------- Палитра команд ----------

const palette = createPalette((q) => {
  const s = store.getState();
  const items = [];
  NAV.flatMap((g) => g.items).forEach(([id, label, ic, key], i) => items.push({ group: 'Перейти', title: label, icon: ic, shortcut: `G ${key.toUpperCase()}`, order: i, run: () => navigate(id) }));
  items.push({ group: 'Перейти', title: 'Настройки', icon: 'settings', shortcut: 'G S', order: 9, run: () => navigate('settings') });
  items.push(
    { group: 'Действия', title: 'Новая задача', icon: 'plus', shortcut: 'C', order: 20, run: () => openNewTask(ctx) },
    { group: 'Действия', title: 'Новый диалог с ассистентом', icon: 'chat', order: 21, keywords: 'чат ии', run: () => { const t = actions.createThread(); navigate(`chat/${t.id}`); } },
    { group: 'Действия', title: 'Загрузить документ', icon: 'upload', order: 22, keywords: 'файл', run: () => navigate('documents/upload') },
    { group: 'Действия', title: 'Новая автоматизация', icon: 'automation', order: 23, run: () => navigate('automations/new') },
    { group: 'Действия', title: 'Новый промпт', icon: 'prompt', order: 24, run: () => navigate('prompts/new') },
    { group: 'Действия', title: 'Экспортировать данные', icon: 'download', order: 25, keywords: 'json резервная копия', run: () => navigate('settings/data') },
  );
  if (q) {
    s.tasks.forEach((t) => items.push({ group: 'Задачи', title: t.title, icon: 'tasks', keywords: t.tags.join(' '), hint: t.status === 'done' ? 'Готово' : '', run: () => navigate(`tasks/${t.id}`) }));
    s.documents.forEach((d) => items.push({ group: 'Документы', title: d.name, icon: 'document', run: () => navigate(`documents/${d.id}`) }));
    s.prompts.forEach((p) => items.push({ group: 'Промпты', title: p.title, icon: 'prompt', keywords: p.category, hint: p.category, run: () => navigate(`prompts/${p.id}`) }));
    s.threads.forEach((t) => items.push({ group: 'Диалоги', title: t.title, icon: 'chat', run: () => navigate(`chat/${t.id}`) }));
    s.automations.forEach((a) => items.push({ group: 'Автоматизации', title: a.name, icon: 'automation', run: () => navigate(`automations/${a.id}`) }));
  }
  return items;
});

// ---------- Горячие клавиши ----------

let pendingG = 0;
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    palette.open();
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.overlay:not(.leaving)')) return;
  const key = e.key.toLowerCase();
  if (pendingG && Date.now() - pendingG < 1200) {
    pendingG = 0;
    const map = { s: 'settings' };
    NAV.flatMap((g) => g.items).forEach(([id, , , k]) => { map[k] = id; });
    // Поддержка русской раскладки: те же физические клавиши
    const ru = { щ: 'o', ф: 'a', в: 'd', е: 't', г: 'u', з: 'p', т: 'n', р: 'h', ы: 's' };
    const target = map[key] ?? map[ru[key]];
    if (target) { e.preventDefault(); navigate(target); }
    return;
  }
  if (key === 'g' || key === 'п') { pendingG = Date.now(); return; }
  if (key === 'c' || key === 'с') { e.preventDefault(); openNewTask(ctx); }
  if (key === '/') { e.preventDefault(); palette.open(); }
});

window.addEventListener('hashchange', onRoute);

// ---------- Старт ----------

renderShell(store.getState());
renderStatus(ai.config);
onRoute();
ai.refresh();
