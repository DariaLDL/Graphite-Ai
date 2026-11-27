// Единая точка обработки событий: запись в историю + запуск автоматизаций.

import { appendActivity, createEntry } from './activity.js';
import { runAutomations } from './automations.js';

/**
 * @param state  текущее состояние (уже с изменением, которое породило событие)
 * @param event  { type, payload, source? }
 * @returns { state, effects } — новое состояние и побочные эффекты для UI (уведомления, демо-вебхуки)
 */
export function processEvent(state, event, now = Date.now()) {
  let s = appendActivity(state, createEntry(event, now));
  const { state: afterRuns, effects, events, runs } = runAutomations(s, event, now);
  s = afterRuns;
  for (const e of events) s = appendActivity(s, createEntry(e, now));
  for (const run of runs) s = appendActivity(s, createEntry({ type: 'automation.run', payload: { run }, source: 'automation' }, now));
  return { state: s, effects };
}
