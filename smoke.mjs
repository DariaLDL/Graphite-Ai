// Сквозные сценарии в настоящем браузере (Playwright).
// Запуск: npx playwright install chromium && npm run test:e2e
// Если Playwright не установлен, скрипт сообщает об этом и завершается без ошибки.

import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { buildDocx } from '../tests/helpers/zip.js';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  try {
    const { execSync } = await import('node:child_process');
    const root = execSync('npm root -g').toString().trim();
    ({ chromium } = await import(path.join(root, 'playwright', 'index.mjs')));
  } catch {
    console.log('Playwright не найден — e2e пропущены. Установите: npm i -D playwright && npx playwright install chromium');
    process.exit(0);
  }
}

const server = createApp(loadConfig({}), { logger: { warn() {}, error() {} }, demoDelay: 2 });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
const results = [];
const pageErrors = [];

async function scenario(name, fn, viewport = { width: 1360, height: 860 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${name}: ${e.message}`));
  // Внешние шрифты в тестах не нужны
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  try {
    await page.goto(BASE);
    await page.waitForSelector('.nav-item');
    await fn(page);
    results.push(['ok', name]);
  } catch (err) {
    results.push(['FAIL', name, err.message.split('\n')[0]]);
    await page.screenshot({ path: path.join(tmpdir(), `e2e-fail-${results.length}.png`) }).catch(() => {});
  } finally {
    await context.close();
  }
}

const openTasks = (page) => page.locator('.nav-item[href="#/tasks"] .nav-count').innerText().then(Number);

await scenario('Первый запуск: демо-данные и статус ИИ', async (page) => {
  assert.ok((await openTasks(page)) > 0);
  await page.waitForFunction(() => document.querySelector('.ai-status')?.textContent.includes('демо'));
});

await scenario('Быстрое добавление задачи с синтаксисом', async (page) => {
  const before = await openTasks(page);
  await page.fill('.quick-add input', 'Проверить договор !срочно #юристы @завтра');
  await page.keyboard.press('Enter');
  await page.goto(`${BASE}/#/tasks`);
  const card = page.locator('.card', { hasText: 'Проверить договор' });
  await card.waitFor();
  assert.match(await card.innerText(), /юристы/);
  assert.match(await card.innerText(), /Завтра/);
  assert.equal(await openTasks(page), before + 1);
});

