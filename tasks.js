import { h, replace, debounce } from '../ui/dom.js';
import { icon, priorityGlyph } from '../ui/icons.js';
import { toast } from '../ui/overlay.js';
import { STATUSES, PRIORITIES, sortTasks, filterTasks, isOverdue, allTags, parseQuickAdd, priorityLabel } from '../core/tasks.js';
import { dueLabel } from '../ui/format.js';
import { openTaskDrawer, quickPreview, SYNTAX_HELP } from './task-editor.js';

export default {
  title: 'Задачи',
  mount(root, ctx, param) {
    const filter = { query: '', priority: '', tag: '' };
    let dragId = null;
    let drawerFor = null;

    const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск по задачам', 'aria-label': 'Поиск по задачам' });
    const prioritySel = h('select', { class: 'select', 'aria-label': 'Фильтр по приоритету' },
      h('option', { value: '' }, 'Любой приоритет'), PRIORITIES.map((p) => h('option', { value: p.id }, p.label)));
    const tagSel = h('select', { class: 'select', 'aria-label': 'Фильтр по метке' });
    const quick = h('input', { class: 'input', placeholder: 'Новая задача в «К работе» — Enter', 'aria-label': 'Быстро добавить задачу' });
    const quickInfo = h('div', { class: 'quick-preview' }, SYNTAX_HELP());
    const board = h('div', { class: 'board' });
    const summary = h('p');

    search.addEventListener('input', debounce(() => { filter.query = search.value; renderBoard(ctx.state); }, 120));
    prioritySel.addEventListener('change', () => { filter.priority = prioritySel.value; renderBoard(ctx.state); });
    tagSel.addEventListener('change', () => { filter.tag = tagSel.value; renderBoard(ctx.state); });
    quick.addEventListener('input', () => { const p = quickPreview(parseQuickAdd(quick.value)); replace(quickInfo, p.length ? p : SYNTAX_HELP()); });
    quick.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const parsed = parseQuickAdd(quick.value);
      if (!parsed.title) return;
      ctx.actions.addTask({ ...parsed, status: 'todo' });
      quick.value = '';
      replace(quickInfo, SYNTAX_HELP());
    });

    root.append(h('div', { class: 'page page-wide' },
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Задачи'), summary)),
      h('div', { class: 'tasks-toolbar' },
        h('div', { class: 'search' }, icon('search', { size: 14 }), search),
        prioritySel, tagSel,
      ),
      h('div', { style: { marginBottom: '16px', maxWidth: '640px' } }, quick, quickInfo),
      board,
    ));

    function card(task) {
      const el = h('button', {
        class: ['card', task.status === 'done' && 'done'],
        draggable: 'true',
        dataset: { id: task.id },
        'aria-label': `${task.title}. ${priorityLabel(task.priority)}. Открыть`,
        onClick: () => open(task.id),
        onDragstart: (e) => {
          dragId = task.id;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', task.id);
          requestAnimationFrame(() => el.classList.add('dragging'));
        },
        onDragend: () => { dragId = null; el.classList.remove('dragging'); clearMarkers(); },
      },
      h('div', { class: 'card-top' }, h('span', { class: 'card-title' }, task.title), priorityGlyph(task.priority)),
      (task.tags.length || task.due || task.source !== 'user') && h('div', { class: 'card-meta' },
        task.due && h('span', { class: ['due', isOverdue(task) && 'overdue'] }, isOverdue(task) ? `Просрочено: ${dueLabel(task.due)}` : dueLabel(task.due)),
        task.tags.slice(0, 3).map((t) => h('span', { class: 'tag' }, t)),
        task.source === 'automation' && h('span', { class: 'tag accent' }, 'Авто'),
      ),
      );
      return el;
    }

    function clearMarkers() {
      board.querySelectorAll('.drop-marker').forEach((m) => m.remove());
      board.querySelectorAll('.column-body.drop').forEach((c) => c.classList.remove('drop'));
    }

    function dropIndex(body, y) {
      const cards = [...body.querySelectorAll('.card:not(.dragging)')];
      const i = cards.findIndex((c) => y < c.getBoundingClientRect().top + c.offsetHeight / 2);
      return i < 0 ? cards.length : i;
    }

    function column(status, tasks) {
      const body = h('div', { class: 'column-body', dataset: { status: status.id } }, tasks.map(card));
      body.addEventListener('dragover', (e) => {
        if (!dragId) return;
        e.preventDefault();
        clearMarkers();
        body.classList.add('drop');
        const idx = dropIndex(body, e.clientY);
        const cards = [...body.querySelectorAll('.card:not(.dragging)')];
        const marker = h('div', { class: 'drop-marker' });
        if (cards[idx]) body.insertBefore(marker, cards[idx]); else body.append(marker);
      });
      body.addEventListener('dragleave', (e) => { if (!body.contains(e.relatedTarget)) { body.classList.remove('drop'); body.querySelector('.drop-marker')?.remove(); } });
      body.addEventListener('drop', (e) => {
        e.preventDefault();
        const id = dragId ?? e.dataTransfer.getData('text/plain');
        const idx = dropIndex(body, e.clientY);
        clearMarkers();
        if (id) ctx.actions.moveTask(id, status.id, idx);
      });
      return h('section', { class: 'column', 'aria-label': status.label },
        h('div', { class: 'column-head' },
          h('span', { class: ['status-ring', status.id] }),
          status.label,
          h('span', { class: 'count' }, tasks.length),
          h('span', { class: 'spacer' }),
          h('button', { class: 'icon-btn', 'aria-label': `Добавить в «${status.label}»`, onClick: () => addTo(status.id) }, icon('plus', { size: 14 })),
        ),
        body,
      );
    }

    function addTo(status) {
      const input = h('input', { class: 'input', placeholder: 'Название и Enter', 'aria-label': 'Название задачи' });
      const body = board.querySelector(`.column-body[data-status="${status}"]`);
      body.prepend(input);
      input.focus();
      const finish = (save) => {
        const parsed = parseQuickAdd(input.value);
        if (save && parsed.title) ctx.actions.addTask({ ...parsed, status });
        input.remove();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') { e.stopPropagation(); finish(false); } });
      input.addEventListener('blur', () => finish(true));
    }

    function renderFilters(state) {
      const tags = allTags(state.tasks);
      if (filter.tag && !tags.includes(filter.tag)) filter.tag = '';
      replace(tagSel, h('option', { value: '' }, 'Любая метка'), tags.map((t) => h('option', { value: t, selected: t === filter.tag }, t)));
    }

    function renderBoard(state) {
      const visible = filterTasks(state.tasks, filter);
      const open = state.tasks.filter((t) => t.status !== 'done').length;
      const overdue = state.tasks.filter((t) => isOverdue(t)).length;
      summary.textContent = `Открыто: ${open}${overdue ? `, просрочено: ${overdue}` : ''}. Перетаскивайте карточки между колонками или откройте задачу, чтобы сменить статус.`;
      const scroll = board.scrollLeft;
      replace(board, STATUSES.map((s) => column(s, sortTasks(visible.filter((t) => t.status === s.id)))));
      board.scrollLeft = scroll;
      if (filter.query || filter.priority || filter.tag) {
        if (!visible.length) toastOnce();
      }
    }

    let toasted = false;
    const toastOnce = () => { if (!toasted) { toasted = true; toast('По фильтрам ничего не найдено. Сбросьте поиск или метку.'); setTimeout(() => { toasted = false; }, 4000); } };

    function open(id) {
      if (drawerFor === id) return;
      drawerFor = id;
      if (location.hash !== `#/tasks/${id}`) history.replaceState(null, '', `#/tasks/${id}`);
      openTaskDrawer(ctx, id, {
        onClose: () => {
          drawerFor = null;
          if (location.hash.startsWith('#/tasks/')) history.replaceState(null, '', '#/tasks');
        },
      });
    }

    function update(state) {
      if (dragId) return;
      renderFilters(state);
      renderBoard(state);
    }

    update(ctx.state);
    if (param) open(param);

    return {
      update,
      setParam(p) { if (p) open(p); },
    };
  },
};
