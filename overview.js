import { h, replace } from '../ui/dom.js';
import { icon, priorityGlyph } from '../ui/icons.js';
import { toast } from '../ui/overlay.js';
import { parseQuickAdd, upcomingTasks, isOverdue, statusLabel } from '../core/tasks.js';
import { typeLabel } from '../core/documents.js';
import { greeting, dateLong, relativeTime, dueLabel, timeOf } from '../ui/format.js';
import { quickPreview, SYNTAX_HELP } from './task-editor.js';
import { pluralize } from '../core/util.js';

const SUGGESTED = [
  'Составь план запуска лендинга на две недели',
  'Сформулируй три варианта ответа клиенту, который просит скидку',
  'Привет! Что ты умеешь в этом пространстве?',
];

export default {
  title: 'Обзор',
  mount(root, ctx) {
    const heading = h('h1');
    const sub = h('p');
    const input = h('input', { class: 'input', placeholder: 'Добавить задачу и нажать Enter', 'aria-label': 'Быстро добавить задачу' });
    const preview = h('div', { class: 'quick-preview' });
    input.addEventListener('input', () => replace(preview, quickPreview(parseQuickAdd(input.value)).length ? quickPreview(parseQuickAdd(input.value)) : SYNTAX_HELP()));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const parsed = parseQuickAdd(input.value);
      if (!parsed.title) return;
      const task = ctx.actions.addTask(parsed);
      input.value = '';
      replace(preview, SYNTAX_HELP());
      toast(`Задача создана: ${task.title}`, { action: { label: 'Открыть', run: () => ctx.navigate(`tasks/${task.id}`) } });
    });
    replace(preview, SYNTAX_HELP());

    const tasksBody = h('div', { class: 'panel-body' });
    const docsBody = h('div', { class: 'panel-body' });
    const activityBody = h('div', { class: 'panel-body' });
    const aiBody = h('div', { class: 'panel-body' });
    const tasksMeta = h('span', { class: 'row-meta' });
    const metrics = h('div', { class: 'overview-metrics' });

    const startChat = (text) => {
      const thread = ctx.actions.createThread({ draft: text });
      ctx.navigate(`chat/${thread.id}`);
    };

    root.append(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', null, heading, sub)),
      metrics,
      h('div', { class: 'overview-grid' },
        h('div', { class: 'stack' },
          h('div', null, h('div', { class: 'quick-add' }, icon('plus'), input), preview),
          h('section', { class: 'panel' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Ближайшие задачи'), tasksMeta, h('span', { class: 'spacer' }), h('a', { class: 'btn ghost sm', href: '#/tasks' }, 'Все задачи')),
            tasksBody,
          ),
          h('section', { class: 'panel' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Последние действия'), h('span', { class: 'spacer' }), h('a', { class: 'btn ghost sm', href: '#/history' }, 'История')),
            activityBody,
          ),
        ),
        h('div', { class: 'stack' },
          h('section', { class: 'panel' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Спросить ассистента')),
            aiBody,
          ),
          h('section', { class: 'panel' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Документы'), h('span', { class: 'spacer' }), h('a', { class: 'btn ghost sm', href: '#/documents' }, 'Открыть')),
            docsBody,
          ),
        ),
      ),
    ));

    function renderAi(cfg) {
      replace(aiBody,
        h('div', { class: 'suggestions' }, SUGGESTED.map((s) => h('button', { class: 'suggestion', onClick: () => startChat(s) }, icon('chat'), h('span', null, s)))),
        h('p', { class: 'faint', style: { fontSize: 'var(--fs-xs)', marginTop: '10px', display: 'flex', gap: '8px', alignItems: 'center' } },
          cfg.mode === 'live' ? h('span', { class: 'live-badge' }, 'Модель подключена') : h('span', { class: 'demo-badge' }, 'Демо'),
          cfg.mode === 'live' ? `Ответы генерирует ${cfg.model}.` : 'Модель не подключена — ответы собираются локально.',
        ),
      );
    }

    function update(state) {
      const name = state.profile.name?.split(' ')[0];
      heading.textContent = `${greeting()}${name ? `, ${name}` : ''}`;
      const open = state.tasks.filter((t) => t.status !== 'done');
      const overdue = open.filter((t) => isOverdue(t)).length;
      replace(metrics, ...[[open.length, 'В работе'], [state.tasks.filter(t => t.status === 'done').length, 'Завершено'], [state.documents.length, 'Документы']].map(([value,label]) => h('div', {class:'stat'}, h('div',{class:'stat-value'},String(value)), h('div',{class:'stat-label'},label))));
      sub.textContent = `${dateLong(Date.now())[0].toUpperCase()}${dateLong(Date.now()).slice(1)}. ${open.length ? `В работе ${pluralize(open.length, ['задача', 'задачи', 'задач'])}` : 'Открытых задач нет'}${overdue ? `, просрочено: ${overdue}` : ''}.`;

      const upcoming = upcomingTasks(state.tasks, 6);
      tasksMeta.textContent = '';
      replace(tasksBody, upcoming.length
        ? h('ul', { class: 'rows' }, upcoming.map((t) => h('li', null, h('a', { class: 'row', href: `#/tasks/${t.id}` },
          priorityGlyph(t.priority),
          h('span', { class: 'row-title' }, t.title),
          t.due && h('span', { class: ['due', isOverdue(t) && 'overdue'] }, dueLabel(t.due)),
          h('span', { class: 'row-meta' }, statusLabel(t.status)),
        ))))
        : h('div', { class: 'empty' }, h('span', null, 'Открытых задач нет. Добавьте первую в поле выше.')));

      const recent = state.activity.slice(0, 7);
      replace(activityBody, recent.length
        ? h('ul', { class: 'rows' }, recent.map((e) => h('li', { class: 'row' },
          h('span', { class: 'row-meta num', style: { width: '40px' } }, timeOf(e.at)),
          h('span', { class: 'row-title' }, e.summary),
          e.source === 'automation' && h('span', { class: 'tag' }, 'Автоматизация'),
        )))
        : h('div', { class: 'empty' }, 'Здесь появятся ваши действия.'));

      const docs = state.documents.slice(0, 4);
      replace(docsBody, docs.length
        ? h('ul', { class: 'rows' }, docs.map((d) => h('li', null, h('a', { class: 'row', href: `#/documents/${d.id}` },
          icon('document'),
          h('span', { class: 'row-title' }, d.name),
          h('span', { class: 'row-meta' }, `${typeLabel(d.type)}, ${relativeTime(d.createdAt)}`),
        ))))
        : h('div', { class: 'empty' }, h('span', null, 'Загрузите документ — получите резюме, ключевые термины и список поручений.'), h('a', { class: 'btn sm', href: '#/documents/upload' }, icon('upload', { size: 14 }), 'Загрузить')));
    }

    update(ctx.state);
    renderAi(ctx.ai.config);
    return { update, onConfig: renderAi };
  },
};
