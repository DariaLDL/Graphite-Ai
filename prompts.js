import { h, replace, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, openModal, confirmDialog } from '../ui/overlay.js';
import { searchPrompts, promptCategories, extractVariables, fillTemplate } from '../core/prompts.js';
import { highlightVars, variablesForm } from './prompt-fill.js';
import { pluralize } from '../core/util.js';

function openPromptEditor(ctx, prompt, onSaved) {
  const title = h('input', { class: 'input', id: 'pe-title', value: prompt?.title ?? '', placeholder: 'Например: Резюме встречи' });
  const category = h('input', { class: 'input', id: 'pe-cat', value: prompt?.category ?? '', placeholder: 'Работа', list: 'pe-cats' });
  const cats = h('datalist', { id: 'pe-cats' }, promptCategories(ctx.state.prompts).map((c) => h('option', { value: c })));
  const description = h('input', { class: 'input', id: 'pe-desc', value: prompt?.description ?? '', placeholder: 'Коротко: для чего этот промпт' });
  const body = h('textarea', { class: 'textarea', id: 'pe-body', rows: 8, placeholder: 'Текст промпта. Переменные пишите в двойных фигурных скобках: {{тема}}' }, prompt?.body ?? '');
  const vars = h('div', { class: 'quick-preview' });
  const error = h('p', { class: 'errors', style: { paddingLeft: 0 } });
  const renderVars = () => {
    const list = extractVariables(body.value);
    replace(vars, list.length ? [h('span', null, 'Переменные:'), list.map((v) => h('span', { class: 'tag accent' }, v))] : h('span', null, 'Переменных нет. Добавьте, например, {{тема}}.'));
  };
  body.addEventListener('input', renderVars);
  renderVars();
  openModal({
    title: prompt ? 'Изменить промпт' : 'Новый промпт',
    size: 'lg',
    body: h('div', { class: 'form' },
      h('div', { class: 'field-row' },
        h('div', { class: 'field' }, h('label', { for: 'pe-title' }, 'Название'), title),
        h('div', { class: 'field' }, h('label', { for: 'pe-cat' }, 'Категория'), category, cats),
      ),
      h('div', { class: 'field' }, h('label', { for: 'pe-desc' }, 'Описание'), description),
      h('div', { class: 'field' }, h('label', { for: 'pe-body' }, 'Текст'), body, vars),
      error,
    ),
    footer: (close) => [
      h('button', { class: 'btn', onClick: close }, 'Отмена'),
      h('button', {
        class: 'btn primary',
        onClick: () => {
          try {
            const saved = ctx.actions.savePrompt({ id: prompt?.id, title: title.value, category: category.value, description: description.value, body: body.value });
            close();
            toast(prompt ? 'Промпт сохранён' : 'Промпт добавлен');
            onSaved?.(saved);
          } catch (err) { error.textContent = err.message; }
        },
      }, 'Сохранить'),
    ],
  });
}

