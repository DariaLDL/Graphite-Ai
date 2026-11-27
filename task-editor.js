import { h, replace } from '../ui/dom.js';
import { icon, priorityGlyph } from '../ui/icons.js';
import { openModal, openDrawer, toast, confirmDialog } from '../ui/overlay.js';
import { STATUSES, PRIORITIES, parseQuickAdd, priorityLabel, isOverdue } from '../core/tasks.js';
import { relativeTime, dueLabel } from '../ui/format.js';

const statusOptions = (value) => STATUSES.map((s) => h('option', { value: s.id, selected: s.id === value }, s.label));
const priorityOptions = (value) => PRIORITIES.map((p) => h('option', { value: p.id, selected: p.id === value }, p.label));

/** Подсказка разбора быстрого ввода: показывает, что распознано. */
export function quickPreview(parsed) {
  const parts = [];
  if (parsed.priority !== 'none') parts.push(h('span', { class: 'tag' }, priorityGlyph(parsed.priority), priorityLabel(parsed.priority)));
  parsed.tags.forEach((t) => parts.push(h('span', { class: 'tag' }, `#${t}`)));
  if (parsed.due) parts.push(h('span', { class: 'tag' }, `Срок: ${dueLabel(parsed.due)}`));
  return parts;
}

export const SYNTAX_HELP = () => h('div', { class: 'syntax-help' },
  'Быстрый ввод: ', h('code', null, '!высокий'), ' ', h('code', null, '#метка'), ' ', h('code', null, '@завтра'), ' или ', h('code', null, '@05.12'),
);

export function openNewTask(ctx, defaults = {}) {
  const title = h('input', { class: 'input', placeholder: 'Например: Подготовить отчёт !высокий #финансы @пятница', value: defaults.title ?? '', 'aria-label': 'Название задачи', autofocus: true });
  const preview = h('div', { class: 'quick-preview' });
  const status = h('select', { class: 'select', 'aria-label': 'Статус' }, statusOptions(defaults.status ?? 'todo'));
  const description = h('textarea', { class: 'textarea', placeholder: 'Описание (необязательно)', rows: 3 }, defaults.description ?? '');
  const update = () => replace(preview, quickPreview(parseQuickAdd(title.value)));
  title.addEventListener('input', update);
  update();

  const submit = (close) => {
    const parsed = parseQuickAdd(title.value);
    if (!parsed.title) { title.focus(); toast('Введите название задачи'); return; }
    const task = ctx.actions.addTask({ ...parsed, status: status.value, description: description.value });
    close();
    toast(`Задача создана: ${task.title}`, { action: { label: 'Открыть', run: () => ctx.navigate(`tasks/${task.id}`) } });
  };

  const { close } = openModal({
    title: 'Новая задача',
    body: h('div', { class: 'form' },
      h('div', { class: 'field' }, title, preview, SYNTAX_HELP()),
      h('div', { class: 'field' }, h('label', null, 'Статус'), status),
      description,
    ),
    footer: (close) => [
      h('button', { class: 'btn', onClick: close }, 'Отмена'),
      h('button', { class: 'btn primary', onClick: () => submit(close) }, 'Создать задачу'),
    ],
  });
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(close); } });
}

export function openTaskDrawer(ctx, taskId, { onClose } = {}) {
  const task = ctx.store.getState().tasks.find((t) => t.id === taskId);
  if (!task) { toast('Задача не найдена — возможно, её удалили'); onClose?.(); return; }

  const title = h('input', { class: 'title-input', value: task.title, 'aria-label': 'Название задачи' });
  const description = h('textarea', { class: 'textarea', rows: 6, placeholder: 'Добавьте описание…' }, task.description);
  const status = h('select', { class: 'select', id: 'td-status' }, statusOptions(task.status));
  const priority = h('select', { class: 'select', id: 'td-priority' }, priorityOptions(task.priority));
  const due = h('input', { class: 'input', type: 'date', id: 'td-due', value: task.due ?? '' });
  const tags = h('input', { class: 'input', id: 'td-tags', value: task.tags.join(', '), placeholder: 'дизайн, клиент' });

  const save = () => {
    try {
      ctx.actions.updateTask(task.id, {
        title: title.value,
        description: description.value.trim(),
        status: status.value,
        priority: priority.value,
        due: due.value || null,
        tags: tags.value,
      });
      return true;
    } catch (err) {
      toast(err.message, { tone: 'danger' });
      return false;
    }
  };

  openDrawer({
    title: task.source === 'automation' ? 'Задача из автоматизации' : 'Задача',
    onClose,
    body: h('div', { class: 'form' },
      title,
      h('div', { class: 'field-row' },
        h('div', { class: 'field' }, h('label', { for: 'td-status' }, 'Статус'), status),
        h('div', { class: 'field' }, h('label', { for: 'td-priority' }, 'Приоритет'), priority),
      ),
      h('div', { class: 'field-row' },
        h('div', { class: 'field' }, h('label', { for: 'td-due' }, 'Срок'), due),
        h('div', { class: 'field' }, h('label', { for: 'td-tags' }, 'Метки через запятую'), tags),
      ),
      h('div', { class: 'field' }, h('label', null, 'Описание'), description),
      h('p', { class: 'faint', style: { fontSize: 'var(--fs-xs)' } },
        `Создана ${relativeTime(task.createdAt)}`,
        task.completedAt ? `, завершена ${relativeTime(task.completedAt)}` : '',
        isOverdue(task) ? '. Срок прошёл' : '',
      ),
    ),
    footer: (close) => [
      h('button', {
        class: 'btn danger',
        onClick: async () => {
          if (!(await confirmDialog({ title: 'Удалить задачу?', message: `«${task.title}» будет удалена.` }))) return;
          const removed = ctx.actions.deleteTask(task.id);
          close();
          toast('Задача удалена', { action: { label: 'Вернуть', run: () => ctx.actions.restoreTask(removed) } });
        },
      }, icon('trash', { size: 14 }), 'Удалить'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn', onClick: close }, 'Отмена'),
      h('button', { class: 'btn primary', onClick: () => { if (save()) { close(); toast('Изменения сохранены'); } } }, 'Сохранить'),
    ],
  });
}
