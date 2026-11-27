import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { createTask, updateTask, moveTask, parseQuickAdd, filterTasks, isOverdue, sortTasks, upcomingTasks } from '../public/js/core/tasks.js';
import { analyzeText, analyzeDocument, parseCSV, analyzeCSV, extractText, findActionItems, splitSentences, keywordStats, detectType } from '../public/js/core/documents.js';
import { extractDocxText } from '../public/js/core/docx.js';
import { extractVariables, fillTemplate, createPrompt, searchPrompts } from '../public/js/core/prompts.js';
import { createAutomation, runAutomations, renderTemplate, validateAutomation, dryRun, matches } from '../public/js/core/automations.js';
import { processEvent } from '../public/js/core/workspace.js';
import { computeAnalytics, formatDelta } from '../public/js/core/analytics.js';
import { filterActivity, groupByDay, createEntry } from '../public/js/core/activity.js';
import { createStore, createInitialState, normalizeState } from '../public/js/core/store.js';
import { demoReply, extractListItems, chunkText } from '../public/js/core/demo-ai.js';
import { buildSeed } from '../public/js/core/seed.js';
import { plural } from '../public/js/core/util.js';
import { buildDocx } from './helpers/zip.js';

const NOW = new Date('2026-11-27T12:00:00').getTime();
const DAY = 86400000;

describe('Задачи', () => {
  test('быстрый ввод распознаёт приоритет, метки и срок', () => {
    const r = parseQuickAdd('Подготовить отчёт !высокий #Финансы #клиент @завтра', NOW);
    assert.equal(r.title, 'Подготовить отчёт');
    assert.equal(r.priority, 'high');
    assert.deepEqual(r.tags, ['финансы', 'клиент']);
    assert.equal(r.due, '2026-11-28');
  });

  test('быстрый ввод: дата в формате ДД.ММ и неизвестные токены остаются в названии', () => {
    const r = parseQuickAdd('Созвон @05.12 !неважно', NOW);
    assert.equal(r.due, '2026-12-05');
    assert.equal(r.title, 'Созвон !неважно');
    assert.equal(r.priority, 'none');
    assert.equal(parseQuickAdd('Сдать @31.02', NOW).due, null);
  });

  test('createTask проверяет название и нормализует поля', () => {
    assert.throws(() => createTask({ title: '   ' }), /название/);
    const t = createTask({ title: ' Задача ', priority: 'wrong', status: 'done', tags: '#a, b, a' }, NOW);
    assert.equal(t.title, 'Задача');
    assert.equal(t.priority, 'none');
    assert.deepEqual(t.tags, ['a', 'b']);
    assert.equal(t.completedAt, NOW);
  });

  test('смена статуса фиксирует и сбрасывает время завершения', () => {
    const t = createTask({ title: 'X' }, NOW);
    const done = updateTask(t, { status: 'done' }, NOW + 1000);
    assert.equal(done.completedAt, NOW + 1000);
    assert.equal(updateTask(done, { status: 'todo' }, NOW + 2000).completedAt, null);
    assert.throws(() => updateTask(t, { status: 'nope' }), /статус/);
  });

  test('moveTask переносит в колонку и ставит на нужную позицию', () => {
    const a = createTask({ title: 'A', status: 'todo', order: 1000 }, NOW);
    const b = createTask({ title: 'B', status: 'todo', order: 2000 }, NOW);
    const c = createTask({ title: 'C', status: 'backlog', order: 500 }, NOW);
    const moved = moveTask([a, b, c], c.id, 'todo', 1, NOW);
    assert.deepEqual(sortTasks(moved.filter((t) => t.status === 'todo')).map((t) => t.title), ['A', 'C', 'B']);
    const top = moveTask(moved, b.id, 'todo', 0, NOW);
    assert.equal(sortTasks(top.filter((t) => t.status === 'todo'))[0].title, 'B');
  });

  test('фильтры и просрочка', () => {
    const tasks = [
      createTask({ title: 'Отчёт', priority: 'high', tags: ['финансы'], due: '2026-11-20' }, NOW),
      createTask({ title: 'Макет', tags: ['дизайн'], due: '2026-12-01' }, NOW),
    ];
    assert.equal(filterTasks(tasks, { query: 'отч' }).length, 1);
    assert.equal(filterTasks(tasks, { tag: 'дизайн' })[0].title, 'Макет');
    assert.equal(filterTasks(tasks, { priority: 'high' }).length, 1);
    assert.equal(isOverdue(tasks[0], NOW), true);
    assert.equal(isOverdue(tasks[1], NOW), false);
    assert.equal(upcomingTasks(tasks)[0].title, 'Отчёт');
  });
});

