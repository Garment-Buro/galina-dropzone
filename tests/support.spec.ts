import { expect, test } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

test.skip(!isolated, "Укажите DROPZONE_TEST_DATABASE для отдельной локальной базы тестового сервера.");
test.use({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

test("Тикет из заказа доступен в кабинете и только его владельцу, файлы и ответы сохраняются", async ({ page, request }) => {
  const db = openTestDb();
  const buyer = await fixture(db, page.context());
  try {
    await page.goto("/account/support?order=" + buyer.order);
    const intake = page.getByRole("region", { name: "Новое обращение в поддержку" });
    await intake.getByRole("button", { name: "Вопрос по заказу" }).click();
    await expect(intake.getByText(/^№/)).toBeVisible();
    await expect(intake.getByRole("group", { name: "Выбрать заказ" })).toHaveCount(0);
    await intake.getByLabel("Опиши свой вопрос").fill("Подойдёт ли выбранный размер?");
    await intake.locator("input[type=file]").setInputFiles("public/storefront/bag.png");
    await intake.getByRole("button", { name: "Создать обращение" }).click();
    const conversation = page.getByRole("region", { name: /Переписка по тикету/ });
    await expect(conversation.getByText("Подойдёт ли выбранный размер?")).toBeVisible();
    const file = await conversation.getByRole("link", { name: /bag.png/ }).getAttribute("href");
    expect(file).toBeTruthy();
    expect((await request.get(file!)).status()).toBe(401);
    const download = await page.request.get(file!);
    expect(download.headers()["content-type"]).toBe("image/png");
    expect(download.headers()["content-disposition"]).toContain("attachment");
    const list = await (await page.request.get("/api/support")).json();
    expect(list.items).toHaveLength(1);
    expect(list.items[0].order_reference).toBe(buyer.order);
    const path = "/api/support/" + list.items[0].id;
    const foreign = await page.context().browser()!.newContext({ baseURL });
    const another = await fixture(openTestDb(), foreign);
    try {
      expect((await foreign.request.get(path)).status()).toBe(404);
      expect((await foreign.request.get(file!)).status()).toBe(404);
      expect((await foreign.request.post("/api/support", { data: {
        subject: "Чужой заказ", message: "Подтвердите", order_id: buyer.order,
      } })).status()).toBe(404);
    } finally { another.dispose(); await foreign.close(); }
    await conversation.getByLabel("Сообщение", { exact: true }).fill("Хочу уточнить длину рукава.");
    await conversation.getByRole("button", { name: "Отправить сообщение" }).click();
    await expect(conversation.getByRole("list").getByText("Хочу уточнить длину рукава.")).toBeVisible();
    const stale = await page.request.post(path + "/messages", { data: {
      message: "Устаревшая версия", expected_version: list.items[0].version,
    } });
    expect(stale.status()).toBe(409);
    await page.reload();
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await expect(page.getByRole("button", { name: /Продолжить переписку по заказу/ })).toBeVisible();
    await page.goto("/account/support");
    await page.getByRole("button", { name: /Обращение №.*Вопрос по заказу/ }).click();
    const chat = page.getByRole("region", { name: /Переписка по тикету/ });
    await expect(chat.getByRole("list").getByText("Хочу уточнить длину рукава.")).toBeVisible();
  } finally { buyer.dispose(); }
});

test("Внутренние заметки и вложения остаются в CRM, ответ после закрытия открывает обращение", async ({ page, request }) => {
  const db = openTestDb();
  const buyer = await fixture(db, page.context());
  let staffId: number | undefined;
  let line: number | undefined;
  let unit: number | undefined;
  let issue: number | undefined;
  try {
    const created = await page.request.post("/api/support", { data: {
      subject: "Замена цвета", message: "Хочу заменить цвет", order_id: buyer.order,
    } });
    expect(created.status()).toBe(201);
    const ticket = await created.json();
    const adminPath = "/api/production/admin/support/" + ticket.id;
    const buyerPath = "/api/support/" + ticket.id;
    await request.get("/api/production/me", { headers: { Cookie: "dz_workshop=unassigned" } });
    const token = randomBytes(32).toString("base64url");
    staffId = Number(db.prepare("INSERT INTO staff(profile,root) VALUES(?,1)").run(JSON.stringify({
      first_name: "Тест", last_name: "Поддержка", status: "active", availability: "available", primary_station: "tech", stations: ["tech"],
    })).lastInsertRowid);
    db.prepare("INSERT INTO staff_session(digest,staff_id,expires) VALUES(?,?,?)")
      .run(createHash("sha256").update(token).digest("hex"), staffId, Date.now() + 120000);
    const headers = { Cookie: "dz_workshop=" + token };
    const filtered = await request.get("/api/production/admin/support?q=ЗАМЕНА&status=new", { headers });
    expect((await filtered.json()).items.map((item: { id: number }) => item.id)).toContain(ticket.id);
    const response = await request.post(adminPath + "/messages", { headers, multipart: {
      payload: JSON.stringify({ message: "Служебное уточнение", visibility: "internal", expected_version: ticket.version }),
      file: { name: "private.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.6\n%%EOF") },
    } });
    expect(response.ok()).toBe(true);
    const note = await response.json();
    const file = note.messages[0].attachments[0].id;
    expect((await page.request.get(buyerPath + "/files/" + file)).status()).toBe(404);
    expect((await request.get(adminPath + "/files/" + file, { headers })).status()).toBe(200);
    const waiting = async () => (await (await request.get("/api/production/admin/support?queue=waiting", { headers })).json())
      .items.map((entry: { id: number }) => entry.id);
    expect(await waiting()).toContain(ticket.id);
    expect(JSON.stringify(await (await page.request.get("/api/support")).json())).not.toContain("Служебное уточнение");
    const staff = await page.context().browser()!.newContext({ baseURL, viewport: { width: 1366, height: 900 } });
    try {
      await staff.addCookies([{ name: "dz_workshop", value: token, url: baseURL }]);
      const terminal = await staff.newPage();
      await terminal.goto("/production");
      await terminal.getByRole("button", { name: "Поддержка", exact: true }).click();
      await terminal.getByRole("button", { name: "Ждут ответа" }).click();
      await expect(terminal.getByRole("row").filter({ hasText: "Замена цвета" })).toContainText("Ждёт ответа");
      await terminal.getByRole("row").filter({ hasText: "Замена цвета" }).getByRole("button", { name: "Открыть" }).first().click();
      const thread = terminal.getByRole("region", { name: /Переписка по тикету/ });
      await expect(thread.getByText("Служебное уточнение")).toBeVisible();
      const dialog = terminal.getByRole("dialog");
      await expect(dialog.getByText("Хочу заменить цвет")).toHaveCount(1);
      await dialog.getByRole("button", { name: "Взять в работу" }).click();
      await expect(dialog.getByLabel("Ответственный")).toHaveValue(String(staffId));
      const mine = await request.get("/api/production/admin/support?queue=mine", { headers });
      expect((await mine.json()).items.map((entry: { id: number }) => entry.id)).toContain(ticket.id);
      await thread.getByRole("button", { name: "Заметка" }).click();
      await thread.getByLabel("Внутренняя заметка").fill("Только для команды");
      await thread.locator("input[type=file]").setInputFiles("public/storefront/bag.png");
      await thread.getByRole("button", { name: "Ответ клиенту" }).click();
      await expect(thread.getByLabel("Сообщение", { exact: true })).toHaveValue("");
      await expect(thread.getByText("bag.png")).toHaveCount(0);
      await dialog.getByLabel("Приоритет").selectOption("high");
      await thread.getByLabel("Сообщение", { exact: true }).fill("Заменили цвет");
      await thread.getByRole("button", { name: "Отправить сообщение" }).click();
      await expect(thread.getByRole("list").getByText("Заменили цвет")).toBeVisible();
      await expect(dialog.getByLabel("Приоритет")).toHaveValue("high");
      const customerTickets = await (await page.request.get("/api/support?limit=8")).json();
      expect(customerTickets.items.find((item: { id: number }) => item.id === ticket.id).has_unread).toBe(true);
      expect(customerTickets.total).toBe(1);
      await thread.getByRole("button", { name: "Заметка" }).click();
      const searched = await request.get("/api/production/admin/support?q=ЗАМЕНИЛИ", { headers });
      expect((await searched.json()).items.map((entry: { id: number }) => entry.id)).toContain(ticket.id);
      await thread.getByRole("button", { name: "Заметка" }).click();
      await expect(thread.getByLabel("Внутренняя заметка")).toHaveValue("Только для команды");
      await expect(thread.getByText("bag.png")).toBeVisible();
      await terminal.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    } finally { await staff.close(); }
    const responsePublic = await request.get(adminPath, { headers });
    const closed = await request.patch(adminPath, { headers, data: {
      expected_version: (await responsePublic.json()).version, status: "closed", priority: "normal",
      assigned_to_user_id: staffId, admin_note: "Скрытый комментарий",
    } });
    expect(closed.ok()).toBe(true);
    const publicThread = await (await page.request.get(buyerPath)).json();
    expect(publicThread.status).toBe("closed");
    const closedSummary = await (await page.request.get("/api/support?limit=8")).json();
    expect(closedSummary.items.find((item: { id: number }) => item.id === ticket.id).has_unread).toBe(false);
    expect(JSON.stringify(publicThread)).toContain("Заменили цвет");
    expect(JSON.stringify(publicThread)).not.toMatch(/Служебное|Скрытый|private.pdf|admin_note/);
    const reopened = await page.request.post(buyerPath + "/messages", { data: {
      expected_version: publicThread.version, message: "Спасибо, ещё вопрос",
    } });
    expect((await reopened.json()).status).toBe("new");
    const outreach = await request.post("/api/production/admin/support", { headers, data: {
      subject: "Другой цвет", message: "Подтвердите заказ", customer_user_id: buyer.userId, order_id: publicThread.order_id,
    } });
    expect(outreach.status()).toBe(201);
    expect((await (await page.request.get("/api/support")).json()).items).toHaveLength(2);
    // A production issue is private even from the owner of the order.
    // Its resolution must unblock precisely the selected unit, atomically.
    line = Number(db.prepare(`INSERT INTO order_items(order_id,model_id,name,image,color,size,inscription,
      quantity,price,utm_source,utm_medium,utm_campaign,commission) VALUES(?,'test','Худи','','black','M','',1,100,'','','',0)`)
      .run(buyer.order).lastInsertRowid);
    unit = Number(db.prepare("INSERT INTO production_units(line_id,ordinal,specification) VALUES(?,1,'{}')").run(line).lastInsertRowid);
    db.prepare("INSERT INTO work_projects(order_id,state) VALUES(?,'workshop')").run(buyer.order);
    db.prepare("INSERT INTO work_units(id,lane,issue,requires_dtf) VALUES(?,'workshop','Проверить шов',0)").run(unit);
    issue = Number(db.prepare(`INSERT INTO support_tickets(kind,order_id,production_unit_id,subject,message,initial_author,created_at,updated_at)
      VALUES('production_problem',?,?,'Изделие','Проверить шов','employee',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`)
      .run(buyer.order, unit).lastInsertRowid);
    const issuePath = "/api/production/admin/problems/" + issue;
    expect((await page.request.get("/api/support/" + issue)).status()).toBe(404);
    expect((await request.get("/api/production/admin/support/" + issue, { headers })).status()).toBe(404);
    const invalid = await request.post(issuePath + "/route", { headers, data: {
      expected_version: 1, target: "packing", comment: "Нельзя обойти незавершённый этап",
    } });
    expect(invalid.status()).toBe(409);
    expect(db.prepare("SELECT issue FROM work_units WHERE id=?").get(unit)?.issue).toBe("Проверить шов");
    const bypass = await request.patch(issuePath, { headers, data: {
      expected_version: 1, status: "resolved", priority: "normal", assigned_to_user_id: null, admin_note: null,
    } });
    expect(bypass.status()).toBe(409);
    const workshop = await page.context().browser()!.newContext({ baseURL, viewport: { width: 375, height: 812 } });
    try {
      await workshop.addCookies([{ name: "dz_workshop", value: token, url: baseURL }]);
      const terminal = await workshop.newPage();
      await terminal.goto("/production");
      await terminal.getByRole("button", { name: "Проблемы", exact: true }).click();
      await terminal.locator("tr").filter({ hasText: "Проверить шов" }).getByRole("button", { name: "Открыть" }).click();
      const dialog = terminal.getByRole("dialog");
      await expect(dialog.getByLabel("Статус").locator("option")).toHaveCount(2);
      await expect(dialog.getByRole("button", { name: "Ответ клиенту" })).toHaveCount(0);
      await dialog.getByText("Решить и передать изделие").click();
      await dialog.getByLabel("Куда передать изделие").selectOption("cut");
      await dialog.getByLabel("Решение для журнала производства").fill("Повторить раскрой");
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await dialog.getByRole("button", { name: "Передать изделие" }).click();
      await expect(dialog.getByLabel("Статус")).toHaveValue("resolved");
      await expect(dialog.getByText(/Статус изменён.*Повторить раскрой/)).toBeVisible();
    } finally { await workshop.close(); }
    expect(db.prepare("SELECT lane,issue FROM work_units WHERE id=?").get(unit)).toMatchObject({ lane: "cut", issue: null });
    expect(db.prepare("SELECT action FROM work_events WHERE unit_id=?").get(unit)?.action).toBe("ticket_routed");
  } finally {
    if (issue) {
      db.prepare("DELETE FROM support_messages WHERE ticket_id=?").run(issue);
      db.prepare("DELETE FROM support_tickets WHERE id=?").run(issue);
    }
    if (unit) {
      db.prepare("DELETE FROM work_events WHERE unit_id=?").run(unit);
      db.prepare("DELETE FROM work_units WHERE id=?").run(unit);
      db.prepare("DELETE FROM production_units WHERE id=?").run(unit);
      db.prepare("DELETE FROM work_projects WHERE order_id=?").run(buyer.order);
    }
    if (line) db.prepare("DELETE FROM order_items WHERE id=?").run(line);
    if (staffId) {
      db.prepare("DELETE FROM staff_session WHERE staff_id=?").run(staffId);
      db.prepare("DELETE FROM staff WHERE id=?").run(staffId);
    }
    buyer.dispose();
  }
});

test("Переписка длиннее страницы сохраняет историю после ответа и обновления", async ({ page }) => {
  const db = openTestDb();
  const buyer = await fixture(db, page.context());
  try {
    const created = await page.request.post("/api/support", { data: {
      subject: "Длинная переписка", message: "Первое сообщение",
    } });
    const ticket = await created.json();
    const insert = db.prepare(`INSERT INTO support_messages(ticket_id,author_role,visibility,body,created_at)
      VALUES(?,'admin','public',?,CURRENT_TIMESTAMP)`);
    for (let n = 1; n <= 55; n++) insert.run(ticket.id, "Ответ " + n);
    await page.goto("/account/support");
    await page.getByRole("button", { name: /Длинная переписка/ }).click();
    const history = page.getByRole("list", { name: "История сообщений" });
    await expect(history.getByRole("listitem")).toHaveCount(56);
    await expect(history.getByText("Ответ 55")).toBeInViewport();
    await page.getByLabel("Сообщение", { exact: true }).fill("Ещё один вопрос");
    await page.getByRole("button", { name: "Отправить сообщение" }).click();
    await expect(history.getByText("Ещё один вопрос")).toBeInViewport();
    await expect(page.getByRole("heading", { name: "Длинная переписка" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Обновить переписку/ })).toHaveCount(0);
    const field = page.getByLabel("Сообщение", { exact: true });
    const send = page.getByRole("button", { name: "Отправить сообщение" });
    await expect(field).toHaveCSS("resize", "none");
    const start = (await send.boundingBox())!;
    expect(start.y + start.height).toBeGreaterThan(780);
    await field.fill("Строка\n".repeat(12));
    const grown = (await field.boundingBox())!;
    expect(grown.height).toBeGreaterThan(60);
    expect(grown.height).toBeLessThanOrEqual(132);
    await field.fill("Строка\n".repeat(70));
    expect((await field.boundingBox())!.height).toBe(grown.height);
    expect((await send.boundingBox())!.y).toBe(start.y);
    await expect(page.getByText(/До 3 файлов/)).toHaveCount(0);
    const file = page.getByRole("region", { name: /Переписка/ }).locator("input[type=file]");
    await file.setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("test") });
    await expect(page.getByRole("region", { name: /Переписка/ }).getByRole("alert")).toContainText("До 3 файлов");
    await field.fill("Черновик");
    insert.run(ticket.id, "Новый ответ");
    db.prepare("UPDATE support_tickets SET version=version+1 WHERE id=?").run(ticket.id);
    await expect(history.getByText("Новый ответ")).toBeInViewport({ timeout: 8000 });
    await expect(field).toHaveValue("Черновик");
    await expect(history.getByRole("listitem")).toHaveCount(58);
  } finally { buyer.dispose(); }
});

