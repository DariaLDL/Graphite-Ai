// Клиент ассистента. Ключи API никогда не попадают в браузер: клиент обращается
// к собственному серверу (/api/chat), а тот уже ходит к провайдеру.
// Если сервера нет (статический хостинг), включается локальный демо-режим.

import { demoReply, chunkText } from '../core/demo-ai.js';

const MAX_DOC_CHARS = 12000;

export async function fetchConfig({ fetchImpl = globalThis.fetch, base = '' } = {}) {
  try {
    const res = await fetchImpl(`${base}/api/config`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    return { reachable: true, ...data };
  } catch {
    return { reachable: false, mode: 'local-demo', provider: null, model: null };
  }
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

async function streamLocalDemo({ messages, documents, onToken, signal, delay }) {
  const text = demoReply({ messages, documents });
  for (const chunk of chunkText(text)) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    onToken(chunk);
    if (delay) await sleep(delay, signal);
  }
  return text;
}

/**
 * Отправляет диалог и получает ответ потоком.
 * @returns {Promise<{ text: string, mode: 'live'|'demo'|'local-demo', provider?: string }>}
 */
export async function streamChat({
  messages, documents = [], system, temperature, model, accessToken,
  onToken = () => {}, signal, fetchImpl = globalThis.fetch, base = '', demoDelay = 18,
}) {
  const docs = documents.map((d) => ({ name: d.name, text: String(d.text ?? '').slice(0, MAX_DOC_CHARS) }));
  let res;
  try {
    res = await fetchImpl(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(accessToken ? { 'x-access-token': accessToken } : {}) },
      body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })), documents: docs, system, temperature, model: model || undefined }),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    // Сервер недоступен — работаем локально.
    const text = await streamLocalDemo({ messages, documents: docs, onToken, signal, delay: demoDelay });
    return { text, mode: 'local-demo' };
  }

  if (res.status === 404 || res.status === 405) {
    const text = await streamLocalDemo({ messages, documents: docs, onToken, signal, delay: demoDelay });
    return { text, mode: 'local-demo' };
  }
  if (!res.ok) {
    let message = `Сервер вернул ошибку ${res.status}`;
    try { message = (await res.json()).error ?? message; } catch { /* тело не JSON */ }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  const mode = res.headers.get('x-ai-mode') === 'live' ? 'live' : 'demo';
  const provider = res.headers.get('x-ai-provider') ?? undefined;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    if (chunk) { text += chunk; onToken(chunk); }
  }
  const tail = decoder.decode();
  if (tail) { text += tail; onToken(tail); }
  return { text, mode, provider };
}
