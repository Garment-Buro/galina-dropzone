import type { DatabaseSync } from "node:sqlite";
import { installOrderEvents } from "./order-events";

// All historical revisions remain addressable, including samples of drafts that were later changed.
export function installPilotTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS checkout_holds (
      order_id TEXT PRIMARY KEY REFERENCES orders(id), expires_at INTEGER NOT NULL,
      action TEXT CHECK(action IN ('capture','cancel')), started_at INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS design_originals (
      id TEXT PRIMARY KEY, uploader TEXT NOT NULL, owner TEXT REFERENCES partners(identity_id),
      format TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, sha TEXT NOT NULL, bytes BLOB NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE INDEX IF NOT EXISTS originals_by_uploader ON design_originals(uploader, created_at);
    CREATE TABLE IF NOT EXISTS design_renders (
      id TEXT PRIMARY KEY, signature TEXT NOT NULL UNIQUE, revision TEXT NOT NULL REFERENCES partner_constructor_designs(id),
      fields TEXT NOT NULL, size TEXT NOT NULL, fit TEXT, retained INTEGER NOT NULL DEFAULT 0,
      touched TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, front BLOB, back BLOB
    ) STRICT;
    CREATE INDEX IF NOT EXISTS renders_by_age ON design_renders(retained, touched);
    CREATE TABLE IF NOT EXISTS card_photos (
      id TEXT PRIMARY KEY, revision TEXT NOT NULL REFERENCES partner_constructor_designs(id),
      owner TEXT NOT NULL REFERENCES partners(identity_id), side TEXT NOT NULL CHECK(side IN ('front','back')),
      created INTEGER NOT NULL, task TEXT, failed INTEGER NOT NULL DEFAULT 0,
      selected INTEGER NOT NULL DEFAULT 0, image BLOB
    ) STRICT;
    CREATE INDEX IF NOT EXISTS photos_by_design ON card_photos(revision,side);
    CREATE INDEX IF NOT EXISTS photos_by_date ON card_photos(created);
    CREATE UNIQUE INDEX IF NOT EXISTS selected_photo ON card_photos(revision,side) WHERE selected=1;
    CREATE TABLE IF NOT EXISTS publication_settings (
      item_id TEXT PRIMARY KEY REFERENCES partner_items(id) ON DELETE CASCADE,
      description TEXT NOT NULL, edition INTEGER NOT NULL CHECK(edition > 0),
      price INTEGER NOT NULL CHECK(price > 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sample_orders (
      order_id TEXT PRIMARY KEY REFERENCES orders(id), item_id TEXT NOT NULL REFERENCES partner_items(id),
      revision TEXT NOT NULL, decision TEXT CHECK (decision IN ('approved','changes')), comment TEXT, decided_at TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sample_by_revision ON sample_orders(item_id, revision);
    CREATE TABLE IF NOT EXISTS fulfillment_history (
      id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), stage TEXT NOT NULL, actor TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES partners(identity_id) ON DELETE CASCADE,
      audience TEXT NOT NULL CHECK (audience IN ('customer','partner')),
      source_id TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, href TEXT NOT NULL,
      created_at TEXT NOT NULL, read_at TEXT, dismissed_at TEXT,
      UNIQUE(owner_id, audience, source_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS notifications_owner ON notifications(owner_id, audience, created_at DESC);
    CREATE TABLE IF NOT EXISTS order_artwork (
      line_id INTEGER PRIMARY KEY REFERENCES order_items(id), specification TEXT NOT NULL, front BLOB, back BLOB
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS freeze_artwork BEFORE UPDATE ON order_artwork
    BEGIN SELECT RAISE(ABORT,'Artwork is immutable'); END;
    CREATE TABLE IF NOT EXISTS production_units (
      id INTEGER PRIMARY KEY, line_id INTEGER NOT NULL REFERENCES order_items(id), ordinal INTEGER NOT NULL,
      specification TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(line_id,ordinal)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS work_projects (
      order_id TEXT PRIMARY KEY REFERENCES orders(id), state TEXT NOT NULL DEFAULT 'inbox', version INTEGER NOT NULL DEFAULT 1,
      tech TEXT, dtf TEXT, token TEXT UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS work_units (
      id INTEGER PRIMARY KEY REFERENCES production_units(id), lane TEXT NOT NULL DEFAULT 'inbox', token TEXT UNIQUE, issue TEXT,
      confirmed INTEGER NOT NULL DEFAULT 0, checks TEXT NOT NULL DEFAULT '{}', plan TEXT, requires_dtf INTEGER NOT NULL,
      deadline TEXT, dtf INTEGER NOT NULL DEFAULT 0, inserted INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS work_files (
      id INTEGER PRIMARY KEY, unit_id INTEGER NOT NULL REFERENCES production_units(id),
      slot INTEGER, filename TEXT NOT NULL, content_type TEXT NOT NULL, sha TEXT NOT NULL, bytes BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS work_events (
      id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), version INTEGER NOT NULL, action TEXT NOT NULL, actor INTEGER NOT NULL,
      unit_id INTEGER, note TEXT, created TEXT NOT NULL, request_id TEXT UNIQUE, payload TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS work_by_order ON work_events(order_id);
    CREATE TRIGGER IF NOT EXISTS freeze_specification BEFORE UPDATE OF specification ON production_units
    BEGIN SELECT RAISE(ABORT,'Specification is immutable'); END;
  `);
  const originals = db.prepare("PRAGMA table_info(design_originals)").all();
  if (!originals.some(column => column.name === "object_key")) {
    db.exec(`
      ALTER TABLE design_originals ADD COLUMN object_key TEXT;
      ALTER TABLE design_originals ADD COLUMN byte_size INTEGER;
      ALTER TABLE design_originals ADD COLUMN visible INTEGER NOT NULL DEFAULT 1;
    `);
  }
  installOrderEvents(db);
  const notificationColumns = db.prepare("PRAGMA table_info(notifications)").all();
  if (!notificationColumns.some(column => column.name === "dismissed_at")) db.exec("ALTER TABLE notifications ADD COLUMN dismissed_at TEXT");
  const columns = db.prepare("PRAGMA table_info(order_items)").all();
  if (!columns.some(column => column.name === "design_fields")) db.exec("ALTER TABLE order_items ADD COLUMN design_fields TEXT");
  if (!columns.some(column => column.name === "sample")) db.exec("ALTER TABLE order_items ADD COLUMN sample INTEGER NOT NULL DEFAULT 0");
}
