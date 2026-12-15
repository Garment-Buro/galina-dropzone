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
    const form = page.locator("form").filter({ hasText: "Что произошло" });
    await expect(form.locator("select")).toHaveValue(buyer.order);
    await form.getByLabel("Тема").fill("Примерка");
    await form.getByLabel("Что произошло").fill("Подойдёт ли выбранный размер?");
    await form.locator("input[type=file]").setInputFiles("public/storefront/bag.png");
    await form.getByRole("button", { name: "Отправить обращение" }).click();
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
    await expect(conversation.getByText("Хочу уточнить длину рукава.")).toBeVisible();
    const stale = await page.request.post(path + "/messages", { data: {
      message: "Устаревшая версия", expected_version: list.items[0].version,
    } });
    expect(stale.status()).toBe(409);
    await page.reload();
    await page.getByRole("button", { name: /Примерка/ }).click();
    await expect(conversation.getByText("Хочу уточнить длину рукава.")).toBeVisible();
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
    const staff = await page.context().browser()!.newContext({ baseURL, viewport: { width: 1366, height: 900 } });
    try {
      await staff.addCookies([{ name: "dz_workshop", value: token, url: baseURL }]);
      const terminal = await staff.newPage();
      await terminal.goto("/production");
      await terminal.getByRole("button", { name: "Поддержка", exact: true }).click();
      await terminal.getByRole("row").filter({ hasText: "Замена цвета" }).getByRole("button", { name: "Открыть" }).first().click();
      const thread = terminal.getByRole("region", { name: /Переписка по тикету/ });
      await expect(thread.getByText("Служебное уточнение")).toBeVisible();
      await thread.getByLabel("Сообщение", { exact: true }).fill("Заменили цвет");
      await thread.getByRole("button", { name: "Отправить сообщение" }).click();
      await expect(thread.getByText("Заменили цвет")).toBeVisible();
    } finally { await staff.close(); }
    const responsePublic = await request.get(adminPath, { headers });
    const closed = await request.patch(adminPath, { headers, data: {
      expected_version: (await responsePublic.json()).version, status: "closed", priority: "normal",
      assigned_to_user_id: staffId, admin_note: "Скрытый комментарий",
    } });
    expect(closed.ok()).toBe(true);
    const publicThread = await (await page.request.get(buyerPath)).json();
    expect(publicThread.status).toBe("closed");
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
    const resolved = await request.post(issuePath + "/route", { headers, data: {
      expected_version: 1, target: "cut", comment: "Повторить раскрой",
    } });
    expect((await resolved.json()).status).toBe("resolved");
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
