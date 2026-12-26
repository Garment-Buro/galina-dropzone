import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CheckoutDetails } from "@/lib/checkout";
import { checkoutMode, checkoutStore } from "@/lib/server/checkout-store";
import type {
  CustomerAddress, CustomerAddressInput, CustomerConfiguration, CustomerPaymentChange, CustomerSettings, CustomerPreferences, PurchaseSelection,
} from "@/lib/contracts";
import { customerConfigurationDisplay } from "@/lib/server/commerce";
import { database, transaction } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";

type PreferenceRow = {
  preferred_payment: CustomerPreferences["preferredPayment"];
  order_notifications: 0 | 1;
};
type ConfigurationRow = Omit<CustomerConfiguration, "selection"> & { selection: string };

function readSettings(db: DatabaseSync, ownerId: string): CustomerSettings {
  checkoutStore(db);
  const rows = db.prepare(`SELECT a.id, a.label, a.address, d.destination FROM customer_addresses a
    LEFT JOIN checkout_destinations d ON d.address_id = a.id WHERE a.owner_id = ? ORDER BY a.rowid`)
    .all(ownerId) as unknown as (Omit<CustomerAddress, "destination"> & { destination: string | null })[];
  const addresses = rows.map(({ destination, ...address }) => destination
    ? { ...address, destination: JSON.parse(destination) as CustomerAddress["destination"] } : address);
  const contact = db.prepare(`SELECT name,phone FROM checkout_contacts WHERE owner_id=?
    UNION ALL SELECT name,'' AS phone FROM partner_credentials WHERE partner_id=? AND trim(name)<>'' LIMIT 1`)
    .get(ownerId, ownerId) as CustomerSettings["contact"];
  const preferences = db.prepare("SELECT preferred_payment, order_notifications FROM customer_preferences WHERE owner_id = ?")
    .get(ownerId) as PreferenceRow | undefined;
  const methods = db.prepare("SELECT method FROM customer_payment_methods WHERE owner_id = ? ORDER BY rowid")
    .all(ownerId) as { method: CustomerSettings["savedPaymentMethods"][number] }[];
  return {
    addresses,
    contact,
    ...(checkoutMode() === "live"
      ? { paymentWidget: true, savedPaymentMethods: [], preferredPayment: null }
      : { savedPaymentMethods: methods.map(({ method }) => method), preferredPayment: preferences?.preferred_payment ?? null }),
    orderNotifications: preferences ? Boolean(preferences.order_notifications) : true,
  };
}

// Keep the recipient snapshot on the order even for a gift. Only the owner's
// own details are eligible for automatic completion of their address book.
export function rememberCheckout(db: DatabaseSync, ownerId: string, checkout: CheckoutDetails) {
  // Respect an explicit opt-out from clients running the previous checkout.
  if (checkout.remember === false) return;
  checkoutStore(db);
  db.prepare("INSERT OR IGNORE INTO customer_payment_methods (owner_id, method) VALUES (?, ?)").run(ownerId, checkout.payment);
  db.prepare(`INSERT INTO customer_preferences(owner_id, preferred_payment) VALUES (?, ?)
    ON CONFLICT(owner_id) DO UPDATE SET preferred_payment = COALESCE(preferred_payment, excluded.preferred_payment)`)
    .run(ownerId, checkout.payment);
  if (checkout.anotherRecipient) return;
  db.prepare(`INSERT OR IGNORE INTO checkout_contacts(owner_id,name,phone)
    VALUES(?, COALESCE((SELECT NULLIF(trim(name),'') FROM partner_credentials WHERE partner_id=?),?), ?)`)
    .run(ownerId, ownerId, checkout.recipient.name, checkout.recipient.phone);
  const address = checkout.deliveryAddress;
  const { city, delivery } = checkout;
  const pointCode = delivery.method === "pickup" ? delivery.pointCode : null;
  const street = delivery.method === "courier" ? delivery.address : null;
  // Several offices can share a building, including one used for courier delivery.
  const entries = db.prepare(`SELECT a.id, a.label, json_extract(d.destination, '$.city.code') AS city,
      json_extract(d.destination, '$.pointCode') AS point, json_extract(d.destination, '$.street') AS street
    FROM customer_addresses a LEFT JOIN checkout_destinations d ON d.address_id=a.id
    WHERE a.owner_id=? AND a.address=?`).all(ownerId, address);
  if (entries.some(row => row.city === city?.code && row.point === (pointCode ?? null) && row.street === street)) return;
  const manual = delivery.method === "courier" && entries.find(row => row.city === null);
  const id = manual ? manual.id : randomUUID();
  if (!manual) {
    const base = (delivery.method === "pickup" ? `СДЭК · ${pointCode ? pointCode + " · " : ""}` : "") + (city?.city ?? "Адрес доставки");
    const labels = new Set(entries.map(row => row.label));
    let label = base.slice(0, 60);
    for (let i = 2; labels.has(label); i++) {
      const suffix = " · " + i;
      label = base.slice(0, 60 - suffix.length) + suffix;
    }
    db.prepare("INSERT INTO customer_addresses (id, owner_id, label, address) VALUES (?, ?, ?, ?)")
      .run(id, ownerId, label, address);
  }
  if (city) db.prepare("INSERT INTO checkout_destinations(address_id,destination) VALUES(?,?)").run(
    id, JSON.stringify({ city, ...(delivery.method === "pickup" ? { pointCode } : { street }) }));
}

