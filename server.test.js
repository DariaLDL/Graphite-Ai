import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createApp, validateChatBody } from '../server/index.js';
import { loadConfig, publicConfig } from '../server/config.js';
import { parseSSE, normalizeMessages, buildSystem } from '../server/providers.js';
import { createRateLimiter } from '../server/rate-limit.js';
import { streamChat, fetchConfig } from '../public/js/services/ai.js';

const SECRET = 'sk-test-SECRET-123';
const silent = { warn() {}, error() {} };

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
}

/** Поддельный провайдер: отдаёт SSE как OpenAI или Anthropic и запоминает запросы. */
function fakeUpstream() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
      if (req.headers.authorization === 'Bearer bad' || req.headers['x-api-key'] === 'bad') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (req.url.endsWith('/chat/completions')) {
        for (const part of ['Привет', ', ', 'мир']) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
        res.end('data: [DONE]\n\n');
      } else {
        res.write('event: message_start\ndata: {"type":"message_start"}\n\n');
        for (const part of ['Ответ ', 'Claude']) res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: part } })}\n\n`);
        res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n');
      }
    });
  });
  return { server, requests };
}

const chatBody = (content = 'Привет') => JSON.stringify({ messages: [{ role: 'user', content }], temperature: 0.3 });

describe('Конфигурация', () => {
  test('без ключей — демо-режим', () => {
    const c = loadConfig({});
    assert.equal(c.mode, 'demo');
    assert.equal(c.provider, 'demo');
  });

  test('ключ задан — live, но публичная конфигурация не содержит ключа', () => {
    const c = loadConfig({ AI_PROVIDER: 'openai', AI_API_KEY: SECRET, AI_MODEL: 'gpt-x' });
    assert.equal(c.mode, 'live');
    assert.ok(!JSON.stringify(publicConfig(c)).includes(SECRET));
  });

  test('Ollama работает без ключа через AI_BASE_URL', () => {
    const c = loadConfig({ AI_BASE_URL: 'http://localhost:11434/v1/', AI_MODEL: 'llama3.2' });
    assert.equal(c.mode, 'live');
    assert.equal(c.baseUrl, 'http://localhost:11434/v1');
  });

  test('Anthropic без ключа — демо с предупреждением', () => {
    const c = loadConfig({ AI_PROVIDER: 'anthropic' });
    assert.equal(c.mode, 'demo');
    assert.match(c.warnings[0], /AI_API_KEY/);
  });
});

describe('Вспомогательные функции сервера', () => {
  test('валидация тела запроса', () => {
    assert.match(validateChatBody({}), /messages/);
    assert.match(validateChatBody({ messages: [{ role: 'system', content: 'x' }] }), /Роль/);
    assert.match(validateChatBody({ messages: [{ role: 'user', content: 'x' }], temperature: 5 }), /temperature/);
    assert.equal(validateChatBody({ messages: [{ role: 'user', content: 'x' }] }), null);
  });

  test('склейка сообщений одной роли и удаление ведущих ответов ассистента', () => {
    assert.deepEqual(normalizeMessages([
      { role: 'assistant', content: 'привет' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: ' ' },
    ]), [{ role: 'user', content: 'a\n\nb' }]);
  });

  test('документы попадают в системный промпт с ограничением длины', () => {
    const s = buildSystem('База', [{ name: 'doc"1', text: 'x'.repeat(20000) }]);
    assert.match(s, /<document name="doc'1">/);
    assert.ok(s.length < 13000);
  });

  test('разбор SSE с разбиением на произвольные куски', async () => {
    const raw = 'event: a\ndata: 1\n\ndata: {"x":\ndata: 2}\n\n';
    const chunks = [raw.slice(0, 7), raw.slice(7, 20), raw.slice(20)].map((s) => new TextEncoder().encode(s));
    const out = [];
    for await (const e of parseSSE(chunks)) out.push(e);
    assert.deepEqual(out, [{ event: 'a', data: '1' }, { event: 'message', data: '{"x":\n2}' }]);
  });

  test('лимит запросов в окне', () => {
    let t = 0;
    const check = createRateLimiter({ windowMs: 1000, max: 2, now: () => t });
    assert.equal(check('ip').allowed, true);
    assert.equal(check('ip').allowed, true);
    assert.equal(check('ip').allowed, false);
    t = 1001;
    assert.equal(check('ip').allowed, true);
  });
});

describe('HTTP API в демо-режиме', () => {
  let server, base;
  before(async () => {
    server = createApp(loadConfig({ RATE_LIMIT_PER_MINUTE: '5' }), { logger: silent, demoDelay: 0 });
    base = await listen(server);
  });
  after(() => server.close());

  test('отдаёт клиент и заголовки безопасности', async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-security-policy'), /connect-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await res.text(), /Graphite/);
  });

  test('не выпускает за пределы public (path traversal)', async () => {
    for (const p of ['/..%2fpackage.json', '/js/..%2f..%2fserver%2fconfig.js', '/%2e%2e/.env']) {
      const res = await fetch(`${base}${p}`);
      assert.ok([403, 404].includes(res.status), `${p} → ${res.status}`);
      assert.ok(!(await res.text()).includes('AI_API_KEY'));
    }
  });

  test('/api/config сообщает о демо-режиме', async () => {
    const data = await (await fetch(`${base}/api/config`)).json();
    assert.equal(data.mode, 'demo');
    assert.equal(data.requiresAccessToken, false);
  });

  test('/api/chat стримит демо-ответ', async () => {
    const res = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: chatBody('Составь план запуска') });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-ai-mode'), 'demo');
    assert.match(await res.text(), /Черновой план/);
  });

  test('ошибки запроса: 400, 405, 404', async () => {
    assert.equal((await fetch(`${base}/api/chat`, { method: 'POST', body: '{bad' })).status, 400);
    assert.equal((await fetch(`${base}/api/chat`, { method: 'POST', body: '{"messages":[]}' })).status, 400);
    assert.equal((await fetch(`${base}/api/chat`)).status, 405);
    assert.equal((await fetch(`${base}/api/unknown`)).status, 404);
  });

  test('лимит запросов возвращает 429 с Retry-After', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: chatBody() }).then(async (r) => { await r.text(); return r; });
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get('retry-after')) > 0);
  });
});

describe('Прокси к провайдерам', () => {
  let upstream, upstreamUrl;
  before(async () => {
    upstream = fakeUpstream();
    upstreamUrl = await listen(upstream.server);
  });
  after(() => upstream.server.close());

  async function withApp(env, fn) {
    const server = createApp(loadConfig(env), { logger: silent });
    const base = await listen(server);
    try { await fn(base); } finally { server.close(); }
  }

  test('OpenAI-совместимый: ключ уходит только провайдеру, ответ стримится клиенту', async () => {
    await withApp({ AI_PROVIDER: 'openai', AI_API_KEY: SECRET, AI_MODEL: 'gpt-test', AI_BASE_URL: upstreamUrl }, async (base) => {
      const res = await fetch(`${base}/api/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], system: 'Будь краток', documents: [{ name: 'brief', text: 'Текст брифа' }] }),
      });
      assert.equal(res.headers.get('x-ai-mode'), 'live');
      const text = await res.text();
      assert.equal(text, 'Привет, мир');
      assert.ok(![...res.headers.values()].some((v) => v.includes(SECRET)));
      const req = upstream.requests.at(-1);
      assert.equal(req.headers.authorization, `Bearer ${SECRET}`);
      assert.equal(req.body.model, 'gpt-test');
      assert.equal(req.body.stream, true);
      assert.equal(req.body.messages[0].role, 'system');
      assert.match(req.body.messages[0].content, /Текст брифа/);
    });
  });

  test('Anthropic: правильные заголовки и разбор событий', async () => {
    await withApp({ AI_PROVIDER: 'anthropic', AI_API_KEY: SECRET, AI_MODEL: 'claude-test', AI_BASE_URL: upstreamUrl }, async (base) => {
      const res = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: chatBody() });
      assert.equal(await res.text(), 'Ответ Claude');
      const req = upstream.requests.at(-1);
      assert.equal(req.url, '/v1/messages');
      assert.equal(req.headers['x-api-key'], SECRET);
      assert.equal(req.headers['anthropic-version'], '2023-06-01');
      assert.equal(req.body.max_tokens, 1024);
    });
  });

  test('ошибка ключа у провайдера → понятный JSON 502 без утечки ключа', async () => {
    await withApp({ AI_PROVIDER: 'openai', AI_API_KEY: 'bad', AI_MODEL: 'm', AI_BASE_URL: upstreamUrl }, async (base) => {
      const res = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: chatBody() });
      assert.equal(res.status, 502);
      const data = await res.json();
      assert.match(data.error, /проверьте ключ API/);
    });
  });

  test('модель из запроса игнорируется, если сервер это не разрешил', async () => {
    await withApp({ AI_PROVIDER: 'openai', AI_API_KEY: SECRET, AI_MODEL: 'default-model', AI_BASE_URL: upstreamUrl }, async (base) => {
      await (await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }], model: 'expensive-model' }) })).text();
      assert.equal(upstream.requests.at(-1).body.model, 'default-model');
    });
  });

  test('код доступа: без него 401, с ним 200', async () => {
    await withApp({ ACCESS_TOKEN: 'letmein' }, async (base) => {
      const denied = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: chatBody() });
      assert.equal(denied.status, 401);
      const ok = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-token': 'letmein' }, body: chatBody() });
      assert.equal(ok.status, 200);
      await ok.text();
    });
  });
});

