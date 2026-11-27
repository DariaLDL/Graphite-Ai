import { h, replace } from '../ui/dom.js';
import { openModal } from '../ui/overlay.js';
import { extractVariables, fillTemplate } from '../core/prompts.js';
import { escapeHtml } from '../ui/markdown.js';

/** Подсвечивает переменные {{…}} в тексте промпта. */
export function highlightVars(text) {
  return escapeHtml(text).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, '<span class="var">{{$1}}</span>');
}

/** Форма заполнения переменных. Возвращает узел и функцию получения значений. */
export function variablesForm(prompt, onChange) {
  const vars = extractVariables(prompt.body);
  const values = {};
  const fields = vars.map((name, i) => {
    const long = /текст|заметки|сообщение|описание/i.test(name);
    const input = long
      ? h('textarea', { class: 'textarea', rows: 3, id: `var-${i}`, placeholder: name })
      : h('input', { class: 'input', id: `var-${i}`, placeholder: name });
    input.addEventListener('input', () => { values[name] = input.value; onChange?.(values); });
    return h('div', { class: 'field' }, h('label', { for: `var-${i}` }, name), input);
  });
  return { vars, values, node: h('div', { class: 'form' }, fields) };
}

export function openPromptFill(ctx, prompt, { onSubmit, submitLabel = 'Вставить' }) {
  const preview = h('div', { class: 'prompt-body', html: highlightVars(prompt.body) });
  const form = variablesForm(prompt, (values) => { preview.innerHTML = highlightVars(fillTemplate(prompt.body, values).text); });
  const error = h('p', { class: 'errors', style: { paddingLeft: 0 } });
  openModal({
    title: prompt.title,
    size: 'lg',
    body: h('div', { class: 'form' },
      form.vars.length ? form.node : h('p', { class: 'muted' }, 'В этом промпте нет переменных.'),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Результат'), preview),
      error,
    ),
    footer: (close) => [
      h('button', { class: 'btn', onClick: close }, 'Отмена'),
      h('button', {
        class: 'btn primary',
        onClick: () => {
          const { text, missing } = fillTemplate(prompt.body, form.values);
          if (missing.length) { replace(error, `Заполните: ${missing.join(', ')}`); return; }
          ctx.actions.markPromptUsed(prompt.id);
          close();
          onSubmit(text);
        },
      }, submitLabel),
    ],
  });
}
