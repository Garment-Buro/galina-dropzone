import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { register } from "@/instrumentation";
import { POST } from "@/app/api/payments/[action]/route";
import { recentCustomerUpdates } from "@/lib/customer-orders";
import { createOrder, getCustomerOrder, getCustomerOrders, payOrder } from "@/lib/server/commerce";
import { updateCustomerPreferences } from "@/lib/server/customer";
import { database, transaction } from "@/lib/server/db";
import { recordPacked, updateFulfillment } from "@/lib/server/fulfillment";
import { recordOverdueOrders } from "@/lib/server/order-events";
import { processOrderMail } from "@/lib/server/order-mail";
import { signInVerifiedPartner, partnerSessionCookie } from "@/lib/server/partners";

test("История заказа, перенос и пропуск даты, очередь с повтором и автоматическая сверка", async ({}, info) => {
  const values = {
    DROPZONE_DB_PATH: info.outputPath("notifications.sqlite"),
    DROPZONE_CHECKOUT_MODE: "demo",
    DROPZONE_ORDER_EMAIL: "enabled",
    DROPZONE_PUBLIC_ORIGIN: "https://shop.example.test",
    DROPZONE_RECONCILE_ENABLED: "0",
    DROPZONE_RECONCILE_TOKEN: randomUUID(),
    DROPZONE_SMTP_URL: "",
    NODE_ENV: "production",
    NEXT_RUNTIME: "nodejs",
    NEXT_PHASE: "phase-production-server",
  };
  const old = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  Object.assign(process.env, values);
  try {
    const db = database();
    const owner = transaction(connection => signInVerifiedPartner(connection, "owner@example.test")).partner.identityId;
    const second = transaction(connection => signInVerifiedPartner(connection, "other@example.test")).partner.identityId;
    const orderId = createOrder({
      requestId: randomUUID(),
      items: [{ selection: {
        kind: "custom", design: { modelId: "atelier-collaba", size: "M", color: "black", inscription: "Пример" },
      }, quantity: 1 }],
      checkout: {
        delivery: { method: "pickup" }, recipient: { name: "Другой получатель", phone: "+79990000001" },
        anotherRecipient: true, offerAccepted: true, privacyAccepted: true, payment: "card",
      },
    }, undefined, owner).order.id;
    const messages: Parameters<NonNullable<Parameters<typeof processOrderMail>[0]>>[0][] = [];
    const capture = async (item: typeof messages[number]) => { messages.push(item); };
    const plan = (value: string) => transaction(connection => updateFulfillment(connection, orderId, "confirmed", {
      plannedShipAt: value, actor: "staff-only",
    }));

    // Exercise live-mode queue policy on an offline fixture. No HTTP, real
    // SMTP or provider credentials are involved, including during retries.
    db.prepare(`UPDATE orders SET status='paid',paid_at=CURRENT_TIMESTAMP,
      checkout=json_set(checkout,'$.mode','live') WHERE id=?`).run(orderId);
    process.env.DROPZONE_CHECKOUT_MODE = "live";
    expect(() => transaction(connection => {
      updateFulfillment(connection, orderId, "confirmed");
      throw new Error("rollback");
    })).toThrow("rollback");
    expect(db.prepare("SELECT COUNT(*) n FROM fulfillment_mail").get()!.n).toBe(0);
    transaction(connection => updateFulfillment(connection, orderId, "confirmed"));
    const first = getCustomerOrder(orderId, owner).fulfillment;
    expect(first.plannedShipAt).toBeTruthy();
    expect(first.events).toHaveLength(1);
    expect(getCustomerOrders(second)).toEqual([]);
    const sent = await Promise.all([processOrderMail(capture), processOrderMail(capture)]);
    expect(sent[0].sent + sent[1].sent).toBe(1);
    expect(messages[0].email).toBe("owner@example.test");
    expect(messages[0].text).toContain("/account/orders/" + orderId);
    expect(messages[0].text).not.toContain("Другой получатель");
    expect(messages[0].html).toContain('href="https://shop.example.test/account/orders/' + orderId + '"');
    expect(messages[0].html).toContain("Заказ подтверждён");
    expect(messages[0].html).not.toContain("Другой получатель");
    const moved = new Date(Date.parse(first.plannedShipAt!) + 3 * 86_400_000).toISOString();
    plan(moved);
    plan(moved);
    let events = getCustomerOrder(orderId, owner).fulfillment.events!;
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ kind: "delay", previous: first.plannedShipAt, planned: moved });
    expect(JSON.stringify(events)).not.toContain("staff-only");
    const attempt = await processOrderMail(async message => {
      messages.push(message);
      throw new Error("fake SMTP unavailable");
    });
    expect(attempt.retry).toBe(1);
    expect((await processOrderMail(capture)).sent).toBe(0);
    db.prepare("UPDATE fulfillment_mail SET available_at=0 WHERE state='retry'").run();
    expect((await processOrderMail(capture)).sent).toBe(1);
    expect(messages.at(-1)?.messageId).toBe(messages.at(-2)?.messageId);
    expect(messages.at(-1)?.subject).toContain("Перенесли");
    expect(messages.at(-1)?.html).toContain("вместо");
    const lastMinute = new Date(moved);
    lastMinute.setUTCHours(20, 59, 59);
    expect(recordOverdueOrders(db, lastMinute.getTime())).toBe(0);
    expect(recordOverdueOrders(db, lastMinute.getTime() + 1_000)).toBe(1);
    expect(recordOverdueOrders(db, lastMinute.getTime() + 2_000)).toBe(0);
    expect((await processOrderMail(capture)).sent).toBe(1);
    expect(messages.at(-1)?.subject).toContain("задерживается");

    transaction(connection => {
      updateFulfillment(connection, orderId, "in_production");
      recordPacked(connection, orderId, "worker");
      recordPacked(connection, orderId, "worker");
    });
    updateCustomerPreferences(owner, { orderNotifications: false });
    expect((await processOrderMail(capture)).sent).toBe(0);
    updateCustomerPreferences(owner, { orderNotifications: true });
    expect((await processOrderMail(capture)).sent).toBe(0);
    const history = recentCustomerUpdates(getCustomerOrders(owner));
    expect(history[0].title).toContain("упакован");
    expect(history[1].title).toContain("производстве");
    expect(history.filter(entry => entry.title.includes("упакован"))).toHaveLength(1);

    // Check the production timer with external integrations disabled.
    process.env.DROPZONE_CHECKOUT_MODE = "demo";
    transaction(connection => updateFulfillment(connection, orderId, "in_production", {
      plannedShipAt: "2020-01-02T12:00:00Z",
    }));
    const auth = (token: string) => POST(new NextRequest("http://127.0.0.1/api/payments/reconcile", {
      method: "POST", headers: { authorization: "Bearer " + token },
    }), { params: Promise.resolve({ action: "reconcile" }) });
    expect((await auth("wrong")).status).toBe(403);
    await register();
    expect(globalThis.dropzoneCheckoutWorker).toBeUndefined();
    process.env.DROPZONE_RECONCILE_ENABLED = "1";
    await register();
    const firstTimer = globalThis.dropzoneCheckoutWorker;
    expect(firstTimer).toBeDefined();
    await register();
    expect(globalThis.dropzoneCheckoutWorker).toBe(firstTimer);
    await expect.poll(() => getCustomerOrder(orderId, owner).fulfillment.events![0].kind).toBe("overdue");
    expect((await (await auth(values.DROPZONE_RECONCILE_TOKEN)).json()).overdue).toBe(0);
    globalThis.dropzoneCheckoutWorker?.();
    process.env.DROPZONE_CHECKOUT_MODE = "live";
    const dispatch = () => transaction(connection => updateFulfillment(connection, orderId, "shipped", {
      trackingNumber: "12345", carrierStatus: "В пути",
    }));
    dispatch();
    dispatch();
    expect((await processOrderMail(capture)).sent).toBe(1);
    expect(messages.at(-1)?.text).toContain("12345");
    expect(messages.at(-1)?.html).toContain("Трек СДЭК 12345");
    transaction(connection => updateFulfillment(connection, orderId, "shipped", {
      trackingNumber: "12345", carrierStatus: "Ожидает в пункте выдачи",
    }));
    events = getCustomerOrder(orderId, owner).fulfillment.events!;
    expect(events[0].kind).toBe("carrier");
    expect(events.filter(event => event.stage === "shipped")).toHaveLength(2);
    const fail = async () => { throw new Error("offline"); };
    for (let count = 1; count <= 6; count++) {
      db.prepare("UPDATE fulfillment_mail SET available_at=0 WHERE state='retry'").run();
      expect((await processOrderMail(fail))[count < 6 ? "retry" : "failed"]).toBe(1);
    }
    expect((await processOrderMail(capture)).sent).toBe(0);
  } finally {
    globalThis.dropzoneCheckoutWorker?.();
    globalThis.dropzoneCheckoutWorker = undefined;
    globalThis.galinaDropzoneDatabase?.close();
    globalThis.galinaDropzoneDatabase = undefined;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("Лента покупателя показывает несколько этапов и перенос одного заказа", async ({ page }, info) => {
  const path = process.env.DROPZONE_CHECKOUT_TEST_DB ?? process.env.DROPZONE_TEST_DATABASE;
  const origin = process.env.DROPZONE_TEST_URL!;
  test.skip(!path || !origin, "Нужны адрес и изолированная база тестового сервера");
  expect(path).toMatch(/^\.data\/[\w-]+\/(qa|test)[\w-]*\.sqlite$/);
  expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(await (await page.request.get(origin + "/api/delivery/config")).json()).toEqual({ mode: "demo" });
  const old = { DROPZONE_DB_PATH: process.env.DROPZONE_DB_PATH, DROPZONE_CHECKOUT_MODE: process.env.DROPZONE_CHECKOUT_MODE };
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  Object.assign(process.env, { DROPZONE_DB_PATH: path, DROPZONE_CHECKOUT_MODE: "demo" });
  try {
    const { partner, token } = transaction(db => signInVerifiedPartner(db, randomUUID() + "@example.test"));
    const id = createOrder({
      requestId: randomUUID(),
      items: [{ selection: {
        kind: "custom", design: { modelId: "atelier-collaba", size: "M", color: "black", inscription: "Пример" },
      }, quantity: 1 }],
      checkout: {
        delivery: { method: "pickup" }, recipient: { name: "Покупатель", phone: "+79990000001" },
        offerAccepted: true, privacyAccepted: true, payment: "card",
      },
    }, undefined, partner.identityId).order.id;
    payOrder(id, undefined, partner.identityId);
    transaction(db => {
      updateFulfillment(db, id, "confirmed", { plannedShipAt: new Date(Date.now() + 10 * 86_400_000).toISOString() });
      updateFulfillment(db, id, "in_production");
      recordPacked(db, id, "worker");
      updateFulfillment(db, id, "shipped", { trackingNumber: "12345" });
    });
    await page.setViewportSize({ width: 360, height: 800 });
    await page.context().addCookies([{ name: partnerSessionCookie, value: token, url: origin }]);
    await page.goto(origin + "/account/notifications");
    const events = page.locator('a[href="/account/orders/' + id + '"]');
    await expect(events).toHaveCount(5);
    await expect(events.first()).toContainText("12345");
    await expect(events.nth(3)).toContainText("вместо");
    await expect(events.last()).toContainText("Заказ подтверждён");
    await page.screenshot({ path: info.outputPath("history.png"), fullPage: true });
    await page.getByRole("checkbox", { name: /обновления заказов/ }).click();
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect(page.getByText("Обновления заказов выключены.")).toBeVisible();
  } finally {
    globalThis.galinaDropzoneDatabase?.close();
    globalThis.galinaDropzoneDatabase = undefined;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