describe('Клиент ассистента', () => {
  test('получает поток от сервера и режим из заголовка', async () => {
    const server = createApp(loadConfig({}), { logger: silent, demoDelay: 0 });
    const base = await listen(server);
    try {
      const cfg = await fetchConfig({ base });
      assert.equal(cfg.reachable, true);
      const chunks = [];
      const r = await streamChat({ base, messages: [{ role: 'user', content: 'Привет' }], onToken: (c) => chunks.push(c) });
      assert.equal(r.mode, 'demo');
      assert.ok(chunks.length >= 1);
      assert.equal(chunks.join(''), r.text);
      assert.match(r.text, /демо-режиме/);
    } finally { server.close(); }
  });

  test('без сервера переключается на локальный демо-режим', async () => {
    const failingFetch = async () => { throw new TypeError('Failed to fetch'); };
    const cfg = await fetchConfig({ fetchImpl: failingFetch });
    assert.equal(cfg.reachable, false);
    const r = await streamChat({ fetchImpl: failingFetch, demoDelay: 0, messages: [{ role: 'user', content: 'Составь план' }] });
    assert.equal(r.mode, 'local-demo');
    assert.match(r.text, /План|план/);
  });

  test('ошибка сервера превращается в исключение с текстом', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ error: 'Нужен код доступа' }), { status: 401 });
    await assert.rejects(streamChat({ fetchImpl, messages: [{ role: 'user', content: 'x' }] }), (err) => err.status === 401 && /код доступа/.test(err.message));
  });

  test('остановка генерации прерывает запрос', async () => {
    const controller = new AbortController();
    const p = streamChat({ fetchImpl: async () => { throw new TypeError('offline'); }, demoDelay: 30, signal: controller.signal, messages: [{ role: 'user', content: 'Расскажи что-нибудь длинное про планы и задачи' }] });
    setTimeout(() => controller.abort(), 40);
    await assert.rejects(p, (err) => err.name === 'AbortError');
  });
});
