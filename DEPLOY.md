# Публикация

Приложение — один процесс Node.js без зависимостей. Сборка не нужна. Нужен любой хостинг, который запускает `npm start` и пробрасывает порт из переменной `PORT`.

Прежде чем выкладывать демо с подключённым ключом:

1. Задайте `ACCESS_TOKEN`, иначе любой посетитель сможет тратить ваш ключ. Код вводится в приложении: «Настройки → Подключение ИИ».
2. Оставьте `AI_ALLOW_MODEL_OVERRIDE=false`.
3. Установите у провайдера месячный лимит расходов.
4. Задавайте ключ только через переменные окружения платформы. Не коммитьте `.env`: он уже в `.gitignore`.

Для портфолио удобнее всего публичное демо в демо-режиме, без ключа. Рекрутер увидит весь интерфейс, а честные метки «Демо» покажут, где нужен провайдер.

## Вариант 1. Render (бесплатный тариф)

1. Загрузите проект в репозиторий на GitHub.
2. На render.com выберите New → Blueprint и укажите репозиторий. Render прочитает `render.yaml` из корня проекта.
3. Для живого ИИ добавьте в Environment переменные `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` и `ACCESS_TOKEN`.
4. После деплоя откройте `https://<имя>.onrender.com`. Health-check: `/api/health`.

Без Blueprint: New → Web Service, Runtime Node, Build Command — пусто, Start Command — `npm start`.

## Вариант 2. Railway

1. New Project → Deploy from GitHub repo.
2. Railway сам определит Node и выполнит `npm start`.
3. В разделе Variables задайте переменные из `.env.example` и `TRUST_PROXY=true`.
4. Settings → Networking → Generate Domain.

## Вариант 3. Fly.io или любой хостинг с Docker

```bash
docker build -t graphite-workspace .
docker run -p 3000:3000 --env-file .env graphite-workspace
```

Для Fly.io:

```bash
fly launch --no-deploy      # примет Dockerfile, внутренний порт 3000
fly secrets set AI_PROVIDER=openai AI_API_KEY=... AI_MODEL=... ACCESS_TOKEN=...
fly deploy
```

## Вариант 4. VPS (Ubuntu) с systemd и Nginx

```bash
sudo apt install -y nodejs nginx           # Node.js 20.12 или новее
git clone <repo> /opt/graphite && cd /opt/graphite
cp .env.example .env && nano .env          # ключи, ACCESS_TOKEN, TRUST_PROXY=true
```

`/etc/systemd/system/graphite.service`:

```ini
[Unit]
Description=Graphite AI Workspace
After=network.target

[Service]
WorkingDirectory=/opt/graphite
ExecStart=/usr/bin/node server/index.js
Restart=always
User=www-data
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Nginx: проксируйте на `127.0.0.1:3000` и **отключите буферизацию**, иначе ответ ассистента придёт целиком, а не потоком:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_buffering off;
}
```

```bash
sudo systemctl enable --now graphite
sudo certbot --nginx -d workspace.example.com   # HTTPS
```

## Вариант 5. Статический хостинг: GitHub Pages, Netlify, Vercel

Опубликуйте папку `public/` как статический сайт. Сервера не будет, поэтому приложение само перейдёт в локальный демо-режим. Работает всё, кроме ответов модели: документы, задачи, автоматизации, промпты, история и аналитика.

- **GitHub Pages:** Settings → Pages → Source: GitHub Actions. Подойдёт стандартный workflow «Static HTML» с `path: public`.
- **Netlify:** Publish directory — `public`, Build command — пусто.
- **Vercel:** Framework Preset — Other, Output Directory — `public`.

Ключи на статическом хостинге не используются. Не пытайтесь вписать ключ в клиентский код: его увидит любой посетитель.

## Проверка после публикации

1. `GET /api/health` возвращает `{"ok":true}`.
2. `GET /api/config` показывает `mode: "live"` и не содержит ключа.
3. В приложении внизу боковой панели написано «Модель: …», а у ответов в чате нет метки «Демо».
4. Ответ приходит потоком. Если он появляется целиком, отключите буферизацию на прокси.
