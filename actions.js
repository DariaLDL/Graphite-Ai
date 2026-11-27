// Действия приложения: изменяют состояние и порождают события для истории и автоматизаций.

import { processEvent } from '../core/workspace.js';
import { createTask, updateTask, moveTask as moveTaskCore } from '../core/tasks.js';
import { createPrompt } from '../core/prompts.js';
import { createAutomation } from '../core/automations.js';
import { analyzeDocument, detectType } from '../core/documents.js';
import { extractDocxText } from '../core/docx.js';
import { buildSeed } from '../core/seed.js';
import { createInitialState } from '../core/store.js';
import { uid, truncate } from '../core/util.js';

export const MAX_DOC_BYTES = 2 * 1024 * 1024;
export const MAX_STORED_CHARS = 150_000;

export function createActions(store, { onEffect = () => {} } = {}) {
  const now = () => Date.now();

  /** Применяет изменение и прогоняет событие через историю и автоматизации. */
  function commit(mutate, event) {
    let effects = [];
    store.setState((s) => {
      const changed = mutate ? mutate(s) : s;
      const ev = typeof event === 'function' ? event(changed) : event;
      if (!ev) return changed;
      const r = processEvent(changed, { source: 'user', ...ev }, now());
      effects = r.effects;
      return r.state;
    });
    effects.forEach(onEffect);
  }

  const findTask = (id) => store.getState().tasks.find((t) => t.id === id);

  return {
    // ---------- Задачи ----------
    addTask(input) {
      const task = createTask(input, now());
      commit((s) => ({ ...s, tasks: [...s.tasks, task] }), { type: 'task.created', payload: { task } });
      return findTask(task.id) ?? task;
    },
    addTasks(list) {
      const tasks = list.map((input, i) => createTask({ ...input, order: now() + i }, now()));
      for (const task of tasks) commit((s) => ({ ...s, tasks: [...s.tasks, task] }), { type: 'task.created', payload: { task } });
      return tasks;
    },
    updateTask(id, patch) {
      const task = findTask(id);
      if (!task) return;
      const next = updateTask(task, patch, now());
      const statusChanged = patch.status && patch.status !== task.status;
      commit(
        (s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? next : t)) }),
        statusChanged
          ? { type: 'task.status_changed', payload: { task: next, from: task.status, to: next.status } }
          : { type: 'task.updated', payload: { task: next } },
      );
    },
    moveTask(id, status, index) {
      const task = findTask(id);
      if (!task) return;
      const tasks = moveTaskCore(store.getState().tasks, id, status, index, now());
      const moved = tasks.find((t) => t.id === id);
      if (status !== task.status) {
        commit((s) => ({ ...s, tasks }), { type: 'task.status_changed', payload: { task: moved, from: task.status, to: status } });
      } else {
        commit((s) => ({ ...s, tasks }));
      }
    },
    deleteTask(id) {
      const task = findTask(id);
      if (!task) return;
      commit((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }), { type: 'task.deleted', payload: { task } });
      return task;
    },
    restoreTask(task) {
      commit((s) => ({ ...s, tasks: [...s.tasks, task] }), { type: 'task.created', payload: { task }, source: 'system' });
    },

    // ---------- Документы ----------
    async uploadFile(file) {
      const type = detectType(file.name);
      if (!type) {
        const pdf = /\.pdf$/i.test(file.name);
        throw new Error(pdf
          ? 'PDF в прототипе не поддерживается: сохраните документ как .docx или .txt'
          : `Формат «${file.name.split('.').pop()}» не поддерживается. Подойдут .txt, .md, .csv, .json, .html, .docx`);
      }
      if (file.size > MAX_DOC_BYTES) throw new Error('Файл больше 2 МБ — для прототипа это слишком много');
      const raw = type === 'docx' ? await extractDocxText(await file.arrayBuffer()) : await file.text();
      if (!raw.trim()) throw new Error('Файл пустой: в нём не найден текст');
      const parsed = analyzeDocument({ name: file.name, type: type === 'docx' ? 'txt' : type, raw });
      const truncated = raw.length > MAX_STORED_CHARS;
      const document = {
        id: uid('doc'),
        name: file.name,
        type,
        size: file.size,
        raw: raw.slice(0, MAX_STORED_CHARS),
        text: parsed.text.slice(0, MAX_STORED_CHARS),
        analysis: parsed.analysis,
        truncated,
        createdAt: now(),
      };
      commit((s) => ({ ...s, documents: [document, ...s.documents] }), {
        type: 'document.uploaded',
        payload: { document: { id: document.id, name: document.name, type, words: parsed.analysis.words, actionItems: parsed.analysis.actionItems.length } },
      });
      return document;
    },
    deleteDocument(id) {
      const document = store.getState().documents.find((d) => d.id === id);
      if (!document) return;
      commit((s) => ({
        ...s,
        documents: s.documents.filter((d) => d.id !== id),
        threads: s.threads.map((t) => ({ ...t, documentIds: (t.documentIds ?? []).filter((x) => x !== id) })),
      }), { type: 'document.deleted', payload: { document: { name: document.name } } });
    },

    // ---------- Диалоги ----------
    createThread({ title = 'Новый диалог', documentIds = [], draft = '' } = {}) {
      const thread = { id: uid('thr'), title, documentIds, draft, messages: [], createdAt: now(), updatedAt: now() };
      commit((s) => ({ ...s, threads: [thread, ...s.threads] }));
      return thread;
    },
    updateThread(id, patch) {
      commit((s) => ({ ...s, threads: s.threads.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: now() } : t)) }));
    },
    deleteThread(id) {
      const thread = store.getState().threads.find((t) => t.id === id);
      if (!thread) return;
      commit((s) => ({ ...s, threads: s.threads.filter((t) => t.id !== id) }), { type: 'chat.thread_deleted', payload: { thread: { title: thread.title } } });
    },
    addMessage(threadId, message) {
      const msg = { id: uid('msg'), at: now(), ...message };
      let title;
      commit((s) => ({
        ...s,
        threads: s.threads.map((t) => {
          if (t.id !== threadId) return t;
          title = t.messages.length === 0 && message.role === 'user' && t.title === 'Новый диалог' ? truncate(message.content.replace(/\s+/g, ' '), 48) : t.title;
          return { ...t, title, messages: [...t.messages, msg], updatedAt: now() };
        }),
      }), () => (message.role === 'user' ? { type: 'chat.message', payload: { thread: { id: threadId, title: title ?? '' } } } : null));
      return msg;
    },
    completeMessage(threadId, messageId, { content, mode, error }) {
      const thread = store.getState().threads.find((t) => t.id === threadId);
      commit(
        (s) => ({
          ...s,
          threads: s.threads.map((t) => (t.id !== threadId ? t : {
            ...t,
            updatedAt: now(),
            messages: t.messages.map((m) => (m.id === messageId ? { ...m, content, mode, error, pending: false } : m)),
          })),
        }),
        error
          ? { type: 'chat.failed', payload: { thread: { id: threadId, title: thread?.title }, error } }
          : { type: 'chat.completed', payload: { thread: { id: threadId, title: thread?.title }, message: { length: content.length }, mode: mode === 'live' ? 'live' : 'demo' } },
      );
    },
    removeMessage(threadId, messageId) {
      commit((s) => ({ ...s, threads: s.threads.map((t) => (t.id !== threadId ? t : { ...t, messages: t.messages.filter((m) => m.id !== messageId) })) }));
    },

    // ---------- Промпты ----------
    savePrompt(input) {
      const existing = input.id && store.getState().prompts.find((p) => p.id === input.id);
      const prompt = createPrompt({ ...existing, ...input }, now());
      commit(
        (s) => ({ ...s, prompts: existing ? s.prompts.map((p) => (p.id === prompt.id ? prompt : p)) : [prompt, ...s.prompts] }),
        { type: existing ? 'prompt.updated' : 'prompt.created', payload: { prompt } },
      );
      return prompt;
    },
    deletePrompt(id) {
      const prompt = store.getState().prompts.find((p) => p.id === id);
      if (!prompt) return;
      commit((s) => ({ ...s, prompts: s.prompts.filter((p) => p.id !== id) }), { type: 'prompt.deleted', payload: { prompt } });
    },
    toggleFavorite(id) {
      commit((s) => ({ ...s, prompts: s.prompts.map((p) => (p.id === id ? { ...p, favorite: !p.favorite } : p)) }));
    },
    markPromptUsed(id) {
      const prompt = store.getState().prompts.find((p) => p.id === id);
      if (!prompt) return;
      commit((s) => ({ ...s, prompts: s.prompts.map((p) => (p.id === id ? { ...p, uses: p.uses + 1 } : p)) }), { type: 'prompt.used', payload: { prompt } });
    },

    // ---------- Автоматизации ----------
    saveAutomation(input) {
      const existing = input.id && store.getState().automations.find((a) => a.id === input.id);
      const automation = createAutomation({ ...existing, ...input }, now());
      commit(
        (s) => ({ ...s, automations: existing ? s.automations.map((a) => (a.id === automation.id ? automation : a)) : [...s.automations, automation] }),
        { type: existing ? 'automation.updated' : 'automation.created', payload: { automation } },
      );
      return automation;
    },
    toggleAutomation(id) {
      const a = store.getState().automations.find((x) => x.id === id);
      if (!a) return;
      const next = { ...a, enabled: !a.enabled, updatedAt: now() };
      commit((s) => ({ ...s, automations: s.automations.map((x) => (x.id === id ? next : x)) }), { type: 'automation.toggled', payload: { automation: next } });
    },
    deleteAutomation(id) {
      const a = store.getState().automations.find((x) => x.id === id);
      if (!a) return;
      commit((s) => ({ ...s, automations: s.automations.filter((x) => x.id !== id) }), { type: 'automation.deleted', payload: { automation: a } });
    },

    // ---------- Профиль и данные ----------
    updateProfile(patch) {
      commit((s) => ({ ...s, profile: { ...s.profile, ...patch } }), { type: 'settings.updated', payload: { section: 'профиль' } });
    },
    updateWorkspace(patch) {
      commit((s) => ({ ...s, workspace: { ...s.workspace, ...patch } }), { type: 'settings.updated', payload: { section: 'рабочее пространство' } });
    },
    updateSettings(patch, section = 'ассистент') {
      commit((s) => ({ ...s, settings: { ...s.settings, ...patch } }), { type: 'settings.updated', payload: { section } });
    },
    setMeta(patch) {
      commit((s) => ({ ...s, meta: { ...s.meta, ...patch } }));
    },
    importData(text) {
      store.importJSON(text);
      commit(null, { type: 'data.imported', payload: {} });
    },
    resetData({ keepProfile = true } = {}) {
      const s = store.getState();
      const base = createInitialState(now());
      store.setState({ ...base, ...(keepProfile ? { profile: s.profile, workspace: s.workspace, settings: s.settings } : {}), meta: { ...base.meta, onboarded: true } });
      commit(null, { type: 'data.reset', payload: {} });
    },
    loadDemoData() {
      const s = store.getState();
      store.setState(buildSeed({ ...createInitialState(now()), profile: s.profile, workspace: s.workspace, settings: s.settings }, now()));
    },
  };
}