describe('Документы', () => {
  const text = `Проект запуска сайта. Команда готовит новый сайт для клиента.
Необходимо согласовать структуру сайта до пятницы. Дизайнер должен подготовить макеты главной страницы.
Сайт должен работать быстро. Аналитика сайта подключается после запуска.`;

  test('статистика, ключевые слова и язык', () => {
    const a = analyzeText(text);
    assert.equal(a.language, 'ru');
    assert.ok(a.words > 20);
    assert.equal(a.sentences, 6);
    assert.equal(a.keywords[0].term.startsWith('сайт'), true, 'словоформы «сайт/сайта» объединяются');
    assert.ok(a.keywords[0].count >= 5);
  });

  test('экстрактивное резюме возвращает предложения из текста в исходном порядке', () => {
    const a = analyzeText(text);
    assert.ok(a.summary.length >= 1 && a.summary.length <= 3);
    const positions = a.summary.map((s) => text.replace(/\n/g, ' ').indexOf(s));
    assert.ok(positions.every((p) => p >= 0));
    assert.deepEqual([...positions].sort((x, y) => x - y), positions);
  });

  test('поручения находятся по ключевым словам и чек-боксам', () => {
    const items = findActionItems(`${text}\n- [ ] Отправить счёт\n- [x] Готовый пункт`);
    assert.ok(items.some((i) => i.startsWith('Необходимо согласовать')));
    assert.ok(items.includes('Отправить счёт'));
    assert.ok(!items.includes('Готовый пункт'));
  });

  test('пункты списка — отдельные предложения', () => {
    assert.deepEqual(splitSentences('Итоги:\n- первый пункт\n- второй пункт'), ['Итоги:', 'первый пункт', 'второй пункт']);
  });

  test('стоп-слова не попадают в ключевые термины', () => {
    const kws = keywordStats('и в на это который также очень проект проект').map((k) => k.term);
    assert.deepEqual(kws, ['проект']);
  });

  test('CSV: кавычки, разделитель «;» и статистика столбцов', () => {
    const rows = parseCSV('Название;Сумма;Город\n"Заказ ""А""";1 200,50;Москва\nЗаказ Б;800;Москва\nЗаказ В;;Казань\n');
    assert.equal(rows.length, 4);
    assert.equal(rows[1][0], 'Заказ "А"');
    const t = analyzeCSV(rows);
    assert.equal(t.rowCount, 3);
    const sum = t.columns.find((c) => c.name === 'Сумма');
    assert.equal(sum.type, 'number');
    assert.equal(sum.max, 1200.5);
    assert.equal(sum.empty, 1);
    assert.equal(t.columns[2].top[0].value, 'Москва');
  });

  test('извлечение текста из HTML, Markdown и JSON', () => {
    assert.equal(extractText('html', '<p>Привет&nbsp;<b>мир</b></p><script>alert(1)</script>').trim(), 'Привет мир');
    assert.match(extractText('md', '## Заголовок\n**жирный** [ссылка](https://x.y)'), /Заголовок\.\nжирный ссылка/);
    assert.match(extractText('json', '{"title":"Отчёт","items":[{"name":"А"}]}'), /title: Отчёт/);
  });

  test('чтение .docx без библиотек', async () => {
    const buf = buildDocx(['Протокол встречи', 'Нужно подготовить смету до 05.12.', 'Риски & сроки']);
    const text = await extractDocxText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert.equal(text, 'Протокол встречи\nНужно подготовить смету до 05.12.\nРиски & сроки');
  });

  test('повреждённый .docx даёт понятную ошибку', async () => {
    await assert.rejects(extractDocxText(new TextEncoder().encode('not a zip').buffer), /ZIP/);
  });

  test('тип файла определяется по расширению', () => {
    assert.equal(detectType('a.MD'), 'md');
    assert.equal(detectType('b.docx'), 'docx');
    assert.equal(detectType('c.pdf'), null);
  });

  test('analyzeDocument для CSV добавляет таблицу', () => {
    const r = analyzeDocument({ name: 'x.csv', type: 'csv', raw: 'a,b\n1,2\n3,4' });
    assert.equal(r.analysis.table.rowCount, 2);
    assert.match(r.analysis.summary[0], /2 строк/);
  });
});

