# Запуск Galina DropZone на сервере

Нужен Linux-сервер с Docker Engine и плагином Docker Compose. Архив содержит исходники и файлы сборки. При первом запуске Compose соберёт приложение и создаст пустую SQLite-базу в собственном томе.

## Первый запуск

```bash
tar -xzf galina-dropzone-server.tar.gz
cd galina-dropzone
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:3000/api/health
```

Ожидаемый ответ проверки — `{"ok":true}`. Приложение слушает интерфейс `127.0.0.1` сервера. Если порт `3000` занят, задайте `DROPZONE_PORT=3100` в файле `.env` рядом с `compose.yaml` и используйте этот порт для проверки и прокси.

## Домен и HTTPS

Направьте HTTPS-прокси на `http://127.0.0.1:3000`. Укажите внешний адрес в `.env`, чтобы проверки запросов и cookies использовали домен посетителя.

```dotenv
DROPZONE_PUBLIC_ORIGIN=https://dropzone.example.com
```

Минимальный пример для Caddy на том же сервере. Замените домен на свой и направьте DNS на сервер. [Документация Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

```caddyfile
dropzone.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

После изменения `.env` выполните `docker compose up -d --wait`. Для проверки откройте сайт по HTTPS и попробуйте зарегистрировать тестовый профиль, войти и создать вещь.

## Обновление и данные

Разверните новый архив в ту же папку и выполните `docker compose up -d --build --wait`. Вещи, ссылки, заказы и профили остаются в томе `galina-dropzone_data`. Проверить журнал можно командой `docker compose logs --tail=100 app`. [Тома Docker](https://docs.docker.com/engine/storage/volumes/)

Чтобы сделать согласованный снимок SQLite во время работы приложения, выполните команды из папки развёртывания.

```bash
umask 077
snapshot=$(docker compose exec -T app mktemp /tmp/dropzone-backup.XXXXXXXX)
docker compose exec -T app node -e '
const { DatabaseSync, backup } = require("node:sqlite");
const db = new DatabaseSync(process.env.DROPZONE_DB_PATH, { readOnly: true });
backup(db, process.argv[1]).finally(() => db.close()).catch(error => {
  console.error(error);
  process.exitCode = 1;
});' "$snapshot" &&
docker compose cp "app:$snapshot" "./dropzone-$(date +%F-%H%M%S).sqlite" &&
docker compose exec -T app rm "$snapshot"
```

Регистрация и партнёрский кабинет работают с отдельными профилями пилота. Внешняя верификация, оплаты и выплаты выполняются в демонстрационном режиме.

## Внешний адрес на gb-server

Для `dropzone.garment-buro.ru` подготовлены [HTTP-конфигурация для выпуска сертификата](deploy/nginx/dropzone-http.conf) и [HTTPS-конфигурация](deploy/nginx/dropzone.conf) для публичного контейнера Nginx. Добавьте A-запись `dropzone` со значением `176.12.68.80` в зоне `garment-buro.ru` у REG.RU.

1. Проверьте адрес `host.docker.internal` из публичного контейнера Nginx. Для действующей схемы, где он указывает на `172.17.0.1`, добавьте в существующий `compose.override.yaml` DropZone публикацию `172.17.0.1:3400:3000` в `services.app.ports`. Сохраните локальную публикацию `127.0.0.1:3400`, лимиты и том SQLite. Проверьте вывод `docker compose config` и примените `docker compose up -d --no-build --wait app`.
2. Администратор внешнего Nginx подключает HTTP-конфигурацию отдельно на уровне `http`. `root` для ACME должен указывать на тот же webroot, который уже используется для выпуска сертификатов. Проверьте `nginx -t` внутри публичного контейнера и выполните `nginx -s reload`.
3. Выпустите отдельный сертификат для `dropzone.garment-buro.ru` через существующий ACME-webroot и настройте его обновление штатным процессом. Проверьте, что файлы сертификата видны внутри контейнера по путям из HTTPS-конфигурации. [HTTP-01 в Let's Encrypt](https://letsencrypt.org/docs/challenge-types/#http-01-challenge)
4. Замените HTTP-конфигурацию файлом с HTTPS, повторите `nginx -t` и `nginx -s reload`. Проверьте `https://dropzone.garment-buro.ru/api/health`, загрузку главной и страницу регистрации с внешней сети, затем отклик существующего домена Garment Buro. [Проверка и перезагрузка Nginx](https://nginx.org/en/docs/switches.html)
