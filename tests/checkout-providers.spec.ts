import { DEFAULT_SIZE_DIMENSIONS } from "@/lib/gb-constructor/constants";
import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { POST as payments } from "@/app/api/payments/[action]/route";
import type { CheckoutInput, DeliveryTarget } from "@/lib/checkout";
import type { OrderInput } from "@/lib/contracts";
import { cities, calculateDelivery, pointsForCity, recheckDelivery } from "@/lib/server/cdek";
import { acceptLatePayment, cancelAuthorization, captureApprovedOrder, customerCardLast4, paymentInfo, refundPayment, refreshPayment, startPayment } from "@/lib/server/checkout-payment";
import { createOrder, getCustomerOrder, quoteOrderLines } from "@/lib/server/commerce";
import { getCustomerSettings, saveCustomerAddress } from "@/lib/server/customer";
import { database } from "@/lib/server/db";
import { verifyPartnerEmailCode } from "@/lib/server/partner-email-code";
import { createShipment, downloadWaybill, shipmentInfo, syncShipment } from "@/lib/server/shipping";
import { operations } from "@/lib/server/production/operations";
import { command } from "@/lib/server/production/commands";
import { project } from "@/lib/server/production/projects";
import type { Staff } from "@/lib/server/production/auth";
import { productBatch } from "@/lib/server/batches";
import { checkProductionFiles } from "@/lib/server/unit-spec";

const items: OrderInput["items"] = [{ selection: {
  kind: "custom", design: { modelId: "atelier-collaba", size: "M", color: "black", inscription: "Пример" },
}, quantity: 2 }];
const target: DeliveryTarget = { method: "pickup", cityCode: 44, pointCode: "LOCAL1" };
const input: CheckoutInput = {
  delivery: target, payment: "sbp", recipient: { name: "Покупатель", phone: "+79990000001" },
  offerAccepted: true, privacyAccepted: true, remember: true,
};

