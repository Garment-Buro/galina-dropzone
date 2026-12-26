import { sampleForOrder } from "./partner-release";
import { checkFitLength } from "./fit-guide";
import { isDeepStrictEqual } from "node:util";
import { unpackFields } from "./design-render";
import { prepareRender } from "./design-previews";
import { updateFulfillment } from "./fulfillment";
import { buyerOrderEvents } from "./order-events";
import { addPartnerSaleNotification } from "./notifications";
import { checkProductionFiles, prepareUnits } from "./unit-spec";
import { currentConstructorDesign } from "./partner-constructor";
import { designDocument } from "./products";
import { createHash, randomUUID } from "node:crypto";
import { getModel } from "@/lib/catalog";
import { defaultLettering } from "@/lib/lettering-options";
import { confirmDelivery } from "@/lib/server/cdek";
import { checkoutStore } from "@/lib/server/checkout-store";
import { rememberCheckout } from "@/lib/server/customer";
import {
  type CartDisplay, type CustomerOrder, type FulfillmentStage, type GarmentColor,
  type Lettering, type Order, type OrderInput, type PurchaseFit, type PurchaseSelection, type Size, type Utm, type VisitInput,
} from "@/lib/contracts";
import { requireBatchStock, reservationMinutes, activeOrder } from "@/lib/server/batches";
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
  carrierStatus: string | null;
  refunded: number | null;
  refundPending: number | null;
  paymentHeld: number;
  paymentReview: number | null;
  reservationExpired: number;
  trackingUrl: string | null;
  deliveredAt: string | null;
}

interface LineRow {
  id: number;
  order_id: string;
  product_slug: string | null;
  partner_item_id: string | null;
  constructor_design_id: string | null;
  model_id: string;
  name: string;
  image: string;
  color: GarmentColor;
  size: Size;
  inscription: string;
  lettering: string | null;
  fit: string | null;
  design_fields: string | null;
  sample: number;
  quantity: number;
  price: number;
  visit_id: string | null;
}

const emptyUtm: Utm = { utm_source: "", utm_medium: "", utm_campaign: "" };
const orderNotFound = "Заказ не найден в этом аккаунте.";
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
  const sampleItemId = lines.some(line => line.sample)
    ? database().prepare("SELECT item_id FROM sample_orders WHERE order_id=?").get(row.id)?.item_id : undefined;
  return {
    id: row.id,
    status: row.status,
    total: row.total,
    ...(checkout && { checkout }),
    ...(typeof sampleItemId === "string" && { sampleItemId }),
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
        ...(line.sample && {sample:true}),
        ...(line.design_fields && {customization:{color:line.color,lettering:[],...unpackFields(JSON.parse(line.design_fields))}}),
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
    c.message AS carrierStatus,
    (SELECT SUM(r.amount) FROM checkout_refunds r WHERE r.order_id=o.id AND r.status='succeeded') AS refunded,
    (SELECT SUM(r.amount) FROM checkout_refunds r WHERE r.order_id=o.id AND r.status='pending') AS refundPending,
    EXISTS(SELECT 1 FROM checkout_holds h WHERE h.order_id=o.id) AS paymentHeld,
    (p.status='attention') AS paymentReview,
    (o.status='pending' AND o.created_at <= datetime('now','-${reservationMinutes} minutes')) AS reservationExpired,
    strftime('%Y-%m-%dT%H:%M:%fZ', f.delivered_at) AS deliveredAt
  FROM orders o LEFT JOIN order_fulfillment f ON f.order_id = o.id
    LEFT JOIN checkout_carrier_status c ON c.order_id=o.id
    LEFT JOIN checkout_payments p ON p.order_id=o.id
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
      carrierStatus: row.carrierStatus ?? undefined,
      refunded: row.refunded ?? undefined,
      refundPending: row.refundPending ?? undefined,
      paymentReview: Boolean(row.paymentReview),
      paymentHeld: Boolean(row.paymentHeld),
      reservationExpired: !row.paymentHeld && Boolean(row.reservationExpired),
      trackingUrl: safeTrackingUrl(row.trackingUrl),
      deliveredAt: row.deliveredAt ?? undefined,
    },
  };
}

export function getCustomerOrders(ownerId: string): CustomerOrder[] {
  const db = checkoutStore();
  const rows = db.prepare(`${customerOrderSelect} ORDER BY o.created_at DESC, o.rowid DESC`).all(ownerId) as unknown as CustomerOrderRow[];
  const lines = db.prepare(`
    SELECT i.* FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.buyer_partner_id = ? ORDER BY i.id
  `).all(ownerId) as unknown as LineRow[];
  const byOrder = Map.groupBy(lines, ({ order_id }) => order_id);
  const events = buyerOrderEvents(db, ownerId);
  return rows.map((row) => {
    const order = serializeCustomerOrder(row, byOrder.get(row.id) ?? []);
    order.fulfillment.events = events.get(row.id);
    return order;
  });
}

