import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { checkoutJson, checkoutOrigin, checkoutSession } from "@/lib/server/checkout-api";
import { checkoutOrder, refreshPayment, refundPayment, startPayment } from "@/lib/server/checkout-payment";
import { checkoutMode, checkoutSetting, checkoutStore } from "@/lib/server/checkout-store";
import { RequestError } from "@/lib/server/errors";
import { reconcileCheckout } from "@/lib/server/checkout-reconcile";
import { uuidSchema } from "@/lib/server/validation";

export const runtime = "nodejs";

const notification = z.object({
  event: z.enum(["payment.succeeded", "payment.canceled", "payment.waiting_for_capture", "refund.succeeded"]),
  object: z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/) }),
});

async function webhook(request: NextRequest) {
  const input = notification.safeParse(await request.json().catch(() => null)).data;
  if (!input || checkoutMode() === "demo") throw new RequestError("Проверьте уведомление.", 400);
  const db = checkoutStore();
  // A webhook is only a wake-up signal. Even correct-looking amounts, statuses
  // and metadata are untrusted until confirmed via the merchant API.
  if (input.event === "refund.succeeded") {
    const row = db.prepare("SELECT * FROM checkout_refunds WHERE provider_id=? AND status='pending'").get(input.object.id);
    if (row) await refundPayment(String(row.order_id), String(row.operation_id), Number(row.amount));
  } else {
    const row = db.prepare("SELECT order_id FROM checkout_payments WHERE provider_id=? AND status IN ('pending','held','capturing','releasing')").get(input.object.id);
    if (row) await refreshPayment(String(row.order_id));
  }
  return { ok: true };
}

async function reconcile(request: NextRequest) {
  const expected = Buffer.from("Bearer " + checkoutSetting("RECONCILE_TOKEN"));
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new RequestError("Нет доступа.", 403);
  return reconcileCheckout();
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  return checkoutJson(request, async () => {
    const { action } = await params;
    if (action === "webhook") return webhook(request);
    if (action === "reconcile") return reconcile(request);
    checkoutOrigin(request);
    const owner = checkoutSession(request);
    if (!owner) throw new RequestError("Войдите по коду из письма.", 401);
    const input = z.object({ id: uuidSchema }).safeParse(await request.json().catch(() => null)).data;
    if (!input) throw new RequestError("Проверьте номер заказа.");
    checkoutOrder(input.id, owner);
    if (action === "start") return startPayment(input.id, owner);
    if (action === "refresh") return { payment: await refreshPayment(input.id) };
    throw new RequestError("Метод не найден.", 404);
  });
}

