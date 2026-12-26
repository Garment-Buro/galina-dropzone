# Запуск Galina DropZone на сервере

Нужен Linux-сервер с Docker Engine и плагином Docker Compose. Архив содержит исходники и файлы сборки. При первом запуске Compose соберёт приложение и создаст пустую SQLite-базу в собственном томе.

Для версии `last-call` настройки приложения описаны в [CHECKOUT.md](./CHECKOUT.md). Первый вход администратора, наполнение ассортимента и проверка участков описаны в [PRODUCTION.md](./PRODUCTION.md). Лимиты для оригиналов, тикетов и лекал применяются на внешнем прокси.

## Первый запуск

```bash
tar -xzf galina-dropzone-server.tar.gz
cd galina-dropzone
umask 077
printf 'DROPZONE_MINIO_SECRET_KEY=%s\n' "$(openssl rand -hex 32)" >> .env
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:3000/api/health
```

Ожидаемый ответ проверки — `{"ok":true}`. Приложение слушает интерфейс `127.0.0.1` сервера. Если порт `3000` занят, задайте `DROPZONE_PORT=3100` в файле `.env` рядом с `compose.yaml` и используйте этот порт для проверки и прокси.

## Фотографии конструктора

Для обновления старой установки также один раз добавьте в `.env` секрет из инструкции выше. Сохраните его при следующих сборках. Compose собирает MinIO из зафиксированной версии исходников, ждёт готовности хранилища и передаёт серверу ключи из окружения. Порты MinIO наружу не публикуются. Приложение создаёт закрытый бакет `dropzone-artwork` при первой загрузке. Конструктор отправляет исходники до 15 МБ по адресу `/api/design/original`. Если загрузка больше 896 КиБ, браузер делит её на части по 896 КиБ с заголовками `Content-Range` и `X-Upload-Id`. Это работает с лимитом прокси 1 МиБ. Сервер отвечает 202 на промежуточные части и 201 после сборки и проверки оригинала. Браузер не пережимает фото. В MinIO попадает только проверенный файл целиком.

Все части одной загрузки должен принять один процесс приложения. При перезапуске процесса или после пяти минут бездействия незаконченная загрузка очищается, файл нужно выбрать снова. Для прямого POST одним запросом до 15 МБ используйте конфигурацию `deploy/nginx/dropzone.conf`.

В резервную копию включайте и SQLite, и том `galina-dropzone_originals`. На время согласованного снимка обоих томов остановите запись. Восстанавливайте данные из одного снимка. Старые оригиналы в SQLite продолжают читаться. Для разработки без Docker при отсутствии `DROPZONE_MINIO_ENDPOINT` новые файлы также хранятся в SQLite. При заданном адресе сбой MinIO прерывает загрузку, ранее загруженные фото остаются на месте.

Для проверки локального MinIO перед запуском Next задайте `DROPZONE_MINIO_ENDPOINT`, например `http://127.0.0.1:9000`, `DROPZONE_MINIO_ACCESS_KEY`, `DROPZONE_MINIO_SECRET_KEY` и при необходимости `DROPZONE_MINIO_BUCKET`. В тестах используйте отдельные бакет и базу. При запуске `tests/constructor-photos.spec.ts` с теми же переменными дополнительно проверяются байты файла в бакете и удаление вытесненного оригинала.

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