describe('Промпты', () => {
  test('переменные извлекаются без дублей, в порядке появления', () => {
    assert.deepEqual(extractVariables('{{тема}} и {{ имя клиента }}, снова {{тема}}'), ['тема', 'имя клиента']);
  });

  test('подстановка сообщает о незаполненных переменных', () => {
    const r = fillTemplate('Привет, {{имя}}! Тема: {{тема}}', { имя: 'Анна' });
    assert.equal(r.text, 'Привет, Анна! Тема: {{тема}}');
    assert.deepEqual(r.missing, ['тема']);
  });

  test('валидация и поиск', () => {
    assert.throws(() => createPrompt({ title: 'A', body: ' ' }), /пустым/);
    const list = [createPrompt({ title: 'План', body: 'x', category: 'Работа', uses: 1 }), createPrompt({ title: 'Ответ', body: 'y', favorite: true })];
    assert.equal(searchPrompts(list)[0].title, 'Ответ', 'избранные сверху');
    assert.equal(searchPrompts(list, { category: 'Работа' }).length, 1);
    assert.equal(searchPrompts(list, { query: 'пла' })[0].title, 'План');
  });
});

describe('Автоматизации', () => {
  const base = () => ({ ...createInitialState(NOW), tasks: [] });

  test('валидация правил', () => {
    assert.ok(validateAutomation({ name: '', trigger: 'x', actions: [] }).length >= 2);
    assert.match(validateAutomation({ name: 'a', trigger: 'document.uploaded', actions: [{ type: 'set_priority', params: {} }] }).join(), /только с событиями задач/);
    assert.match(validateAutomation({ name: 'a', trigger: 'task.created', actions: [{ type: 'webhook', params: { url: 'ftp://x' } }] }).join(), /http/);
  });

  test('шаблоны подставляют значения с человеческими названиями', () => {
    assert.equal(renderTemplate('{{task.title}} → {{to}} ({{task.priority}})', { task: { title: 'Отчёт', priority: 'high' }, to: 'done' }), 'Отчёт → Готово (Высокий)');
  });

  test('срабатывают только подходящие правила, действия применяются к задаче', () => {
    const auto = createAutomation({
      name: 'Срочное', trigger: 'task.created',
      conditions: [{ field: 'task.priority', op: 'equals', value: 'urgent' }],
      actions: [{ type: 'set_status', params: { status: 'progress' } }, { type: 'add_tag', params: { tag: 'горит' } }, { type: 'notify', params: { message: 'Взято: {{task.title}}' } }],
    }, NOW);
    const urgent = createTask({ title: 'Пожар', priority: 'urgent' }, NOW);
    const calm = createTask({ title: 'Спокойно', priority: 'low' }, NOW);
    let state = { ...base(), automations: [auto], tasks: [urgent, calm] };
    const r1 = runAutomations(state, { type: 'task.created', payload: { task: calm } }, NOW);
    assert.equal(r1.runs.length, 0);
    const r2 = runAutomations(state, { type: 'task.created', payload: { task: urgent } }, NOW);
    const t = r2.state.tasks.find((x) => x.id === urgent.id);
    assert.equal(t.status, 'progress');
    assert.deepEqual(t.tags, ['горит']);
    assert.deepEqual(r2.effects.map((e) => e.message), ['Взято: Пожар']);
    assert.equal(r2.state.automations[0].runs, 1);
    assert.equal(r2.state.automationRuns.length, 1);
  });

  test('события от автоматизаций не запускают правила повторно (защита от циклов)', () => {
    const loop = createAutomation({ name: 'Цикл', trigger: 'task.created', actions: [{ type: 'create_task', params: { title: 'Ещё {{task.title}}' } }] }, NOW);
    const state = { ...base(), automations: [loop] };
    const task = createTask({ title: 'A' }, NOW);
    const r = processEvent({ ...state, tasks: [task] }, { type: 'task.created', payload: { task }, source: 'user' }, NOW);
    assert.equal(r.state.tasks.length, 2);
    assert.equal(r.state.tasks[1].title, 'Ещё A');
    assert.equal(r.state.tasks[1].source, 'automation');
    // в историю попали: исходное событие, созданная задача и запуск правила
    assert.deepEqual(r.state.activity.map((e) => e.type).sort(), ['automation.run', 'task.created', 'task.created']);
  });

  test('вебхук — демонстрационное действие: возвращает эффект, но ничего не отправляет', () => {
    const a = createAutomation({ name: 'Хук', trigger: 'document.uploaded', actions: [{ type: 'webhook', params: { url: 'https://example.com/h' } }] }, NOW);
    const r = runAutomations({ ...base(), automations: [a] }, { type: 'document.uploaded', payload: { document: { name: 'x' } } }, NOW);
    assert.equal(r.effects[0].type, 'webhook');
    assert.equal(r.effects[0].demo, true);
  });

  test('условия по числам и спискам; выключенное правило не срабатывает', () => {
    const a = createAutomation({ name: 'Длинные', trigger: 'document.uploaded', conditions: [{ field: 'document.words', op: 'gt', value: '500' }], actions: [{ type: 'notify', params: { message: 'ok' } }] }, NOW);
    assert.equal(matches(a, { type: 'document.uploaded', payload: { document: { words: 900 } } }), true);
    assert.equal(matches(a, { type: 'document.uploaded', payload: { document: { words: 100 } } }), false);
    assert.equal(matches({ ...a, enabled: false }, { type: 'document.uploaded', payload: { document: { words: 900 } } }), false);
    const tags = createAutomation({ name: 'Клиент', trigger: 'task.created', conditions: [{ field: 'task.tags', op: 'contains', value: 'клиент' }], actions: [{ type: 'notify', params: { message: 'x' } }] }, NOW);
    assert.equal(matches(tags, { type: 'task.created', payload: { task: { tags: ['клиент', 'b'] } } }), true);
  });

  test('пробный запуск не меняет состояние', () => {
    const a = createAutomation({ name: 'P', trigger: 'task.created', actions: [{ type: 'add_tag', params: { tag: 'z' } }] }, NOW);
    const state = { ...base(), automations: [] };
    const r = dryRun(a, state, NOW);
    assert.equal(r.matched, true);
    assert.deepEqual(r.results, ['метка «z»']);
    assert.equal(state.tasks.length, 0);
  });
});

