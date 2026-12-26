import type { DatabaseSync } from "node:sqlite";
import type { CheckoutMode } from "@/lib/checkout";
import { database } from "./db";
import { RequestError } from "./errors";

export function checkoutMode(): CheckoutMode {
  const mode = process.env.DROPZONE_CHECKOUT_MODE ?? "demo";
  if (mode === "demo" || mode === "sandbox" || mode === "live") return mode;
  throw new RequestError("Проверьте конфигурацию оформления заказов.", 503);
}

// A test checkout may request contracted rates without enabling real payments
// or carrier operations on test orders. Never promote sandbox credentials.
export function cdekMode(): CheckoutMode {
  const mode = checkoutMode();
  return mode === "demo" && process.env.DROPZONE_CDEK_LIVE_QUOTES === "1" ? "live" : mode;
}

const ready = new WeakSet<DatabaseSync>();
export function checkoutStore(db = database()) {
  if (ready.has(db)) return db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS checkout_contacts (
      owner_id TEXT PRIMARY KEY REFERENCES partners(identity_id),
      name TEXT NOT NULL, phone TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_destinations (
      address_id TEXT PRIMARY KEY REFERENCES customer_addresses(id) ON DELETE CASCADE,
      destination TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_cities (
      mode TEXT NOT NULL, code INTEGER NOT NULL, details TEXT NOT NULL,
      PRIMARY KEY(mode, code)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_directories (
      mode TEXT NOT NULL, city_code INTEGER NOT NULL, points TEXT NOT NULL,
      updated_at INTEGER NOT NULL, PRIMARY KEY(mode, city_code)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_quotes (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL, details TEXT NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS checkout_quotes_expiry ON checkout_quotes(expires_at);
    CREATE TABLE IF NOT EXISTS checkout_payments (
      order_id TEXT PRIMARY KEY REFERENCES orders(id), provider_id TEXT UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL,
      request TEXT NOT NULL, detail TEXT, created_at INTEGER NOT NULL, checked_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_refunds (
      operation_id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), provider_id TEXT UNIQUE,
      amount INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS checkout_refunds_order ON checkout_refunds(order_id);
    CREATE TABLE IF NOT EXISTS checkout_shipments (
      order_id TEXT PRIMARY KEY REFERENCES orders(id), provider_id TEXT UNIQUE,
      status TEXT NOT NULL, tracking_number TEXT UNIQUE, detail TEXT, carrier_at INTEGER, print_id TEXT, updated_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_carrier_status (
      order_id TEXT PRIMARY KEY REFERENCES orders(id), message TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_cancellations (
      order_id TEXT PRIMARY KEY REFERENCES orders(id), operation_id TEXT UNIQUE NOT NULL, actor TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS checkout_history (
      id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
      actor TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE INDEX IF NOT EXISTS checkout_history_order ON checkout_history(order_id);
    CREATE TRIGGER IF NOT EXISTS checkout_payment_audit AFTER UPDATE ON checkout_payments
    WHEN NEW.status<>OLD.status OR NEW.provider_id IS NOT OLD.provider_id BEGIN
      INSERT INTO checkout_history(order_id,actor,action)
      VALUES(NEW.order_id,'ЮKassa','Платёж · ' || NEW.status || ' · ' || COALESCE(NEW.provider_id,''));
    END;
    CREATE TRIGGER IF NOT EXISTS checkout_refund_audit AFTER UPDATE ON checkout_refunds
    WHEN NEW.status<>OLD.status OR NEW.provider_id IS NOT OLD.provider_id BEGIN
      INSERT INTO checkout_history(order_id,actor,action)
      VALUES(NEW.order_id,'Возврат',NEW.amount || ' ₽ · ' || NEW.status || ' · ' || COALESCE(NEW.provider_id,''));
    END;
  `);
  // DDL executed inside a caller's transaction can roll back along with the order.
  if (!db.isTransaction) ready.add(db);
  return db;
}

export function checkoutSetting(name: string) {
  const value = process.env["DROPZONE_" + name]?.trim();
  if (!value) throw new RequestError("Интеграция временно недоступна. Обратитесь в поддержку.", 503);
  return value;
}

export function checkoutInt(name: string, fallback?: number) {
  const value = Number(process.env["DROPZONE_" + name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) throw new RequestError("Интеграция временно недоступна.", 503);
  return value;
}

export function providerUrl(provider: "CDEK" | "YOOKASSA") {
  const mode = provider === "CDEK" ? cdekMode() : checkoutMode();
  if (mode === "demo") throw new RequestError("В деморежиме внешние операции отключены.", 409);
  const local = process.env["DROPZONE_" + provider + "_TEST_API"];
  if (mode === "sandbox" && local && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(local)) return local;
  if (provider === "YOOKASSA") return "https://api.yookassa.ru/v3";
  return mode === "sandbox" ? "https://api.edu.cdek.ru/v2" : "https://api.cdek.ru/v2";
}

export async function providerRequest(url: string, init: RequestInit, maxBytes = 2 * 1024 * 1024) {
  // Do not forward credentials to redirects or expose raw provider errors to shoppers.
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000), redirect: "error", cache: "no-store" });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error();
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new Error(); }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } catch {
    throw new RequestError("Нет подтверждения от сервиса. Попробуйте проверить статус позднее.", 502);
  }
}

export function parseProvider(buffer: Buffer): unknown {
  try { return JSON.parse(buffer.toString()); }
  catch { throw new RequestError("Сервис вернул неполные данные. Повторите проверку позже.", 502); }
}
