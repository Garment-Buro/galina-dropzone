import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getModel, partnerLinkPath } from "@/lib/catalog";
import {
  legacyIdentities,
  type AnalyticsRow, type LegacyIdentityId, type PartnerActivation, type PartnerCredentials, type PartnerDashboard,
  type PartnerItem, type PartnerItemInput, type PartnerLink, type PartnerProfile,
  type TaxStatus, type Utm, type VerificationMethod,
} from "@/lib/contracts";
import { partnerAge } from "@/lib/partner-account";
import { database, transaction } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { hashPartnerPassword, verifyPartnerPassword } from "@/lib/server/passwords";
import type { ItemRow } from "@/lib/server/products";
import { requireModel } from "@/lib/server/validation";

export const sessionMaxAge = 60 * 60 * 24 * 30;

interface PartnerRow {
  identity_id: string;
  name: string | null;
  birth_date: string | null;
  email: string | null;
  verification_method: VerificationMethod;
  tax_status: TaxStatus;
  offer_accepted_at: string;
  data_accepted_at: string;
  parent_consent: number;
  self_employed_verified: number;
  payout_last4: string | null;
}

interface LinkRow extends Utm {
  id: string;
  item_id: string;
}

function serializePartner(row: PartnerRow): PartnerProfile {
  const legacy = legacyIdentities.find((entry) => entry.id === row.identity_id);
  return {
    identityId: row.identity_id,
    name: row.name ?? legacy!.name,
    email: row.email,
    birthDate: row.birth_date,
    age: row.birth_date ? partnerAge(row.birth_date) : legacy!.age,
    verificationMethod: row.verification_method,
    taxStatus: row.tax_status,
    offerAcceptedAt: row.offer_accepted_at.replace(" ", "T") + "Z",
    dataAcceptedAt: row.data_accepted_at.replace(" ", "T") + "Z",
    parentConsent: Boolean(row.parent_consent),
    selfEmployedVerified: Boolean(row.self_employed_verified),
    payoutLast4: row.payout_last4,
  };
}

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const partnerSelect = `
  SELECT p.*, c.name, c.birth_date, c.email FROM partners p
  LEFT JOIN partner_credentials c ON c.partner_id = p.identity_id
`;

function partnerByIdentity(identityId: string) {
  const row = database().prepare(`${partnerSelect} WHERE p.identity_id = ?`).get(identityId) as PartnerRow | undefined;
  return row ? serializePartner(row) : null;
}

export function getPartner(token?: string): PartnerProfile | null {
  if (!token) return null;

  const row = database().prepare(`
    ${partnerSelect} JOIN partner_sessions s ON p.identity_id = s.partner_id
    WHERE s.token_digest = ? AND s.expires_at > ?
  `).get(digest(token), Date.now()) as PartnerRow | undefined;
  return row ? serializePartner(row) : null;
}

export function requirePartner(token?: string) {
  const partner = getPartner(token);
  if (!partner) throw new RequestError("Войдите в партнёрский кабинет.", 401);
  return partner;
}

export function logoutPartner(token?: string) {
  if (token) database().prepare("DELETE FROM partner_sessions WHERE token_digest = ?").run(digest(token));
}

function login(partner: PartnerProfile, previousToken?: string) {
  const token = randomBytes(32).toString("base64url");
  database().prepare("INSERT INTO partner_sessions (token_digest, partner_id, expires_at) VALUES (?, ?, ?)")
    .run(digest(token), partner.identityId, Date.now() + sessionMaxAge * 1000);
  logoutPartner(previousToken);
  return { partner, token };
}

export function getLegacyProfiles() {
  const rows = database().prepare("SELECT identity_id FROM partners WHERE identity_id IN ('adult', 'minor')").all();
  return legacyIdentities.filter((identity) => rows.some((row) => row.identity_id === identity.id));
}

export function loginLegacyPartner(identityId: LegacyIdentityId, previousToken?: string) {
  const partner = partnerByIdentity(identityId);
  if (!partner) throw new RequestError("Этот тестовый профиль ещё не активирован.", 404);
  return transaction(() => login(partner, previousToken));
}

export async function loginPartner(input: PartnerCredentials, previousToken?: string) {
  const credential = database().prepare("SELECT partner_id, password_hash FROM partner_credentials WHERE email = ?")
    .get(input.email) as { partner_id: string; password_hash: string } | undefined;
  const matches = await verifyPartnerPassword(input.password, credential?.password_hash);
  if (!credential || !matches) throw new RequestError("Неверный email или пароль.", 401);
  return transaction(() => login(partnerByIdentity(credential.partner_id)!, previousToken));
}