describe('История и аналитика', () => {
  test('аналитика считает завершённые задачи, сравнение с прошлым периодом и медиану', () => {
    const tasks = [
      createTask({ title: 'a', status: 'done', createdAt: NOW - 3 * DAY, completedAt: NOW - 1 * DAY }, NOW),
      createTask({ title: 'b', status: 'done', createdAt: NOW - 2 * DAY, completedAt: NOW - 1 * DAY }, NOW),
      createTask({ title: 'c', status: 'done', createdAt: NOW - 20 * DAY, completedAt: NOW - 10 * DAY }, NOW),
      createTask({ title: 'd', status: 'todo', tags: ['x'], due: '2026-11-01' }, NOW),
    ];
    const a = computeAnalytics({ ...createInitialState(NOW), tasks }, NOW, 7);
    assert.equal(a.kpis.completed, 2);
    assert.equal(a.kpis.completedPrev, 1);
    assert.equal(a.kpis.active, 1);
    assert.equal(a.kpis.overdue, 1);
    assert.equal(a.kpis.cycleHours, 36);
    assert.equal(a.daily.length, 7);
    assert.equal(a.daily.reduce((s, d) => s + d.completed, 0), 2);
    assert.equal(a.topTags[0].tag, 'x');
    assert.equal(formatDelta(3, 1), '+2 к прошлому периоду');
  });

  test('фильтр и группировка истории по дням', () => {
    const entries = [
      createEntry({ type: 'task.created', payload: { task: { title: 'Альфа' } }, at: NOW }, NOW),
      createEntry({ type: 'document.uploaded', payload: { document: { name: 'бриф.md' } }, at: NOW - 1000 }, NOW),
      createEntry({ type: 'task.created', payload: { task: { title: 'Бета' } }, at: NOW - DAY }, NOW),
    ];
    assert.equal(filterActivity(entries, { category: 'task' }).length, 2);
    assert.equal(filterActivity(entries, { query: 'бриф' }).length, 1);
    assert.equal(groupByDay(entries).length, 2);
  });

  test('демо-данные согласованы: задачи, документ, история, аналитика не пустая', () => {
    const s = buildSeed(createInitialState(NOW), NOW);
    assert.ok(s.tasks.length >= 10);
    assert.ok(s.documents[0].analysis.actionItems.length >= 3);
    assert.ok(s.activity.length > s.tasks.length);
    assert.ok(computeAnalytics(s, NOW, 14).kpis.completed > 0);
  });
});