export function getCustomerSettings(ownerId: string) {
  return readSettings(database(), ownerId);
}

export function saveCustomerAddress(ownerId: string, { id, label, address }: CustomerAddressInput) {
  return transaction((db) => {
    if (id) {
      const current = db.prepare("SELECT id FROM customer_addresses WHERE owner_id = ? AND id = ?").get(ownerId, id);
      if (!current) throw new RequestError("Адрес не найден.", 404);

      const duplicate = db.prepare("SELECT id FROM customer_addresses WHERE owner_id = ? AND label = ? AND address = ? AND id <> ?")
        .get(ownerId, label, address, id);
      if (duplicate) throw new RequestError("Такой адрес уже сохранён.", 409);

      // Editing free text invalidates the previously verified carrier endpoint.
      checkoutStore(db).prepare(`DELETE FROM checkout_destinations WHERE address_id=? AND EXISTS
        (SELECT 1 FROM customer_addresses WHERE id=? AND address<>?)`).run(id,id,address);
      db.prepare("UPDATE customer_addresses SET label = ?, address = ? WHERE owner_id = ? AND id = ?")
        .run(label, address, ownerId, id);
    } else {
      db.prepare(`
        INSERT INTO customer_addresses (id, owner_id, label, address) VALUES (?, ?, ?, ?)
        ON CONFLICT (owner_id, label, address) DO NOTHING
      `).run(randomUUID(), ownerId, label, address);
    }
    return readSettings(db, ownerId);
  });
}

export function deleteCustomerAddress(ownerId: string, id: string) {
  return transaction((db) => {
    db.prepare("DELETE FROM customer_addresses WHERE owner_id = ? AND id = ?").run(ownerId, id);
    return readSettings(db, ownerId);
  });
}

function savePreferences(db: DatabaseSync, ownerId: string, { preferredPayment, orderNotifications }: CustomerPreferences) {
  if (!orderNotifications) {
    db.prepare(`UPDATE fulfillment_mail SET state='skipped' WHERE state IN ('pending','retry')
      AND event_id IN (SELECT h.id FROM fulfillment_history h JOIN orders o ON h.order_id=o.id
        WHERE o.buyer_partner_id=?)`).run(ownerId);
  }
  db.prepare(`
    INSERT INTO customer_preferences (owner_id, preferred_payment, order_notifications) VALUES (?, ?, ?)
    ON CONFLICT (owner_id) DO UPDATE SET
      preferred_payment = excluded.preferred_payment,
      order_notifications = excluded.order_notifications
  `).run(ownerId, preferredPayment, Number(orderNotifications));
}