export function getCustomerOrder(id: string, ownerId: string): CustomerOrder {
  const row = checkoutStore().prepare(`${customerOrderSelect} AND o.id = ?`).get(ownerId, id) as CustomerOrderRow | undefined;
  if (!row) throw new RequestError(customerOrderNotFound, 404);
  const order = serializeCustomerOrder(row);
  order.fulfillment.events = buyerOrderEvents(database(), ownerId, id).get(id);
  return order;
}

// Before the editable-field model, a customer could add lettering directly
// to a catalog item. Allow their own existing wardrobe entries unchanged.
function savedLettering(owner: string | undefined, slug: string, lettering: Lettering[]) {
  if (!owner) return false;
  const stored = database().prepare(`SELECT selection FROM customer_configurations WHERE owner_id=?
    AND (json_extract(selection, '$.slug')=? OR json_extract(selection, '$.design.modelId')=?)`).iterate(owner, slug, slug);
  for (const row of stored) {
    const saved: PurchaseSelection = JSON.parse(String(row.selection));
    // Older standalone designs stored a single string. Match the exact layer
    // that the product page reconstructs from that string and original fabric.
    const layers = saved.kind === "custom"
      ? [defaultLettering(saved.design.modelId, saved.design.inscription, saved.design.color)]
      : saved.customization?.lettering;
    if (isDeepStrictEqual(layers, lettering)) return true;
  }
  return false;
}

function orderLine({ selection, quantity }: OrderInput["items"][number], shopper?: string, buyerPartnerId?:string, retain=false) {
  if (selection.kind === "custom") {
    const design = selection.design;
    const model = requireModel(design);
    return {
      ...design, ...emptyUtm, quantity, fields:null, sample:null, name: model.name, image: model.image, price: model.price,
      productSlug: null, constructorDesignId: null, lettering: null, fit: null, partnerId: null, itemId: null, visitId: null, linkId: null, unitCost: null, commission: 0,
    };
  }

  const sample = selection.sample ? sampleForOrder(selection,buyerPartnerId) : null;
  const product = sample?.product ?? getPublicProduct(selection.slug);
  if (!product || !product.sizes.includes(selection.size)) {
    throw new RequestError("Вещь или размер больше недоступны. Обновите корзину.");
  }

  if (selection.constructorDesignId !== product.constructorDesignId) {
    throw new RequestError("Партнёр обновил вещь. Откройте её заново и обновите корзину.", 409);
  }
  checkFitLength(selection.size, selection.fit, product.fitGuide);
  const customization = selection.customization;
  const lettering = customization?.lettering.length ? customization.lettering : product.lettering;
  if (customization && !(getModel(product.modelId)?.colors ?? [product.color]).includes(customization.color)) {
    throw new RequestError("Выбранный цвет недоступен для этой вещи.");
  }

  if ((product.source === "partner" && customization && customization.color !== product.color)
      || (customization?.lettering.length && (product.source !== "catalog"
          || !savedLettering(buyerPartnerId, product.slug, customization.lettering)))
      || (!product.constructorDesignId && (Object.keys(customization?.fields ?? {}).length
          || Object.keys(customization?.fieldStyles ?? {}).length)))
    throw new RequestError("Изменить можно только поля, которые открыл автор.");
  const render = product.constructorDesignId
    ? prepareRender(product,selection.size,customization?.fields,Boolean(sample),retain,selection.fit,customization?.fieldStyles) : undefined;
  const fit = sample && product.constructorDesignId
    ? designDocument(product.constructorDesignId).customization.fit : selection.fit;
  const item = product.source === "partner" && !sample ? findPublishedItem(product.slug)! : null;
  // Older catalogue items without a custom selling price have no markup.
  const unitCost = item ? currentConstructorDesign(item.id)?.price ?? getModel(item.model_id)?.price : null;
  if (unitCost === undefined || (unitCost !== null && (unitCost <= 0 || unitCost > product.price))) {
    throw new RequestError("Проверьте цену вещи. Обновите корзину.", 409);
  }
  let visit: VisitRow | undefined;
  if (selection.visitId) {
    visit = item && shopper ? database().prepare("SELECT * FROM visits WHERE id = ? AND item_id = ? AND shopper_id = ?")
      .get(selection.visitId, item.id, shopper) as VisitRow | undefined : undefined;
    if (!visit) throw new RequestError("Откройте ссылку на вещь заново и обновите её в корзине.");
  }

  return {
    ...emptyUtm, ...visit,
    sample, fields:render ? JSON.stringify(render.fields) : null,
    productSlug: product.slug, constructorDesignId: product.constructorDesignId ?? null,
    name:(sample ? "Образец · " : "")+product.name,
    image:render ? render[product.coverSide ?? "front"] : product.image, price: sample?.samplePrice ?? product.price,
    modelId: product.modelId, size: selection.size, color: customization?.color ?? product.color,
    inscription: render ? Object.values(unpackFields(render.fields).fields).join(" · ") : lettering ? lettering.map(({ text }) => text).join(" · ") : product.inscription,
    lettering: lettering?.length && !render ? JSON.stringify(lettering) : null, fit: fit ? JSON.stringify(fit) : null, quantity,
    partnerId: item?.partner_id ?? null, itemId: item?.id ?? null, visitId: visit?.id ?? null,
    linkId: visit?.link_id ?? null, unitCost, commission: unitCost === null ? 0 : (product.price - unitCost) * quantity,
  };
}

