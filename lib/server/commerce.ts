import { createHash, randomUUID } from "node:crypto";
import { getModel } from "@/lib/catalog";
import { courierPrice, pickupPoint, type CheckoutDetails } from "@/lib/checkout";
import { demoCommissionRate, type GarmentColor, type Lettering, type Order, type OrderInput, type Size, type Utm, type VisitInput } from "@/lib/contracts";
import { database, transaction } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { findPublishedItem, getPublicProduct } from "@/lib/server/products";
import { requireModel } from "@/lib/server/validation";

interface VisitRow extends Utm {
  id: string;
  shopper_id: string;
  item_id: string;
  link_id: string | null;
}

interface OrderRow {
  id: string;
  shopper_id: string;
  buyer_partner_id: string | null;
  request_body: string;
  status: Order["status"];
  total: number;
  checkout: string | null;
}

interface LineRow {
  id: number;
  order_id: string;
  product_slug: string | null;
  model_id: string;
  name: string;
  image: string;
  color: GarmentColor;
  size: Size;
  inscription: string;
  lettering: string | null;
  quantity: number;
  price: number;
  visit_id: string | null;
}

const emptyUtm: Utm = { utm_source: "", utm_medium: "", utm_campaign: "" };
const orderNotFound = "Тестовый заказ не найден в этом браузере.";

