import { installPilotTables } from "./pilot-db";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

declare global {
  var galinaDropzoneDatabase: DatabaseSync | undefined;
}

export function database() {
  if (globalThis.galinaDropzoneDatabase) return globalThis.galinaDropzoneDatabase;

  const path = resolve(/* turbopackIgnore: true */ process.env.DROPZONE_DB_PATH ?? ".data/dropzone.sqlite");
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);

  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS partners (
        identity_id TEXT PRIMARY KEY,
        verification_method TEXT NOT NULL,
        tax_status TEXT NOT NULL,
        offer_accepted_at TEXT NOT NULL,
        data_accepted_at TEXT NOT NULL,
        parent_consent INTEGER NOT NULL,
        self_employed_verified INTEGER NOT NULL,
        payout_last4 TEXT,
        verified_email TEXT,
        display_name TEXT,
        avatar_id TEXT
      ) STRICT;

      CREATE TABLE IF NOT EXISTS partner_credentials (
        partner_id TEXT PRIMARY KEY REFERENCES partners(identity_id),
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        birth_date TEXT NOT NULL,
        password_hash TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS partner_tax_details (
        partner_id TEXT PRIMARY KEY REFERENCES partners(identity_id) ON DELETE CASCADE,
        inn TEXT NOT NULL,
        ogrnip TEXT
      ) STRICT;

      CREATE TABLE IF NOT EXISTS partner_payout_accounts (
        id TEXT PRIMARY KEY,
        partner_id TEXT NOT NULL REFERENCES partners(identity_id),
        last4 TEXT NOT NULL CHECK (last4 GLOB '[0-9][0-9][0-9][0-9]'),
        is_primary INTEGER NOT NULL CHECK (is_primary IN (0, 1))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS partner_payout_accounts_owner ON partner_payout_accounts(partner_id);
      CREATE UNIQUE INDEX IF NOT EXISTS partner_payout_accounts_primary ON partner_payout_accounts(partner_id) WHERE is_primary = 1;

      CREATE TABLE IF NOT EXISTS partner_sessions (
        token_digest TEXT PRIMARY KEY,
        partner_id TEXT NOT NULL REFERENCES partners(identity_id),
        expires_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS partner_signatures (
        challenge_id TEXT PRIMARY KEY,
        partner_id TEXT NOT NULL REFERENCES partners(identity_id) ON DELETE CASCADE,
        phone TEXT NOT NULL,
        accepted_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS signatures_by_partner ON partner_signatures(partner_id, accepted_at);

      CREATE TABLE IF NOT EXISTS partner_signature_records (
        challenge_id TEXT PRIMARY KEY REFERENCES partner_signatures(challenge_id) ON DELETE CASCADE,
        checked_at INTEGER NOT NULL,
        tax_status TEXT NOT NULL,
        npd INTEGER NOT NULL,
        documents TEXT NOT NULL,
        agreement_digest TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS partner_tax_attempts (
        partner_id TEXT NOT NULL REFERENCES partners(identity_id) ON DELETE CASCADE,
        requested_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS tax_attempt_time ON partner_tax_attempts(requested_at);

      CREATE TABLE IF NOT EXISTS partner_email_codes (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        ip_key TEXT NOT NULL,
        code_digest TEXT NOT NULL,
        requested_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        delivery_failed INTEGER NOT NULL DEFAULT 0 CHECK (delivery_failed IN (0, 1)),
        status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'closed'))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS partner_email_codes_by_email ON partner_email_codes(email, requested_at);
      CREATE INDEX IF NOT EXISTS partner_email_codes_by_ip ON partner_email_codes(ip_key, requested_at);

      CREATE TABLE IF NOT EXISTS partner_email_code_attempts (
        ip_key TEXT NOT NULL,
        email_key TEXT,
        attempted_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS partner_email_attempts_by_ip ON partner_email_code_attempts(ip_key, attempted_at);
      CREATE INDEX IF NOT EXISTS partner_email_attempts_by_email ON partner_email_code_attempts(email_key, attempted_at);

      CREATE TABLE IF NOT EXISTS partner_items (
        id TEXT PRIMARY KEY,
        partner_id TEXT NOT NULL REFERENCES partners(identity_id),
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        model_id TEXT NOT NULL,
        color TEXT NOT NULL,
        size TEXT NOT NULL,
        inscription TEXT NOT NULL,
        lettering TEXT,
        status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) STRICT;
      CREATE INDEX IF NOT EXISTS partner_items_owner ON partner_items(partner_id);

      CREATE TABLE IF NOT EXISTS partner_constructor_designs (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES partner_items(id),
        product_id INTEGER NOT NULL,
        document TEXT NOT NULL,
        price INTEGER NOT NULL,
        size TEXT NOT NULL,
        color TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
        current INTEGER NOT NULL CHECK (current IN (0, 1)),
        front BLOB NOT NULL,
        back BLOB NOT NULL
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS partner_constructor_current ON partner_constructor_designs(item_id) WHERE current = 1;

      CREATE TABLE IF NOT EXISTS partner_links (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES partner_items(id),
        utm_source TEXT NOT NULL,
        utm_medium TEXT NOT NULL,
        utm_campaign TEXT NOT NULL,
        UNIQUE (item_id, utm_source, utm_medium, utm_campaign)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS visits (
        id TEXT PRIMARY KEY,
        view_id TEXT NOT NULL UNIQUE,
        shopper_id TEXT NOT NULL,
        item_id TEXT NOT NULL REFERENCES partner_items(id),
        link_id TEXT REFERENCES partner_links(id),
        utm_source TEXT NOT NULL,
        utm_medium TEXT NOT NULL,
        utm_campaign TEXT NOT NULL,
        visited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) STRICT;
      CREATE INDEX IF NOT EXISTS visits_item ON visits(item_id);

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL UNIQUE,
        request_body TEXT NOT NULL,
        shopper_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'paid')),
        total INTEGER NOT NULL CHECK (total > 0),
        checkout TEXT,
        buyer_partner_id TEXT REFERENCES partners(identity_id),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        paid_at TEXT
      ) STRICT;

      CREATE TABLE IF NOT EXISTS order_items (
        id INTEGER PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id),
        product_slug TEXT,
        model_id TEXT NOT NULL,
        name TEXT NOT NULL,
        image TEXT NOT NULL,
        color TEXT NOT NULL,
        size TEXT NOT NULL,
        inscription TEXT NOT NULL,
        lettering TEXT,
        fit TEXT,
        quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        price INTEGER NOT NULL CHECK (price > 0),
        partner_id TEXT REFERENCES partners(identity_id),
        partner_item_id TEXT REFERENCES partner_items(id),
        visit_id TEXT REFERENCES visits(id),
        link_id TEXT REFERENCES partner_links(id),
        utm_source TEXT NOT NULL,
        utm_medium TEXT NOT NULL,
        utm_campaign TEXT NOT NULL,
        commission INTEGER NOT NULL CHECK (commission >= 0)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);
      CREATE INDEX IF NOT EXISTS order_items_model ON order_items(model_id);
      CREATE INDEX IF NOT EXISTS order_items_partner_item ON order_items(partner_item_id);

      CREATE TABLE IF NOT EXISTS order_fulfillment (
        order_id TEXT PRIMARY KEY REFERENCES orders(id),
        stage TEXT NOT NULL CHECK (stage IN ('confirmed', 'in_production', 'shipped', 'delivered', 'cancelled')),
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        planned_ship_at TEXT,
        tracking_number TEXT,
        tracking_url TEXT,
        delivered_at TEXT
      ) STRICT;

      CREATE TABLE IF NOT EXISTS customer_addresses (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES partners(identity_id),
        label TEXT NOT NULL,
        address TEXT NOT NULL,
        UNIQUE (owner_id, label, address)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS customer_preferences (
        owner_id TEXT PRIMARY KEY REFERENCES partners(identity_id),
        preferred_payment TEXT CHECK (preferred_payment IN ('card', 'sbp')),
        order_notifications INTEGER NOT NULL DEFAULT 1 CHECK (order_notifications IN (0, 1))
      ) STRICT;

      CREATE TABLE IF NOT EXISTS customer_payment_methods (
        owner_id TEXT NOT NULL REFERENCES partners(identity_id),
        method TEXT NOT NULL CHECK (method IN ('card', 'sbp')),
        PRIMARY KEY (owner_id, method)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS customer_configurations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES partners(identity_id),
        selection TEXT NOT NULL,
        name TEXT NOT NULL,
        image TEXT NOT NULL,
        price INTEGER NOT NULL CHECK (price > 0),
        color TEXT NOT NULL,
        inscription TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (owner_id, selection)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS commissions (
        order_id TEXT NOT NULL REFERENCES orders(id),
        partner_id TEXT NOT NULL REFERENCES partners(identity_id),
        amount INTEGER NOT NULL CHECK (amount > 0),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (order_id, partner_id)
      ) STRICT;
    `);
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!db.prepare("PRAGMA table_info(partner_payout_accounts)").all().some(c => c.name === "sealed")) {
        db.exec("ALTER TABLE partner_payout_accounts ADD COLUMN sealed TEXT");
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS payout_batches (
          id TEXT PRIMARY KEY, cycle TEXT NOT NULL, created_at INTEGER NOT NULL,
          sealed_body TEXT NOT NULL, registry_id TEXT UNIQUE,
          state TEXT NOT NULL CHECK(state IN ('submitting','processing','paid','review')),
          checked_at INTEGER, issue TEXT
        ) STRICT;
        CREATE INDEX IF NOT EXISTS payout_pending ON payout_batches(state,checked_at);
        CREATE TABLE IF NOT EXISTS payout_transfers (
          id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id TEXT NOT NULL REFERENCES payout_batches(id),
          partner_id TEXT NOT NULL REFERENCES partners(identity_id), cycle TEXT NOT NULL,
          amount INTEGER NOT NULL CHECK(amount>0), last4 TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('processing','paid','review')), paid_at INTEGER,
          UNIQUE(partner_id,cycle), UNIQUE(id,partner_id)
        ) STRICT;
        CREATE TABLE IF NOT EXISTS payout_drafts (
          batch_id TEXT PRIMARY KEY REFERENCES payout_batches(id),
          request_id TEXT UNIQUE NOT NULL, sealed_link TEXT,
          bank_status TEXT NOT NULL CHECK(bank_status IN ('WaitingForCreate','Created','Paid','Canceled','Rejected'))
        ) STRICT;
        CREATE VIEW IF NOT EXISTS payout_overview AS
          SELECT t.id,t.batch_id,t.partner_id,t.cycle,t.amount,t.last4,t.paid_at,
            CASE WHEN t.status='processing' AND d.bank_status='WaitingForCreate' THEN 'awaiting_signature'
              ELSE t.status END AS status
          FROM payout_transfers t LEFT JOIN payout_drafts d ON d.batch_id=t.batch_id;
        CREATE TABLE IF NOT EXISTS payout_allocations (
          order_id TEXT NOT NULL, partner_id TEXT NOT NULL, transfer_id INTEGER NOT NULL,
          PRIMARY KEY(order_id,partner_id),
          FOREIGN KEY(order_id,partner_id) REFERENCES commissions(order_id,partner_id),
          FOREIGN KEY(transfer_id,partner_id) REFERENCES payout_transfers(id,partner_id)
        ) STRICT;
        CREATE TABLE IF NOT EXISTS payout_checks (
          partner_id TEXT PRIMARY KEY REFERENCES partners(identity_id) ON DELETE CASCADE,
          cycle TEXT NOT NULL, retry_at INTEGER NOT NULL, reason TEXT NOT NULL
        ) STRICT;
      `);
      const partnerColumns = db.prepare("PRAGMA table_info(partners)").all();
      if (!partnerColumns.some(({ name }) => name === "verified_email")) {
        db.exec("ALTER TABLE partners ADD COLUMN verified_email TEXT");
      }
      if (!partnerColumns.some(({ name }) => name === "display_name")) {
        db.exec("ALTER TABLE partners ADD COLUMN display_name TEXT");
      }
      if (!partnerColumns.some(({ name }) => name === "avatar_id")) {
        db.exec("ALTER TABLE partners ADD COLUMN avatar_id TEXT");
      }
      db.exec("CREATE UNIQUE INDEX IF NOT EXISTS partner_verified_email ON partners(verified_email)");
      const savedPayouts = db.prepare(`
        SELECT identity_id, payout_last4 FROM partners
        WHERE payout_last4 GLOB '[0-9][0-9][0-9][0-9]'
          AND NOT EXISTS (SELECT 1 FROM partner_payout_accounts WHERE partner_id = identity_id AND is_primary = 1)
      `).all() as { identity_id: string; payout_last4: string }[];
      const importPayout = db.prepare("INSERT INTO partner_payout_accounts (id, partner_id, last4, is_primary) VALUES (?, ?, ?, 1)");
      for (const { identity_id, payout_last4 } of savedPayouts) importPayout.run(randomUUID(), identity_id, payout_last4);
      db.exec(`
        INSERT OR IGNORE INTO customer_payment_methods (owner_id, method)
        SELECT owner_id, preferred_payment FROM customer_preferences WHERE preferred_payment IS NOT NULL
      `);
      const emailCodeColumns = db.prepare("PRAGMA table_info(partner_email_codes)").all();
      if (!emailCodeColumns.some(({ name }) => name === "delivery_failed")) {
        db.exec("ALTER TABLE partner_email_codes ADD COLUMN delivery_failed INTEGER NOT NULL DEFAULT 0 CHECK (delivery_failed IN (0, 1))");
      }
      if (!emailCodeColumns.some(({ name }) => name === "sms_key")) {
        db.exec("ALTER TABLE partner_email_codes ADD COLUMN sms_key TEXT");
      }
      const itemColumns = db.prepare("PRAGMA table_info(partner_items)").all();
      if (!itemColumns.some(({ name }) => name === "lettering")) {
        db.exec("ALTER TABLE partner_items ADD COLUMN lettering TEXT");
      }
      const columns = db.prepare("PRAGMA table_info(order_items)").all();
      if (!columns.some(({ name }) => name === "unit_cost")) {
        db.exec("ALTER TABLE order_items ADD COLUMN unit_cost INTEGER CHECK(unit_cost>0)");
      }
      if (!columns.some(({ name }) => name === "lettering")) {
        db.exec("ALTER TABLE order_items ADD COLUMN lettering TEXT");
      }
      if (!columns.some(({ name }) => name === "fit")) {
        db.exec("ALTER TABLE order_items ADD COLUMN fit TEXT");
      }
      if (!columns.some(({ name }) => name === "constructor_design_id")) {
        db.exec("ALTER TABLE order_items ADD COLUMN constructor_design_id TEXT REFERENCES partner_constructor_designs(id)");
      }
      const orderColumns = db.prepare("PRAGMA table_info(orders)").all();
      if (!orderColumns.some(({ name }) => name === "checkout")) {
        db.exec("ALTER TABLE orders ADD COLUMN checkout TEXT");
      }
      if (!orderColumns.some(({ name }) => name === "buyer_partner_id")) {
        db.exec("ALTER TABLE orders ADD COLUMN buyer_partner_id TEXT REFERENCES partners(identity_id)");
      }
      db.exec(`
        CREATE INDEX IF NOT EXISTS orders_by_buyer ON orders(buyer_partner_id, created_at DESC)
        WHERE buyer_partner_id IS NOT NULL
      `);
      installPilotTables(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } catch (error) {
    db.close();
    throw error;
  }

  globalThis.galinaDropzoneDatabase = db;
  return db;
}

export function transaction<T>(work: (db: DatabaseSync) => T): T {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work(db);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