// All credentials, ports and data live in this Playwright worker. Do not
// import a .env file or access the dev-server database in provider tests.
async function sandbox(server: Server, dbPath: string,
    run: (origin: string, signIn: (email?: string) => string) => Promise<void>) {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  const origin = "http://127.0.0.1:" + address.port;
  const env = {
    DROPZONE_DB_PATH: dbPath,
    DROPZONE_EMAIL_CODE_SECRET: randomUUID(),
    DROPZONE_CHECKOUT_MODE: "sandbox", DROPZONE_PUBLIC_ORIGIN: origin,
    DROPZONE_CDEK_CLIENT_ID: "mock", DROPZONE_CDEK_CLIENT_SECRET: "mock", DROPZONE_CDEK_SENDER_NAME: "Тест",
    DROPZONE_CDEK_TEST_API: origin, DROPZONE_CDEK_SENDER_CITY_CODE: "137", DROPZONE_CDEK_PICKUP_TARIFF: "136",
    DROPZONE_CDEK_PARCELS: JSON.stringify({ "atelier-collaba": { length: 40, height: 12, width: 30, weight: 1000 } }),
    DROPZONE_YOOKASSA_TEST_API: origin, DROPZONE_YOOKASSA_SHOP_ID: "test", DROPZONE_YOOKASSA_SECRET_KEY: "test_local",
    DROPZONE_RECONCILE_TOKEN: "mock-reconcile",
  };
  const old = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  Object.assign(process.env, env);
  try {
    // Simulate the delivered letter in the local database. Use the same code
    // verifier as the sign-in endpoint, without opening an SMTP connection.
    const signIn = (email = "checkout@example.test") => {
      const challenge = randomUUID(), code = "120314";
      const digest = createHmac("sha256", env.DROPZONE_EMAIL_CODE_SECRET)
        .update(JSON.stringify(["partner-email-code", challenge, email, code])).digest("hex");
      database().prepare(`INSERT INTO partner_email_codes (id,email,ip_key,code_digest,requested_at,expires_at,status)
        VALUES(?,?,'local',?,?,?,'sent')`).run(challenge, email, digest, Date.now(), Date.now() + 600_000);
      const session = verifyPartnerEmailCode(challenge, code, null);
      expect(() => verifyPartnerEmailCode(challenge, code, null)).toThrow();
      return session.partner.identityId;
    };
    await run(origin, signIn);
  } finally {
    server.close();
    globalThis.galinaDropzoneDatabase?.close();
    globalThis.galinaDropzoneDatabase = undefined;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test("СДЭК и ЮKassa · расчёт, подтверждение, сверка, возврат, трекинг", async ({}, info) => {
  let phase = "pending", carrier = "ACCEPTED", eventTime = 1;
  let orderNumber = "", lostShippingResponse = true, lostPaymentResponse = true;
  let fee = 438.20, fakeAmount = false;
  let pendingRefund: Record<string, unknown> | undefined;
  const paymentRequests = new Map<string, { id: string; amount: unknown; metadata: unknown }>();
  const byKey = new Map<string, string>();
  const calls: { path: string; auth?: string; body: Record<string, unknown> }[] = [];
  const server = createServer(async (req, res) => {
    let source = "";
    for await (const chunk of req) source += chunk;
    const body = source.startsWith("{") ? JSON.parse(source) : {};
    const path = req.url!;
    calls.push({ path, auth: req.headers.authorization, body });
    function send(data: unknown) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    }
    if (path === "/oauth/token") return send({ access_token: "mock", expires_in: 3600 });
    if (path.startsWith("/location/suggest/cities?")) return send([{ country_code: "RU", full_name: "Москва, Россия", code: 44 }]);
    if (path.startsWith("/deliverypoints?")) return send([{
      type: "PVZ", code: "LOCAL1", is_handout: true, work_time: "09–21",
      location: { city_code: 44, city: "Москва", latitude: 55, longitude: 37, address: "Тестовый пункт" },
    }]);
    if (path === "/calculator/tariff") return send({ delivery_sum: fee, period_min: 2, period_max: 4 });
    if (path.startsWith("/payments")) {
      const key = String(req.headers["idempotence-key"]);
      if (req.method === "POST") {
        if (!byKey.has(key)) {
          const id = randomUUID();
          byKey.set(key, id);
          paymentRequests.set(id, { id, amount: body.amount, metadata: body.metadata });
        }
        if (lostPaymentResponse) { lostPaymentResponse = false; return req.socket.destroy(); }
      }
      const payment = paymentRequests.get(req.method === "POST" ? byKey.get(key)! : path.split("/").at(-1)!)!;
      return send({ ...payment, test: true, paid: phase === "succeeded", status: phase,
        ...(fakeAmount && { amount: { value: "1.00", currency: "RUB" } }),
        ...(phase === "pending" && { confirmation: { confirmation_url: "https://example.test/confirm" } }) });
    }
    if (path === "/refunds") {
      if (body.amount.value === "70.00") return send({ ...body, status: "succeeded", id: randomUUID() });
      pendingRefund = { ...body, status: "pending", id: "async-refund" };
      return send(pendingRefund);
    }
    if (path === "/refunds/async-refund") return send({ ...pendingRefund, status: "succeeded" });
    if (path === "/orders") {
      orderNumber = body.number;
      if (lostShippingResponse) { lostShippingResponse = false; return req.socket.destroy(); }
      return send({ entity: { uuid: "shipment" } });
    }
    if (path.startsWith("/orders")) return send({ entity: {
      uuid: "shipment", number: orderNumber, cdek_number: "1000001",
      statuses: [{ code: carrier, date_time: "2026-03-0" + eventTime + "T10:00:00+03:00" }],
    } });
    if (path === "/print/orders") return send({ entity: { uuid: "label" } });
    if (path === "/print/orders/label.pdf") return res.end("%PDF-local");
    res.writeHead(404);
    res.end();
  });
  await sandbox(server, info.outputPath("checkout.sqlite"), async (origin, signIn) => {
    const owner = signIn();
    expect((await cities("Мос"))[0].code).toBe(44);
    const [first, second] = await Promise.all([pointsForCity(44), pointsForCity(44)]);
    expect(first).toEqual(second);
    expect(first[0].code).toBe("LOCAL1");
    expect(calls.filter(c => c.path.startsWith("/deliverypoints"))).toHaveLength(1);
    const lines = quoteOrderLines(items, undefined, owner);
    const quote = await calculateDelivery(target, lines);
    expect(quote.price).toBe(439);
    expect(calls.find(c => c.path === "/calculator/tariff")?.body).toMatchObject({
      tariff_code: 136, packages: Array(2).fill({ length: 40, width: 30, height: 12, weight: 1000 }),
    });
    const checkout = { ...input, quoteId: quote.id };
    await recheckDelivery(checkout, lines);
    const create = (details = checkout) => createOrder({ requestId: randomUUID(), items, checkout: details }, undefined, owner).order;
    expect(() => create({ ...checkout, delivery: { method: "pickup", cityCode: 44, pointCode: "OTHER" } })).toThrow(/тариф/);
    const order = create();
    expect(order.total).toBe(quote.subtotal + quote.price);
    expect(getCustomerOrder(order.id, signIn()).id).toBe(order.id);
    expect(getCustomerSettings(owner)).toMatchObject({
      contact: input.recipient, addresses: [{ destination: { pointCode: "LOCAL1" } }], preferredPayment: "sbp",
    });
    expect(() => getCustomerOrder(order.id, randomUUID())).toThrow();
    await expect(startPayment(order.id, randomUUID())).rejects.toThrow();
    await expect(createShipment(order.id)).rejects.toThrow();
    const firstItem = order.items[0];
    const updateImage = database().prepare("UPDATE order_items SET image=? WHERE id=?");
    updateImage.run("/api/design/render/" + randomUUID() + "/front", firstItem.id);
    await expect(startPayment(order.id, owner)).rejects.toThrow(/Изображение/);
    expect(calls.some(c => c.path === "/payments")).toBe(false);
    updateImage.run(firstItem.image, firstItem.id);
    await expect(startPayment(order.id, owner)).rejects.toThrow(/подтверждения/);
    const started = await startPayment(order.id, owner);
    expect(started.redirect).toBe("https://example.test/confirm");
    expect(byKey.size).toBe(1);
    expect(calls.find(c => c.path === "/payments")?.body).toMatchObject({ capture: true, payment_method_data: { type: "sbp" }, confirmation: { type: "redirect", return_url: origin + "/checkout/" + order.id + "?payment=return" } });
    const notify = () => payments(new NextRequest(origin + "/api/payments/webhook", {
      method: "POST", body: JSON.stringify({ event: "payment.succeeded", object: { id: started.payment.providerId, paid: true } }),
    }), { params: Promise.resolve({ action: "webhook" }) });
    expect((await notify()).status).toBe(200);
    expect(getCustomerOrder(order.id, owner).status).toBe("pending");
    phase = "succeeded";
    await Promise.all([notify(), notify()]);
    expect(getCustomerOrder(order.id, owner).status).toBe("paid");
    expect(await customerCardLast4(order.id, owner)).toBeNull();

    await expect(createShipment(order.id)).rejects.toThrow();
    expect(shipmentInfo(order.id)?.status).toBe("attention");
    expect((await createShipment(order.id)).status).toBe("registered");
    expect(calls.filter(c => c.path === "/orders")).toHaveLength(1);
    expect(calls.find(c => c.path === "/orders")?.body).toMatchObject({
      delivery_point: "LOCAL1", packages: Array(2).fill({ length: 40, width: 30, height: 12, weight: 1000 }),
    });
    expect(getCustomerOrder(order.id, owner).fulfillment.stage).toBe("confirmed");
    expect(Buffer.from(await downloadWaybill(order.id)).toString()).toBe("%PDF-local");
    carrier = "ACCEPTED_AT_PICK_UP_POINT"; eventTime = 3;
    expect((await syncShipment(order.id)).status).toBe("shipped");
    expect(getCustomerOrder(order.id, owner).fulfillment).toMatchObject({
      trackingNumber: "1000001", carrierStatus: "Ожидает в пункте выдачи",
    });
    carrier = "DELIVERED"; eventTime = 2;
    expect((await syncShipment(order.id)).status).toBe("shipped");
    carrier = "NOT_DELIVERED"; eventTime = 4;
    expect((await syncShipment(order.id)).status).toBe("attention");
    carrier = "DELIVERED"; eventTime = 5;
    expect((await syncShipment(order.id)).status).toBe("delivered");
    expect(getCustomerOrder(order.id, owner).fulfillment.stage).toBe("delivered");

    const refund = await refundPayment(order.id, "partial", 70);
    expect(refund.status).toBe("succeeded");
    expect(await refundPayment(order.id, "partial", 70)).toEqual(refund);
    expect(paymentInfo(order.id).refunded).toBe(70);
    await expect(refundPayment(order.id, "partial", 71)).rejects.toThrow();
    await expect(refundPayment(order.id, "too-much", order.total)).rejects.toThrow();
    expect(calls.filter(c => c.path === "/refunds")).toHaveLength(1);
    expect(calls.find(c => c.path === "/refunds")?.body.receipt).toMatchObject({
      customer: { email: "checkout@example.test" },
      items: [{ amount: { value: "70.00", currency: "RUB" }, payment_mode: "full_payment", vat_code: 1 }],
    });

    fee = 600;
    const courier: DeliveryTarget = { method: "courier", address: "Тестовая 23", cityCode: 44 };
    const next = await calculateDelivery(courier, lines);
    const gift = create({ ...checkout, quoteId: next.id, delivery: courier, anotherRecipient: true,
      payment: "card", recipient: { name: "Получатель", phone: "+79990000002" } });
    expect(gift.checkout?.deliveryPrice).toBe(600);
    expect(getCustomerSettings(owner)).toMatchObject({ contact: input.recipient, preferredPayment: "sbp" });
    const saved = getCustomerSettings(owner).addresses;
    expect(saved).toHaveLength(1);
    saveCustomerAddress(owner, { ...saved[0], address: "Новый адрес" });
    expect(getCustomerSettings(owner).addresses[0].destination).toBeUndefined();
    expect(getCustomerOrder(order.id, owner).checkout?.deliveryAddress).toContain("Тестовый пункт");
    fakeAmount = true;
    await expect(startPayment(gift.id, owner)).rejects.toThrow(/сверить/);
    expect(paymentInfo(gift.id).status).toBe("attention");
    fakeAmount = false;
    phase = "canceled";
    const late = create();
    expect((await startPayment(late.id, owner)).payment.status).toBe("cancelled");
    phase = "pending";
    expect((await startPayment(late.id, owner)).payment.status).toBe("pending");
    database().prepare("UPDATE orders SET created_at=datetime('now', '-40 minutes') WHERE id=?").run(late.id);
    phase = "succeeded";
    expect((await refreshPayment(late.id)).status).toBe("attention");
    expect((await acceptLatePayment(late.id)).status).toBe("paid");
    expect(quote.productionDays).toBe(3);
    const expected = database().prepare("SELECT date(created_at, '+3 hours', '+3 days') AS day FROM orders WHERE id=?").get(late.id);
    expect(getCustomerOrder(late.id, owner).fulfillment.plannedShipAt).toContain(expected!.day);
    const act = (body: object) => operations(new NextRequest(origin + "/admin", {
      method: "POST", body: JSON.stringify(body),
    }), late.id, 123);
    await expect(act({ action: "shipment" })).rejects.toThrow(/упаковку/);
    await act({ action: "plan", date: "2027-05-01" });
    expect(getCustomerOrder(late.id, owner).fulfillment.plannedShipAt).toContain("2027-05-01");
    const operationId = randomUUID();
    const planned = await act({ action: "cancel", operationId, amount: late.total });
    expect((await planned.json()).pending).toHaveLength(1);
    expect(getCustomerOrder(late.id, owner).fulfillment.stage).toBe("confirmed");
    await expect(act({ action: "refund", operationId: randomUUID(), amount: 10 })).rejects.toThrow();
    const settled = await (await act({ action: "checkRefund", operationId })).json();
    expect(settled.payment.refunded).toBe(late.total);
    expect(settled.history.find((entry: { actor: string }) => entry.actor === "Сотрудник №123")).toBeTruthy();
    expect(getCustomerOrder(late.id, owner).fulfillment.stage).toBe("cancelled");
    await act({ action: "cancel", operationId, amount: late.total });
    expect(calls.filter(c => c.path === "/refunds")).toHaveLength(2);
    await test.step("Боевой режим проверяет тариф, способ оплаты и реальные документы до создания резерва", async () => {
      // Only synchronous local order creation here. Never call provider endpoints in live mode.
      const db = database();
      const plan = db.prepare("SELECT details,digest FROM checkout_quotes WHERE id=?").get(quote.id)!;
      const snapshot = JSON.parse(String(plan.details));
      const setQuote = db.prepare("UPDATE checkout_quotes SET details=?,digest=? WHERE id=?");
      const card = { ...checkout, payment: "card" as const };
      const count = () => db.prepare("SELECT COUNT(*) AS n FROM orders").get()!.n;
      const before = count();
      process.env.DROPZONE_CHECKOUT_MODE = "live";
      try {
        expect(() => create(card)).toThrow(/тариф/);
        const digest = createHash("sha256").update(JSON.stringify([
          "live", "live", target.method, target.cityCode, "LOCAL1",
          lines.map(({ modelId, quantity, price }) => [modelId, quantity, price]), snapshot.packages,
        ])).digest("hex");
        setQuote.run(JSON.stringify({ ...snapshot, mode: "live" }), digest, quote.id);
        expect(() => create(checkout)).toThrow(/недоступен для пошива/);
        expect(() => create(card)).toThrow(/недоступен для пошива/);
        expect(count()).toBe(before);
        const insert = db.prepare("INSERT INTO production_assortment(kind,id,document,staff_id) VALUES(?,999,?,0)");
        const size = { code: "M", id: 999, is_active: true };
        insert.run("models", JSON.stringify({ id: 999, code: "atelier-collaba", is_active: true, sizes: [size] }));
        insert.run("tech-cards", JSON.stringify({ garment_model_id: 999, revisions: [{ id: 999, status: "published" }] }));
        const dimensions = DEFAULT_SIZE_DIMENSIONS.M;
        insert.run("patterns", JSON.stringify({ garment_model_id: 999, garment_size_id: 999, media_object_id: 999,
          sleeve_variant: "standard", width_cm: dimensions.widthCm, length_cm: dimensions.heightCm, is_active: true }));
        expect(() => create(card)).toThrow(/недоступен для пошива/);
        db.exec("INSERT INTO production_library_files(id,kind,name,content_type,sha256,bytes,staff_id) VALUES(999,'pattern','test.pdf','application/pdf','fixture',X'00',0)");
        expect(create(card).status).toBe("pending");
        expect(create(checkout).checkout?.payment).toBe("sbp");
        expect(Number(count())).toBe(Number(before) + 2);
      } finally {
        process.env.DROPZONE_CHECKOUT_MODE = "sandbox";
        setQuote.run(plan.details, plan.digest, quote.id);
      }
    });
    await expect(recheckDelivery(checkout, lines)).rejects.toThrow(/условия доставки/);
    database().prepare("UPDATE checkout_quotes SET expires_at=1").run();
    expect(() => create()).toThrow(/тариф/);
  });
});

test("ЮKassa · карта, холд, согласования цеха, списание и отмена", async ({}, info) => {
  type CardRequest = {
    metadata: { order_id: string }; amount: { value: string; currency: string }; merchant_customer_id: string;
    receipt: { customer: { email: string }; items: { quantity: string; amount: { value: string } }[] };
  };
  type Attempt = {
    id: string; request: CardRequest; expires: number; returnedCustomer?: string; omitToken?: boolean;
    status: "pending" | "waiting_for_capture" | "succeeded" | "canceled";
  };
  const attempts = new Map<string, Attempt>();
  const calls: { path: string; key?: string }[] = [];
  let dropCapture: "before" | "after" | undefined;
  const server = createServer(async (req, res) => {
    let source = "";
    for await (const chunk of req) source += chunk;
    const path = req.url!;
    const key = req.headers["idempotence-key"]?.toString();
    calls.push({ path, key });
    function send(data: unknown) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    }
    if (path === "/oauth/token") return send({ access_token: "mock", expires_in: 3600 });
    if (path.startsWith("/location/suggest/cities?")) return send([{ country_code: "RU", full_name: "Москва, Россия", code: 44 }]);
    if (path === "/calculator/tariff") return send({ delivery_sum: 460, period_min: 2, period_max: 3 });
    const [, resource, providerId, action] = path.split("/");
    if (resource !== "payments") return res.writeHead(404).end();
    if (req.method === "POST" && !providerId && key && !attempts.has(key)) {
      attempts.set(key, { id: randomUUID(), request: JSON.parse(source), expires: Date.now() + 86_400_000, status: "pending" });
    }
    const p = providerId ? [...attempts.values()].find(a => a.id === providerId) : attempts.get(key!);
    if (!p) return res.writeHead(404).end();
    if (action) {
      if (req.method !== "POST" || !key || !["capture", "cancel"].includes(action)) return res.writeHead(400).end();
      if (p.status === "waiting_for_capture" && dropCapture !== "before") {
        p.status = action === "capture" ? "succeeded" : "canceled";
      }
      if (action === "capture" && dropCapture) {
        dropCapture = undefined;
        return req.socket.destroy();
      }
    }
    return send({
      id: p.id, amount: p.request.amount, metadata: p.request.metadata, test: true, status: p.status,
      merchant_customer_id: p.returnedCustomer ?? p.request.merchant_customer_id,
      paid: p.status === "waiting_for_capture" || p.status === "succeeded",
      ...(p.status === "pending" ? p.omitToken && req.method === "GET" ? {} :
        { confirmation: { type: "embedded", confirmation_token: "widget-" + p.id } }
        : { payment_method: { type: "bank_card", id: "mock-card", saved: true, card: { last4: "1234" } } }),
      ...(p.status === "waiting_for_capture" && { expires_at: new Date(p.expires).toISOString() }),
    });
  });
  await sandbox(server, info.outputPath("cards.sqlite"), async (origin, signIn) => {
    const owner = signIn(), other = signIn("other@example.test");
    const db = database();
    const tech: Staff = { id: 21, role: "employee", name: "Технолог", stations: ["tech"] };
    const dtf: Staff = { id: 22, role: "employee", name: "Печатник", stations: ["dtf"] };
    const delivery: DeliveryTarget = { method: "courier", address: "Тестовая 23", cityCode: 44 };
    await cities("Москва");
    const stock = () => productBatch("atelier-collaba")!.remaining;
    const actions = (action: string) => calls.filter(c => c.path.endsWith("/" + action));
    async function begin(buyer: string, print: boolean) {
      const goods: OrderInput["items"] = print ? items : [{ quantity: 1, selection: {
        kind: "product", slug: "atelier-collaba", size: "M",
      } }];
      const quote = await calculateDelivery(delivery, quoteOrderLines(goods, undefined, buyer));
      const checkout: CheckoutInput = { ...input, payment: "card", quoteId: quote.id, delivery };
      const { order } = createOrder({ requestId: randomUUID(), items: goods, checkout }, undefined, buyer);
      const id = order.id;
      const number = Number(db.prepare("SELECT rowid FROM orders WHERE id=?").get(id)!.rowid);
      await expect(startPayment(id, buyer === owner ? other : owner)).rejects.toThrow();
      const started = await startPayment(id, buyer);
      const p = [...attempts.values()].find(a => a.request.metadata.order_id === id)!;
      expect(started).toMatchObject({ confirmationToken: "widget-" + p.id, payment: { status: "pending" } });
      expect(p.request).toMatchObject({
        amount: { value: order.total.toFixed(2), currency: "RUB" }, capture: false,
        confirmation: { type: "embedded" }, merchant_customer_id: expect.any(String),
        receipt: { customer: { email: buyer === owner ? "checkout@example.test" : "other@example.test" } },
      });
      expect(p.request.merchant_customer_id).toBeTruthy();
      expect(p.request).not.toHaveProperty("payment_method_id");
      expect(p.request).not.toHaveProperty("save_payment_method");
      expect(p.request.merchant_customer_id).not.toContain("@");
      const lines = p.request.receipt.items;
      expect(lines.length).toBeGreaterThanOrEqual(2);
      for (const line of lines) expect(line).toMatchObject({ vat_code: 1, payment_mode: "full_payment" });
      expect(lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.amount.value), 0)).toBe(order.total);
      const notify = (event = "payment.waiting_for_capture") => payments(new NextRequest(origin + "/api/payments/webhook", {
        method: "POST", body: JSON.stringify({ event, object: { id: p.id } }),
      }), { params: Promise.resolve({ action: "webhook" }) });
      const work = () => project(number, tech);
      const send = (staff: Staff, action: string, unit_id?: number) => command(staff, staff.stations[0], number, randomUUID(), {
        action, expected_version: work().version, unit_id,
      });
      async function hold() {
        p.status = "waiting_for_capture";
        expect((await notify()).status).toBe(200);
        expect(paymentInfo(id).status).toBe("held");
        expect(getCustomerOrder(id, buyer)).toMatchObject({
          status: "pending", fulfillment: { stage: "awaiting_payment", paymentHeld: true },
        });
        expect(work()).toMatchObject({ payment_status: "held", paid_at: null, requires_dtf: print, qr_ready: false });
        expect(work().units).toHaveLength(goods[0].quantity);
        await expect(createShipment(id)).rejects.toThrow();
        await expect(refundPayment(id, randomUUID(), order.total)).rejects.toThrow();
        await expect(acceptLatePayment(id)).rejects.toThrow();
      }
      function confirm() {
        for (const unit of work().units) send(tech, "confirm_documents", unit.id);
      }
      return { id, p, notify, hold, work, send, confirm };
    }

    const initial = stock();
    const printed = await begin(owner, true);
    // Sandbox intake intentionally allows a training job with no live pattern.
    expect(() => checkProductionFiles(db, printed.id)).toThrow(/недоступен для пошива/);
    await test.step("Повторное открытие виджета использует тот же платёж", async () => {
      printed.p.omitToken = true;
      expect((await startPayment(printed.id, owner)).confirmationToken).toBe("widget-" + printed.p.id);
      expect(attempts.size).toBe(1);
      expect(actions("payments")).toHaveLength(2);
      expect(actions("payments")[0].key).toBe(actions("payments")[1].key);
    });
    await test.step("Заказ с печатью ждёт обеих отметок даже после 30 минут", async () => {
      await printed.hold();
      await printed.notify("payment.succeeded");
      expect(() => printed.send(tech, "approve_order")).toThrow();
      printed.confirm();
      printed.send(tech, "approve_order");
      db.prepare("UPDATE orders SET created_at=datetime('now', '-40 minutes') WHERE id=?").run(printed.id);
      expect(stock()).toBe(initial - 2);
      expect(getCustomerOrder(printed.id, owner).fulfillment.reservationExpired).toBe(false);
      await captureApprovedOrder(printed.id);
      await refreshPayment(printed.id);
      expect(actions("capture")).toHaveLength(0);
      expect(printed.work().qr_ready).toBe(false);
      expect(() => printed.send(tech, "release")).toThrow();
      printed.send(dtf, "approve_order");
      expect(() => printed.send(tech, "release")).toThrow();
    });
    await test.step("При потере ответа результат подтверждается повторной сверкой", async () => {
      dropCapture = "after";
      await expect(captureApprovedOrder(printed.id)).rejects.toThrow();
      expect(paymentInfo(printed.id).status).toBe("capturing");
      await expect(cancelAuthorization(printed.id)).rejects.toThrow();
      await Promise.all([refreshPayment(printed.id), printed.notify("payment.succeeded")]);
      expect(paymentInfo(printed.id).status).toBe("paid");
      expect(printed.work().qr_ready).toBe(true);
      await captureApprovedOrder(printed.id);
      expect(actions("capture")).toHaveLength(1);
      expect(stock()).toBe(initial - 2);
      printed.send(tech, "release");
      expect(getCustomerOrder(printed.id, owner).fulfillment.stage).toBe("in_production");
    });
    await test.step("Только владелец видит последние четыре цифры сверенного платежа", async () => {
      const before = calls.length;
      await expect(customerCardLast4(printed.id, other)).rejects.toThrow();
      expect(calls).toHaveLength(before);
      expect(await customerCardLast4(printed.id, owner)).toBe("1234");
      printed.p.returnedCustomer = "another-customer";
      expect(await customerCardLast4(printed.id, owner)).toBeNull();
      printed.p.returnedCustomer = undefined;
      expect(actions("capture")).toHaveLength(1);
    });
    await test.step("Повторная покупка без принта сохраняет идентификатор клиента и требует только технолога", async () => {
      const plain = await begin(signIn(), false);
      expect(plain.p.request.merchant_customer_id).toBe(printed.p.request.merchant_customer_id);
      await plain.hold();
      plain.confirm();
      expect(() => plain.send(dtf, "approve_order")).toThrow();
      plain.send(tech, "approve_order");
      await captureApprovedOrder(plain.id);
      expect(paymentInfo(plain.id).status).toBe("paid");
      expect(actions("capture")).toHaveLength(2);
      expect(new Set(actions("capture").map(a => a.key)).size).toBe(2);
    });
    await test.step("У другого клиента свои карты, при отмене холд снимается без возврата", async () => {
      const before = stock();
      const cancelled = await begin(other, false);
      expect(cancelled.p.request.merchant_customer_id).not.toBe(printed.p.request.merchant_customer_id);
      await cancelled.hold();
      await cancelAuthorization(cancelled.id);
      await cancelled.notify("payment.canceled");
      expect(paymentInfo(cancelled.id).status).toBe("cancelled");
      expect(getCustomerOrder(cancelled.id, other).fulfillment.stage).toBe("cancelled");
      expect(actions("cancel")).toHaveLength(1);
      expect(actions("refunds")).toHaveLength(0);
      expect(stock()).toBe(before);
      expect(() => cancelled.confirm()).toThrow();
    });
    await test.step("После истечения холда даже подтверждённый заказ нельзя списать", async () => {
      const expired = await begin(owner, false);
      await expired.hold();
      expired.confirm();
      expired.send(tech, "approve_order");
      expired.p.expires = Date.now() - 60_000;
      db.prepare("UPDATE checkout_holds SET expires_at=? WHERE order_id=?").run(expired.p.expires, expired.id);
      await captureApprovedOrder(expired.id);
      expect(actions("capture")).toHaveLength(2);
      expect(paymentInfo(expired.id).status).toBe("cancelled");
      expect(expired.work().qr_ready).toBe(false);
      expect(() => expired.send(tech, "release")).toThrow();
    });
    await test.step("Холд после окончания резерва не поступает в цех", async () => {
      const late = await begin(owner, false);
      db.prepare("UPDATE orders SET created_at=datetime('now', '-40 minutes') WHERE id=?").run(late.id);
      late.p.status = "waiting_for_capture";
      expect((await late.notify()).status).toBe(200);
      expect(late.p.status).toBe("canceled");
      expect(paymentInfo(late.id).status).toBe("cancelled");
      expect(() => late.work()).toThrow();
      expect(actions("capture")).toHaveLength(2);
    });
    await test.step("Поздний холд по отменённой заявке автоматически снимается", async () => {
      const closed = await begin(other, false);
      const admin = new NextRequest(origin + "/admin", {
        method: "POST", body: JSON.stringify({ action: "cancel", operationId: randomUUID(), amount: 0 }),
      });
      await operations(admin, closed.id, 123);
      expect(paymentInfo(closed.id).status).toBe("cancelled");
      closed.p.status = "waiting_for_capture";
      expect((await closed.notify()).status).toBe(200);
      expect(closed.p.status).toBe("canceled");
      expect(() => closed.work()).toThrow();
      expect(actions("capture")).toHaveLength(2);
    });
    await test.step("Ответ с идентификатором чужого покупателя требует сверки", async () => {
      const wrong = await begin(other, false);
      wrong.p.returnedCustomer = printed.p.request.merchant_customer_id;
      wrong.p.status = "waiting_for_capture";
      await expect(refreshPayment(wrong.id)).rejects.toThrow(/сверить/);
      expect(paymentInfo(wrong.id).status).toBe("attention");
      expect(() => wrong.work()).toThrow();
      expect(actions("capture")).toHaveLength(2);
    });
    await test.step("Внешнее списание до одобрения не даёт разрешения на раскрой", async () => {
      const unexpected = await begin(owner, false);
      await unexpected.hold();
      unexpected.p.status = "succeeded";
      await unexpected.notify("payment.succeeded");
      expect(paymentInfo(unexpected.id).status).toBe("attention");
      expect(getCustomerOrder(unexpected.id, owner).status).toBe("pending");
      expect(unexpected.work().qr_ready).toBe(false);
      expect(() => unexpected.send(tech, "release")).toThrow();
      expect(actions("capture")).toHaveLength(2);
    });
    await test.step("Неопределённый результат списания после истечения срока сверяется только через GET", async () => {
      const unknown = await begin(owner, true);
      await unknown.hold();
      unknown.confirm();
      unknown.send(dtf, "approve_order");
      await captureApprovedOrder(unknown.id);
      expect(actions("capture")).toHaveLength(2);
      unknown.send(tech, "approve_order");
      dropCapture = "before";
      await expect(captureApprovedOrder(unknown.id)).rejects.toThrow();
      expect(actions("capture")).toHaveLength(3);
      unknown.p.expires = Date.now() - 60_000;
      await refreshPayment(unknown.id);
      expect(paymentInfo(unknown.id).status).toBe("capturing");
      expect(actions("capture")).toHaveLength(3);
      unknown.p.status = "canceled";
      expect((await refreshPayment(unknown.id)).status).toBe("cancelled");
      expect(unknown.work().qr_ready).toBe(false);
    });
  });
});