function checkTaxStatus(age: number, taxStatus: TaxStatus, selfEmployedVerified: boolean) {
  if (taxStatus === "ip" && age < 18) throw new RequestError("До 18 лет в пилоте доступны физлицо или самозанятость.");
  if (taxStatus === "self" && !selfEmployedVerified) throw new RequestError("Подтвердите самозанятость в демо.");
}

export async function activatePartner(input: PartnerActivation, previousToken?: string) {
  const age = partnerAge(input.birthDate);
  if (!input.offerConsent || !input.dataConsent) throw new RequestError("Подтвердите оба согласия.");
  if (age < 18 && !input.parentConsent) throw new RequestError("Требуется согласие родителя для пилота.");
  checkTaxStatus(age, input.taxStatus, input.selfEmployedVerified);
  const passwordHash = await hashPartnerPassword(input.password);

  return transaction((db) => {
    if (db.prepare("SELECT 1 FROM partner_credentials WHERE email = ?").get(input.email)) {
      throw new RequestError("На этот email уже зарегистрирован профиль. Войдите через «Кабинет».", 409);
    }

    const identityId = randomUUID();
    db.prepare(`
      INSERT INTO partners (identity_id, verification_method, tax_status, offer_accepted_at, data_accepted_at,
        parent_consent, self_employed_verified)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?, ?)
    `).run(
      identityId, input.verificationMethod, input.taxStatus, Number(age < 18 && input.parentConsent),
      Number(input.taxStatus === "self" && input.selfEmployedVerified),
    );
    db.prepare(`
      INSERT INTO partner_credentials (partner_id, email, name, birth_date, password_hash) VALUES (?, ?, ?, ?, ?)
    `).run(identityId, input.email, input.name, input.birthDate, passwordHash);
    return login(partnerByIdentity(identityId)!, previousToken);
  });
}

export function connectPayout(partner: PartnerProfile) {
  database().prepare("UPDATE partners SET payout_last4 = '0024' WHERE identity_id = ?").run(partner.identityId);
  return partnerByIdentity(partner.identityId)!;
}

function serializeLink(row: LinkRow, slug: string): PartnerLink {
  const utm = { utm_source: row.utm_source, utm_medium: row.utm_medium, utm_campaign: row.utm_campaign };
  return { ...utm, id: row.id, itemId: row.item_id, path: partnerLinkPath(slug, row.id, utm) };
}

function serializeItem(row: ItemRow, links: PartnerLink[]): PartnerItem {
  const model = getModel(row.model_id)!;
  return {
    id: row.id, slug: row.slug, name: row.name, status: row.status,
    modelId: row.model_id, color: row.color, size: row.size, inscription: row.inscription,
    price: model.price, image: model.image, links,
  };
}

function itemLinks(item: ItemRow) {
  const rows = database().prepare("SELECT * FROM partner_links WHERE item_id = ? ORDER BY rowid")
    .all(item.id) as unknown as LinkRow[];
  return rows.map((row) => serializeLink(row, item.slug));
}

function partnerItem(id: string, owner: string) {
  const row = database().prepare("SELECT * FROM partner_items WHERE id = ? AND partner_id = ?")
    .get(id, owner) as ItemRow | undefined;
  if (!row) throw new RequestError("Вещь не найдена.", 404);
  return row;
}

