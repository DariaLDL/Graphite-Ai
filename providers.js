// Адаптеры провайдеров ИИ. Каждый — асинхронный генератор текстовых фрагментов.

/** Разбирает поток Server-Sent Events и отдаёт { event, data }. */
export async function* parseSSE(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx).replace(/^\r?\n\r?\n/, '');
      let event = 'message';
      const data = [];
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  }
}

export class ProviderError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

async function ensureOk(res, name) {
  if (res.ok) return;
  let detail = '';
  try {
    const data = await res.json();
    detail = data?.error?.message ?? data?.message ?? '';
  } catch { /* тело не JSON */ }
  const hint = res.status === 401 || res.status === 403 ? 'проверьте ключ API' : res.status === 429 ? 'превышен лимит запросов провайдера' : 'ошибка провайдера';
  // Текст ошибки провайдера может содержать фрагменты запроса, но не ключ — ключ уходит в заголовке.
  throw new ProviderError(`${name}: ${hint} (HTTP ${res.status})${detail ? `. ${String(detail).slice(0, 200)}` : ''}`, res.status === 429 ? 429 : 502);
}

/** OpenAI Chat Completions и совместимые API: OpenAI, OpenRouter, Groq, Together, Ollama, LM Studio. */
export async function* streamOpenAI({ baseUrl, apiKey, model, system, messages, temperature, maxTokens, signal, fetchImpl = fetch }) {
  const res = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify({
      model,
      stream: true,
      temperature,
      max_tokens: maxTokens,
      messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
    }),
    signal,
  });
  await ensureOk(res, 'OpenAI-совместимый API');
  for await (const { data } of parseSSE(res.body)) {
    if (data === '[DONE]') return;
    let json;
    try { json = JSON.parse(data); } catch { continue; }
    if (json.error) throw new ProviderError(String(json.error.message ?? 'Ошибка провайдера'));
    const text = json.choices?.[0]?.delta?.content;
    if (text) yield text;
  }
}

/** Anthropic Messages API. */
export async function* streamAnthropic({ baseUrl, apiKey, model, system, messages, temperature, maxTokens, signal, fetchImpl = fetch }) {
  const res = await fetchImpl(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, system, messages, temperature, max_tokens: maxTokens, stream: true }),
    signal,
  });
  await ensureOk(res, 'Anthropic API');
  for await (const { event, data } of parseSSE(res.body)) {
    if (event === 'message_stop') return;
    let json;
    try { json = JSON.parse(data); } catch { continue; }
    if (json.type === 'error') throw new ProviderError(String(json.error?.message ?? 'Ошибка провайдера'));
    if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') yield json.delta.text;
  }
}

export function getProvider(name) {
  if (name === 'openai') return streamOpenAI;
  if (name === 'anthropic') return streamAnthropic;
  return null;
}

/** Собирает системный промпт с документами в контексте. */
export function buildSystem(system, documents = []) {
  const base = String(system ?? '').slice(0, 4000);
  if (!documents.length) return base;
  const docs = documents
    .slice(0, 5)
    .map((d) => `<document name="${String(d.name).replace(/"/g, "'").slice(0, 120)}">\n${String(d.text ?? '').slice(0, 12000)}\n</document>`)
    .join('\n\n');
  return `${base}\n\nПользователь приложил документы. Опирайся на них и ссылайся на названия.\n\n${docs}`;
}

/** Склеивает подряд идущие сообщения одной роли (требование Anthropic) и убирает пустые. */
export function normalizeMessages(messages) {
  const out = [];
  for (const m of messages) {
    const content = String(m.content ?? '').trim();
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += `\n\n${content}`;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