Разверните новый архив в ту же папку и выполните `docker compose up -d --build --wait`. Вещи, ссылки, заказы и профили остаются в томе `galina-dropzone_data`, новые фотографии — в томе `galina-dropzone_originals`. Проверить журнал можно командой `docker compose logs --tail=100 app`. [Тома Docker](https://docs.docker.com/engine/storage/volumes/)

Для входа по почте добавьте в серверный `.env` настройки SMTP и отдельный секрет для одноразовых кодов.

```dotenv
DROPZONE_SMTP_URL=smtps://noreply%40example.com:encoded-password@mail.example.com:465
DROPZONE_EMAIL_CODE_SECRET=replace-with-random-secret
```

Для секрета используйте вывод `openssl rand -hex 32`. Логин SMTP должен быть адресом отправителя. Спецсимволы в логине и пароле кодируются для URL, например `@` становится `%40`. Поддерживаются TLS при подключении (`smtps://`) и обязательный STARTTLS (`smtp://`). Пересоздайте контейнер после изменения настроек. Смена секрета делает уже выданные коды недействительными.

При откате на сборку до входа по почте сохраните новые аккаунты в SQLite. Перед запуском старого образа отзовите сессии аккаунтов с подтверждённой почтой, у которых ещё нет строки в `partner_credentials`. Старый кабинет ожидает эти данные при загрузке профиля.

Следующие команды создают снимок только SQLite во время работы приложения. Для полного восстановления дополнительно нужен [согласованный снимок MinIO](#фотографии-конструктора). Выполняйте команды из папки развёртывания.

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

Для сохранения банковских реквизитов создайте отдельный стабильный `DROPZONE_PAYOUT_KEY` в серверном `.env` **до обновления приложения**. Нужны 32 случайных байта в hex (`openssl rand -hex 32`). Сохраните резервную копию ключа отдельно от базы. Без него запись реквизитов и подписание с новым счётом недоступны. Регистрация проверяет налоговый статус в ФНС. Режим оплаты покупателя и подготовка платёжек на ручную подпись в Точке включаются отдельно. См. [запуск и сверка выплат](PAYOUTS.md).

## Внешний адрес на gb-server

Для `atelier-collaba.ru` подготовлены [HTTP-конфигурация для выпуска сертификата](deploy/nginx/dropzone-http.conf) и [HTTPS-конфигурация](deploy/nginx/dropzone.conf) для публичного контейнера Nginx. A-записи для корня и `www` должны указывать на `176.12.68.80`. Старый адрес `dropzone.garment-buro.ru` сохраняет сертификат, путь и параметры ссылки при переходе на новый домен.

1. Проверьте, что `host.docker.internal` из публичного контейнера Nginx указывает на `172.17.0.1`. На текущем сервере порт `172.17.0.1:3410` слушает [пользовательский сокет systemd](deploy/systemd/galina-dropzone-proxy.socket), а [служба](deploy/systemd/galina-dropzone-proxy.service) передаёт соединения на `127.0.0.1:3400`. Если `compose.override.yaml` публикует порт `172.17.0.1:3410:3000`, сохраните копию файла и удалите эту публикацию. Сохраните локальную публикацию `127.0.0.1:3400`, лимиты и том SQLite. Проверьте `docker compose config` и примените `docker compose up -d --no-build --wait app`.

   От имени пользователя, который запускает DropZone, установите и включите сокет. Для запуска после перезагрузки пользовательская сессия systemd на сервере настроена с `Linger=yes`.

   ```bash
   install -d ~/.config/systemd/user
   install -m 0644 deploy/systemd/galina-dropzone-proxy.{socket,service} ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now galina-dropzone-proxy.socket
   ```

   UFW пропускает соединения на `172.17.0.1:3410` из внутренней сети `plus2opacity_default` (`172.19.0.0/16` через `br-b648b2590818`). Проверьте доступ из контейнера Nginx командой `wget -qO- http://host.docker.internal:3410/api/health` и замерьте время ответа публичного HTTPS. Для отката выполните `systemctl --user disable --now galina-dropzone-proxy.socket` и `systemctl --user stop galina-dropzone-proxy.service`, восстановите предыдущий `compose.override.yaml` и пересоздайте контейнер DropZone. [Документация systemd-socket-proxyd](https://www.freedesktop.org/software/systemd/man/latest/systemd-socket-proxyd.html)
2. Администратор внешнего Nginx подключает HTTP-конфигурацию на уровне `http`. На текущем сервере `/home/plus2opacity/nginx.conf` подключён как отдельный bind mount. Сохраните резервную копию и при обновлении запишите содержимое в существующий файл, чтобы сохранить подключение к контейнеру. `root` для ACME должен совпадать с webroot Certbot. Проверьте `nginx -t` внутри публичного контейнера и выполните `nginx -s reload`.
3. Из `/home/plus2opacity` запустите существующий сервис Certbot через системный Docker. Он использует общий с публичным Nginx webroot `/var/www/certbot`. Проверьте, что файлы сертификата видны внутри Nginx по путям из HTTPS-конфигурации и что сертификат подхватит штатное обновление. [HTTP-01 в Let's Encrypt](https://letsencrypt.org/docs/challenge-types/#http-01-challenge)

   ```bash
   sudo docker --host unix:///var/run/docker.sock compose run --rm --entrypoint certbot certbot \
     certonly --webroot -w /var/www/certbot \
     --cert-name atelier-collaba.ru -d atelier-collaba.ru -d www.atelier-collaba.ru
   ```
4. Замените HTTP-конфигурацию файлом с HTTPS, повторите `nginx -t` и `nginx -s reload`. На этапе переключения задайте `DROPZONE_PUBLIC_ORIGIN=https://atelier-collaba.ru` в `.env` DropZone и запустите `docker compose up -d --no-build --wait app`. Этот адрес станет разрешённым источником для запросов регистрации и других действий. Проверьте `https://atelier-collaba.ru/api/health`, главную и страницу регистрации с внешней сети, затем отклик существующего домена Garment Buro. [Проверка и перезагрузка Nginx](https://nginx.org/en/docs/switches.html)

Контейнер `certbot` запускает `certbot renew` каждые 12 часов. Служба `garment-buro-nginx-cert-reload.timer` загружает обновлённые сертификаты в Nginx.
