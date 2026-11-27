import { uid, dayKey } from './util.js';
import { statusLabel } from './tasks.js';

export const MAX_ACTIVITY = 2000;

export const CATEGORIES = [
  { id: 'task', label: 'Задачи' },
  { id: 'document', label: 'Документы' },
  { id: 'chat', label: 'Ассистент' },
  { id: 'automation', label: 'Автоматизации' },
  { id: 'prompt', label: 'Промпты' },
  { id: 'settings', label: 'Настройки' },
];

export const categoryOf = (type) => {
  const prefix = String(type).split('.')[0];
  if (prefix === 'data') return 'settings';
  return CATEGORIES.some((c) => c.id === prefix) ? prefix : 'settings';
};

export function describeEvent(event) {
  const p = event.payload ?? {};
  switch (event.type) {
    case 'task.created': return `Создана задача «${p.task?.title}»`;
    case 'task.updated': return `Изменена задача «${p.task?.title}»`;
    case 'task.deleted': return `Удалена задача «${p.task?.title}»`;
    case 'task.status_changed': return `«${p.task?.title}»: ${statusLabel(p.from)} → ${statusLabel(p.to)}`;
    case 'document.uploaded': return `Загружен документ «${p.document?.name}»`;
    case 'document.deleted': return `Удалён документ «${p.document?.name}»`;
    case 'chat.message': return `Сообщение ассистенту в «${p.thread?.title}»`;
    case 'chat.completed': return `Ассистент ответил в «${p.thread?.title}»${p.mode === 'live' ? '' : ' (демо)'}`;
    case 'chat.failed': return `Ошибка ответа в «${p.thread?.title}»: ${p.error}`;
    case 'chat.thread_deleted': return `Удалён диалог «${p.thread?.title}»`;
    case 'automation.created': return `Создана автоматизация «${p.automation?.name}»`;
    case 'automation.updated': return `Изменена автоматизация «${p.automation?.name}»`;
    case 'automation.toggled': return `Автоматизация «${p.automation?.name}» ${p.automation?.enabled ? 'включена' : 'выключена'}`;
    case 'automation.deleted': return `Удалена автоматизация «${p.automation?.name}»`;
    case 'automation.run': return `Сработала «${p.run?.name}»: ${p.run?.results?.join('; ') || 'без действий'}`;
    case 'prompt.created': return `Добавлен промпт «${p.prompt?.title}»`;
    case 'prompt.updated': return `Изменён промпт «${p.prompt?.title}»`;
    case 'prompt.deleted': return `Удалён промпт «${p.prompt?.title}»`;
    case 'prompt.used': return `Использован промпт «${p.prompt?.title}»`;
    case 'settings.updated': return `Обновлены настройки: ${p.section ?? 'общие'}`;
    case 'data.imported': return 'Импортированы данные рабочего пространства';
    case 'data.reset': return 'Данные рабочего пространства очищены';
    default: return event.type;
  }
}

export function createEntry(event, now = Date.now()) {
  return {
    id: uid('act'),
    type: event.type,
    category: categoryOf(event.type),
    source: event.source ?? 'user',
    at: event.at ?? now,
    summary: describeEvent(event),
    meta: event.meta ?? (event.type === 'chat.completed' ? { mode: event.payload?.mode } : undefined),
  };
}

export function appendActivity(state, entry) {
  return { ...state, activity: [entry, ...(state.activity ?? [])].slice(0, MAX_ACTIVITY) };
}

export function filterActivity(entries, { category = '', query = '' } = {}) {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => (!category || e.category === category) && (!q || e.summary.toLowerCase().includes(q)));
}

export function groupByDay(entries) {
  const groups = [];
  let current = null;
  for (const e of entries) {
    const key = dayKey(e.at);
    if (!current || current.day !== key) {
      current = { day: key, ts: e.at, items: [] };
      groups.push(current);
    }
    current.items.push(e);
  }
  return groups;
}

export function countByCategory(entries) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0]));
  for (const e of entries) counts[e.category] = (counts[e.category] ?? 0) + 1;
  return counts;
}
