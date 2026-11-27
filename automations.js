import { h, replace } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, openModal, confirmDialog } from '../ui/overlay.js';
import { TRIGGERS, FIELDS, OPERATORS, ACTIONS, PRESETS, operatorsFor, describeAutomation, validateAutomation, dryRun } from '../core/automations.js';
import { PRIORITIES, STATUSES } from '../core/tasks.js';
import { relativeTime, timeOf, dateShort } from '../ui/format.js';
import { pluralize } from '../core/util.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const opt = (value, label, selected) => h('option', { value, selected: value === selected }, label);

function openEditor(ctx, initial, onDone) {
  const draft = clone(initial ?? { name: '', trigger: 'task.created', conditions: [], actions: [{ type: 'notify', params: { message: '' } }], enabled: true });
  const nameInput = h('input', { class: 'input', value: draft.name, placeholder: 'Например: Срочное — в работу', id: 'au-name' });
  const triggerSel = h('select', { class: 'select', id: 'au-trigger' }, Object.entries(TRIGGERS).map(([id, t]) => opt(id, t.label, draft.trigger)));
  const condBox = h('div', { class: 'rule-lines' });
  const actBox = h('div', { class: 'rule-lines' });
  const errorsBox = h('div');
  const dryBox = h('div');

  nameInput.addEventListener('input', () => { draft.name = nameInput.value; });
  triggerSel.addEventListener('change', () => {
    draft.trigger = triggerSel.value;
    draft.conditions = draft.conditions.filter((c) => TRIGGERS[draft.trigger].fields.includes(c.field));
    renderConditions();
    renderActions();
    replace(dryBox);
  });

  function valueControl(c, onChange) {
    const field = FIELDS[c.field];
    if (field?.type === 'enum') {
      if (!field.options.some(([id]) => id === c.value)) { c.value = field.options[0][0]; }
      const sel = h('select', { class: 'select', 'aria-label': 'Значение' }, field.options.map(([id, label]) => opt(id, label, c.value)));
      sel.addEventListener('change', () => onChange(sel.value));
      return sel;
    }
    const input = h('input', { class: 'input', 'aria-label': 'Значение', value: c.value ?? '', type: field?.type === 'number' ? 'number' : 'text', placeholder: field?.type === 'number' ? '0' : 'значение' });
    input.addEventListener('input', () => onChange(input.value));
    return input;
  }

  function renderConditions() {
    const fields = TRIGGERS[draft.trigger].fields;
    replace(condBox,
      draft.conditions.map((c, i) => {
        const fieldSel = h('select', { class: 'select', 'aria-label': 'Поле' }, fields.map((f) => opt(f, FIELDS[f].label, c.field)));
        const ops = operatorsFor(c.field);
        if (!ops.includes(c.op)) c.op = ops[0];
        const opSel = h('select', { class: 'select', 'aria-label': 'Условие' }, ops.map((o) => opt(o, OPERATORS[o].label, c.op)));
        fieldSel.addEventListener('change', () => { c.field = fieldSel.value; c.value = ''; renderConditions(); });
        opSel.addEventListener('change', () => { c.op = opSel.value; });
        return h('div', { class: 'rule-line' }, fieldSel, opSel, valueControl(c, (v) => { c.value = v; }),
          h('button', { class: 'icon-btn', 'aria-label': 'Удалить условие', onClick: () => { draft.conditions.splice(i, 1); renderConditions(); } }, icon('close', { size: 14 })));
      }),
      !draft.conditions.length && h('p', { class: 'faint', style: { paddingTop: '6px', fontSize: 'var(--fs-sm)' } }, 'Без условий — срабатывает на каждое событие.'),
      h('div', null, h('button', { class: 'btn ghost sm', onClick: () => { draft.conditions.push({ field: fields[0], op: operatorsFor(fields[0])[0], value: '' }); renderConditions(); } }, icon('plus', { size: 13 }), 'Условие')),
    );
  }

  function paramControl(p, action) {
    const value = action.params[p.key] ?? '';
    let ctl;
    if (p.type === 'priority') ctl = h('select', { class: 'select' }, PRIORITIES.map((x) => opt(x.id, x.label, value || 'medium')));
    else if (p.type === 'status') ctl = h('select', { class: 'select' }, STATUSES.map((x) => opt(x.id, x.label, value || 'progress')));
    else ctl = h('input', { class: 'input', value, placeholder: p.placeholder ?? '' });
    if (ctl.tagName === 'SELECT' && !value) action.params[p.key] = ctl.value;
    ctl.addEventListener(ctl.tagName === 'SELECT' ? 'change' : 'input', () => { action.params[p.key] = ctl.value; });
    return h('div', { class: 'field' }, h('span', { class: 'field-label' }, p.label), ctl);
  }

  function renderActions() {
    const taskEvent = TRIGGERS[draft.trigger].fields.some((f) => f.startsWith('task.'));
    const vars = TRIGGERS[draft.trigger].fields.map((f) => `{{${f}}}`).join(' ');
    replace(actBox,
      draft.actions.map((a, i) => {
        const typeSel = h('select', { class: 'select', 'aria-label': 'Действие' },
          Object.entries(ACTIONS).filter(([, d]) => taskEvent || !d.requiresTask).map(([id, d]) => opt(id, d.label + (d.demo ? ' (демо)' : ''), a.type)));
        typeSel.addEventListener('change', () => { a.type = typeSel.value; a.params = {}; renderActions(); });
        const def = ACTIONS[a.type];
        return h('div', { class: 'action-line' },
          h('div', { class: 'action-line-head' }, typeSel, def?.demo && h('span', { class: 'demo-badge', title: 'Запрос не отправляется, действие записывается в историю' }, 'Демо'),
            h('button', { class: 'icon-btn', 'aria-label': 'Удалить действие', onClick: () => { draft.actions.splice(i, 1); renderActions(); } }, icon('close', { size: 14 }))),
          def?.params.length > 0 && h('div', { class: 'field-row' }, def.params.map((p) => paramControl(p, a))),
          def?.params.some((p) => !p.type) && h('div', { class: 'template-hint' }, 'Подстановки: ', h('code', null, vars)),
        );
      }),
      h('div', null, h('button', { class: 'btn ghost sm', onClick: () => { draft.actions.push({ type: taskEvent ? 'add_tag' : 'notify', params: {} }); renderActions(); } }, icon('plus', { size: 13 }), 'Действие')),
    );
  }

  renderConditions();
  renderActions();

  const test = () => {
    const errors = validateAutomation({ ...draft, name: draft.name || 'Проверка' });
    if (errors.length) { replace(errorsBox, h('ul', { class: 'errors' }, errors.map((e) => h('li', null, e)))); return; }
    replace(errorsBox);
    const r = dryRun(draft, ctx.state);
    replace(dryBox, h('div', { class: 'dry-run' },
      h('strong', null, r.matched ? 'Сработает на примере события' : 'Не сработает на примере события'),
      h('p', { class: 'muted', style: { marginTop: '4px' } }, `Пример: ${TRIGGERS[draft.trigger].label.toLowerCase()} — ${JSON.stringify(r.sample).slice(0, 140)}`),
      r.results.length > 0 && h('ul', null, r.results.map((x) => h('li', null, x))),
      h('p', { class: 'faint', style: { marginTop: '6px', fontSize: 'var(--fs-xs)' } }, 'Пробный запуск ничего не меняет в пространстве.'),
    ));
  };

  openModal({
    title: initial?.id ? 'Автоматизация' : 'Новая автоматизация',
    size: 'lg',
    body: h('div', { class: 'form' },
      h('div', { class: 'field' }, h('label', { for: 'au-name' }, 'Название'), nameInput),
      h('div', { class: 'rule' },
        h('div', { class: 'rule-step' }, h('span', { class: 'rule-key' }, 'Когда'), h('div', { class: 'rule-lines' }, triggerSel)),
        h('div', { class: 'rule-step' }, h('span', { class: 'rule-key' }, 'Если'), condBox),
        h('div', { class: 'rule-step' }, h('span', { class: 'rule-key' }, 'Тогда'), actBox),
      ),
      errorsBox,
      dryBox,
    ),
    footer: (close) => [
      initial?.id && h('button', {
        class: 'btn danger',
        onClick: async () => {
          if (!(await confirmDialog({ title: 'Удалить автоматизацию?', message: `«${initial.name}» перестанет срабатывать.` }))) return;
          ctx.actions.deleteAutomation(initial.id);
          close();
          toast('Автоматизация удалена');
        },
      }, 'Удалить'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn', onClick: test }, icon('play', { size: 13 }), 'Проверить'),
      h('button', {
        class: 'btn primary',
        onClick: () => {
          try {
            ctx.actions.saveAutomation(draft);
            close();
            toast(initial?.id ? 'Автоматизация сохранена' : 'Автоматизация создана');
          } catch (err) {
            replace(errorsBox, h('ul', { class: 'errors' }, (err.errors ?? [err.message]).map((e) => h('li', null, e))));
          }
        },
      }, 'Сохранить'),
    ],
    onClose: onDone,
  });
}

export default {
  title: 'Автоматизации',
  mount(root, ctx, param) {
    const listBox = h('div');
    const runsBox = h('div');

    const closeRoute = () => { if (/^#\/automations\/.+/.test(location.hash)) history.replaceState(null, '', '#/automations'); };
    const openFor = (p) => {
      if (!p) return;
      if (p === 'new') { openEditor(ctx, null, closeRoute); return; }
      const a = ctx.state.automations.find((x) => x.id === p);
      if (a) openEditor(ctx, a, closeRoute);
    };

    root.append(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', null, h('h1', null, 'Автоматизации'), h('p', null, 'Правила вида «когда — если — тогда» запускаются на события пространства: новые задачи, смену статуса, загрузку документов и ответы ассистента.')),
        h('span', { class: 'spacer' }),
        h('div', { class: 'head-actions' }, h('button', { class: 'btn primary', onClick: () => openEditor(ctx, null) }, icon('plus', { size: 14 }), 'Новая автоматизация')),
      ),
      listBox,
      h('section', { class: 'section' },
        h('div', { class: 'section-head' }, h('h3', null, 'Начать с шаблона')),
        h('div', { class: 'presets' }, PRESETS.map((p) => h('button', { class: 'preset', onClick: () => openEditor(ctx, { ...clone(p), enabled: true }) },
          h('strong', null, p.name),
          h('span', null, describeAutomation(p)),
        ))),
      ),
      h('section', { class: 'section' },
        h('div', { class: 'section-head' }, h('h3', null, 'Журнал запусков')),
        runsBox,
      ),
    ));

    function update(state) {
      replace(listBox, state.automations.length
        ? h('div', { class: 'panel auto-list' }, state.automations.map((a) => h('div', { class: 'auto-row' },
          h('label', { class: 'switch', title: a.enabled ? 'Выключить' : 'Включить' },
            h('input', { type: 'checkbox', checked: a.enabled, 'aria-label': `${a.name}: ${a.enabled ? 'включена' : 'выключена'}`, onChange: () => ctx.actions.toggleAutomation(a.id) }),
            h('span'),
          ),
          h('button', { class: 'row', style: { margin: 0, width: '100%', display: 'block', padding: '4px 6px' }, onClick: () => openEditor(ctx, a) },
            h('span', { class: 'auto-name' }, a.name, a.actions.some((x) => ACTIONS[x.type]?.demo) && h('span', { class: 'demo-badge', style: { marginLeft: '8px' } }, 'Демо-действие')),
            h('span', { class: 'auto-desc' }, describeAutomation(a)),
          ),
          h('span', { class: 'row-meta' }, a.runs ? `${pluralize(a.runs, ['запуск', 'запуска', 'запусков'])}, последний ${relativeTime(a.lastRunAt)}` : 'Ещё не запускалась'),
        )))
        : h('div', { class: 'panel empty center' }, h('strong', null, 'Автоматизаций пока нет'), h('p', null, 'Создайте правило с нуля или возьмите шаблон ниже. Например: создавать задачу на разбор каждого загруженного брифа.')));

      const runs = state.automationRuns.slice(0, 20);
      replace(runsBox, runs.length
        ? h('div', { class: 'panel', style: { padding: '0 14px' } }, runs.map((r) => h('div', { class: 'event' },
          h('time', null, timeOf(r.at)),
          icon('bolt'),
          h('span', { class: 'event-text' }, h('strong', { style: { fontWeight: 600 } }, r.name), h('span', { class: 'muted' }, ` — ${r.results.join('; ') || 'без действий'}`)),
          h('span', { class: 'row-meta' }, dateShort(r.at)),
        )))
        : h('p', { class: 'muted' }, 'Запусков пока не было. Включите правило и выполните подходящее действие — например, создайте задачу.'));
    }

    update(ctx.state);
    openFor(param);
    return { update, setParam: openFor };
  },
};
