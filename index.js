// HTTP-сервер без зависимостей: раздаёт клиент и проксирует запросы к ИИ.
// Ключ API хранится только в окружении сервера и никогда не отправляется в браузер.

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, publicConfig } from './config.js';
import { createRateLimiter } from './rate-limit.js';
import { getProvider, buildSystem, normalizeMessages, ProviderError } from './providers.js';
import { demoReply, chunkText } from '../public/js/core/demo-ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(__dirname, '../public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

function sendJSON(res, status, data, extra = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
  res.end(JSON.stringify(data));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Слишком большой запрос'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function validateChatBody(body) {
  if (!body || typeof body !== 'object') return 'Тело запроса должно быть JSON-объектом';
  const { messages, documents = [], temperature } = body;
  if (!Array.isArray(messages) || messages.length === 0) return 'Поле messages должно быть непустым списком';
  if (messages.length > 60) return 'Слишком длинная история: не больше 60 сообщений';
  for (const m of messages) {
    if (!m || !['user', 'assistant'].includes(m.role)) return 'Роль сообщения должна быть user или assistant';
    if (typeof m.content !== 'string' || m.content.length > 24000) return 'Текст сообщения должен быть строкой до 24 000 символов';
  }
  if (!Array.isArray(documents) || documents.length > 5) return 'Можно приложить не больше 5 документов';
  if (temperature != null && (typeof temperature !== 'number' || temperature < 0 || temperature > 1.5)) return 'temperature должна быть числом от 0 до 1.5';
  return null;
}

export function createApp(config = loadConfig(), { fetchImpl = globalThis.fetch, publicDir = PUBLIC_DIR, logger = console, demoDelay = 15 } = {}) {
  const limiter = createRateLimiter(config.rateLimit);

  const clientIp = (req) => {
    if (config.trustProxy) {
      const fwd = req.headers['x-forwarded-for'];
      if (fwd) return String(fwd).split(',')[0].trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  };

  async function handleChat(req, res) {
    if (config.accessToken && !safeEqual(req.headers['x-access-token'] ?? '', config.accessToken)) {
      return sendJSON(res, 401, { error: 'Нужен код доступа. Укажите его в настройках → Подключение.' });
    }
    const limit = limiter(clientIp(req));
    if (!limit.allowed) {
      return sendJSON(res, 429, { error: `Слишком много запросов. Повторите через ${limit.retryAfter} с.` }, { 'retry-after': String(limit.retryAfter) });
    }
    let body;
    try {
      body = JSON.parse(await readBody(req, config.maxBodyBytes));
    } catch (err) {
      return sendJSON(res, err.status ?? 400, { error: err.status ? err.message : 'Некорректный JSON' });
    }
    const invalid = validateChatBody(body);
    if (invalid) return sendJSON(res, 400, { error: invalid });

    const messages = normalizeMessages(body.messages);
    if (!messages.length) return sendJSON(res, 400, { error: 'Нет сообщения пользователя' });
    const documents = (body.documents ?? []).map((d) => ({ name: String(d?.name ?? 'Документ'), text: String(d?.text ?? '') }));

    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });

    const streamHeaders = (mode) => ({
      ...SECURITY_HEADERS,
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
      'x-ai-mode': mode,
      'x-ai-provider': config.provider,
    });

    if (config.mode !== 'live') {
      res.writeHead(200, streamHeaders('demo'));
      for (const chunk of chunkText(demoReply({ messages, documents }))) {
        if (controller.signal.aborted) return;
        res.write(chunk);
        if (demoDelay) await new Promise((r) => setTimeout(r, demoDelay));
      }
      return res.end();
    }

    const provider = getProvider(config.provider);
    const model = config.allowModelOverride && typeof body.model === 'string' && /^[\w.:/-]{1,80}$/.test(body.model) ? body.model : config.model;
    const iterator = provider({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model,
      system: buildSystem(body.system, documents),
      messages,
      temperature: body.temperature ?? 0.4,
      maxTokens: config.maxTokens,
      signal: controller.signal,
      fetchImpl,
    })[Symbol.asyncIterator]();

    // Заголовки отправляем только после первого фрагмента — так ошибку провайдера
    // можно вернуть клиенту понятным JSON с правильным статусом.
    let first;
    try {
      first = await iterator.next();
    } catch (err) {
      if (controller.signal.aborted) return;
      logger.warn?.(`[chat] ${err.message}`);
      const status = err instanceof ProviderError ? err.status : 502;
      return sendJSON(res, status, { error: err instanceof ProviderError ? err.message : 'Не удалось связаться с провайдером ИИ' });
    }
    res.writeHead(200, streamHeaders('live'));
    try {
      if (!first.done && first.value) res.write(first.value);
      for (let step = await iterator.next(); !step.done; step = await iterator.next()) res.write(step.value);
    } catch (err) {
      if (!controller.signal.aborted) {
        logger.warn?.(`[chat] обрыв потока: ${err.message}`);
        res.write('\n\n[Соединение с провайдером прервано]');
      }
    }
    res.end();
  }

  async function serveStatic(req, res, pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return sendJSON(res, 400, { error: 'Некорректный путь' });
    }
    if (rel.includes('\0')) return sendJSON(res, 400, { error: 'Некорректный путь' });
    if (rel.endsWith('/')) rel += 'index.html';
    const filePath = path.resolve(publicDir, '.' + rel);
    if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
      return sendJSON(res, 403, { error: 'Доступ запрещён' });
    }
    try {
      const info = await stat(filePath);
      if (!info.isFile()) throw new Error('not a file');
      const ext = path.extname(filePath);
      const data = await readFile(filePath);
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'content-type': MIME[ext] ?? 'application/octet-stream',
        'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      sendJSON(res, 404, { error: 'Не найдено' });
    }
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/health') return sendJSON(res, 200, { ok: true });
      if (url.pathname === '/api/config') {
        if (req.method !== 'GET') return sendJSON(res, 405, { error: 'Метод не поддерживается' });
        return sendJSON(res, 200, publicConfig(config));
      }
      if (url.pathname === '/api/chat') {
        if (req.method !== 'POST') return sendJSON(res, 405, { error: 'Метод не поддерживается' }, { allow: 'POST' });
        return await handleChat(req, res);
      }
      if (url.pathname.startsWith('/api/')) return sendJSON(res, 404, { error: 'Неизвестный метод API' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJSON(res, 405, { error: 'Метод не поддерживается' });
      return await serveStatic(req, res, url.pathname);
    } catch (err) {
      logger.error?.(err);
      if (!res.headersSent) sendJSON(res, 500, { error: 'Внутренняя ошибка сервера' });
      else res.end();
    }
  });
}

// Запуск: node server/index.js
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const envFile = path.resolve(__dirname, '../.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const config = loadConfig();
  const server = createApp(config);
  server.listen(config.port, config.host, () => {
    console.log(`AI Workspace: http://localhost:${config.port}`);
    console.log(`Режим ИИ: ${config.mode === 'live' ? `подключён (${config.provider}, ${config.model})` : 'демо — провайдер не настроен'}`);
    config.warnings.forEach((w) => console.warn(`Внимание: ${w}`));
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
