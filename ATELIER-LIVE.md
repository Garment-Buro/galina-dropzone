# Как менять и публиковать Ателье

Рабочий сайт — https://atelier-collaba.ru. На этом Mac открывайте в редакторе **/Users/mikitaliudchyk/WorkProjects/Atelier-Live**. Это отдельная рабочая папка Git для ветки `main`. В соседней папке `Galina DropZone` осталась ветка `last-call` с другими изменениями. Сохранение файла там не меняет эту сборку. Сохраняйте обе папки, у них общий каталог Git.

## 1. Открыть локальную копию

На этом Mac уже установлены зависимости. Для новой установки нужны Node.js 24, npm, Git и Chromium для Playwright. В таком случае один раз выполните `npm ci` и `npx playwright install chromium` из рабочей папки.

```bash
cd ~/WorkProjects/Atelier-Live
git status -sb
DROPZONE_DB_PATH=.data/qa-local.sqlite npm run dev -- --port 3290
```

Первая строка вывода Git должна содержать `main`. Оставьте терминал открытым. Проверьте [витрину](http://127.0.0.1:3290), [конструктор партнёра](http://127.0.0.1:3290/constructor?mode=partner), [конструктор с изделием](http://127.0.0.1:3290/constructor?mode=partner&productId=6) или [кабинет](http://127.0.0.1:3290/partner). Данные локальные. Для разработки не копируйте боевые файлы окружения или базу.

## 2. Найти нужный файл

Пути отсчитываются от Atelier-Live. В файлах .tsx обычно находятся текст, разметка и обработчики. Стили лежат рядом в .module.css. Для поиска фразы по проекту используйте ⌘⇧F в редакторе.

| Что меняем | Где искать |
|---|---|
| Нижняя панель, кнопки, переходы | components/gb-constructor/ConstructorWorkspace.tsx и ConstructorWorkspace.module.css |
| Жесты, масштаб, перемещение слоя | hooks/gb-constructor/useKonvaCanvasController.ts |
| Состояние панели, выбор основы, сохранение | hooks/gb-constructor/useConstructorPageController.ts |
| Список основ, ткань, цвет | components/gb-constructor/ModelPicker.tsx и BaseOptions.tsx |
| Размер и посадка | components/gb-constructor/SizeFitModal.tsx и FitSlider.tsx |
| Отступы телефона и затемнение | components/gb-constructor/constructor-surface.css, AdaptiveHeader.module.css, ConstructorInstructionOverlay.module.css и ConstructorWorkspace.module.css |
| Главная, каталог, карточка товара | components/storefront/home.tsx, catalog-grid.tsx, product-detail.tsx |
| Бизнес-кабинет, товары, публикация, аналитика | components/partner/cabinet-shell.tsx, products-view.tsx, item-release.tsx, analytics.tsx |
| Фото товаров | components/partner/card-photo-studio.tsx, lib/server/card-photos.ts и lib/server/nexus-photo.ts. Переменная NEXUS_CARD_PROMPT переопределяет стандартный промпт |
| Корзина, получатель и доставка | components/commerce/cart-and-checkout.tsx, delivery.tsx и checkout.module.css |
| Страницы, API и платежи | app, app/api и lib/server/checkout-payment.ts |
| Проверки конструктора | tests/constructor.spec.ts и tests/constructor-camera.spec.ts |

Например, для изменения скорости сворачивания ищите `[data-settling-base]` в ConstructorWorkspace.module.css. Сейчас там 800ms. Уменьшение числа ускорит движение. У блока `.decorations` отдельный переход max-height на 700ms. Сохраните файл через ⌘S, откройте выбор основы и нажмите на модель. При включённом в системе уменьшении движения анимация отключается.

## 3. Сохранить правки в Git

Остановите локальный сервер сочетанием Ctrl+C. Посмотрите, какие файлы изменились. В примере сохраняется только стиль панели. Если меняли другие файлы, подставьте их пути после git add.

```bash
cd ~/WorkProjects/Atelier-Live
git status -sb
git diff
git add components/gb-constructor/ConstructorWorkspace.module.css
git diff --cached
git commit -m "Настроить скорость сворачивания панели"
git status -sb
```

Если git diff пуст, проверьте путь файла и сохраните его в редакторе.

## 4. Опубликовать на сервере

Каждый push в main обновляет рабочий сайт. Для черновиков используйте отдельную ветку. Перед публикацией проверьте список отправляемых коммитов.

```bash
cd ~/WorkProjects/Atelier-Live
git fetch origin
git log --oneline origin/main..main
git push origin main
```

Дождитесь зелёного статуса в [Atelier production](https://github.com/Garment-Buro/galina-dropzone/actions/workflows/atelier.yml). Повторить запуск для текущей main можно через Run workflow. GitHub собирает Docker-образ и проверяет конструктор в Chromium. Если проверки не прошли, сервер остаётся на предыдущей версии.

Сервер получает готовый образ. Рабочие исходники теперь в GitHub, копия файлов на сервере может быть устаревшей. Не используйте прежний publish-ui.sh или локальную пересборку из папки сервера. Для расширенной локальной проверки перед отправкой можно запустить bash deploy/prepare-ui.sh на Mac с чистой рабочей папкой.

Окружение atelier-production разрешает только main. Ключ SSH ограничен командой ~/.local/bin/atelier-release на сервере. Её исходник находится в deploy/receive-release.sh. Обновлять эту команду нужно отдельно через административный SSH после проверки изменений. Конфигурация Compose и настройки окружения остаются на сервере.

Перед переключением сохраняются образ и проверенная копия SQLite. В журнале шага Publish указан каталог Backup внутри /home/garment/galina-dropzone-backups. При ошибке запуска контейнера или локальной проверки здоровья скрипт восстанавливает предыдущий образ. Если упала только внешняя проверка, проверьте активный коммит вручную. После успешного запуска и проверки приложения сервер вызывает ~/.local/bin/atelier-cleanup под той же блокировкой. Исходник находится в deploy/cleanup-releases.py. Сохраняются текущий образ, три предыдущие разные версии для отката и копии базы от выкладок main за 14 суток. Копии для трёх точек отката сохраняются и после этого срока. Автоочистка не затрагивает старые ручные архивы, общий кеш сборки, тома или другие проекты. При сбое очистки в Actions появится предупреждение, приложение продолжит работать.

Посмотреть план удаления без изменений можно командой `ssh -B en0 gb-server 'flock ~/galina-dropzone-backups/ui.lock python3 ~/.local/bin/atelier-cleanup'`. Изменения серверных скриптов устанавливаются отдельно после проверки.

## 5. Проверить сайт и при необходимости откатить

```bash
curl -fsS https://atelier-collaba.ru/api/health
git rev-parse HEAD
ssh gb-server 'docker inspect -f "{{index .Config.Labels \"org.opencontainers.image.revision\"}} {{.State.Health.Status}}" galina-dropzone-app-1'
```

Ожидайте {"ok":true}, статус healthy и хеш опубликованного коммита. Если после выкладки изменялась лишь локальная инструкция, HEAD может быть новее. Откройте [конструктор](https://atelier-collaba.ru/constructor?mode=partner) в новой вкладке. Выберите основу, раскройте принты и добавьте один. Проведите пальцем по пустой части холста, пока принт выделен. Должен сдвинуться принт. Снимите выделение касанием по фону и проверьте масштабирование. Откройте и закройте размер, проверьте верх экрана и фон под панелью.

Для отката **только последней выкладки** подставьте полный путь её резервной копии в команду ниже. Сначала убедитесь, что после неё никто не публиковал более свежую версию. Откат переключает образ, оставляя текущие заказы и пользователей в базе.

```bash
ssh gb-server 'bash /полный/путь/из/строки/Резервная-копия/rollback.sh'
curl -fsS https://atelier-collaba.ru/api/health
```

## Где на сервере лежат данные

- Приложение находится в /home/garment/galina-dropzone. Здесь работают compose.yaml, compose.override.yaml и compose.payouts.yaml. Исходники на сервере напрямую не редактируйте. Контейнер запускает собранный код.
- Настройки находятся в .env, .env.checkout и .env.payouts на сервере. Секреты не добавляйте в Git и не пересылайте в чат.
- Приложение работает в galina-dropzone-app-1 на 127.0.0.1:3400. SQLite находится в /app/data/dropzone.sqlite внутри контейнера, в постоянном томе galina-dropzone_data. Файловое хранилище обслуживает galina-dropzone-minio-1.
- Резервные копии выкладок лежат в /home/garment/galina-dropzone-backups. Файл before.sqlite содержит пользовательские данные. Не заменяйте им текущую базу при откате интерфейса.

## Выкладка 23 декабря 2026

Опубликован коммит `4a32043`. Для этого релиза резервная копия и rollback.sh находятся в `/home/garment/galina-dropzone-backups/atelier-4a32043-20261223003935`. Предыдущая версия — `e988206`.
