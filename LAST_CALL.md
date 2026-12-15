# План last-call · 15 декабря 2026

Изменения от 16 декабря и результаты повторной проверки описаны в [обновлении конструктора](./CONSTRUCTOR_UPDATE.md).

Рабочая ветка `last-call`. Основа — текущее промо, включая несохранённые в Git изменения до начала задачи. Основной Garment Buro служит источником для переноса. Экономика, расчёт дохода и выплаты партнёрам за рамками этой итерации.

## Этапы и контроль результата

- [x] Автор. Полоса шрифтов, золотой плюс для поля покупателя, подписи сторон, сантиметровая сетка, обучение в шапке, цвет и материал в «Заготовке». Автор может сохранить черновик или перейти к настройкам публикации.
- [x] Товар партнёра. Отдельная страница вещи, примерка обеих сторон, редактирование до публикации, заказ образца своей версии, отслеживание, согласование или правки, подтверждённое партнёрство и публикация. После публикации статистика и ссылки, редактирование закрыто и на сервере.
- [x] Визуализация и производство. Оригиналы, качество, физические зоны, складки, освещение, текст покупателя только в заданных местах, виды на человеке, итоговые изображения и неизменяемые производственные задания на каждую единицу.
- [x] Покупатель. Мобильная карточка в один экран, pinch, посадка, нижняя панель с двумя свайпами, опускание во время ввода, шкаф с удалением и быстрым переходом, вход по почте. Корзина с наглядной отменой удаления.
- [x] Кабинеты. Стабильная высота и загрузка, заголовки и действия панелей адресов, оплаты, реквизитов и подтверждения, подпись почты.
- [x] Оформление. Подтверждённый аккаунт, заполнение недостающих данных, другой получатель, сохранённый ПВЗ, карта собственной разработки, расчёт и отправления СДЭК, статусы, оплата и возвраты, защита от дублей, резервы вариантов.
- [x] Рабочее место команды. Перенос админки и терминалов Garment Buro, роли и доступы, управление заказами, материалами, заданиями и проблемами. Поддержка через тикеты с двусторонней перепиской.
- [x] Проверка. Изолированная база, сборка, проверка типов, мобильные сценарии Chromium/WebKit, повторные действия, доступы, проверка провайдеров на локальных стендах и независимое ревью. Исправлять замечания до оценки не ниже 95 из 100. Отдельно отметить пределы проверки без реальных операций.

## Как посмотреть

1. Нажмите «Создать вещь» в кабинете партнёра. В «Заготовке» выберите основу, материал и цвет. В «Тексте» нажмите на шрифт или золотой плюс для поля покупателя. Карандаш открывает редактирование надписи и цвета. Включите сетку, чтобы выровнять слои. Коснитесь слоя для выбора и измените его размер двумя пальцами. Знак вопроса в шапке повторяет обучение.
2. Сохраните черновик или нажмите «Далее», чтобы настроить публикацию, цену и тираж. Сохранённая вещь появится в кабинете партнёра. На её странице меняются название и дизайн, доступны перед, спинка, вид на модели и заказ образца своей версии. У образца отдельное оформление. Обычная корзина не очищается.
3. Проведите заказ по [маршруту производства](./PRODUCTION.md). После выдачи утвердите образец или запросите правки. Запрос создаёт тикет по заказу. Для публикации нужно утвердить образец текущей версии и заполнить партнёрский профиль.
4. Откройте ссылку из опубликованной вещи в другом профиле. Доступны размер, вариант рукава, ширина, рост и только те надписи, которые автор разрешил менять. Цвет, графика и расположение слоёв закреплены. Партнёрские вещи отсутствуют в общей сетке. Переходы и заказы видны автору.
5. Проверьте шкаф, оформление, уведомления и обращение по заказу в кабинете покупателя. Режимы интеграций и настройка фоновой сверки описаны в [CHECKOUT.md](./CHECKOUT.md).

## Проверка 15 декабря

| Что проверено | Результат |
|---|---|
| TypeScript и сборка Next.js standalone | Успешно. Собранное приложение запускалось отдельно от исходников на временных базах |
| Playwright в Chromium | 35 сценариев, включая два касания через CDP, исходники, рассылку через локальную имитацию SMTP, HTTP-имитации СДЭК и ЮKassa |
| Playwright в WebKit | 25 браузерных сценариев. Тест двух одновременных касаний выполнен в Chromium |
| [Сквозной сценарий](./tests/release.spec.ts) | Образец M прошёл все участки через кнопки терминала, подтверждён владельцем и опубликован. Две купленные вещи XS получили два задания с новым текстом. Проверены повторы команд, нехватка остатков, возврат, проблема после упаковки, восстановление файлов, новый образец и тикет |
| Независимое ревью | Сначала 87/100. После исправлений 96/100 в рамках локального пилота, открытых блокирующих замечаний нет |

В первом ревью обнаружены пропуск автоматически сформированных заданий в очереди печатника, несоответствие зоны печати на меньшем размере и возможность продолжать производство при полном возврате. Добавлены проверки через терминалы, сохранение файлов до запроса провайдеру и проверка размера с учётом поворота. Повторный аудит также проверил исходные значения ползунков и блокировку отправки по незакрытой проблеме.

После повторного ревью увеличены и вынесены за пределы изображения подписи мерок, этапы цеха получили отдельные названия. Плотность пикселей теперь рассчитывается из встроенного оригинала на диске. В примерочной уточнено назначение фото. Рейтинг относится к локальной реализации до этих завершающих уточнений.

## Решения для подтверждения