export function recordVisit(input: VisitInput, shopper?: string) {
  return transaction((db) => {
    const item = findPublishedItem(input.slug);
    if (!item) throw new RequestError("Вещь не найдена.", 404);

    const existing = db.prepare("SELECT * FROM visits WHERE view_id = ?").get(input.viewId) as VisitRow | undefined;
    if (existing) {
      if (item.id !== existing.item_id || (shopper && shopper !== existing.shopper_id)) {
        throw new RequestError("Переход уже записан.", 409);
      }
      return { visitId: existing.id, shopper: existing.shopper_id };
    }

    const source = input.utm_source ?? "";
    const medium = input.utm_medium ?? "";
    const campaign = input.utm_campaign ?? "";
    const link = source || medium || campaign ? db.prepare(`
      SELECT id FROM partner_links WHERE item_id = ? AND utm_source = ? AND utm_medium = ? AND utm_campaign = ?
        AND (id = ? OR ? IS NULL)
    `).get(item.id, source, medium, campaign, input.ref ?? null, input.ref ?? null) : undefined;

    const visitId = randomUUID();
    const shopperId = shopper ?? randomUUID();
    db.prepare(`
      INSERT INTO visits (id, view_id, shopper_id, item_id, link_id, utm_source, utm_medium, utm_campaign)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(visitId, input.viewId, shopperId, item.id, (link?.id as string | undefined) ?? null, source, medium, campaign);
    return { visitId, shopper: shopperId };
  });
}

function serializeOrder(row: OrderRow): Order {
  const lines = database().prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id")
    .all(row.id) as unknown as LineRow[];
  return {
    id: row.id,
    status: row.status,
    total: row.total,
    ...(row.checkout && { checkout: JSON.parse(row.checkout) as CheckoutDetails }),
    items: lines.map((line) => ({
      id: String(line.id),
      name: line.name,
      image: line.image,
      price: line.price,
      color: line.color,
      inscription: line.inscription,
      quantity: line.quantity,
      selection: line.product_slug ? {
        kind: "product", slug: line.product_slug, size: line.size, visitId: line.visit_id ?? undefined,
        ...(line.lettering && { customization: { color: line.color, lettering: JSON.parse(line.lettering) as Lettering[] } }),
      } : {
        kind: "custom", design: { modelId: line.model_id, size: line.size, color: line.color, inscription: line.inscription },
      },
    })),
  };
}

function accessibleOrder(id: string, shopper?: string, buyerPartnerId?: string) {
  const row = database().prepare(`
    SELECT * FROM orders WHERE id = ? AND (
      buyer_partner_id = ? OR (buyer_partner_id IS NULL AND shopper_id = ?)
    )
  `).get(id, buyerPartnerId ?? null, shopper ?? null) as OrderRow | undefined;
  if (!row) throw new RequestError(orderNotFound, 404);
  return row;
}

export function getOrder(id: string, shopper?: string, buyerPartnerId?: string) {
  return serializeOrder(accessibleOrder(id, shopper, buyerPartnerId));
}

function orderLine({ selection, quantity }: OrderInput["items"][number], shopper: string) {
  if (selection.kind === "custom") {
    const design = selection.design;
    const model = requireModel(design);
    return {
      ...design, ...emptyUtm, quantity, name: model.name, image: model.image, price: model.price,
      productSlug: null, lettering: null, partnerId: null, itemId: null, visitId: null, linkId: null, commission: 0,
    };
  }

  const product = getPublicProduct(selection.slug);
  if (!product || !product.sizes.includes(selection.size)) {
    throw new RequestError("Вещь или размер больше недоступны. Обновите корзину.");
  }

  const customization = selection.customization;
  if (customization && !getModel(product.modelId)?.colors.includes(customization.color)) {
    throw new RequestError("Выбранный цвет недоступен для этой вещи.");
  }

  const item = product.source === "partner" ? findPublishedItem(product.slug)! : null;
  let visit: VisitRow | undefined;
  if (selection.visitId) {
    visit = item ? database().prepare("SELECT * FROM visits WHERE id = ? AND item_id = ? AND shopper_id = ?")
      .get(selection.visitId, item.id, shopper) as VisitRow | undefined : undefined;
    if (!visit) throw new RequestError("Откройте ссылку на вещь заново и обновите её в корзине.");
  }

  return {
    ...emptyUtm, ...visit,
    productSlug: product.slug, name: product.name, image: product.image, price: product.price,
    modelId: product.modelId, size: selection.size, color: customization?.color ?? product.color,
    inscription: customization ? customization.lettering.map(({ text }) => text).join(" · ") : product.inscription,
    lettering: customization ? JSON.stringify(customization.lettering) : null, quantity,
    partnerId: item?.partner_id ?? null, itemId: item?.id ?? null, visitId: visit?.id ?? null,
    linkId: visit?.link_id ?? null, commission: item ? Math.round(product.price * quantity * demoCommissionRate) : 0,
  };
}

export function createOrder(input: OrderInput, shopper?: string, buyerPartnerId?: string) {
  return transaction((db) => {
    const checkoutHash = input.checkout && createHash("sha256").update(JSON.stringify(input.checkout)).digest("hex");
    const requestBody = JSON.stringify(checkoutHash ? { items: input.items, checkoutHash } : input.items);
    // A shopper-only build cannot replay a linked request after rollback.
    const linkedRequestBody = `linked:${requestBody}`;
    const existing = db.prepare("SELECT * FROM orders WHERE request_id = ?").get(input.requestId) as OrderRow | undefined;
    if (existing) {
      const linked = existing.buyer_partner_id !== null;
      if (linked && existing.buyer_partner_id !== buyerPartnerId) {
        throw new RequestError(orderNotFound, 404);
      }
      if (existing.request_body !== (linked ? linkedRequestBody : requestBody)
        || (!linked && shopper && shopper !== existing.shopper_id)) {
        throw new RequestError("Корзина уже изменилась. Обновите оформление и повторите попытку.", 409);
      }
      return {
        order: serializeOrder(existing),
        shopper: linked ? (shopper ?? randomUUID()) : existing.shopper_id,
      };
    }

    const shopperId = shopper ?? randomUUID();
    // Keep an old shopper-only reader from accepting the browser cookie for a linked order.
    const orderShopperId = buyerPartnerId ? randomUUID() : shopperId;
    const lines = input.items.map((line) => orderLine(line, shopperId));
    const checkout: CheckoutDetails | undefined = input.checkout && {
      ...input.checkout,
      deliveryPrice: input.checkout.delivery.method === "courier" ? courierPrice : 0,
      deliveryAddress: input.checkout.delivery.method === "courier" ? input.checkout.delivery.address : pickupPoint.address,
    };
    const total = lines.reduce((sum, line) => sum + line.price * line.quantity, checkout?.deliveryPrice ?? 0);
    const id = randomUUID();
    db.prepare(`
      INSERT INTO orders (id, request_id, request_body, shopper_id, status, total, checkout, buyer_partner_id)
      VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(
      id, input.requestId, buyerPartnerId ? linkedRequestBody : requestBody, orderShopperId,
      total, checkout ? JSON.stringify(checkout) : null, buyerPartnerId ?? null,
    );

    const insertLine = db.prepare(`
      INSERT INTO order_items (order_id, product_slug, model_id, name, image, color, size, inscription, lettering, quantity, price,
        partner_id, partner_item_id, visit_id, link_id, utm_source, utm_medium, utm_campaign, commission)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of lines) {
      insertLine.run(
        id, line.productSlug, line.modelId, line.name, line.image, line.color, line.size, line.inscription, line.lettering,
        line.quantity, line.price, line.partnerId, line.itemId, line.visitId, line.linkId,
        line.utm_source, line.utm_medium, line.utm_campaign, line.commission,
      );
    }

    return { order: getOrder(id, shopperId, buyerPartnerId), shopper: shopperId };
  });
}

export function payOrder(id: string, shopper?: string, buyerPartnerId?: string) {
  return transaction((db) => {
    const row = accessibleOrder(id, shopper, buyerPartnerId);
    if (row.status === "paid") return serializeOrder(row);

    db.prepare("UPDATE orders SET status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    db.prepare(`
      INSERT INTO commissions (order_id, partner_id, amount)
      SELECT order_id, partner_id, SUM(commission) FROM order_items
      WHERE order_id = ? AND partner_id IS NOT NULL
      GROUP BY order_id, partner_id HAVING SUM(commission) > 0
    `).run(id);
    return serializeOrder({ ...row, status: "paid" });
  });
}
