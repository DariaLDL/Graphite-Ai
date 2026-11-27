// Простой лимит запросов в фиксированном окне по IP. Для одного инстанса этого достаточно;
// при горизонтальном масштабировании замените на Redis или лимиты платформы.

export function createRateLimiter({ windowMs, max, now = () => Date.now() }) {
  const hits = new Map();
  let lastSweep = now();

  return function check(key) {
    const t = now();
    if (t - lastSweep > windowMs) {
      for (const [k, v] of hits) if (t - v.start >= windowMs) hits.delete(k);
      lastSweep = t;
    }
    let entry = hits.get(key);
    if (!entry || t - entry.start >= windowMs) {
      entry = { start: t, count: 0 };
      hits.set(key, entry);
    }
    entry.count++;
    const remaining = Math.max(0, max - entry.count);
    const retryAfter = Math.ceil((entry.start + windowMs - t) / 1000);
    return { allowed: entry.count <= max, remaining, retryAfter };
  };
}
