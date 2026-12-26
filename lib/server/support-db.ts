import type { DatabaseSync } from "node:sqlite";
import { database } from "./db";

const installed = new WeakSet<DatabaseSync>();

// Store stable pilot IDs as foreign keys. Numeric IDs expected by Garment
// Buro's existing CRM are resolved through joins only at the API boundary.
export function supportDatabase() {
  const db = database();
  if (installed.has(db)) return db;
  db.function("support_contains", { deterministic: true }, (value, query) => Number(String(value).toLowerCase().includes(String(query))));
  db.exec(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('support','production_problem')),
      owner_id TEXT REFERENCES partners(identity_id),
      order_id TEXT REFERENCES orders(id),
      production_unit_id INTEGER REFERENCES production_units(id),
      station TEXT,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      initial_author TEXT NOT NULL CHECK (initial_author IN ('customer','admin','employee')),
      staff_id INTEGER,
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','in_progress','resolved','closed')),
      priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
      assigned_to_user_id INTEGER,
      admin_note TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      customer_read_message_id INTEGER NOT NULL DEFAULT -1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT,
      CHECK ((kind='support' AND owner_id IS NOT NULL AND production_unit_id IS NULL)
        OR (kind='production_problem' AND owner_id IS NULL AND production_unit_id IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS support_owner ON support_tickets(owner_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS support_status ON support_tickets(kind, status);
    CREATE TABLE IF NOT EXISTS support_messages (
      id INTEGER PRIMARY KEY,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id),
      author_role TEXT NOT NULL CHECK (author_role IN ('customer','admin','system')),
      staff_id INTEGER,
      visibility TEXT NOT NULL CHECK (visibility IN ('public','internal')),
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS support_thread ON support_messages(ticket_id, id);
    CREATE TABLE IF NOT EXISTS support_attachments (
      id INTEGER PRIMARY KEY,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id),
      message_id INTEGER REFERENCES support_messages(id),
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes BLOB NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS support_files ON support_attachments(ticket_id, message_id);
  `);
  const ticketColumns = db.prepare("PRAGMA table_info(support_tickets)").all();
  if (!ticketColumns.some(({ name }) => name === "customer_read_message_id")) {
    db.exec("ALTER TABLE support_tickets ADD COLUMN customer_read_message_id INTEGER NOT NULL DEFAULT -1");
  }
  // Production issues can be opened from the outer work order transaction.
  // Never cache a schema until it survives that transaction's rollback.
  if (!db.isTransaction) installed.add(db);
  return db;
}