export function updateCustomerPreferences(ownerId: string, input: Partial<CustomerPreferences>) {
  return transaction((db) => {
    const current = readSettings(db, ownerId);
    if (input.preferredPayment) {
      db.prepare("INSERT OR IGNORE INTO customer_payment_methods (owner_id, method) VALUES (?, ?)")
        .run(ownerId, input.preferredPayment);
    }
    savePreferences(db, ownerId, {
      preferredPayment: input.preferredPayment === undefined ? current.preferredPayment : input.preferredPayment,
      orderNotifications: input.orderNotifications ?? current.orderNotifications,
    });
    return readSettings(db, ownerId);
  });
}

export function changeCustomerPaymentMethod(ownerId: string, change: CustomerPaymentChange) {
  return transaction((db) => {
    const current = readSettings(db, ownerId);
    const removing = change.action === "delete" ? change.method : change.previousMethod;
    if (removing && (change.action === "delete" || removing !== change.method)) {
      db.prepare("DELETE FROM customer_payment_methods WHERE owner_id = ? AND method = ?").run(ownerId, removing);
    }
    if (change.action === "save") {
      db.prepare("INSERT OR IGNORE INTO customer_payment_methods (owner_id, method) VALUES (?, ?)")
        .run(ownerId, change.method);
    }
    const preferredPayment = change.action === "save" && change.preferred ? change.method
      : current.preferredPayment === removing ? null : current.preferredPayment;
    savePreferences(db, ownerId, { preferredPayment, orderNotifications: current.orderNotifications });
    return readSettings(db, ownerId);
  });
}

const configurationSelect = `
  SELECT id, selection, name, image, price, color, inscription,
    strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS createdAt
  FROM customer_configurations WHERE owner_id = ?
`;

function serializeConfiguration(row: ConfigurationRow): CustomerConfiguration {
  return { ...row, selection: JSON.parse(row.selection) as PurchaseSelection };
}

export function getCustomerConfigurations(ownerId: string) {
  const rows = database().prepare(`${configurationSelect} ORDER BY created_at DESC, rowid DESC`)
    .all(ownerId) as unknown as ConfigurationRow[];
  return rows.map(serializeConfiguration);
}

export function getCustomerConfiguration(ownerId: string, id: string) {
  const row = database().prepare(`${configurationSelect} AND id = ?`).get(ownerId, id) as ConfigurationRow | undefined;
  if (!row) throw new RequestError("Конфигурация не найдена.", 404);
  return serializeConfiguration(row);
}

export function saveCustomerConfiguration(ownerId: string, selection: PurchaseSelection, id?: string) {
  return transaction((db) => {
    // A referral visit belongs to its original browser. A saved design can be opened on any device.
    const savedSelection: PurchaseSelection = selection.kind === "product"
      ? { kind: "product", slug: selection.slug, size: selection.size, fit: selection.fit, customization: selection.customization, constructorDesignId: selection.constructorDesignId }
      : selection;
    const serialized = JSON.stringify(savedSelection);
    const display = customerConfigurationDisplay(savedSelection, ownerId);
    const duplicate = db.prepare(`${configurationSelect} AND selection = ?`).get(ownerId, serialized) as ConfigurationRow | undefined;
    if (id) {
      getCustomerConfiguration(ownerId, id);
      if (duplicate && duplicate.id !== id) throw new RequestError("Такая конфигурация уже сохранена.", 409);
      db.prepare(`
        UPDATE customer_configurations SET selection = ?, name = ?, image = ?, price = ?, color = ?, inscription = ?
        WHERE owner_id = ? AND id = ?
      `).run(serialized, display.name, display.image, display.price, display.color, display.inscription, ownerId, id);
      return getCustomerConfiguration(ownerId, id);
    }

    if (duplicate) return serializeConfiguration(duplicate);
    const newId = randomUUID();
    db.prepare(`
      INSERT INTO customer_configurations (id, owner_id, selection, name, image, price, color, inscription)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(newId, ownerId, serialized, display.name, display.image, display.price, display.color, display.inscription);
    return getCustomerConfiguration(ownerId, newId);
  });
}

export function deleteCustomerConfiguration(ownerId: string, id: string) {
  database().prepare("DELETE FROM customer_configurations WHERE owner_id = ? AND id = ?").run(ownerId, id);
}
