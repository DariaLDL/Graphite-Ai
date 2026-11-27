// Хранилище состояния с сохранением в localStorage (или любом объекте с тем же API).

export const STORAGE_KEY = 'graphite-workspace:v1';
export const SCHEMA_VERSION = 1;

export const DEFAULT_SYSTEM_PROMPT = 'Ты — ассистент в рабочем пространстве. Отвечай по-русски, кратко и по делу. Если просят план или список дел, оформляй пункты строками «- пункт».';

export function createInitialState(now = Date.now()) {
  return {
    version: SCHEMA_VERSION,
    profile: { name: '', role: '', email: '', avatarHue: 210 },
    workspace: { name: 'Рабочее пространство' },
    settings: { systemPrompt: DEFAULT_SYSTEM_PROMPT, temperature: 0.4, model: '', accessToken: '' },
    tasks: [],
    documents: [],
    threads: [],
    prompts: [],
    automations: [],
    automationRuns: [],
    activity: [],
    meta: { createdAt: now, seeded: false, onboarded: false },
  };
}

const ARRAY_KEYS = ['tasks', 'documents', 'threads', 'prompts', 'automations', 'automationRuns', 'activity'];

/** Проверяет и дополняет загруженные данные значениями по умолчанию. */
export function normalizeState(data, now = Date.now()) {
  if (!data || typeof data !== 'object') throw new Error('Файл не содержит данных рабочего пространства');
  if (data.version && data.version > SCHEMA_VERSION) throw new Error('Данные созданы более новой версией приложения');
  const base = createInitialState(now);
  const out = { ...base, ...data, version: SCHEMA_VERSION };
  for (const key of ARRAY_KEYS) {
    if (data[key] != null && !Array.isArray(data[key])) throw new Error(`Поле «${key}» должно быть списком`);
    out[key] = data[key] ?? [];
  }
  out.profile = { ...base.profile, ...(data.profile ?? {}) };
  out.workspace = { ...base.workspace, ...(data.workspace ?? {}) };
  out.settings = { ...base.settings, ...(data.settings ?? {}) };
  out.meta = { ...base.meta, ...(data.meta ?? {}) };
  return out;
}

/** localStorage может быть недоступен (приватный режим, песочница iframe) — тогда работаем в памяти. */
function defaultStorage() {
  try {
    const s = globalThis.localStorage;
    s?.getItem('__probe__');
    return s ?? null;
  } catch {
    return null;
  }
}

export function createStore({ storage = defaultStorage(), key = STORAGE_KEY, now = () => Date.now() } = {}) {
  const listeners = new Set();
  let persistError = null;

  function load() {
    try {
      const raw = storage?.getItem(key);
      if (raw) return normalizeState(JSON.parse(raw), now());
    } catch (err) {
      persistError = err;
    }
    return null;
  }

  let state = load();
  const isFresh = state === null;
  if (!state) state = createInitialState(now());

  function persist() {
    try {
      storage?.setItem(key, JSON.stringify(state));
      persistError = null;
    } catch (err) {
      persistError = err;
    }
  }

  return {
    isFresh,
    getState: () => state,
    get persistError() { return persistError; },
    setState(updater) {
      const next = typeof updater === 'function' ? updater(state) : updater;
      if (next === state) return state;
      state = next;
      persist();
      listeners.forEach((fn) => fn(state));
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    exportJSON() {
      return JSON.stringify({ ...state, exportedAt: new Date(now()).toISOString() }, null, 2);
    },
    importJSON(text) {
      const data = normalizeState(JSON.parse(text), now());
      this.setState(data);
      return data;
    },
    reset() {
      this.setState(createInitialState(now()));
    },
  };
}
