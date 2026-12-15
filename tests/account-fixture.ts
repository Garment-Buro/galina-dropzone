import type { BrowserContext } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

// Opt in explicitly. The seeded users, order and CRM session must only touch an
// isolated pilot database; ordinary browser runs use no database credentials.
export const baseURL = process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000";
export const isolated = process.env.DROPZONE_TEST_DATABASE;

export function openTestDb() {
  if (!isolated || new URL(baseURL).hostname !== "127.0.0.1" || !/(?:qa|test)[\w-]*\.sqlite$/.test(resolve(isolated))) {
    throw new Error("Для теста нужна отдельная локальная база qa*.sqlite или test*.sqlite");
  }
  const db = new DatabaseSync(isolated);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
  return db;
}

export async function fixture(db: DatabaseSync, context: BrowserContext) {
  const identity = randomUUID();
  const order = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const userId = Number(db.prepare(`INSERT INTO partners(identity_id, verification_method, tax_status, offer_accepted_at,
    data_accepted_at, parent_consent, self_employed_verified, verified_email, display_name, avatar_id)
    VALUES (?, '', '', '', '', 0, 0, ?, 'Тестовый пользователь', 'hoodie')`).run(identity, identity + "@example.test").lastInsertRowid);
  db.prepare("INSERT INTO partner_sessions(token_digest,partner_id,expires_at) VALUES(?,?,?)")
    .run(createHash("sha256").update(token).digest("hex"), identity, Date.now() + 120000);
  db.prepare(`INSERT INTO orders(id,request_id,request_body,shopper_id,status,total,buyer_partner_id)
    VALUES (?,?, '{}',?,'pending',100,?)`).run(order, randomUUID(), randomUUID(), identity);
  await context.addCookies([{ url: baseURL, name: "dropzone_partner", value: token }]);
  return {
    order, userId, identity,
    dispose() {
      if (db.prepare("SELECT name FROM sqlite_master WHERE name='support_tickets'").get()) {
        for (const table of ["support_attachments", "support_messages"]) {
          db.prepare(`DELETE FROM ${table} WHERE ticket_id IN (SELECT id FROM support_tickets WHERE owner_id=?)`).run(identity);
        }
        db.prepare("DELETE FROM support_tickets WHERE owner_id=?").run(identity);
      }
      db.prepare("DELETE FROM customer_configurations WHERE owner_id=?").run(identity);
      db.prepare("DELETE FROM orders WHERE id=?").run(order);
      db.prepare("DELETE FROM partner_sessions WHERE partner_id=?").run(identity);
      db.prepare("DELETE FROM partners WHERE identity_id=?").run(identity);
      db.close();
    },
  };
}