export function customerConfigurationDisplay(selection: PurchaseSelection, owner?: string): CartDisplay {
  const { name, image, price, color, inscription } = orderLine({ selection, quantity: 1 },undefined,owner,true);
  return { name, image, price, color, inscription };
}

export function quoteOrderLines(items: OrderInput["items"], shopper?: string, buyerPartnerId?: string, retain=false) {
  if (items.some(line=>line.selection.kind==="product" && line.selection.sample) && (items.length!==1 || items[0].quantity!==1))
    throw new RequestError("Оформи один образец отдельным заказом.");
  return items.map(line => orderLine(line, shopper,buyerPartnerId,retain));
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
    const lines = quoteOrderLines(input.items,shopperId,buyerPartnerId,true);
    requireBatchStock(lines);
    const checkout = input.checkout && confirmDelivery(input.checkout, lines);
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
        partner_id, partner_item_id, visit_id, link_id, utm_source, utm_medium, utm_campaign, commission, constructor_design_id, fit, design_fields, sample, unit_cost)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of lines) {
      insertLine.run(
        id, line.productSlug, line.modelId, line.name, line.image, line.color, line.size, line.inscription, line.lettering,
        line.quantity, line.price, line.partnerId, line.itemId, line.visitId, line.linkId,
        line.utm_source, line.utm_medium, line.utm_campaign, line.commission, line.constructorDesignId, line.fit, line.fields, line.sample ? 1 : 0, line.unitCost,
      );
      if (line.sample) db.prepare("INSERT INTO sample_orders(order_id,item_id,revision) VALUES(?,?,?)")
        .run(id,line.sample.id,line.sample.revision);
    }

    if (checkout?.mode === "live") checkProductionFiles(db, id);
    if (checkout && buyerPartnerId) rememberCheckout(db, buyerPartnerId, checkout);
    return { order: getOrder(id, shopperId, buyerPartnerId), shopper: shopperId };
  });
}

export function payOrder(id: string, shopper?: string, buyerPartnerId?: string, acceptLate=false) {
  return transaction((db) => {
    const row = accessibleOrder(id, shopper, buyerPartnerId);
    if (row.status === "paid") return serializeOrder(row);
    if (db.prepare("SELECT 1 FROM order_fulfillment WHERE order_id = ? AND stage = 'cancelled'").get(id)) {
      throw new RequestError("Заказ отменён. Оплата недоступна.", 409);
    }

    const lines = linesForOrder(id);
    if (!acceptLate && db.prepare(`SELECT 1 FROM orders WHERE id=? AND created_at<=datetime('now','-${reservationMinutes} minutes')`).get(id))
      throw new RequestError("Резерв истёк. Оформи новый заказ.",409);
    if (db.prepare(`SELECT 1 FROM sample_orders a JOIN sample_orders b ON a.item_id=b.item_id AND a.revision=b.revision
        JOIN orders o ON b.order_id=o.id LEFT JOIN order_fulfillment f ON f.order_id=o.id
        WHERE a.order_id=? AND b.order_id<>a.order_id AND ${activeOrder}`).get(id))
      throw new RequestError("Другой образец этой версии уже в работе.",409);
    requireBatchStock(lines.map(({ model_id, partner_item_id, quantity, name,size,color }) => ({ modelId: model_id, itemId: partner_item_id, quantity, name,size,color })),id);
    db.prepare("UPDATE orders SET status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    db.prepare(`
      INSERT INTO commissions (order_id, partner_id, amount)
      SELECT order_id, partner_id, SUM(commission) FROM order_items
      WHERE order_id = ? AND partner_id IS NOT NULL
      GROUP BY order_id, partner_id HAVING SUM(commission) > 0
    `).run(id);
    const soldItems = db.prepare(`SELECT partner_id,MIN(name) AS name FROM order_items
      WHERE order_id=? AND partner_id IS NOT NULL GROUP BY partner_id`).all(id) as { partner_id: string; name: string }[];
    for (const item of soldItems) addPartnerSaleNotification(db, item.partner_id, id, item.name);
    updateFulfillment(db,id,"confirmed",{actor:"payment"});
    if (db.prepare("DELETE FROM checkout_holds WHERE order_id=? AND action='capture'").run(id).changes) {
      db.prepare("UPDATE checkout_payments SET status='paid',detail=NULL,checked_at=? WHERE order_id=?").run(Date.now(), id);
    } else prepareUnits(db,id);
    return serializeOrder({ ...row, status: "paid" }, lines);
  });
}