test("Обращение «Другое» без заказа можно открыть повторно из списка", async ({ page }) => {
  const buyer = await fixture(openTestDb(), page.context());
  try {
    await page.goto("/account/support");
    const create = page.getByRole("button", { name: "Создать обращение" });
    for (const width of [320, 1024, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const bounds = await create.evaluate(button => {
        const card = button.parentElement!.getBoundingClientRect();
        const intro = button.previousElementSibling!.getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return { left: rect.left - card.left, right: card.right - rect.right, gap: rect.top - intro.bottom, height: rect.height };
      });
      expect(Math.abs(bounds.left - bounds.right)).toBeLessThan(1);
      expect(bounds.gap).toBeGreaterThanOrEqual(12);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
    }
    await create.click();
    const intake = page.getByRole("region", { name: "Новое обращение в поддержку" });
    await intake.getByRole("button", { name: "Другое" }).click();
    await intake.getByRole("button", { name: "Без заказа" }).click();
    await intake.getByLabel("Опиши свой вопрос").fill("Как сохранить вещь в шкаф?");
    await intake.getByRole("button", { name: "Создать обращение" }).click();
    await expect(page.getByRole("heading", { name: "Другое" })).toBeVisible();
    await page.getByRole("button", { name: "Назад" }).click();
    await page.getByRole("button", { name: /Другое/ }).click();
    const history = page.getByRole("list", { name: "История сообщений" });
    await expect(history.getByText("Как сохранить вещь в шкаф?")).toBeVisible();
    expect((await (await page.request.get("/api/support")).json()).items[0].order_id).toBeNull();
  } finally { buyer.dispose(); }
});

test("Список и переписка используют одну шапку и одинаковый статус без точки", async ({ page }, info) => {
  const db = openTestDb();
  const buyer = await fixture(db, page.context());
  try {
    for (const [subject, status] of [["Доставка", "closed"], ["Возврат или обмен", "resolved"],
      ["Размер изделия", "new"], ["Вопрос по заказу", "in_progress"]]) {
      const response = await page.request.post("/api/support", { data: {
        subject, message: "Подскажите, когда отправите заказ?", order_id: buyer.order,
      } });
      expect(response.status()).toBe(201);
      const { id } = await response.json();
      db.prepare("UPDATE support_tickets SET status=? WHERE id=?").run(status, id);
    }
    await page.goto("/account/support");
    const row = page.getByRole("button", { name: /Вопрос по заказу/ });
    const badge = row.getByText("В работе");
    await expect(badge).toBeVisible();
    const color = await badge.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(color).not.toBe("rgba(0, 0, 0, 0)");
    expect(await badge.evaluate(el => getComputedStyle(el, "::before").content)).toBe("none");
    const label = page.getByText("Личный кабинет", { exact: true });
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      const before = await label.boundingBox();
      const bounds = (await row.boundingBox())!;
      expect(bounds.height).toBeLessThan(96);
      const arrow = (await row.locator("svg").boundingBox())!;
      expect(Math.abs(arrow.y + arrow.height / 2 - bounds.y - bounds.height / 2)).toBeLessThan(1);
      await page.screenshot({ path: info.outputPath("list-" + width + ".png") });
      await row.click();
      const chat = page.getByRole("region", { name: /Переписка/ });
      await expect(chat.getByText("В работе")).toHaveCSS("background-color", color);
      await expect(chat.getByRole("heading", { name: "Вопрос по заказу" })).toBeVisible();
      await expect(chat.getByRole("textbox")).toBeInViewport();
      expect(await label.boundingBox()).toEqual(before);
      await page.screenshot({ path: info.outputPath("chat-" + width + ".png") });
      await page.getByRole("button", { name: "Назад" }).click();
      await expect(row).toBeVisible();
    }
  } finally { buyer.dispose(); }
});