- Для заказов нужен подтверждённый email. При первом входе создаётся профиль. Данные получателя подарка не заменяют контакты покупателя.
- Образец относится к конкретной версии дизайна. Правки макета после заказа требуют проверки нового образца. Старые опубликованные товары остаются по прежним адресам в режиме просмотра.
- После настройки публикации образец стоит 90% стоимости производства и сервиса, округлённой при расчёте скидки до целого рубля. Авторская наценка применяется только к продажам покупателям.
- Допуски печати и технологические ограничения требуют сверки с цехом на физических образцах. Съёмка и примерочные изображения требуют подтверждения до публичных продаж.
- Запуск настоящей оплаты и доставки, доступы сотрудников, настройки производства и публикация сборки во внешнем окружении проверяются отдельно. Тестовые операции не создают переводов и отправлений.
- Покупатель меняет одну строку в каждом золотом поле, до 48 знаков с возможностью более короткого ограничения у автора. Более длинная надпись вписывается в заданные границы. Для поля действует минимальная расчётная высота шрифта 3 мм. Принты требуют от 100 ppi, рекомендуются от 200. Файлы PNG, WebP и JPEG принимаются до 15 МБ и 50 Мп. Максимальная длина стороны — 8192 пикселя.
- На узкой основе сохраняем физический размер рисунка, пока он помещается с учётом поворота. При необходимости уменьшаем печатный слой. Фурнитура имеет фиксированный размер. Зоны на переде разделены молнией. На модели можно оценить положение надписей и принтов. Персональная длина рукава не меняет фото.
- Начальная партия основ составляет 10 шт. на размер и меняется через админку. Резерв длится 30 минут. Одно изделие считается одним грузовым местом в отправлении. Стоимость доставки округляется вверх до целого рубля. В кабинете сохраняется предпочтение оплаты, банковские реквизиты карты покупателя сайт не собирает.
- Нанесение, пошив, ВТО и проверка качества объединены в одном терминале цеха. У печатника семь часов с момента приёма в работу. Поддержка у обоих кабинетов общая, к сообщению допускается до трёх файлов по 5 МБ.
- Деморежим включён по умолчанию. Реальный расчёт чеков, обновление договоров и экономика автора остаются отдельными задачами. Для живого пилота нужны контрольные образцы, привязка шести моделей каталога и загрузка реальных лекал, остатки, техкарты и договорные параметры доставки. Следует проверить оплату и возврат в магазине, письмо, получение и возврат СДЭК, внешние ограничения загрузки и работу на физическом iPhone.

## Изображения для примерки

Три отдельных пары видов созданы встроенным imagegen по фотографиям соответствующих основ `public/gb-constructor/models/{крой}-{front,back}.jpeg`. Генерация происходит только для чистой основы. Сервер наносит конкретные слои с учётом освещения, оригинал и производственные файлы хранятся отдельно.

### public/gb-constructor/fitting/straight.png

Create a photorealistic apparel fit reference, a clean horizontal 3:2 diptych showing two equal-sized photos of the same young adult man with short brown hair in a regular straight-fit black hoodie. Use the two attached garment reference photos for all garment details and silhouette. Each half fits a portrait crop. Left half exactly facing straight forward looking at camera, right half exactly facing away to show back. Keep hoodie ZIPPER CLOSED right to collar, hood UP on head so the ENTIRE back is visible, no fur, no cords, unbranded black cotton material. Center each model precisely within its half at x=25% and 75%, level camera, framing head to mid thigh with entire waist visible, relaxed arms hanging slightly away from torso and hands away from pockets. Light stone gray trousers. E-commerce studio photography on a seamless light warm white background, diffuse soft light showing natural subtle folds, texture in the black fleece. Two views same scale and height, NO overlapping, NO graphics on garment, NO text, NO labels, NO borders.

### public/gb-constructor/fitting/oversize.png

Create a photorealistic apparel fit reference, a clean horizontal 3:2 diptych showing two equal-sized photos of the same adult male with short cropped hair in an oversized dropped shoulder boxy loose streetwear fit black hoodie. Use the two attached garment reference photos for all garment details and silhouette. Each half fits a portrait crop. Left half exactly facing straight forward looking at camera, right half exactly facing away to show back. Keep hoodie ZIPPER CLOSED right to collar, hood UP on head so the ENTIRE back is visible, no fur, no cords, unbranded black cotton material. Center each model precisely within its half at x=25% and 75%, level camera, framing head to mid thigh with entire waist visible, relaxed arms hanging slightly away from torso and hands away from pockets. Light stone gray trousers. E-commerce studio photography on a seamless light warm white background, diffuse soft light showing natural subtle folds, texture in the black fleece. Two views same scale and height, NO overlapping, NO graphics on garment, NO text, NO labels, NO borders.

### public/gb-constructor/fitting/slim.png

Create a photorealistic apparel fit reference, a clean horizontal 3:2 diptych showing two equal-sized photos of the same adult female with short dark pixie cut in a fitted narrow-waist black hoodie. Use the two attached garment reference photos for all garment details and silhouette. Each half fits a portrait crop. Left half exactly facing straight forward looking at camera, right half exactly facing away to show back. Keep hoodie ZIPPER CLOSED right to collar, hood UP on head so the ENTIRE back is visible, no fur, no cords, unbranded black cotton material. Center each model precisely within its half at x=25% and 75%, level camera, framing head to mid thigh with entire waist visible, relaxed arms hanging slightly away from torso and hands away from pockets. Light stone gray trousers. E-commerce studio photography on a seamless light warm white background, diffuse soft light showing natural subtle folds, texture in the black fleece. Two views same scale and height, NO overlapping, NO graphics on garment, NO text, NO labels, NO borders.
