import { h, replace } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, openModal, confirmDialog } from '../ui/overlay.js';
import { renderMarkdown } from '../ui/markdown.js';
import { relativeTime, timeOf, initials } from '../ui/format.js';
import { streamChat } from '../services/ai.js';
import { extractListItems } from '../core/demo-ai.js';
import { searchPrompts } from '../core/prompts.js';
import { openPromptFill } from './prompt-fill.js';

export default {
  title: 'Ассистент',
  mount(root, ctx, param) {
    let threadId = param && ctx.state.threads.some((t) => t.id === param) ? param : null;
    let pendingDocIds = []; // вложения до создания диалога
    let streaming = null; // { threadId, messageId, controller, text, node }
    let renderedSig = '';

    const threadsList = h('div', { class: 'threads-list' });
    const title = h('h2');
    const headMeta = h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } });
    const headActions = h('div', { style: { display: 'flex', gap: '2px' } });
    const messagesInner = h('div', { class: 'messages-inner' });
    const messages = h('div', { class: 'messages', 'aria-live': 'polite' }, messagesInner);
    const textarea = h('textarea', { rows: 1, placeholder: 'Напишите сообщение…', 'aria-label': 'Сообщение ассистенту' });
    const attachments = h('div', { class: 'composer-attachments' });
    const sendBtn = h('button', { class: 'btn primary send-btn', 'aria-label': 'Отправить', title: 'Отправить (Enter)' }, icon('send'));
    const hint = h('div', { class: 'composer-hint' });

    const chatEl = h('div', { class: 'chat' },
      h('aside', { class: 'threads', 'aria-label': 'Диалоги' },
        h('div', { class: 'threads-head' }, h('h2', null, 'Диалоги'), h('button', { class: 'icon-btn', 'aria-label': 'Новый диалог', title: 'Новый диалог', onClick: newThread }, icon('plus'))),
        threadsList,
      ),
      h('section', { class: 'conversation' },
        h('header', { class: 'conv-head' },
          h('button', { class: 'icon-btn menu-threads', 'aria-label': 'Список диалогов', onClick: () => chatEl.classList.toggle('show-threads'), style: { display: 'none' } }, icon('arrowLeft')),
          title, headMeta, h('span', { class: 'spacer' }), headActions,
        ),
        messages,
        h('div', { class: 'composer-wrap' },
          h('div', { class: 'composer' },
            attachments,
            textarea,
            h('div', { class: 'composer-bar' },
              h('button', { class: 'btn ghost sm', onClick: pickDocuments, title: 'Приложить документы' }, icon('attach', { size: 14 }), 'Документ'),
              h('button', { class: 'btn ghost sm', onClick: pickPrompt, title: 'Вставить промпт из библиотеки' }, icon('prompt', { size: 14 }), 'Промпт'),
              h('span', { class: 'spacer' }),
              sendBtn,
            ),
          ),
          hint,
        ),
      ),
    );
    root.append(chatEl);
    const mq = matchMedia('(max-width: 860px)');
    const backBtn = chatEl.querySelector('.menu-threads');
    const syncMq = () => { backBtn.style.display = mq.matches ? '' : 'none'; };
    syncMq();
    mq.addEventListener('change', syncMq);

    const thread = () => ctx.state.threads.find((t) => t.id === threadId) ?? null;
    const docIds = () => thread()?.documentIds ?? pendingDocIds;

    // ---------- Композер ----------

    const autosize = () => { textarea.style.height = 'auto'; textarea.style.height = `${Math.min(220, textarea.scrollHeight)}px`; };
    textarea.addEventListener('input', autosize);
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    textarea.addEventListener('blur', () => { if (thread() && thread().draft !== textarea.value) ctx.actions.updateThread(threadId, { draft: textarea.value }); });
    sendBtn.addEventListener('click', () => (streaming ? stop() : send()));

    function setStreamingUi(on) {
      replace(sendBtn, icon(on ? 'stop' : 'send'));
      sendBtn.setAttribute('aria-label', on ? 'Остановить' : 'Отправить');
      sendBtn.title = on ? 'Остановить ответ' : 'Отправить (Enter)';
    }

    function renderAttachments() {
      const docs = docIds().map((id) => ctx.state.documents.find((d) => d.id === id)).filter(Boolean);
      replace(attachments, docs.map((d) => h('span', { class: 'tag' }, icon('document', { size: 12 }), d.name,
        h('button', { 'aria-label': `Убрать ${d.name}`, onClick: () => setDocIds(docIds().filter((x) => x !== d.id)) }, icon('close', { size: 12 })))));
    }

    function setDocIds(ids) {
      if (thread()) ctx.actions.updateThread(threadId, { documentIds: ids });
      else { pendingDocIds = ids; renderAttachments(); }
    }

    function renderHint(cfg = ctx.ai.config) {
      replace(hint,
        cfg.mode === 'live'
          ? [h('span', { class: 'live-badge' }, 'Модель подключена'), `${cfg.model}. Запросы идут через ваш сервер, ключ не хранится в браузере.`]
          : [h('span', { class: 'demo-badge' }, 'Демо'), cfg.reachable === false && cfg.mode !== 'checking'
            ? 'Сервер недоступен: ответы формируются в браузере без модели.'
            : 'Провайдер не настроен: ответы формируются без модели.', h('a', { href: '#/settings/connection' }, 'Как подключить')],
      );
    }

    // ---------- Диалоги ----------

    function newThread() {
      if (streaming) stop();
      threadId = null;
      pendingDocIds = [];
      textarea.value = '';
      ctx.navigate('chat');
      renderAll();
      textarea.focus();
    }

    function renderThreads(state) {
      const list = [...state.threads].sort((a, b) => b.updatedAt - a.updatedAt);
      replace(threadsList, list.length
        ? list.map((t) => h('a', { class: 'thread-item', href: `#/chat/${t.id}`, 'aria-current': String(t.id === threadId), onClick: () => chatEl.classList.remove('show-threads') },
          h('span', null, t.title), h('span', { class: 'faint' }, relativeTime(t.updatedAt))))
        : h('p', { class: 'faint', style: { padding: '8px 10px', fontSize: 'var(--fs-sm)' } }, 'Диалогов пока нет.'));
    }

    function renderHead() {
      const t = thread();
      title.textContent = t?.title ?? 'Новый диалог';
      const count = docIds().length;
      replace(headMeta, count ? h('span', { class: 'tag' }, icon('document', { size: 12 }), `${count} в контексте`) : null);
      replace(headActions, t ? [
        h('button', { class: 'icon-btn', 'aria-label': 'Переименовать', title: 'Переименовать', onClick: rename }, icon('edit')),
        h('button', { class: 'icon-btn', 'aria-label': 'Удалить диалог', title: 'Удалить диалог', onClick: remove }, icon('trash')),
      ] : null);
    }

    function rename() {
      const t = thread();
      const input = h('input', { class: 'input', value: t.title, 'aria-label': 'Название диалога', autofocus: true });
      openModal({
        title: 'Переименовать диалог', size: 'sm', body: input,
        footer: (close) => [h('button', { class: 'btn', onClick: close }, 'Отмена'), h('button', { class: 'btn primary', onClick: () => { if (input.value.trim()) ctx.actions.updateThread(t.id, { title: input.value.trim() }); close(); } }, 'Сохранить')],
      });
    }

    async function remove() {
      const t = thread();
      if (!(await confirmDialog({ title: 'Удалить диалог?', message: `«${t.title}» и все сообщения будут удалены.` }))) return;
      if (streaming) stop();
      ctx.actions.deleteThread(t.id);
      newThread();
    }

    // ---------- Сообщения ----------

    function messageNode(m, t) {
      const isUser = m.role === 'user';
      const profile = ctx.state.profile;
      const body = h('div', { class: ['msg-body', m.error && 'msg-error'] });
      if (isUser) body.textContent = m.content;
      else body.innerHTML = m.error ? '' : renderMarkdown(m.content);
      if (m.error) body.textContent = m.error;
      const actions = !isUser && !m.pending && h('div', { class: 'msg-actions' },
        !m.error && h('button', { class: 'btn ghost sm', onClick: () => { navigator.clipboard?.writeText(m.content).then(() => toast('Скопировано'), () => toast('Не удалось скопировать')); } }, icon('copy', { size: 13 }), 'Копировать'),
        !m.error && extractListItems(m.content).length > 0 && h('button', { class: 'btn ghost sm', onClick: () => toTasks(m.content) }, icon('tasks', { size: 13 }), 'В задачи'),
        t.messages[t.messages.length - 1]?.id === m.id && h('button', { class: 'btn ghost sm', onClick: () => regenerate(m) }, icon('refresh', { size: 13 }), 'Повторить'),
      );
      return h('article', { class: ['msg', isUser ? 'msg-user' : 'msg-ai'], dataset: { id: m.id } },
        isUser
          ? h('span', { class: 'avatar', style: { background: `hsl(${profile.avatarHue ?? 210} 28% 40%)` } }, initials(profile.name))
          : h('span', { class: 'msg-ai-mark' }, icon('bolt', { size: 14 })),
        h('div', null,
          h('div', { class: 'msg-author' },
            isUser ? (profile.name || 'Вы') : 'Ассистент',
            !isUser && !m.pending && m.mode && m.mode !== 'live' && h('span', { class: 'demo-badge', title: 'Ответ сформирован без языковой модели' }, 'Демо'),
            h('time', { datetime: new Date(m.at).toISOString() }, timeOf(m.at)),
          ),
          body,
          actions,
        ),
      );
    }

    function renderMessages(force = false) {
      const t = thread();
      const sig = t ? `${t.id}:${t.messages.length}:${t.messages.map((m) => (m.pending ? 'p' : m.mode ?? '')).join('')}:${ctx.state.profile.name}` : 'empty';
      if (!force && sig === renderedSig) return;
      renderedSig = sig;
      if (!t || !t.messages.length) {
        replace(messagesInner, h('div', { class: 'chat-empty' },
          h('h2', null, 'С чего начнём?'),
          h('p', { class: 'muted' }, 'Задайте вопрос, приложите документ или возьмите шаблон из библиотеки промптов. Списки из ответа можно одной кнопкой перенести в задачи.'),
          h('div', { class: 'suggestions' },
            ['Составь план подготовки к запуску продукта', 'Помоги разобрать приложенный документ', 'Привет! Что ты умеешь?'].map((s) =>
              h('button', { class: 'suggestion', onClick: () => { textarea.value = s; autosize(); textarea.focus(); } }, icon('chat'), h('span', null, s)))),
        ));
        return;
      }
      replace(messagesInner, t.messages.map((m) => {
        const node = messageNode(m, t);
        if (streaming && m.id === streaming.messageId) {
          streaming.node = node.querySelector('.msg-body');
          paintStreaming();
        }
        return node;
      }));
      scrollToEnd();
    }

    function paintStreaming() {
      if (!streaming?.node) return;
      streaming.node.innerHTML = renderMarkdown(streaming.text) || '';
      const last = streaming.node.lastElementChild ?? streaming.node;
      last.classList.add('cursor');
    }

    function scrollToEnd() {
      const nearBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 160;
      if (nearBottom || streaming) messages.scrollTop = messages.scrollHeight;
    }

    // ---------- Отправка ----------

    async function send(textOverride) {
      const text = (textOverride ?? textarea.value).trim();
      if (!text || streaming) return;
      if (!thread()) {
        const t = ctx.actions.createThread({ documentIds: pendingDocIds });
        threadId = t.id;
        pendingDocIds = [];
        history.replaceState(null, '', `#/chat/${t.id}`);
      }
      if (!textOverride) {
        textarea.value = '';
        autosize();
        ctx.actions.updateThread(threadId, { draft: '' });
      }
      ctx.actions.addMessage(threadId, { role: 'user', content: text });
      await respond();
    }

    async function respond() {
      const t = thread();
      const history = t.messages.filter((m) => !m.error && !m.pending).map(({ role, content }) => ({ role, content }));
      const documents = (t.documentIds ?? []).map((id) => ctx.state.documents.find((d) => d.id === id)).filter(Boolean);
      const msg = ctx.actions.addMessage(threadId, { role: 'assistant', content: '', pending: true });
      const controller = new AbortController();
      streaming = { threadId, messageId: msg.id, controller, text: '', node: null };
      setStreamingUi(true);
      renderMessages(true);
      const { settings } = ctx.state;
      const forThread = threadId;
      try {
        const result = await streamChat({
          messages: history,
          documents,
          system: settings.systemPrompt,
          temperature: Number(settings.temperature),
          model: settings.model,
          accessToken: settings.accessToken,
          signal: controller.signal,
          onToken: (chunk) => {
            if (!streaming || streaming.messageId !== msg.id) return;
            streaming.text += chunk;
            paintStreaming();
            scrollToEnd();
          },
        });
        finish(forThread, msg.id, { content: result.text, mode: result.mode });
      } catch (err) {
        if (err?.name === 'AbortError') {
          const partial = streaming?.text ?? '';
          finish(forThread, msg.id, partial ? { content: `${partial}\n\n*Ответ остановлен.*`, mode: ctx.ai.config.mode === 'live' ? 'live' : 'demo' } : { content: '', error: 'Ответ остановлен до начала генерации.' });
        } else {
          finish(forThread, msg.id, { content: '', error: err.message || 'Не удалось получить ответ' });
          if (err.status === 401) toast('Сервер требует код доступа: укажите его в настройках', { tone: 'danger', action: { label: 'Открыть', run: () => ctx.navigate('settings/connection') } });
        }
      }
    }

    function finish(forThread, messageId, result) {
      streaming = null;
      setStreamingUi(false);
      ctx.actions.completeMessage(forThread, messageId, result);
    }

    function stop() {
      streaming?.controller.abort();
    }

    function regenerate(m) {
      if (streaming) return;
      ctx.actions.removeMessage(threadId, m.id);
      respond();
    }

    // ---------- Вспомогательные окна ----------

    function toTasks(content) {
      const items = extractListItems(content);
      const checks = items.map((text, i) => h('input', { type: 'checkbox', checked: true, id: `it-${i}` }));
      openModal({
        title: 'Перенести в задачи',
        body: h('div', { class: 'form' },
          h('p', { class: 'muted' }, 'Отметьте пункты, которые станут задачами в колонке «К работе».'),
          h('div', { class: 'picker' }, items.map((text, i) => h('label', { class: 'row', for: `it-${i}` }, checks[i], h('span', { class: 'row-title', style: { whiteSpace: 'normal' } }, text)))),
        ),
        footer: (close) => [
          h('button', { class: 'btn', onClick: close }, 'Отмена'),
          h('button', {
            class: 'btn primary',
            onClick: () => {
              const chosen = items.filter((_, i) => checks[i].checked);
              if (!chosen.length) return;
              ctx.actions.addTasks(chosen.map((title) => ({ title: title.slice(0, 200), source: 'assistant', tags: ['ассистент'] })));
              close();
              toast(`Создано задач: ${chosen.length}`, { action: { label: 'К задачам', run: () => ctx.navigate('tasks') } });
            },
          }, 'Создать задачи'),
        ],
      });
    }

    function pickDocuments() {
      const docs = ctx.state.documents;
      if (!docs.length) {
        toast('Сначала загрузите документ', { action: { label: 'Загрузить', run: () => ctx.navigate('documents/upload') } });
        return;
      }
      const current = new Set(docIds());
      const checks = docs.map((d) => h('input', { type: 'checkbox', checked: current.has(d.id), id: `doc-${d.id}` }));
      openModal({
        title: 'Документы в контексте',
        body: h('div', { class: 'form' },
          h('p', { class: 'muted' }, 'Текст выбранных документов уйдёт вместе с сообщением (до 12 000 символов каждого, не больше пяти).'),
          h('div', { class: 'picker' }, docs.map((d, i) => h('label', { class: 'row', for: `doc-${d.id}` }, checks[i], h('span', { class: 'row-title' }, d.name), h('span', { class: 'row-meta' }, `${d.analysis.words} сл.`)))),
        ),
        footer: (close) => [
          h('button', { class: 'btn', onClick: close }, 'Отмена'),
          h('button', {
            class: 'btn primary',
            onClick: () => {
              const ids = docs.filter((_, i) => checks[i].checked).map((d) => d.id).slice(0, 5);
              setDocIds(ids);
              close();
            },
          }, 'Применить'),
        ],
      });
    }

    function pickPrompt() {
      const list = searchPrompts(ctx.state.prompts);
      if (!list.length) { toast('Библиотека промптов пуста'); return; }
      const search = h('input', { class: 'input', placeholder: 'Найти промпт', autofocus: true });
      const results = h('div', { class: 'picker' });
      let close;
      const render = () => replace(results, searchPrompts(ctx.state.prompts, { query: search.value }).map((p) =>
        h('button', { class: 'row', onClick: () => { close(); openPromptFill(ctx, p, { onSubmit: (text) => { textarea.value = text; autosize(); textarea.focus(); } }); } },
          icon('prompt'), h('span', { class: 'row-title' }, p.title), h('span', { class: 'row-meta' }, p.category))));
      search.addEventListener('input', render);
      render();
      ({ close } = openModal({ title: 'Вставить промпт', body: h('div', { class: 'form' }, search, results) }));
    }

    // ---------- Жизненный цикл ----------

    function loadDraft() {
      const t = thread();
      textarea.value = t?.draft ?? '';
      autosize();
    }

    function renderAll() {
      const state = ctx.state;
      renderThreads(state);
      renderHead();
      renderAttachments();
      renderMessages();
    }

    renderAll();
    loadDraft();
    renderHint();
    if (!threadId && !mq.matches) textarea.focus();
    if (threadId && thread()?.draft) textarea.focus();

    return {
      update(state) {
        if (threadId && !state.threads.some((t) => t.id === threadId)) threadId = null;
        renderThreads(state);
        renderHead();
        renderAttachments();
        renderMessages();
      },
      setParam(p) {
        if (p === 'new') { newThread(); return; }
        const next = p && ctx.state.threads.some((t) => t.id === p) ? p : null;
        if (next === threadId) return;
        if (textarea.value && thread()) ctx.actions.updateThread(threadId, { draft: textarea.value });
        threadId = next;
        renderedSig = '';
        renderAll();
        loadDraft();
      },
      onConfig: renderHint,
      destroy() {
        mq.removeEventListener('change', syncMq);
        if (thread() && textarea.value !== (thread().draft ?? '')) ctx.actions.updateThread(threadId, { draft: textarea.value });
        // поток не обрываем: ответ дозапишется в хранилище
      },
    };
  },
};