export default {
  title: 'Промпты',
  mount(root, ctx, param) {
    const filter = { query: '', category: '', favorites: false };
    const wide = matchMedia('(min-width: 861px)').matches;
    let selectedId = param && param !== 'new' ? param : (wide ? searchPrompts(ctx.state.prompts)[0]?.id ?? null : null);
    let detailFor = null;

    const search = h('input', { class: 'input', type: 'search', placeholder: 'Найти промпт', 'aria-label': 'Найти промпт' });
    const cats = h('div', { class: 'cat-list', role: 'group', 'aria-label': 'Категории' });
    const list = h('div', { class: 'prompt-list' });
    const detail = h('div', { class: 'prompt-detail' });
    search.addEventListener('input', debounce(() => { filter.query = search.value; renderList(ctx.state); }, 120));

    root.append(h('div', { class: 'page page-wide' },
      h('div', { class: 'page-head' },
        h('div', null, h('h1', null, 'Библиотека промптов'), h('p', null, 'Шаблоны с переменными: заполните поля, проверьте результат и отправьте ассистенту.')),
        h('span', { class: 'spacer' }),
        h('div', { class: 'head-actions' }, h('button', { class: 'btn primary', onClick: () => openPromptEditor(ctx, null, (p) => select(p.id)) }, icon('plus', { size: 14 }), 'Новый промпт')),
      ),
      h('div', { class: 'prompts' },
        cats,
        h('div', null, h('div', { style: { marginBottom: '10px' } }, search), list),
        detail,
      ),
    ));

    function select(id) {
      selectedId = id;
      detailFor = null;
      history.replaceState(null, '', `#/prompts/${id}`);
      update(ctx.state);
      if (matchMedia('(max-width: 860px)').matches) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function renderCats(state) {
      const categories = promptCategories(state.prompts);
      const btn = (label, active, count, onClick) => h('button', { 'aria-pressed': String(active), onClick }, h('span', null, label), h('span', { class: 'faint num' }, count));
      replace(cats,
        btn('Все', !filter.category && !filter.favorites, state.prompts.length, () => { filter.category = ''; filter.favorites = false; update(ctx.state); }),
        btn('Избранное', filter.favorites, state.prompts.filter((p) => p.favorite).length, () => { filter.favorites = true; filter.category = ''; update(ctx.state); }),
        categories.map((c) => btn(c, filter.category === c, state.prompts.filter((p) => p.category === c).length, () => { filter.category = c; filter.favorites = false; update(ctx.state); })),
      );
    }

    function renderList(state) {
      const items = searchPrompts(state.prompts, filter);
      replace(list, items.length
        ? items.map((p) => h('a', { class: 'prompt-item', href: `#/prompts/${p.id}`, 'aria-current': String(p.id === selectedId), onClick: (e) => { e.preventDefault(); select(p.id); } },
          h('div', { class: 'prompt-item-top' },
            h('strong', null, p.title),
            p.favorite && icon('star', { size: 13, className: 'star-on' }),
            h('span', { class: 'row-meta' }, p.uses ? pluralize(p.uses, ['раз', 'раза', 'раз']) : ''),
          ),
          p.description && h('p', null, p.description),
          h('div', { class: 'card-meta' }, h('span', { class: 'tag' }, p.category), extractVariables(p.body).slice(0, 3).map((v) => h('span', { class: 'tag accent' }, v))),
        ))
        : h('div', { class: 'empty' }, 'Ничего не найдено. Измените запрос или создайте новый промпт.'));
    }

    function renderDetail(state) {
      const p = state.prompts.find((x) => x.id === selectedId) ?? null;
      const key = p ? `${p.id}:${p.updatedAt}:${p.favorite}` : 'none';
      if (key === detailFor) return;
      detailFor = key;
      if (!p) {
        replace(detail, h('div', { class: 'panel empty center' }, h('strong', null, 'Выберите промпт'), h('p', null, 'Здесь можно заполнить переменные, посмотреть итоговый текст и отправить его ассистенту.')));
        return;
      }
      const preview = h('div', { class: 'prompt-body', html: highlightVars(p.body) });
      const form = variablesForm(p, (values) => { preview.innerHTML = highlightVars(fillTemplate(p.body, values).text); });
      const result = () => {
        const r = fillTemplate(p.body, form.values);
        if (r.missing.length) { toast(`Заполните: ${r.missing.join(', ')}`); return null; }
        return r.text;
      };
      replace(detail, h('div', { class: 'panel' },
        h('div', { class: 'panel-head' },
          h('h2', null, p.title),
          h('span', { class: 'spacer' }),
          h('button', { class: ['icon-btn', p.favorite && 'on'], 'aria-label': p.favorite ? 'Убрать из избранного' : 'В избранное', 'aria-pressed': String(p.favorite), onClick: () => ctx.actions.toggleFavorite(p.id) }, icon('star', { className: p.favorite ? 'star-on' : '' })),
          h('button', { class: 'icon-btn', 'aria-label': 'Изменить', onClick: () => openPromptEditor(ctx, p) }, icon('edit')),
          h('button', {
            class: 'icon-btn', 'aria-label': 'Удалить',
            onClick: async () => {
              if (!(await confirmDialog({ title: 'Удалить промпт?', message: `«${p.title}» будет удалён из библиотеки.` }))) return;
              ctx.actions.deletePrompt(p.id);
              selectedId = null;
              history.replaceState(null, '', '#/prompts');
            },
          }, icon('trash')),
        ),
        h('div', { class: 'panel-body form' },
          p.description && h('p', { class: 'muted' }, p.description),
          form.vars.length > 0 && form.node,
          h('div', { class: 'field' }, h('span', { class: 'field-label' }, form.vars.length ? 'Результат' : 'Текст'), preview),
          h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h('button', {
              class: 'btn primary',
              onClick: () => {
                const text = result();
                if (text == null) return;
                ctx.actions.markPromptUsed(p.id);
                const thread = ctx.actions.createThread({ draft: text });
                ctx.navigate(`chat/${thread.id}`);
              },
            }, icon('chat', { size: 14 }), 'Отправить ассистенту'),
            h('button', {
              class: 'btn',
              onClick: () => {
                const text = result();
                if (text == null) return;
                navigator.clipboard?.writeText(text).then(() => { ctx.actions.markPromptUsed(p.id); toast('Текст скопирован'); }, () => toast('Не удалось скопировать'));
              },
            }, icon('copy', { size: 14 }), 'Копировать'),
          ),
        ),
      ));
    }

    function update(state) {
      if (selectedId && !state.prompts.some((p) => p.id === selectedId)) selectedId = null;
      renderCats(state);
      renderList(state);
      renderDetail(state);
    }

    update(ctx.state);
    if (param === 'new') openPromptEditor(ctx, null, (p) => select(p.id));

    return {
      update,
      setParam(p) {
        if (p === 'new') { openPromptEditor(ctx, null, (x) => select(x.id)); return; }
        if (p) { selectedId = p; detailFor = null; update(ctx.state); }
      },
    };
  },
};