export function savePartnerItem(partner: PartnerProfile, input: PartnerItemInput) {
  requireModel(input);
  return transaction((db) => {
    let id = input.id;
    if (id) {
      const current = partnerItem(id, partner.identityId);
      const status = current.status === "published" ? "published" : input.status;
      db.prepare(`
        UPDATE partner_items SET name = ?, model_id = ?, color = ?, size = ?, inscription = ?,
          status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(input.name, input.modelId, input.color, input.size, input.inscription, status, id);
    } else {
      id = randomUUID();
      db.prepare(`
        INSERT INTO partner_items (id, partner_id, slug, name, model_id, color, size, inscription, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, partner.identityId, `item-${id}`, input.name, input.modelId, input.color, input.size, input.inscription, input.status);
    }
    const item = partnerItem(id, partner.identityId);
    return serializeItem(item, itemLinks(item));
  });
}

export function createPartnerLink(partner: PartnerProfile, { itemId, ...utm }: Utm & { itemId: string }) {
  if (!utm.utm_source && !utm.utm_medium && !utm.utm_campaign) {
    throw new RequestError("Укажите хотя бы одну UTM-метку.");
  }

  return transaction((db) => {
    const item = partnerItem(itemId, partner.identityId);
    if (item.status !== "published") throw new RequestError("Сначала опубликуйте вещь.");

    const values = [itemId, utm.utm_source, utm.utm_medium, utm.utm_campaign] as const;
    db.prepare(`
      INSERT INTO partner_links (id, item_id, utm_source, utm_medium, utm_campaign) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (item_id, utm_source, utm_medium, utm_campaign) DO NOTHING
    `).run(randomUUID(), ...values);
    const row = db.prepare(`
      SELECT * FROM partner_links WHERE item_id = ? AND utm_source = ? AND utm_medium = ? AND utm_campaign = ?
    `).get(...values) as unknown as LinkRow;
    return serializeLink(row, item.slug);
  });
}

export function getDashboard(partner: PartnerProfile): PartnerDashboard {
  const db = database();
  const items = db.prepare("SELECT * FROM partner_items WHERE partner_id = ? ORDER BY updated_at DESC, rowid DESC")
    .all(partner.identityId) as unknown as ItemRow[];
  const analytics = db.prepare(`
    WITH owned AS (
      SELECT id, name FROM partner_items WHERE partner_id = ? AND status = 'published'
    ), traffic AS (
      SELECT item_id, link_id, utm_source, utm_medium, utm_campaign, COUNT(*) AS visits
      FROM visits WHERE item_id IN (SELECT id FROM owned)
      GROUP BY item_id, link_id, utm_source, utm_medium, utm_campaign
    ), sales AS (
      SELECT oi.partner_item_id AS item_id, oi.link_id, oi.utm_source, oi.utm_medium, oi.utm_campaign,
        COUNT(DISTINCT oi.order_id) AS paid_orders, SUM(oi.commission) AS commission
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id AND o.status = 'paid'
      JOIN commissions c ON c.order_id = o.id AND c.partner_id = oi.partner_id
      WHERE oi.partner_item_id IN (SELECT id FROM owned)
      GROUP BY oi.partner_item_id, oi.link_id, oi.utm_source, oi.utm_medium, oi.utm_campaign
    ), groups AS (
      SELECT item_id, id AS link_id, utm_source, utm_medium, utm_campaign
        FROM partner_links WHERE item_id IN (SELECT id FROM owned)
      UNION
      SELECT item_id, link_id, utm_source, utm_medium, utm_campaign FROM traffic
      UNION
      SELECT item_id, link_id, utm_source, utm_medium, utm_campaign FROM sales
    )
    SELECT g.item_id AS itemId, owned.name AS itemName, g.link_id AS linkId,
      g.utm_source, g.utm_medium, g.utm_campaign,
      COALESCE(t.visits, 0) AS visits, COALESCE(s.paid_orders, 0) AS paidOrders, COALESCE(s.commission, 0) AS commission
    FROM groups g JOIN owned ON owned.id = g.item_id
    LEFT JOIN traffic t ON t.item_id = g.item_id AND t.link_id IS g.link_id
      AND t.utm_source = g.utm_source AND t.utm_medium = g.utm_medium AND t.utm_campaign = g.utm_campaign
    LEFT JOIN sales s ON s.item_id = g.item_id AND s.link_id IS g.link_id
      AND s.utm_source = g.utm_source AND s.utm_medium = g.utm_medium AND s.utm_campaign = g.utm_campaign
    ORDER BY owned.name, g.link_id IS NULL, g.utm_source, g.utm_medium, g.utm_campaign
  `).all(partner.identityId) as unknown as AnalyticsRow[];

  const counts = db.prepare(`
    WITH paid AS (
      SELECT oi.order_id, oi.partner_item_id
      FROM order_items oi
      JOIN commissions c ON c.order_id = oi.order_id AND c.partner_id = oi.partner_id
      WHERE oi.partner_id = ?
    )
    SELECT NULL AS itemId, COUNT(DISTINCT order_id) AS count FROM paid
    UNION ALL
    SELECT partner_item_id AS itemId, COUNT(DISTINCT order_id) AS count
      FROM paid GROUP BY partner_item_id
  `).all(partner.identityId) as { itemId: string | null; count: number }[];
  const paidOrderCounts = {
    all: counts.find((row) => row.itemId === null)?.count ?? 0,
    byItem: Object.fromEntries(counts.flatMap((row) => row.itemId ? [[row.itemId, row.count]] : [])),
  };

  return { partner, items: items.map((item) => serializeItem(item, itemLinks(item))), analytics, paidOrderCounts };
}
