import { h, replace, downloadFile } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, confirmDialog } from '../ui/overlay.js';
import { initials } from '../ui/format.js';
import { DEFAULT_SYSTEM_PROMPT } from '../core/store.js';

const HUES = [210, 250, 160, 28, 340, 190, 0];
const SECTIONS = [['profile', 'Профиль'], ['workspace', 'Пространство'], ['assistant', 'Ассистент'], ['connection', 'Подключение ИИ'], ['data', 'Данные'], ['shortcuts', 'Горячие клавиши']];

export default {
  title: 'Настройки',
  mount(root, ctx, param) {
    const s = ctx.state;

    // ---------- Профиль ----------
    const name = h('input', { class: 'input', id: 'st-name', value: s.profile.name, placeholder: 'Имя и фамилия', autocomplete: 'name' });
    const role = h('input', { class: 'input', id: 'st-role', value: s.profile.role, placeholder: 'Например: продуктовый дизайнер' });
    const email = h('input', { class: 'input', id: 'st-email', type: 'email', value: s.profile.email, placeholder: 'name@example.com', autocomplete: 'email' });
    let hue = s.profile.avatarHue ?? 210;
    const avatar = h('span', { class: 'avatar lg' });
    const hues = h('div', { class: 'hue-picker', role: 'group', 'aria-label': 'Цвет аватара' });
    const paintAvatar = () => {
      avatar.textContent = initials(name.value);
      avatar.style.background = `hsl(${hue} 28% 40%)`;
      replace(hues, HUES.map((x) => h('button', { 'aria-label': `Цвет ${x}`, 'aria-pressed': String(x === hue), style: { background: `hsl(${x} 28% 40%)` }, onClick: () => { hue = x; paintAvatar(); } })));
    };
    name.addEventListener('input', paintAvatar);
    paintAvatar();

    // ---------- Пространство ----------
    const wsName = h('input', { class: 'input', id: 'st-ws', value: s.workspace.name, maxlength: 40 });

    // ---------- Ассистент ----------
    const system = h('textarea', { class: 'textarea', id: 'st-system', rows: 5 }, s.settings.systemPrompt);
    const temp = h('input', { type: 'range', min: '0', max: '1.2', step: '0.1', value: String(s.settings.temperature), id: 'st-temp', style: { width: '100%', accentColor: 'var(--accent)' } });
    const tempValue = h('span', { class: 'num muted' }, String(s.settings.temperature));
    temp.addEventListener('input', () => { tempValue.textContent = temp.value; });
    const model = h('input', { class: 'input', id: 'st-model', value: s.settings.model, placeholder: 'Модель по умолчанию на сервере' });
    const modelField = h('div', { class: 'field' });

    // ---------- Подключение ----------
    const connection = h('div');
    const token = h('input', { class: 'input', id: 'st-token', type: 'password', value: s.settings.accessToken, placeholder: 'Если сервер защищён кодом доступа', autocomplete: 'off' });

    const importInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', 'aria-label': 'Файл для импорта' });
    importInput.addEventListener('change', async () => {
      const file = importInput.files[0];
      importInput.value = '';
      if (!file) return;
      if (!(await confirmDialog({ title: 'Импортировать данные?', message: 'Текущие данные пространства будут заменены содержимым файла.', confirmLabel: 'Импортировать', tone: 'primary' }))) return;
      try {
        ctx.actions.importData(await file.text());
        toast('Данные импортированы');
        ctx.navigate('overview');
      } catch (err) {
        toast(`Импорт не выполнен: ${err.message}`, { tone: 'danger' });
      }
    });

    const section = (id, title, desc, ...body) => h('section', { class: 'settings-section', id: `s-${id}` }, h('h2', null, title), desc && h('p', null, desc), body);
    const field = (id, label, ctl, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), ctl, hint && h('span', { class: 'field-hint' }, hint));

    root.append(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Настройки'), h('p', null, 'Данные хранятся в этом браузере. Ключи API — только на сервере.'))),
      h('div', { class: 'settings' },
        h('nav', { class: 'settings-nav', 'aria-label': 'Разделы настроек' }, SECTIONS.map(([id, label]) => h('a', { href: `#/settings/${id}` }, label))),
        h('div', null,
          section('profile', 'Профиль', 'Имя и роль видны в диалогах и на обзоре.',
            h('div', { class: 'form' },
              h('div', { style: { display: 'flex', gap: '16px', alignItems: 'center' } }, avatar, hues),
              h('div', { class: 'field-row' }, field('st-name', 'Имя', name), field('st-role', 'Роль', role)),
              field('st-email', 'Почта', email, 'Используется только для отображения, письма не отправляются.'),
              h('div', null, h('button', {
                class: 'btn primary',
                onClick: () => {
                  if (email.value && !email.checkValidity()) { toast('Проверьте адрес почты', { tone: 'danger' }); return; }
                  ctx.actions.updateProfile({ name: name.value.trim(), role: role.value.trim(), email: email.value.trim(), avatarHue: hue });
                  toast('Профиль сохранён');
                },
              }, 'Сохранить профиль')),
            ),
          ),
          section('workspace', 'Рабочее пространство', null,
            h('div', { class: 'form' },
              field('st-ws', 'Название', wsName),
              h('div', null, h('button', { class: 'btn primary', onClick: () => { ctx.actions.updateWorkspace({ name: wsName.value.trim() || 'Рабочее пространство' }); toast('Название сохранено'); } }, 'Сохранить')),
            ),
          ),
          section('assistant', 'Ассистент', 'Эти параметры отправляются на сервер вместе с каждым запросом.',
            h('div', { class: 'form' },
              field('st-system', 'Системная инструкция', system, 'Задаёт роль и стиль ответов. Документы из контекста добавляются к ней автоматически.'),
              h('div', { class: 'field' }, h('label', { for: 'st-temp', style: { display: 'flex', justifyContent: 'space-between' } }, 'Температура', tempValue), temp, h('span', { class: 'field-hint' }, 'Ниже — точнее и предсказуемее, выше — разнообразнее.')),
              modelField,
              h('div', { style: { display: 'flex', gap: '8px' } },
                h('button', { class: 'btn primary', onClick: () => { ctx.actions.updateSettings({ systemPrompt: system.value.trim() || DEFAULT_SYSTEM_PROMPT, temperature: Number(temp.value), model: model.value.trim() }); toast('Настройки ассистента сохранены'); } }, 'Сохранить'),
                h('button', { class: 'btn ghost', onClick: () => { system.value = DEFAULT_SYSTEM_PROMPT; } }, 'Вернуть инструкцию по умолчанию'),
              ),
            ),
          ),
          section('connection', 'Подключение ИИ', 'Браузер обращается только к вашему серверу. Сервер хранит ключ провайдера в переменных окружения и проксирует запросы.',
            connection,
            h('div', { class: 'form', style: { marginTop: '18px' } },
              field('st-token', 'Код доступа к серверу', token, 'Нужен, если на сервере задан ACCESS_TOKEN. Это не ключ провайдера: он защищает ваш сервер от чужих запросов.'),
              h('div', { style: { display: 'flex', gap: '8px' } },
                h('button', { class: 'btn primary', onClick: () => { ctx.actions.updateSettings({ accessToken: token.value.trim() }, 'подключение'); toast('Код доступа сохранён'); } }, 'Сохранить код'),
                h('button', { class: 'btn', onClick: async () => { await ctx.ai.refresh(); toast('Статус подключения обновлён'); } }, icon('refresh', { size: 14 }), 'Проверить подключение'),
              ),
            ),
          ),
          section('data', 'Данные', 'Всё хранится в localStorage этого браузера. Сделайте резервную копию перед очисткой.',
            h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
              h('button', { class: 'btn', onClick: () => { downloadFile(`graphite-workspace-${new Date().toISOString().slice(0, 10)}.json`, ctx.store.exportJSON()); toast('Резервная копия сохранена'); } }, icon('download', { size: 14 }), 'Экспорт JSON'),
              h('button', { class: 'btn', onClick: () => importInput.click() }, icon('upload', { size: 14 }), 'Импорт JSON'),
              importInput,
              h('button', {
                class: 'btn',
                onClick: async () => {
                  if (!(await confirmDialog({ title: 'Загрузить демо-данные?', message: 'Задачи, документы, промпты и история будут заменены демонстрационным набором. Профиль сохранится.', confirmLabel: 'Загрузить', tone: 'primary' }))) return;
                  ctx.actions.loadDemoData();
                  toast('Демо-данные загружены');
                },
              }, 'Загрузить демо-данные'),
              h('button', {
                class: 'btn danger',
                onClick: async () => {
                  if (!(await confirmDialog({ title: 'Очистить пространство?', message: 'Задачи, документы, диалоги, промпты, автоматизации и история будут удалены. Профиль и настройки останутся.', confirmLabel: 'Очистить' }))) return;
                  ctx.actions.resetData();
                  toast('Пространство очищено');
                },
              }, 'Очистить пространство'),
            ),
            h('p', { class: 'faint', style: { fontSize: 'var(--fs-xs)', marginTop: '10px' } }, ctx.state.meta.seeded ? 'Сейчас в пространстве демонстрационные данные, созданные при первом запуске.' : ''),
          ),
          section('shortcuts', 'Горячие клавиши', null,
            h('div', { class: 'shortcuts' },
              [['Палитра команд', ['⌘ K']], ['Поиск', ['/']], ['Новая задача', ['C']], ['Обзор', ['G', 'O']], ['Ассистент', ['G', 'A']], ['Документы', ['G', 'D']], ['Задачи', ['G', 'T']], ['Автоматизации', ['G', 'U']], ['Промпты', ['G', 'P']], ['Аналитика', ['G', 'N']], ['История', ['G', 'H']], ['Настройки', ['G', 'S']], ['Отправить сообщение', ['Enter']], ['Новая строка', ['Shift', 'Enter']]]
                .map(([label, keys]) => [h('span', null, label), h('span', null, keys.map((k) => h('kbd', null, k)))]),
            ),
          ),
        ),
      ),
    ));

    function renderConnection(cfg) {
      const live = cfg.mode === 'live';
      replace(modelField, cfg.allowModelOverride
        ? [h('label', { for: 'st-model' }, 'Модель'), model, h('span', { class: 'field-hint' }, 'Сервер разрешает выбрать модель. Пусто — модель по умолчанию.')]
        : [h('span', { class: 'field-label' }, 'Модель'), h('span', { class: 'muted' }, live ? `${cfg.model} (задаётся на сервере)` : 'Не подключена')]);
      replace(connection,
        h('dl', { class: 'kv' },
          h('dt', null, 'Статус'),
          h('dd', null, cfg.mode === 'checking' ? 'Проверяем…' : live ? h('span', { class: 'live-badge' }, 'Модель подключена') : h('span', { class: 'demo-badge' }, cfg.reachable ? 'Демо: провайдер не настроен' : 'Демо: сервер недоступен')),
          h('dt', null, 'Провайдер'), h('dd', null, live ? (cfg.provider === 'anthropic' ? 'Anthropic' : 'OpenAI-совместимый API') : '—'),
          h('dt', null, 'Модель'), h('dd', null, cfg.model ?? '—'),
          h('dt', null, 'Код доступа'), h('dd', null, cfg.requiresAccessToken ? 'Требуется' : 'Не требуется'),
          cfg.warnings?.length > 0 && [h('dt', null, 'Замечания'), h('dd', null, cfg.warnings.join('. '))],
        ),
        !live && h('div', { style: { marginTop: '16px' } },
          h('p', { class: 'muted', style: { marginBottom: '8px' } }, cfg.reachable
            ? 'Чтобы подключить модель, создайте файл .env рядом с package.json и перезапустите сервер:'
            : 'Приложение открыто без сервера (статический хостинг), поэтому ассистент работает локально. Запустите сервер командой npm start и задайте переменные:'),
          h('div', { class: 'code-block' }, '# OpenAI или совместимый (OpenRouter, Groq, Together)\nAI_PROVIDER=openai\nAI_API_KEY=sk-...\nAI_MODEL=gpt-4o-mini\n\n# Бесплатно и локально: Ollama\nAI_PROVIDER=openai\nAI_BASE_URL=http://localhost:11434/v1\nAI_MODEL=llama3.2\n\n# Anthropic\nAI_PROVIDER=anthropic\nAI_API_KEY=sk-ant-...'),
        ),
      );
    }

    renderConnection(ctx.ai.config);

    const scrollTo = (p) => {
      const target = p && root.querySelector(`#s-${p}`);
      if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
    };
    scrollTo(param);

    return { onConfig: renderConnection, setParam: scrollTo };
  },
};
