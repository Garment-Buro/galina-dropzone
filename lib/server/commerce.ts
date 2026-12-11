import { createHash, randomUUID } from "node:crypto";
import { getModel } from "@/lib/catalog";
import { courierPrice, pickupPoint, type CheckoutDetails } from "@/lib/checkout";
import {
  demoCommissionRate, type CartDisplay, type CustomerOrder, type FulfillmentStage, type GarmentColor,
  type Lettering, type Order, type OrderInput, type PurchaseFit, type PurchaseSelection, type Size, type Utm, type VisitInput,
} from "@/lib/contracts";
import { requireBatchStock } from "@/lib/server/batches";
import { database, transaction } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { findPublishedItem, getPublicProduct } from "@/lib/server/products";
import { checkoutDetailsSchema, requireModel } from "@/lib/server/validation";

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

type OrderSnapshot = Pick<OrderRow, "id" | "status" | "total" | "checkout">;

interface CustomerOrderRow extends OrderSnapshot {
  createdAt: string | null;
  paidAt: string | null;
  stage: Exclude<FulfillmentStage, "awaiting_payment"> | null;
  stageUpdatedAt: string | null;
  plannedShipAt: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  deliveredAt: string | null;
}

interface LineRow {
  id: number;
  order_id: string;
  product_slug: string | null;
  constructor_design_id: string | null;
  model_id: string;
  name: string;
  image: string;
  color: GarmentColor;
  size: Size;
  inscription: string;
  lettering: string | null;
  fit: string | null;
  quantity: number;
  price: number;
  visit_id: string | null;
}

const emptyUtm: Utm = { utm_source: "", utm_medium: "", utm_campaign: "" };
const orderNotFound = "Тестовый заказ не найден в этом браузере.";
const customerOrderNotFound = "Заказ не найден в личном кабинете.";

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

function linesForOrder(id: string) {
  return database().prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id")
    .all(id) as unknown as LineRow[];
}