describe('Хранилище', () => {
  const memoryStorage = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m };
  };

  test('сохраняет и восстанавливает состояние', () => {
    const storage = memoryStorage();
    const a = createStore({ storage });
    assert.equal(a.isFresh, true);
    a.setState((s) => ({ ...s, workspace: { name: 'Студия' } }));
    const b = createStore({ storage });
    assert.equal(b.isFresh, false);
    assert.equal(b.getState().workspace.name, 'Студия');
  });

  test('импорт проверяет структуру и дополняет поля', () => {
    const store = createStore({ storage: memoryStorage() });
    assert.throws(() => store.importJSON('{"tasks": "not-array"}'), /списком/);
    assert.throws(() => store.importJSON('{"version": 99}'), /новой версией/);
    store.importJSON('{"tasks": [], "profile": {"name": "Ника"}}');
    assert.equal(store.getState().profile.name, 'Ника');
    assert.ok(Array.isArray(store.getState().prompts));
    assert.equal(normalizeState({}).settings.temperature, 0.4);
  });

  test('ошибка записи (переполнение) не роняет приложение', () => {
    const store = createStore({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } } });
    store.setState((s) => ({ ...s, tasks: [] }));
    assert.match(store.persistError.message, /Quota/);
  });

  test('подписчики получают обновления', () => {
    const store = createStore({ storage: memoryStorage() });
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.setState((s) => ({ ...s }));
    off();
    store.setState((s) => ({ ...s }));
    assert.equal(calls, 1);
  });
});

describe('Демо-ассистент', () => {
  test('с документом — выдержки и поручения из текста', () => {
    const reply = demoReply({ messages: [{ role: 'user', content: 'Какие сроки по смете?' }], documents: [{ name: 'Протокол', text: 'Встреча прошла. Нужно подготовить смету до 05.12. Бюджет утверждён.' }] });
    assert.match(reply, /### Протокол/);
    assert.match(reply, /смету до 05\.12/);
    assert.match(reply, /без языковой модели/);
  });

  test('план превращается в список, который можно перенести в задачи', () => {
    const reply = demoReply({ messages: [{ role: 'user', content: 'Составь план запуска лендинга' }] });
    assert.ok(extractListItems(reply).length >= 5);
  });

  test('ответ по умолчанию честно говорит о демо-режиме', () => {
    assert.match(demoReply({ messages: [{ role: 'user', content: 'Что думаешь о квантовых компьютерах?' }] }), /Демо-режим/);
  });

  test('разбиение на фрагменты сохраняет текст', () => {
    const text = 'Один два три четыре пять\nшесть';
    assert.equal(chunkText(text).join(''), text);
  });

  test('русские формы множественного числа', () => {
    assert.deepEqual([1, 2, 5, 11, 21, 104].map((n) => plural(n, ['задача', 'задачи', 'задач'])), ['задача', 'задачи', 'задач', 'задач', 'задача', 'задачи']);
  });
});
