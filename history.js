import { h, replace, debounce, downloadFile } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { confirmDialog, toast } from '../ui/overlay.js';
import { CATEGORIES, filterActivity, groupByDay, countByCategory } from '../core/activity.js';
import { dayHeading, timeOf } from '../ui/format.js';

const CATEGORY_ICON = { task: 'tasks', document: 'document', chat: 'chat', automation: 'automation', prompt: 'prompt', settings: 'settings' };
const PAGE = 120;

export default {
  title: 'История',
  mount(root, ctx) {
    const filter = { category: '', query: '' };
    let limit = PAGE;
    const chips = h('div', { class: 'filters', role: 'group', 'aria-label': 'Фильтр по разделу' });
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск по истории', 'aria-label': 'Поиск по истории', style: { maxWidth: '280px' } });
    const timeline = h('div');
    const more = h('div', { style: { marginTop: '16px' } });
    search.addEventListener('input', debounce(() => { filter.query = search.value; limit = PAGE; update(ctx.state); }, 120));

    root.append(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', null, h('h1', null, 'История действий'), h('p', null, 'Все изменения в пространстве: ваши действия, срабатывания автоматизаций и системные события. Хранятся последние 2000 записей.')),
        h('span', { class: 'spacer' }),
        h('div', { class: 'head-actions' },
          h('button', { class: 'btn', onClick: exportLog }, icon('download', { size: 14 }), 'Экспорт JSON'),
          h('button', { class: 'btn ghost', onClick: clearLog }, 'Очистить'),
        ),
      ),
      h('div', { class: 'filters' }, search),
      chips,
      timeline,
      more,
    ));

    function exportLog() {
      const items = filterActivity(ctx.state.activity, filter);
      downloadFile(`history-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(items, null, 2));
      toast(`Выгружено записей: ${items.length}`);
    }

    async function clearLog() {
      if (!(await confirmDialog({ title: 'Очистить историю?', message: 'Записи истории будут удалены. Аналитика по активности начнётся заново. Задачи и документы останутся.', confirmLabel: 'Очистить' }))) return;
      ctx.store.setState((s) => ({ ...s, activity: [] }));
      toast('История очищена');
    }

    function update(state) {
      const counts = countByCategory(state.activity);
      replace(chips,
        h('button', { class: 'chip', 'aria-pressed': String(!filter.category), onClick: () => { filter.category = ''; limit = PAGE; update(ctx.state); } }, 'Все', h('span', { class: 'faint' }, state.activity.length)),
        CATEGORIES.map((c) => h('button', { class: 'chip', 'aria-pressed': String(filter.category === c.id), onClick: () => { filter.category = c.id; limit = PAGE; update(ctx.state); } },
          c.label, h('span', { class: 'faint' }, counts[c.id] ?? 0))),
      );
      const items = filterActivity(state.activity, filter);
      if (!items.length) {
        replace(timeline, h('div', { class: 'panel empty center' }, h('strong', null, state.activity.length ? 'Ничего не найдено' : 'История пуста'), h('p', null, state.activity.length ? 'Измените фильтр или поисковый запрос.' : 'Создайте задачу или загрузите документ — действие появится здесь.')));
        replace(more);
        return;
      }
      replace(timeline, groupByDay(items.slice(0, limit)).map((g) => h('section', { class: 'timeline-day' },
        h('h3', null, dayHeading(g.ts)),
        g.items.map((e) => h('div', { class: 'event' },
          h('time', { datetime: new Date(e.at).toISOString() }, timeOf(e.at)),
          icon(CATEGORY_ICON[e.category] ?? 'dot'),
          h('span', { class: 'event-text' }, e.summary),
          e.source === 'automation' ? h('span', { class: 'tag accent' }, 'Автоматизация') : e.source === 'system' ? h('span', { class: 'tag' }, 'Система') : h('span'),
        )),
      )));
      replace(more, items.length > limit ? h('button', { class: 'btn', onClick: () => { limit += PAGE; update(ctx.state); } }, `Показать ещё (${items.length - limit})`) : null);
    }

    update(ctx.state);
    return { update };
  },
};