function storedCheckout(value: string) {
  try {
    return checkoutDetailsSchema.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}

function serializeOrder(row: OrderSnapshot, lines = linesForOrder(row.id)): Order {
  const checkout = row.checkout ? storedCheckout(row.checkout) : undefined;
  return {
    id: row.id,
    status: row.status,
    total: row.total,
    ...(checkout && { checkout }),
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
        ...(line.constructor_design_id && { constructorDesignId: line.constructor_design_id }),
        ...(line.fit && { fit: JSON.parse(line.fit) as PurchaseFit }),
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

const customerOrderSelect = `
  SELECT o.id, o.status, o.total, o.checkout,
    strftime('%Y-%m-%dT%H:%M:%fZ', o.created_at) AS createdAt,
    strftime('%Y-%m-%dT%H:%M:%fZ', o.paid_at) AS paidAt,
    f.stage, strftime('%Y-%m-%dT%H:%M:%fZ', f.updated_at) AS stageUpdatedAt,
    strftime('%Y-%m-%dT%H:%M:%fZ', f.planned_ship_at) AS plannedShipAt,
    f.tracking_number AS trackingNumber, f.tracking_url AS trackingUrl,
    strftime('%Y-%m-%dT%H:%M:%fZ', f.delivered_at) AS deliveredAt
  FROM orders o LEFT JOIN order_fulfillment f ON f.order_id = o.id
  WHERE o.buyer_partner_id = ?
`;

function safeTrackingUrl(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }
}

function serializeCustomerOrder(row: CustomerOrderRow, lines?: LineRow[]): CustomerOrder {
  const stage = row.stage ?? (row.status === "paid" ? "confirmed" : "awaiting_payment");
  return {
    ...serializeOrder(row, lines),
    createdAt: row.createdAt ?? "",
    paidAt: row.paidAt ?? undefined,
    fulfillment: {
      stage,
      updatedAt: row.stageUpdatedAt ?? row.paidAt ?? row.createdAt ?? undefined,
      plannedShipAt: row.plannedShipAt ?? undefined,
      trackingNumber: row.trackingNumber ?? undefined,
      trackingUrl: safeTrackingUrl(row.trackingUrl),
      deliveredAt: row.deliveredAt ?? undefined,
    },
  };
}

export function getCustomerOrders(ownerId: string): CustomerOrder[] {
  const db = database();
  const rows = db.prepare(`${customerOrderSelect} ORDER BY o.created_at DESC, o.rowid DESC`).all(ownerId) as unknown as CustomerOrderRow[];
  const lines = db.prepare(`
    SELECT i.* FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.buyer_partner_id = ? ORDER BY i.id
  `).all(ownerId) as unknown as LineRow[];
  const byOrder = Map.groupBy(lines, ({ order_id }) => order_id);
  return rows.map((row) => serializeCustomerOrder(row, byOrder.get(row.id) ?? []));
}

export function getCustomerOrder(id: string, ownerId: string): CustomerOrder {
  const row = database().prepare(`${customerOrderSelect} AND o.id = ?`).get(ownerId, id) as CustomerOrderRow | undefined;
  if (!row) throw new RequestError(customerOrderNotFound, 404);
  return serializeCustomerOrder(row);
}

function orderLine({ selection, quantity }: OrderInput["items"][number], shopper?: string) {
  if (selection.kind === "custom") {
    const design = selection.design;
    const model = requireModel(design);
    return {
      ...design, ...emptyUtm, quantity, name: model.name, image: model.image, price: model.price,
      productSlug: null, constructorDesignId: null, lettering: null, fit: null, partnerId: null, itemId: null, visitId: null, linkId: null, commission: 0,
    };
  }

  const product = getPublicProduct(selection.slug);
  if (!product || !product.sizes.includes(selection.size)) {
    throw new RequestError("Вещь или размер больше недоступны. Обновите корзину.");
  }

  if (selection.constructorDesignId && selection.constructorDesignId !== product.constructorDesignId) {
    throw new RequestError("Партнёр обновил вещь. Откройте её заново и обновите корзину.", 409);
  }
  const customization = selection.customization;
  const lettering = customization?.lettering ?? product.lettering;
  if (customization && !(getModel(product.modelId)?.colors ?? [product.color]).includes(customization.color)) {
    throw new RequestError("Выбранный цвет недоступен для этой вещи.");
  }

  const item = product.source === "partner" ? findPublishedItem(product.slug)! : null;
  let visit: VisitRow | undefined;
  if (selection.visitId) {
    visit = item && shopper ? database().prepare("SELECT * FROM visits WHERE id = ? AND item_id = ? AND shopper_id = ?")
      .get(selection.visitId, item.id, shopper) as VisitRow | undefined : undefined;
    if (!visit) throw new RequestError("Откройте ссылку на вещь заново и обновите её в корзине.");
  }

  return {
    ...emptyUtm, ...visit,
    productSlug: product.slug, constructorDesignId: product.constructorDesignId ?? null, name: product.name, image: product.image, price: product.price,
    modelId: product.modelId, size: selection.size, color: customization?.color ?? product.color,
    inscription: lettering ? lettering.map(({ text }) => text).join(" · ") : product.inscription,
    lettering: lettering ? JSON.stringify(lettering) : null, fit: selection.fit ? JSON.stringify(selection.fit) : null, quantity,
    partnerId: item?.partner_id ?? null, itemId: item?.id ?? null, visitId: visit?.id ?? null,
    linkId: visit?.link_id ?? null, commission: item ? Math.round(product.price * quantity * demoCommissionRate) : 0,
  };
}

export function customerConfigurationDisplay(selection: PurchaseSelection): CartDisplay {
  const { name, image, price, color, inscription } = orderLine({ selection, quantity: 1 });
  return { name, image, price, color, inscription };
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
    requireBatchStock(lines);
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
        partner_id, partner_item_id, visit_id, link_id, utm_source, utm_medium, utm_campaign, commission, constructor_design_id, fit)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of lines) {
      insertLine.run(
        id, line.productSlug, line.modelId, line.name, line.image, line.color, line.size, line.inscription, line.lettering,
        line.quantity, line.price, line.partnerId, line.itemId, line.visitId, line.linkId,
        line.utm_source, line.utm_medium, line.utm_campaign, line.commission, line.constructorDesignId, line.fit,
      );
    }

    return { order: getOrder(id, shopperId, buyerPartnerId), shopper: shopperId };
  });
}

export function payOrder(id: string, shopper?: string, buyerPartnerId?: string) {
  return transaction((db) => {
    const row = accessibleOrder(id, shopper, buyerPartnerId);
    if (row.status === "paid") return serializeOrder(row);
    if (db.prepare("SELECT 1 FROM order_fulfillment WHERE order_id = ? AND stage = 'cancelled'").get(id)) {
      throw new RequestError("Заказ отменён. Оплата недоступна.", 409);
    }

    const lines = linesForOrder(id);
    requireBatchStock(lines.map(({ model_id, quantity, name }) => ({ modelId: model_id, quantity, name })));
    db.prepare("UPDATE orders SET status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    db.prepare(`
      INSERT INTO commissions (order_id, partner_id, amount)
      SELECT order_id, partner_id, SUM(commission) FROM order_items
      WHERE order_id = ? AND partner_id IS NOT NULL
      GROUP BY order_id, partner_id HAVING SUM(commission) > 0
    `).run(id);
    return serializeOrder({ ...row, status: "paid" }, lines);
  });
}