await scenario('Палитра команд: навигация с клавиатуры', async (page) => {
  await page.keyboard.press('Control+k');
  await page.fill('.palette-input', 'аналит');
  await page.keyboard.press('Enter');
  await page.waitForURL(/#\/analytics/);
  await page.locator('.kpi-strip').waitFor();
  await page.keyboard.press('g');
  await page.keyboard.press('h');
  await page.waitForURL(/#\/history/);
});

await scenario('Чат: потоковый демо-ответ и перенос списка в задачи', async (page) => {
  const before = await openTasks(page);
  await page.goto(`${BASE}/#/chat`);
  await page.fill('.composer textarea', 'Составь план запуска лендинга');
  await page.keyboard.press('Enter');
  const reply = page.locator('.msg-ai').last();
  await reply.locator('.demo-badge').waitFor({ timeout: 15000 });
  assert.match(await reply.innerText(), /Черновой план/);
  await reply.getByRole('button', { name: 'В задачи' }).click();
  await page.getByRole('button', { name: 'Создать задачи' }).click();
  await page.waitForFunction((n) => Number(document.querySelector('.nav-item[href="#/tasks"] .nav-count').textContent) >= n + 5, before);
  assert.equal(await page.locator('.thread-item').count(), 1);
});

await scenario('Документ .docx: анализ и автоматизация создаёт задачу', async (page) => {
  // Передаём файл буфером: так проверяется и кириллица в имени файла
  const buffer = buildDocx(['Протокол встречи с клиентом.', 'Необходимо подготовить смету до 05.12.', 'Дизайнер должен прислать макеты в среду.', 'Бюджет согласован.']);
  await page.goto(`${BASE}/#/documents`);
  await page.setInputFiles('input[type=file]', { name: 'Протокол.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer });
  await page.locator('.doc-title h2', { hasText: 'Протокол.docx' }).waitFor();
  const actions = page.locator('.action-item');
  assert.ok((await actions.count()) >= 2);
  await page.goto(`${BASE}/#/tasks`);
  await page.locator('.card', { hasText: 'Разобрать поручения: Протокол.docx' }).waitFor();
});

await scenario('Конструктор автоматизаций: шаблон, сохранение, срабатывание', async (page) => {
  await page.goto(`${BASE}/#/automations`);
  await page.locator('.preset', { hasText: 'Срочное — в работу' }).click();
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.locator('.dry-run', { hasText: 'Сработает' }).waitFor();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.locator('.auto-row', { hasText: 'Срочное — в работу' }).waitFor();
  await page.goto(`${BASE}/#/tasks`);
  await page.fill('input[aria-label="Быстро добавить задачу"]', 'Упал сервер !срочно');
  await page.keyboard.press('Enter');
  await page.locator('.column[aria-label="В работе"] .card', { hasText: 'Упал сервер' }).waitFor();
  await page.locator('.toast', { hasText: 'Срочная задача взята в работу' }).waitFor();
});

await scenario('Перетаскивание задачи между колонками', async (page) => {
  await page.goto(`${BASE}/#/tasks`);
  const card = page.locator('.column[aria-label="Бэклог"] .card').first();
  const title = (await card.locator('.card-title').innerText()).trim();
  await card.dragTo(page.locator('.column[aria-label="Готово"] .column-body'));
  await page.locator('.column[aria-label="Готово"] .card', { hasText: title }).waitFor();
  await page.goto(`${BASE}/#/history`);
  await page.locator('.event-text', { hasText: `«${title}»: Бэклог → Готово` }).waitFor();
});

await scenario('Промпт: переменные → ассистент', async (page) => {
  await page.goto(`${BASE}/#/prompts`);
  await page.locator('.prompt-item', { hasText: 'План проекта' }).click();
  await page.fill('.prompt-detail input >> nth=0', 'Портфолио');
  await page.fill('.prompt-detail input >> nth=1', 'две недели');
  assert.match(await page.locator('.prompt-detail .prompt-body').innerText(), /«Портфолио» на срок две недели/);
  await page.getByRole('button', { name: 'Отправить ассистенту' }).click();
  await page.waitForURL(/#\/chat\//);
  assert.match(await page.locator('.composer textarea').inputValue(), /Портфолио/);
});

await scenario('Настройки профиля и экспорт данных', async (page) => {
  await page.goto(`${BASE}/#/settings`);
  await page.fill('#st-name', 'Никита Свешников');
  await page.fill('#st-role', 'Монтажёр');
  await page.getByRole('button', { name: 'Сохранить профиль' }).click();
  await page.locator('.profile-chip', { hasText: 'Никита Свешников' }).waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт JSON' }).click();
  const d = await download;
  assert.match(d.suggestedFilename(), /graphite-workspace-.*\.json/);
});

await scenario('Мобильная раскладка: меню открывается', async (page) => {
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await page.locator('.nav-item[href="#/documents"]').click();
  await page.waitForURL(/#\/documents/);
  assert.equal(await page.locator('.app.nav-open').count(), 0);
}, { width: 390, height: 844 });

await browser.close();
server.close();

for (const [status, name, msg] of results) console.log(`${status === 'ok' ? '  ok  ' : '  FAIL'}  ${name}${msg ? ` — ${msg}` : ''}`);
if (pageErrors.length) console.log('\nОшибки JavaScript на странице:\n' + pageErrors.join('\n'));
const failed = results.filter((r) => r[0] !== 'ok').length + pageErrors.length;
console.log(`\n${results.length - results.filter((r) => r[0] !== 'ok').length}/${results.length} сценариев пройдено`);
process.exit(failed ? 1 : 0);
