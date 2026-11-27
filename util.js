// Небольшие утилиты без зависимостей. Работают и в браузере, и в Node.

export function uid(prefix = 'id') {
  const raw = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID().replace(/-/g, '')
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${raw.slice(0, 12)}`;
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/** Русская форма множественного числа: plural(5, ['задача', 'задачи', 'задач']) */
export function plural(n, forms) {
  const abs = Math.abs(n) % 100;
  const d = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (d > 1 && d < 5) return forms[1];
  if (d === 1) return forms[0];
  return forms[2];
}

export function pluralize(n, forms) {
  return `${n} ${plural(n, forms)}`;
}

/** Ключ дня в локальном времени: YYYY-MM-DD */
export function dayKey(ts) {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export const DAY = 24 * 60 * 60 * 1000;

export function lastNDays(n, now = Date.now()) {
  const today = startOfDay(now);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    // через setDate, чтобы корректно пройти переход на летнее время
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    out.push(dayKey(d.getTime()));
  }
  return out;
}

export function truncate(str, max) {
  if (!str) return '';
  return str.length > max ? str.slice(0, max - 1).trimEnd() + '…' : str;
}

export function getPath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

export function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
