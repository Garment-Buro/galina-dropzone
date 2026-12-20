import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { POST as payments } from "@/app/api/payments/[action]/route";
import type { CheckoutInput, DeliveryTarget } from "@/lib/checkout";
import type { OrderInput } from "@/lib/contracts";
import { cities, calculateDelivery, pointsForCity, recheckDelivery } from "@/lib/server/cdek";
import { acceptLatePayment, paymentInfo, refundPayment, refreshPayment, startPayment } from "@/lib/server/checkout-payment";
import { createOrder, getCustomerOrder, quoteOrderLines } from "@/lib/server/commerce";
import { getCustomerSettings, saveCustomerAddress } from "@/lib/server/customer";
import { database } from "@/lib/server/db";
import { verifyPartnerEmailCode } from "@/lib/server/partner-email-code";
import { createShipment, downloadWaybill, shipmentInfo, syncShipment } from "@/lib/server/shipping";
import { operations } from "@/lib/server/production/operations";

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
    if (path.startsWith("/location/cities?")) return send([{ city: "Москва", code: 44 }]);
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
      return send({ ...payment, test: true, paid: phase === "succeeded" || phase === "waiting_for_capture", status: phase,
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
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  const origin = "http://127.0.0.1:" + address.port;
  const env = {
    DROPZONE_DB_PATH: info.outputPath("checkout.sqlite"),
    DROPZONE_EMAIL_CODE_SECRET: randomUUID(),
    DROPZONE_CHECKOUT_MODE: "sandbox", DROPZONE_PUBLIC_ORIGIN: origin,
    DROPZONE_CDEK_CLIENT_ID: "mock", DROPZONE_CDEK_CLIENT_SECRET: "mock", DROPZONE_CDEK_SENDER_NAME: "Тест",
    DROPZONE_CDEK_TEST_API: origin, DROPZONE_CDEK_SENDER_CITY_CODE: "137", DROPZONE_CDEK_PICKUP_TARIFF: "136",
    DROPZONE_CDEK_PARCELS: JSON.stringify({ "atelier-collaba": { length: 10, height: 20, width: 30, weight: 750 } }),
    DROPZONE_YOOKASSA_TEST_API: origin, DROPZONE_YOOKASSA_SHOP_ID: "test", DROPZONE_YOOKASSA_SECRET_KEY: "test_local",
    DROPZONE_RECONCILE_TOKEN: "mock-reconcile",
  };
  const old = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  Object.assign(process.env, env);
  try {
    // Simulate the delivered letter in the local database. Use the same code
    // verifier as the sign-in endpoint, without opening an SMTP connection.
    const signIn = () => {
      const email = "checkout@example.test", challenge = randomUUID(), code = "120314";
      const digest = createHmac("sha256", env.DROPZONE_EMAIL_CODE_SECRET)
        .update(JSON.stringify(["partner-email-code", challenge, email, code])).digest("hex");
      database().prepare(`INSERT INTO partner_email_codes (id,email,ip_key,code_digest,requested_at,expires_at,status)
        VALUES(?,?,'local',?,?,?,'sent')`).run(challenge, email, digest, Date.now(), Date.now() + 600_000);
      const session = verifyPartnerEmailCode(challenge, code, null);
      expect(() => verifyPartnerEmailCode(challenge, code, null)).toThrow();
      return session.partner.identityId;
    };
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
      tariff_code: 136, packages: [{ weight: 750 }, { weight: 750 }],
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
    expect(calls.find(c => c.path === "/payments")?.body.payment_method_data).toEqual({ type: "sbp" });
    const notify = () => payments(new NextRequest(origin + "/api/payments/webhook", {
      method: "POST", body: JSON.stringify({ event: "payment.succeeded", object: { id: started.payment.providerId, paid: true } }),
    }), { params: Promise.resolve({ action: "webhook" }) });
    expect((await notify()).status).toBe(200);
    expect(getCustomerOrder(order.id, owner).status).toBe("pending");
    phase = "succeeded";
    await Promise.all([notify(), notify()]);
    expect(getCustomerOrder(order.id, owner).status).toBe("paid");

    await expect(createShipment(order.id)).rejects.toThrow();
    expect(shipmentInfo(order.id)?.status).toBe("attention");
    expect((await createShipment(order.id)).status).toBe("registered");
    expect(calls.filter(c => c.path === "/orders")).toHaveLength(1);
    expect(calls.find(c => c.path === "/orders")?.body).toMatchObject({
      delivery_point: "LOCAL1", packages: [{ weight: 750 }, { weight: 750 }],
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
    await expect(recheckDelivery(checkout, lines)).rejects.toThrow(/условия доставки/);
    // Existing direct-capture product is intentionally not a two-stage workflow.
    // The local provider mimics a hold even if paid=true appears in its envelope.
    const holdQuote=await calculateDelivery(target,lines);
    const held=create({...checkout,quoteId:holdQuote.id,payment:"card"});
    phase="pending";
    const pending=await startPayment(held.id,owner);
    const providerId=pending.payment.providerId!;
    const heldSignal=(event:string)=>payments(new NextRequest(origin+"/api/payments/webhook", {
      method:"POST",body:JSON.stringify({event,object:{id:providerId,paid:true}}),
    }),{params:Promise.resolve({action:"webhook"})});
    const cardRequest=calls.find(entry=>entry.path==="/payments" &&
        (entry.body.metadata as {order_id?:string}|undefined)?.order_id===held.id);
    expect(cardRequest?.body).toMatchObject({capture:true,payment_method_data:{type:"bank_card"}});
    expect((await heldSignal("payment.succeeded")).status).toBe(200);
    expect(getCustomerOrder(held.id,owner)).toMatchObject({status:"pending",fulfillment:{stage:"awaiting_payment"}});
    phase="waiting_for_capture";
    expect((await heldSignal("payment.waiting_for_capture")).status).toBe(200);
    expect(paymentInfo(held.id).status).toBe("attention");
    expect(getCustomerOrder(held.id,owner)).toMatchObject({status:"pending",fulfillment:{stage:"awaiting_payment"}});
    expect(database().prepare("SELECT 1 FROM work_projects WHERE order_id=?").get(held.id)).toBeUndefined();
    const beforeWake=calls.filter(entry=>entry.path==="/payments/"+providerId).length;
    expect((await heldSignal("payment.succeeded")).status).toBe(200);
    expect(calls.filter(entry=>entry.path==="/payments/"+providerId)).toHaveLength(beforeWake);
    expect(paymentInfo(held.id).status).toBe("attention");
    phase="canceled";
    expect((await refreshPayment(held.id)).status).toBe("cancelled");
    expect(getCustomerOrder(held.id,owner).status).toBe("pending");
    expect(database().prepare("SELECT 1 FROM work_projects WHERE order_id=?").get(held.id)).toBeUndefined();
    database().prepare("UPDATE checkout_quotes SET expires_at=1").run();
    expect(() => create()).toThrow(/тариф/);
  } finally {
    server.close();
    globalThis.galinaDropzoneDatabase?.close();
    globalThis.galinaDropzoneDatabase = undefined;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

