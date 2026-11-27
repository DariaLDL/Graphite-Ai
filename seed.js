// Демонстрационные данные для первого запуска. В интерфейсе они помечены как демо
// и удаляются одной кнопкой в настройках.

import { createTask } from './tasks.js';
import { createPrompt, SEED_PROMPTS } from './prompts.js';
import { createAutomation, PRESETS } from './automations.js';
import { analyzeDocument } from './documents.js';
import { createEntry } from './activity.js';
import { DAY, uid } from './util.js';

export const SAMPLE_DOCUMENT = {
  name: 'Бриф — редизайн клиентского кабинета.md',
  type: 'md',
  raw: `# Бриф: редизайн клиентского кабинета

## Контекст
Клиентский кабинет используют около четырёх тысяч компаний. Основные жалобы — медленная навигация, перегруженная главная страница и непонятные статусы заказов. Поддержка получает до 300 обращений в неделю, связанных с поиском документов.

## Цель
Сократить время поиска документа вдвое и снизить число обращений в поддержку на 30% за квартал после запуска.

## Требования
Новая навигация должна строиться вокруг задач пользователя, а не структуры отделов. Статусы заказов нужно привести к пяти понятным состояниям. Поиск должен работать по номеру заказа, контрагенту и сумме.

## Договорённости
- [ ] Подготовить карту текущих сценариев до 05.12
- [ ] Согласовать список статусов с отделом логистики
- [ ] Провести пять интервью с активными клиентами
Дизайнеру необходимо собрать прототип главной страницы к следующему созвону. Аналитик должен выгрузить статистику обращений за полгода.

## Риски
Интеграция с учётной системой может задержать запуск. Часть клиентов привыкла к старому интерфейсу, поэтому нужен переходный период с переключателем версий.
`,
};

const TASKS = [
  ['Собрать карту текущих сценариев', 'progress', 'high', ['исследование', 'клиент'], 9, null, 1],
  ['Интервью с пятью активными клиентами', 'todo', 'medium', ['исследование'], 6, null, 4],
  ['Согласовать статусы заказов с логистикой', 'todo', 'urgent', ['клиент'], 3, null, 0],
  ['Прототип главной страницы', 'progress', 'high', ['дизайн'], 5, null, 2],
  ['Выгрузить статистику обращений', 'done', 'medium', ['аналитика'], 12, 10],
  ['Обновить дизайн-систему: таблицы', 'done', 'low', ['дизайн'], 11, 7],
  ['Подготовить смету на второй этап', 'backlog', 'medium', ['финансы', 'клиент'], 2],
  ['Настроить сбор метрик поиска', 'backlog', 'low', ['аналитика'], 1],
  ['Текст приветственного письма', 'done', 'low', ['контент'], 8, 4],
  ['Ревью доступности формы входа', 'done', 'high', ['дизайн'], 7, 2],
  ['Созвон по интеграции с учётной системой', 'done', 'urgent', ['клиент'], 4, 1],
  ['Черновик плана переходного периода', 'todo', 'medium', ['клиент'], 1, null, 6],
];

function isoIn(days, now) {
  const d = new Date(now + days * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildSeed(base, now = Date.now()) {
  const activity = [];
  const log = (type, payload, at, source = 'system') => activity.push(createEntry({ type, payload, source, at }, at));

  const tasks = TASKS.map(([title, status, priority, tags, createdDaysAgo, doneDaysAgo, dueInDays], i) => {
    const createdAt = now - createdDaysAgo * DAY - (i % 5) * 3600_000;
    const task = createTask({
      title, status, priority, tags,
      createdAt,
      completedAt: doneDaysAgo != null ? now - doneDaysAgo * DAY + 2 * 3600_000 : null,
      due: dueInDays != null ? isoIn(dueInDays, now) : null,
      order: createdAt,
    }, createdAt);
    log('task.created', { task }, createdAt);
    if (task.completedAt) log('task.status_changed', { task, from: 'progress', to: 'done' }, task.completedAt);
    return task;
  });

  const docAt = now - 9 * DAY;
  const parsed = analyzeDocument(SAMPLE_DOCUMENT);
  const document = {
    id: uid('doc'), name: SAMPLE_DOCUMENT.name, type: 'md', size: SAMPLE_DOCUMENT.raw.length,
    text: parsed.text, raw: SAMPLE_DOCUMENT.raw, analysis: parsed.analysis, createdAt: docAt,
  };
  log('document.uploaded', { document }, docAt);

  const prompts = SEED_PROMPTS.map((p, i) => createPrompt({ ...p, uses: [5, 3, 4, 2, 6, 1][i] ?? 0, favorite: i === 0 || i === 4 }, now - 13 * DAY));
  const automations = [createAutomation({ ...PRESETS[0], runs: 1, lastRunAt: docAt }, now - 10 * DAY)];
  const automationRuns = [{ id: uid('run'), automationId: automations[0].id, name: automations[0].name, trigger: 'document.uploaded', at: docAt, results: ['создана задача «Разобрать поручения: бриф»'] }];
  log('automation.run', { run: automationRuns[0] }, docAt, 'automation');

  // Немного истории диалогов для аналитики
  [11, 9, 6, 5, 3, 2, 1, 0].forEach((d, i) => log('chat.completed', { thread: { title: i % 2 ? 'План запуска' : 'Разбор брифа' }, mode: 'demo' }, now - d * DAY - 5 * 3600_000));

  activity.sort((a, b) => b.at - a.at);

  return {
    ...base,
    tasks,
    documents: [document],
    prompts,
    automations,
    automationRuns,
    activity,
    threads: [],
    meta: { ...base.meta, seeded: true },
  };
}
