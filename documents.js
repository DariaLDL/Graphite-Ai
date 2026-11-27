import { h, replace } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, confirmDialog } from '../ui/overlay.js';
import { ACCEPT, typeLabel } from '../core/documents.js';
import { relativeTime, fileSize, number } from '../ui/format.js';
import { pluralize } from '../core/util.js';

const LANG = { ru: 'Русский', en: 'Английский', unknown: 'Не определён' };

export default {
  title: 'Документы',
  mount(root, ctx, param) {
    let selectedId = param && param !== 'upload' ? param : ctx.state.documents[0]?.id ?? null;
    let renderedDoc = null;

    const fileInput = h('input', { type: 'file', accept: ACCEPT, multiple: true, class: 'sr-only', 'aria-label': 'Выбрать файлы' });
    const list = h('div', { class: 'doc-list' });
    const detail = h('div', { class: 'doc-detail' });
    const dropzone = h('div', { class: 'dropzone' },
      h('strong', null, 'Перетащите файлы сюда'),
      h('span', { style: { fontSize: 'var(--fs-sm)' } }, 'TXT, Markdown, CSV, JSON, HTML и Word (.docx) до 2 МБ. Анализ выполняется в браузере, файлы никуда не отправляются.'),
      h('button', { class: 'btn sm', onClick: () => fileInput.click() }, icon('upload', { size: 14 }), 'Выбрать файлы'),
    );

    root.append(h('div', { class: 'page page-wide' },
      h('div', { class: 'page-head' },
        h('div', null, h('h1', null, 'Документы'), h('p', null, 'Резюме, ключевые термины и поручения извлекаются локально. Документ можно передать ассистенту как контекст.')),
        h('span', { class: 'spacer' }),
        h('div', { class: 'head-actions' }, h('button', { class: 'btn primary', onClick: () => fileInput.click() }, icon('upload', { size: 14 }), 'Загрузить')),
      ),
      fileInput,
      h('div', { class: 'docs' }, h('div', null, dropzone, list), detail),
    ));

    async function handleFiles(files) {
      let last = null;
      for (const file of files) {
        try {
          last = await ctx.actions.uploadFile(file);
          toast(`Документ загружен: ${file.name}${last.truncated ? '. Сохранены первые 150 000 символов' : ''}`);
        } catch (err) {
          toast(err.message, { tone: 'danger' });
        }
      }
      if (last) ctx.navigate(`documents/${last.id}`);
    }

    fileInput.addEventListener('change', () => { handleFiles([...fileInput.files]); fileInput.value = ''; });
    const pageEl = root.querySelector('.page');
    let dragDepth = 0;
    pageEl.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); dragDepth++; dropzone.classList.add('drag'); } });
    pageEl.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    pageEl.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropzone.classList.remove('drag'); });
    pageEl.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepth = 0;
      dropzone.classList.remove('drag');
      handleFiles([...e.dataTransfer.files]);
    });

    function renderList(state) {
      replace(list, state.documents.map((d) => h('a', { class: 'doc-item', href: `#/documents/${d.id}`, 'aria-current': String(d.id === selectedId) },
        h('span', { class: 'doc-type' }, d.type.toUpperCase().slice(0, 4)),
        h('span', { style: { minWidth: 0 } },
          h('span', { class: 'row-title' }, d.name),
          h('span', { class: 'row-meta' }, `${fileSize(d.size)}, ${relativeTime(d.createdAt)}`),
        ),
      )));
    }

    function askAssistant(doc) {
      const thread = ctx.actions.createThread({ title: `Разбор: ${doc.name}`.slice(0, 60), documentIds: [doc.id], draft: 'Сделай краткий разбор документа: главные тезисы, риски и следующие шаги.' });
      ctx.navigate(`chat/${thread.id}`);
    }

    function renderDetail(state) {
      const doc = state.documents.find((d) => d.id === selectedId);
      if (renderedDoc === doc && doc) return;
      renderedDoc = doc;
      if (!doc) {
        replace(detail, h('div', { class: 'panel empty center' },
          h('strong', null, state.documents.length ? 'Выберите документ слева' : 'Документов пока нет'),
          h('p', null, state.documents.length ? 'Здесь появится его анализ.' : 'Загрузите бриф, протокол встречи или таблицу — получите резюме, ключевые термины и поручения, которые можно сразу превратить в задачи.'),
        ));
        return;
      }
      const a = doc.analysis;
      const addAll = () => {
        ctx.actions.addTasks(a.actionItems.map((t) => ({ title: t.slice(0, 200), tags: ['документ'], description: `Из документа «${doc.name}»` })));
        toast(`Создано задач: ${a.actionItems.length}`, { action: { label: 'К задачам', run: () => ctx.navigate('tasks') } });
      };
      const maxKw = Math.max(1, ...a.keywords.map((k) => k.count));

      replace(detail,
        h('div', { class: 'doc-title' },
          h('div', null, h('h2', null, doc.name), h('p', { class: 'faint', style: { fontSize: 'var(--fs-sm)', marginTop: '2px' } }, `${typeLabel(doc.type)}, ${fileSize(doc.size)}, загружен ${relativeTime(doc.createdAt)}`)),
          h('span', { class: 'spacer' }),
          h('div', { class: 'head-actions' },
            h('button', { class: 'btn', onClick: () => askAssistant(doc) }, icon('chat', { size: 14 }), 'Обсудить с ассистентом'),
            h('button', {
              class: 'icon-btn', 'aria-label': 'Удалить документ', title: 'Удалить документ',
              onClick: async () => {
                if (!(await confirmDialog({ title: 'Удалить документ?', message: `«${doc.name}» будет удалён из пространства и из контекста диалогов.` }))) return;
                ctx.actions.deleteDocument(doc.id);
                selectedId = ctx.state.documents[0]?.id ?? null;
                ctx.navigate(selectedId ? `documents/${selectedId}` : 'documents');
              },
            }, icon('trash')),
          ),
        ),
        h('div', { class: 'stat-strip' },
          stat(number(a.words), 'слов'),
          a.table ? stat(number(a.table.rowCount), 'строк') : stat(number(a.sentences), 'предложений'),
          a.table ? stat(a.table.columns.length, 'столбцов') : stat(`${a.readingMinutes} мин`, 'чтения'),
          !a.table && stat(a.complexity, 'сложность'),
          stat(LANG[a.language] ?? '—', 'язык'),
        ),
        doc.truncated && h('p', { class: 'notice', style: { marginTop: '12px' } }, 'Документ длинный: сохранены и проанализированы первые 150 000 символов.'),

        a.summary.length > 0 && h('section', { class: 'section' },
          h('div', { class: 'section-head' }, h('h3', null, 'Краткое содержание'), h('span', { class: 'tag' }, 'Локальный анализ, без ИИ')),
          h('ul', { class: 'summary' }, a.summary.map((s) => h('li', null, s))),
        ),

        a.table && h('section', { class: 'section' },
          h('div', { class: 'section-head' }, h('h3', null, 'Столбцы')),
          h('div', { class: 'table-wrap' }, h('table', null,
            h('thead', null, h('tr', null, h('th', null, 'Столбец'), h('th', null, 'Тип'), h('th', { class: 'n' }, 'Мин'), h('th', { class: 'n' }, 'Макс'), h('th', { class: 'n' }, 'Среднее'), h('th', null, 'Частые значения'))),
            h('tbody', null, a.table.columns.map((c) => h('tr', null,
              h('td', null, c.name),
              h('td', { class: 'muted' }, c.type === 'number' ? 'число' : 'текст'),
              h('td', { class: 'n' }, c.type === 'number' ? number(c.min, 2) : ''),
              h('td', { class: 'n' }, c.type === 'number' ? number(c.max, 2) : ''),
              h('td', { class: 'n' }, c.type === 'number' ? number(c.mean, 2) : ''),
              h('td', { class: 'muted' }, c.top ? c.top.map((t) => `${t.value} (${t.count})`).join(', ') : ''),
            ))),
          )),
          h('div', { class: 'section-head', style: { marginTop: '16px' } }, h('h3', null, 'Первые строки')),
          h('div', { class: 'table-wrap' }, h('table', null,
            h('thead', null, h('tr', null, a.table.columns.map((c) => h('th', { class: c.type === 'number' ? 'n' : '' }, c.name)))),
            h('tbody', null, a.table.preview.map((r) => h('tr', null, a.table.columns.map((c, i) => h('td', { class: c.type === 'number' ? 'n' : '' }, r[i] ?? ''))))),
          )),
        ),

        a.keywords.length > 0 && h('section', { class: 'section' },
          h('div', { class: 'section-head' }, h('h3', null, 'Ключевые термины')),
          h('div', { role: 'list' }, a.keywords.map((k) => h('div', { class: 'kw', role: 'listitem' },
            h('span', null, k.term),
            h('span', { class: 'kw-bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${(k.count / maxKw) * 100}%` } })),
            h('span', { class: 'faint num', style: { textAlign: 'right' } }, k.count),
          ))),
        ),

        h('section', { class: 'section' },
          h('div', { class: 'section-head' },
            h('h3', null, 'Похоже на поручения'),
            h('span', { class: 'faint', style: { fontSize: 'var(--fs-sm)' } }, a.actionItems.length ? pluralize(a.actionItems.length, ['пункт', 'пункта', 'пунктов']) : ''),
            h('span', { class: 'spacer' }),
            a.actionItems.length > 1 && h('button', { class: 'btn sm', onClick: addAll }, icon('plus', { size: 13 }), 'Все в задачи'),
          ),
          a.actionItems.length
            ? h('div', null, a.actionItems.map((item) => h('div', { class: 'action-item' },
              h('p', null, item),
              h('button', {
                class: 'btn ghost sm',
                onClick: (e) => {
                  ctx.actions.addTask({ title: item.slice(0, 200), tags: ['документ'], description: `Из документа «${doc.name}»` });
                  e.currentTarget.disabled = true;
                  replace(e.currentTarget, icon('check', { size: 13 }), 'Добавлено');
                },
              }, icon('plus', { size: 13 }), 'В задачи'),
            )))
            : h('p', { class: 'muted' }, 'В тексте не нашлось формулировок вроде «нужно», «подготовить», «срок до».'),
        ),

        a.headings?.length > 0 && h('section', { class: 'section' },
          h('div', { class: 'section-head' }, h('h3', null, 'Структура')),
          h('ol', { class: 'summary' }, a.headings.map((x) => h('li', null, x))),
        ),

        h('section', { class: 'section' },
          h('div', { class: 'section-head' }, h('h3', null, 'Текст')),
          h('div', { class: 'text-preview', tabindex: '0' }, (doc.raw ?? doc.text).slice(0, 4000) + ((doc.raw ?? doc.text).length > 4000 ? '\n…' : '')),
        ),
      );
    }

    function stat(value, label) {
      return h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, value), h('div', { class: 'stat-label' }, label));
    }

    function update(state) {
      if (selectedId && !state.documents.some((d) => d.id === selectedId)) selectedId = state.documents[0]?.id ?? null;
      renderList(state);
      renderDetail(state);
    }

    update(ctx.state);
    if (param === 'upload') setTimeout(() => fileInput.click(), 50);

    return {
      update,
      setParam(p) {
        if (p === 'upload') { fileInput.click(); return; }
        selectedId = p ?? ctx.state.documents[0]?.id ?? null;
        renderedDoc = null;
        update(ctx.state);
        if (p && matchMedia('(max-width: 860px)').matches) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    };
  },
};
