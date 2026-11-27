// Демо-режим ассистента: детерминированные ответы без языковой модели.
// Используется сервером, когда провайдер не настроен, и клиентом, когда сервера нет
// (например, при статическом хостинге). Ответы честно помечены в интерфейсе как демо.

import { analyzeText, findRelevant, keywordStats, tokenize } from './documents.js';

const lastUser = (messages) => [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';

function topicFrom(text) {
  const cleaned = text.replace(/[«»"]/g, '').replace(/^(составь|сделай|напиши|подготовь|придумай|создай)\s+/i, '');
  const kws = keywordStats(cleaned, 3).map((k) => k.term);
  return kws.length ? kws.join(', ') : 'задача';
}

function documentAnswer(question, documents) {
  const parts = [];
  for (const doc of documents.slice(0, 3)) {
    const a = analyzeText(doc.text ?? '');
    parts.push(`### ${doc.name}`);
    parts.push(`${a.words} слов, около ${a.readingMinutes} мин чтения, сложность: ${a.complexity.toLowerCase()}.`);
    const relevant = question.trim().length > 12 ? findRelevant(doc.text ?? '', question, 3) : [];
    if (relevant.length) {
      parts.push('**Фрагменты, связанные с вопросом**');
      relevant.forEach((s) => parts.push(`> ${s}`));
    }
    if (a.summary.length) {
      parts.push('**Главное**');
      a.summary.forEach((s) => parts.push(`- ${s}`));
    }
    if (a.keywords.length) parts.push(`**Ключевые термины:** ${a.keywords.slice(0, 6).map((k) => k.term).join(', ')}`);
    if (a.actionItems.length) {
      parts.push('**Похоже на поручения**');
      a.actionItems.slice(0, 5).forEach((s) => parts.push(`- ${s}`));
    }
  }
  parts.push('Это локальный разбор без языковой модели: выдержки и статистика взяты прямо из текста. Чтобы получить осмысленный ответ на вопрос, подключите провайдера ИИ на сервере.');
  return parts.join('\n\n');
}

function planAnswer(text) {
  const topic = topicFrom(text);
  return [
    `Черновой план по теме «${topic}». В демо-режиме это шаблон: структура настоящая, содержание нужно уточнить.`,
    '**Задачи**',
    `- Сформулировать цель и критерий готовности: ${topic}`,
    '- Собрать исходные материалы и ограничения',
    '- Разбить работу на этапы и назначить сроки',
    '- Сделать первый вариант и показать заинтересованным',
    '- Учесть правки и подготовить финальную версию',
    '**Риски**',
    '- Размытые требования: зафиксируйте их письменно до начала работ',
    '- Нехватка времени: заложите буфер 20% на каждый этап',
    'Нажмите «В задачи» под ответом, чтобы перенести пункты на доску.',
  ].join('\n\n');
}

function greetingAnswer() {
  return [
    'Здравствуйте. Сейчас ассистент работает в демо-режиме: языковая модель не подключена, ответы собираются локально.',
    'Что уже работает по-настоящему:',
    '- разбор приложенных документов: резюме, ключевые термины, поручения',
    '- превращение списков из ответа в задачи на доске',
    '- шаблоны из библиотеки промптов с подстановкой переменных',
    'Чтобы подключить модель, укажите провайдера и ключ в файле `.env` на сервере — подробности в README.',
  ].join('\n\n');
}

function fallbackAnswer(text) {
  const words = tokenize(text).length;
  const kws = keywordStats(text, 5).map((k) => k.term);
  return [
    'Демо-режим: языковая модель не подключена, поэтому я не генерирую текст по смыслу запроса.',
    `Что видно в сообщении: ${words} ${words === 1 ? 'слово' : 'слов'}${kws.length ? `, ключевые темы — ${kws.join(', ')}` : ''}.`,
    'Попробуйте:',
    '- приложить документ и спросить о нём',
    '- попросить «составь план…» — получите шаблон, который можно перенести в задачи',
    '- подключить провайдера на сервере (OpenAI-совместимый API, Anthropic или локальную модель через Ollama)',
  ].join('\n\n');
}

export function demoReply({ messages = [], documents = [] } = {}) {
  const text = lastUser(messages);
  if (documents.length) return documentAnswer(text, documents);
  if (/(^|\s)(привет|здравствуй|добрый|hello|hi)(?![\p{L}])/iu.test(text)) return greetingAnswer();
  if (/план|задач|шаг|список|чек-?лист|todo|этап/i.test(text)) return planAnswer(text);
  return fallbackAnswer(text);
}

/** Разбивает текст на фрагменты для имитации потоковой выдачи. */
export function chunkText(text, size = 3) {
  const tokens = text.match(/\S+\s*/g) ?? [];
  const chunks = [];
  for (let i = 0; i < tokens.length; i += size) chunks.push(tokens.slice(i, i + size).join(''));
  return chunks;
}

/** Извлекает пункты списка из ответа ассистента — для кнопки «В задачи». */
export function extractListItems(markdown, limit = 12) {
  const items = [];
  for (const line of String(markdown).split('\n')) {
    const m = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/);
    if (!m) continue;
    const text = m[1].replace(/\*\*|__|`/g, '').trim();
    if (text.length >= 4 && text.length <= 200) items.push(text);
  }
  return [...new Set(items)].slice(0, limit);
}
