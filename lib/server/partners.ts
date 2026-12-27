import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getModel, partnerLinkPath } from "@/lib/catalog";
import {
  legacyIdentities, partnerVatOptions, payoutAccountLimit,
  type LegacyIdentityId, type PartnerActivation, type PartnerCredentials, type PartnerDashboard, type PartnerDetailsUpdate,
  type PartnerItem, type PartnerItemInput, type PartnerLink, type PartnerPayoutAccount, type PartnerPayoutDetails, type PartnerPayoutChange, type PartnerProfile,
  type TaxStatus, type Utm, type VerificationMethod,
} from "@/lib/contracts";
import { payoutSummary } from "./payout-ledger";
import { sealAccount } from "./payout-crypto";
import { agreementDocuments, requireTaxProof, signingScope } from "./partner-tax";
import { partnerAge } from "@/lib/partner-account";
import { profileAvatars, profileAvatarSchema, type ProfileAppearanceUpdate } from "@/lib/profile-appearance";
import { database, transaction } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { constructorPreview } from "@/lib/gb-constructor/snapshot";
import { currentConstructorDesign } from "@/lib/server/partner-constructor";
import { getNotifications } from "@/lib/server/notifications";
import { getPartnerMetrics } from "@/lib/server/partner-metrics";
import { verifyPartnerPassword } from "@/lib/server/passwords";
import { activeOrder } from "./batches";
import { designCoverSide, designDocument, itemRevision, publicationSettings, itemLettering, type ItemRow } from "@/lib/server/products";
import { requireModel } from "@/lib/server/validation";

export const sessionMaxAge = 60 * 60 * 24 * 30;
export const partnerSessionCookie = "dropzone_partner";
const disabledPassword = "disabled:email-code";
const profileRequired = "Заполни данные партнёра в профиле.";

interface PartnerRow {
  identity_id: string;
  name: string | null;
  display_name: string | null;
  avatar_id: string | null;
  birth_date: string | null;
  email: string | null;
  verified_email: string | null;
  verification_method: VerificationMethod | "";
  tax_status: TaxStatus | "";
  offer_accepted_at: string;
  data_accepted_at: string;
  parent_consent: number;
  self_employed_verified: number;
  payout_last4: string | null;
  payout_account_count: number;
  payout_ready: number;
  payout_agreement: number;
}

interface LinkRow extends Utm {
  id: string;
  item_id: string;
}

function serializePartner(row: PartnerRow): PartnerProfile {
  const legacy = legacyIdentities.find((entry) => entry.id === row.identity_id);
  // Accounts from before the migration get stable defaults based on their opaque ID.
  const identityDigest = digest(row.identity_id);
  const defaultAvatar = profileAvatars[parseInt(identityDigest.slice(6, 14), 16) % profileAvatars.length].id;
  return {
    identityId: row.identity_id,
    name: row.name ?? legacy?.name ?? null,
    displayName: row.display_name ?? defaultDisplayName(identityDigest),
    avatarId: profileAvatarSchema.safeParse(row.avatar_id).data ?? defaultAvatar,
    email: row.email,
    verifiedEmail: Boolean(row.verified_email),
    profileComplete: Boolean((row.birth_date || legacy) && row.offer_accepted_at && row.data_accepted_at),
    birthDate: row.birth_date,
    age: row.birth_date ? partnerAge(row.birth_date) : legacy?.age ?? null,
    verificationMethod: row.verification_method || null,
    taxStatus: row.tax_status || null,
    offerAcceptedAt: row.offer_accepted_at ? row.offer_accepted_at.replace(" ", "T") + "Z" : null,
    dataAcceptedAt: row.data_accepted_at ? row.data_accepted_at.replace(" ", "T") + "Z" : null,
    parentConsent: Boolean(row.parent_consent),
    selfEmployedVerified: Boolean(row.self_employed_verified),
    payoutLast4: row.payout_last4,
    payoutAccountCount: row.payout_account_count,
    payoutReady: Boolean(row.payout_ready),
    payoutAgreement: Boolean(row.payout_agreement),
  };
}

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function defaultDisplayName(identityDigest: string) {
  return `Автор ${identityDigest.slice(0, 6).toUpperCase()}`;
}

const partnerSelect = `
  SELECT p.*, c.name, c.birth_date, COALESCE(p.verified_email, c.email) AS email,
    EXISTS(SELECT 1 FROM partner_payout_accounts a WHERE a.partner_id=p.identity_id AND a.is_primary=1 AND a.sealed IS NOT NULL) AS payout_ready,
    EXISTS(SELECT 1 FROM partner_signatures s JOIN partner_signature_records r USING(challenge_id)
        WHERE s.partner_id=p.identity_id AND s.accepted_at=p.offer_accepted_at
        AND json_extract(r.documents,'$.commission')='sale-minus-unit-cost'
        AND (r.tax_status!='ip' OR r.npd=1 OR json_extract(r.documents,'$.vat') IS NOT NULL)) AS payout_agreement,
    (SELECT COUNT(*) FROM partner_payout_accounts a WHERE a.partner_id = p.identity_id) AS payout_account_count
  FROM partners p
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
  return transaction(() => {
    const partner = partnerByIdentity(identityId);
    if (!partner || partner.verifiedEmail) throw new RequestError("Этот тестовый профиль недоступен для входа.", 404);
    return login(partner, previousToken);
  });
}

export async function loginPartner(input: PartnerCredentials, previousToken?: string) {
  const credential = database().prepare(`
    SELECT c.partner_id, c.password_hash
    FROM partner_credentials c JOIN partners p ON p.identity_id = c.partner_id
    WHERE c.email = ? AND p.verified_email IS NULL
  `)
    .get(input.email) as { partner_id: string; password_hash: string } | undefined;
  const matches = await verifyPartnerPassword(input.password, credential?.password_hash);
  if (!credential || !matches) throw new RequestError("Неверный email или пароль.", 401);
  return transaction((db) => {
    // Code verification can disable this password while its asynchronous check is running.
    const current = db.prepare("SELECT password_hash FROM partner_credentials WHERE partner_id = ?")
      .get(credential.partner_id);
    const partner = partnerByIdentity(credential.partner_id);
    if (current?.password_hash !== credential.password_hash || !partner || partner.verifiedEmail) {
      throw new RequestError("Неверный email или пароль.", 401);
    }
    return login(partner, previousToken);
  });
}

// The caller must consume a valid email challenge in the same transaction.
export function signInVerifiedPartner(db: DatabaseSync, email: string, previousToken?: string) {
  const verified = db.prepare("SELECT identity_id FROM partners WHERE verified_email = ?").get(email) as
    { identity_id: string } | undefined;
  if (verified) return login(partnerByIdentity(verified.identity_id)!, previousToken);

  const legacy = db.prepare(`
    SELECT c.partner_id FROM partner_credentials c JOIN partners p ON p.identity_id = c.partner_id
    WHERE lower(trim(c.email)) = ? AND p.verified_email IS NULL LIMIT 2
  `)
    .all(email) as { partner_id: string }[];
  if (legacy.length > 1) throw new RequestError("Не удалось привязать почту. Обратитесь в поддержку.", 409);

  const legacyIdentity = legacy[0]?.partner_id;
  if (legacyIdentity && getPartner(previousToken)?.identityId !== legacyIdentity) {
    throw new RequestError("Сначала войдите в прежний аккаунт с паролем, затем подтвердите почту в профиле.", 409);
  }
  const identityId = legacyIdentity ?? randomUUID();
  if (legacyIdentity) {
    db.prepare("UPDATE partners SET verified_email = ? WHERE identity_id = ?").run(email, identityId);
    db.prepare("UPDATE partner_credentials SET password_hash = ? WHERE partner_id = ?").run(disabledPassword, identityId);
    db.prepare("DELETE FROM partner_sessions WHERE partner_id = ?").run(identityId);
  } else {
    // Empty values preserve the old schema's NOT NULL constraints until profile completion.
    db.prepare(`
      INSERT INTO partners (identity_id, verified_email, display_name, avatar_id, verification_method, tax_status, offer_accepted_at,
        data_accepted_at, parent_consent, self_employed_verified)
      VALUES (?, ?, ?, ?, '', '', '', '', 0, 0)
    `).run(identityId, email, defaultDisplayName(digest(identityId)), profileAvatars[randomInt(profileAvatars.length)].id);
  }
  return login(partnerByIdentity(identityId)!, previousToken);
}

export function partnerTaxDetails(partnerId: string) {
  const row = database().prepare(`SELECT t.inn,t.ogrnip,json_extract(r.documents,'$.vat') AS vat
    FROM partner_tax_details t JOIN partners p ON p.identity_id=t.partner_id
    LEFT JOIN partner_signatures s ON s.partner_id=p.identity_id AND s.accepted_at=p.offer_accepted_at
    LEFT JOIN partner_signature_records r ON r.challenge_id=s.challenge_id
    WHERE t.partner_id=?`).get(partnerId);
  if (!row) return;
  return { inn: String(row.inn), ogrnip: row.ogrnip === null ? null : String(row.ogrnip),
    vat: partnerVatOptions.find(value => value === row.vat) };
}

function updatePrimaryPayoutSummary(db: DatabaseSync, partnerId: string) {
  db.prepare(`
    UPDATE partners SET payout_last4 = (
      SELECT last4 FROM partner_payout_accounts WHERE partner_id = ? AND is_primary = 1
    ) WHERE identity_id = ?
  `).run(partnerId, partnerId);
}

function savePrimaryPayout(db: DatabaseSync, partnerId: string, details: PartnerPayoutDetails) {
  const account = db.prepare("SELECT id FROM partner_payout_accounts WHERE partner_id=? AND is_primary=1").get(partnerId);
  const id = account ? String(account.id) : randomUUID();
  db.prepare(`
    INSERT INTO partner_payout_accounts (id, partner_id, last4, is_primary, sealed) VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET last4=excluded.last4, sealed=excluded.sealed
  `).run(id, partnerId, details.accountNumber.slice(-4), sealAccount(partnerId, id, details));
  updatePrimaryPayoutSummary(db, partnerId);
}

function savePartnerAgreement(db: DatabaseSync, partner: PartnerProfile, input: PartnerActivation, acceptedAt: string | null = null) {
  const identityId = partner.identityId;
  const npd = requireTaxProof(partner, input);
  if (!input.offerConsent || !input.signingConsent || !input.dataConsent) throw new RequestError("Подтверди согласия.");
  db.prepare(`
    INSERT INTO partner_tax_details (partner_id, inn, ogrnip) VALUES (?, ?, ?)
    ON CONFLICT(partner_id) DO UPDATE SET inn = excluded.inn, ogrnip = excluded.ogrnip
  `).run(identityId, input.inn, input.ogrnip ?? null);
  db.prepare(`
    UPDATE partners SET verification_method = ?, tax_status = ?, offer_accepted_at = COALESCE(?, CURRENT_TIMESTAMP),
      data_accepted_at = COALESCE(?, CURRENT_TIMESTAMP), parent_consent = ?, self_employed_verified = ?
    WHERE identity_id = ?
  `).run(
    "fns", input.taxStatus, acceptedAt, acceptedAt, 0, Number(npd), identityId,
  );
  db.prepare(`
    INSERT INTO partner_signatures (challenge_id, partner_id, phone, accepted_at)
    SELECT ?, identity_id, ?, offer_accepted_at FROM partners WHERE identity_id = ?
  `).run(input.challengeId, input.signingPhone, identityId);
  db.prepare(`
    INSERT INTO partner_signature_records (challenge_id, checked_at, tax_status, npd, documents, agreement_digest)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(input.challengeId, Number(input.proof.slice(0, 13)), input.taxStatus, Number(npd), agreementDocuments(input, npd),
    createHash("sha256").update(signingScope(partner, input)).digest("hex"));
  if (input.payoutDetails) savePrimaryPayout(db, identityId, input.payoutDetails);
  else if (!partner.payoutReady) throw new RequestError("Укажи БИК и полный номер счёта.");
  db.prepare("DELETE FROM payout_checks WHERE partner_id=?").run(identityId);
}

export function activatePartner(input: PartnerActivation, previousToken?: string) {
  return transaction((db) => {
    const partner = getPartner(previousToken);
    if (!partner?.verifiedEmail || partner.email !== input.email) {
      throw new RequestError("Подтвердите эту почту кодом перед заполнением данных.", 403);
    }
    if (partner.profileComplete) return partner;

    savePartnerAgreement(db, partner, input);
    db.prepare(`
      INSERT INTO partner_credentials (partner_id, email, name, birth_date, password_hash) VALUES (?, ?, ?, ?, ?)
    `).run(partner.identityId, input.email, input.name, input.birthDate, disabledPassword);
    return partnerByIdentity(partner.identityId)!;
  });
}

export function updatePartnerDetails(input: PartnerDetailsUpdate, token?: string) {
  return transaction((db) => {
    const partner = requirePartner(token);
    if (!partner.verifiedEmail || partner.email !== input.email) {
      throw new RequestError("Подтвердите почту аккаунта, чтобы изменить данные.", 403);
    }
    if (!partner.profileComplete || !partner.offerAcceptedAt) {
      throw new RequestError("Сначала заполните данные партнёра.", 409);
    }
    if (partner.offerAcceptedAt !== input.expectedOfferAcceptedAt) {
      throw new RequestError("Данные уже изменились. Откройте редактирование заново из профиля.", 409);
    }

    // Keep distinct revisions even when two agreements are signed in the same millisecond.
    const acceptedAt = new Date(Math.max(Date.now(), Date.parse(partner.offerAcceptedAt) + 1))
      .toISOString().slice(0, -1).replace("T", " ");
    savePartnerAgreement(db, partner, input, acceptedAt);
    const { changes } = db.prepare("UPDATE partner_credentials SET name = ?, birth_date = ? WHERE partner_id = ?")
      .run(input.name, input.birthDate, partner.identityId);
    if (changes !== 1) throw new RequestError("Не удалось обновить данные этого аккаунта.", 409);
    return partnerByIdentity(partner.identityId)!;
  });
}

export function updateProfileAppearance(input: ProfileAppearanceUpdate, token?: string) {
  return transaction((db) => {
    const partner = requirePartner(token);
    db.prepare(`
      UPDATE partners SET display_name = COALESCE(?, display_name), avatar_id = COALESCE(?, avatar_id)
      WHERE identity_id = ?
    `).run(input.displayName ?? null, input.avatarId ?? null, partner.identityId);
    return partnerByIdentity(partner.identityId)!;
  });
}

export function getPartnerPayoutAccounts(partnerId: string): PartnerPayoutAccount[] {
  const rows = database().prepare(`
    SELECT id, last4, is_primary, sealed IS NOT NULL AS complete FROM partner_payout_accounts WHERE partner_id = ? ORDER BY is_primary DESC, rowid
  `).all(partnerId) as { id: string; last4: string; is_primary: number; complete: number }[];
  return rows.map(({ id, last4, is_primary, complete }) => ({ id, last4, primary: Boolean(is_primary), complete: Boolean(complete) }));
}

// Migrated rows hold four digits only. Removing one must never change a payout destination.
export function removeLegacyPayoutMask(id: string, token?: string) {
  return transaction((db) => {
    const { identityId, verifiedEmail, payoutAgreement } = requirePartner(token);
    if (!verifiedEmail || payoutAgreement) throw new RequestError("Проверь данные профиля.", 403);
    const removed = db.prepare(`
      DELETE FROM partner_payout_accounts WHERE partner_id = ? AND id = ? AND sealed IS NULL
        AND (is_primary = 0 OR NOT EXISTS (
          SELECT 1 FROM partner_payout_accounts WHERE partner_id = ? AND sealed IS NOT NULL
        ))
      RETURNING is_primary
    `).get(identityId, id, identityId);
    if (!removed) throw new RequestError("Счёт не найден или уже изменён. Обнови список.", 404);
    if (removed.is_primary) {
      db.prepare(`UPDATE partner_payout_accounts SET is_primary = 1 WHERE id = (
        SELECT id FROM partner_payout_accounts WHERE partner_id = ? AND sealed IS NULL ORDER BY rowid LIMIT 1
      )`).run(identityId);
      updatePrimaryPayoutSummary(db, identityId);
    }
    return { accounts: getPartnerPayoutAccounts(identityId), partner: partnerByIdentity(identityId)! };
  });
}

export function updatePartnerPayoutAccounts(change: PartnerPayoutChange, token?: string) {
  return transaction((db) => {
    const { identityId, verifiedEmail, profileComplete, payoutAccountCount } = requirePartner(token);
    if (!verifiedEmail) throw new RequestError("Подтверди почту, чтобы изменить реквизиты.", 403);
    if (!profileComplete) throw new RequestError(profileRequired, 403);

    switch (change.action) {
      case "add": {
        // Count and insert share BEGIN IMMEDIATE. Retrying an existing ID uses the same slot.
        if ((payoutAccountCount ?? 0) >= payoutAccountLimit &&
            !db.prepare("SELECT 1 FROM partner_payout_accounts WHERE partner_id = ? AND id = ?").get(identityId, change.id)) {
          throw new RequestError(`Можно сохранить до ${payoutAccountLimit} счетов для выплат. Удали один из счетов, чтобы добавить новый.`, 409);
        }
        const { changes } = db.prepare(`
          INSERT INTO partner_payout_accounts (id, partner_id, last4, sealed, is_primary)
          VALUES (?, ?, ?, ?, NOT EXISTS (SELECT 1 FROM partner_payout_accounts WHERE partner_id = ? AND is_primary = 1))
          ON CONFLICT (id) DO UPDATE SET last4 = excluded.last4, sealed = excluded.sealed
            WHERE partner_payout_accounts.partner_id = excluded.partner_id
        `).run(change.id, identityId, change.accountNumber.slice(-4), sealAccount(identityId, change.id, change), identityId);
        if (!changes) throw new RequestError("Не удалось добавить счёт.", 409);
        break;
      }
      case "edit": {
        const { changes } = db.prepare("UPDATE partner_payout_accounts SET last4 = ?, sealed = ? WHERE id = ? AND partner_id = ?")
          .run(change.accountNumber.slice(-4), sealAccount(identityId, change.id, change), change.id, identityId);
        if (!changes) throw new RequestError("Счёт не найден.", 404);
        break;
      }
      case "primary": {
        const account = db.prepare("SELECT id FROM partner_payout_accounts WHERE id = ? AND partner_id = ? AND sealed IS NOT NULL").get(change.id, identityId);
        if (!account) throw new RequestError("Счёт не найден.", 404);
        db.prepare("UPDATE partner_payout_accounts SET is_primary = 0 WHERE partner_id = ? AND is_primary = 1").run(identityId);
        db.prepare("UPDATE partner_payout_accounts SET is_primary = 1 WHERE id = ? AND partner_id = ?").run(change.id, identityId);
        break;
      }
      case "delete": {
        const deleted = db.prepare("DELETE FROM partner_payout_accounts WHERE id = ? AND partner_id = ? RETURNING is_primary")
          .get(change.id, identityId) as { is_primary: number } | undefined;
        if (deleted?.is_primary) {
          db.prepare(`
            UPDATE partner_payout_accounts SET is_primary = 1
            WHERE id = (SELECT id FROM partner_payout_accounts WHERE partner_id = ? ORDER BY sealed IS NULL, rowid LIMIT 1)
          `).run(identityId);
        }
        break;
      }
    }

    db.prepare("DELETE FROM payout_checks WHERE partner_id=?").run(identityId);
    updatePrimaryPayoutSummary(db, identityId);
    return { accounts: getPartnerPayoutAccounts(identityId), partner: partnerByIdentity(identityId)! };
  });
}

function serializeLink(row: LinkRow, slug: string): PartnerLink {
  const utm = { utm_source: row.utm_source, utm_medium: row.utm_medium, utm_campaign: row.utm_campaign };
  return { ...utm, id: row.id, itemId: row.item_id, path: partnerLinkPath(slug, row.id, utm) };
}

function serializeItem(row: ItemRow, links: PartnerLink[], samples?: Set<string>, photos?: Map<string,string>): PartnerItem {
  const design = currentConstructorDesign(row.id);
  const model = getModel(row.model_id);
  return {
    id: row.id, slug: row.slug, name: row.name, status: row.status,
    modelId: row.model_id, color: row.color, size: row.size, inscription: row.inscription,
    lettering: itemLettering(row),
    price: design ? publicationSettings(row.id, design.price)?.price ?? design.price : model?.price ?? 0,
    ...(row.status === "draft" && samples?.has(itemRevision(row,design?.id)) && { hasSample: true }),
    ...(design && photos?.has(design.id) && { cardImage: "/api/design/photo/" + photos.get(design.id) }),
    image: design ? constructorPreview(design.id, designCoverSide(designDocument(design.id))) : model?.image ?? "",
    links,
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
  if (input.status !== "draft") throw new RequestError("Опубликуйте вещь из настроек публикации или карточки изделия.",409);
  const inscription = input.lettering ? input.lettering[0]?.text ?? "" : input.inscription;
  const lettering = input.lettering ? JSON.stringify(input.lettering) : null;
  return transaction((db) => {
    if (input.draftRequestId && db.prepare("SELECT 1 FROM partner_items WHERE id = ?").get(input.draftRequestId)) {
      const saved = partnerItem(input.draftRequestId, partner.identityId);
      return serializeItem(saved, itemLinks(saved));
    }

    let id = input.id;
    if (id) {
      const current = partnerItem(id, partner.identityId);
      if (currentConstructorDesign(id)) throw new RequestError("Откройте вещь в конструкторе Garment Buro.", 409);
      if (current.status === "published") throw new RequestError("Опубликованную вещь нельзя изменять.",409);
      const status = "draft";
      db.prepare(`
        UPDATE partner_items SET name = ?, model_id = ?, color = ?, size = ?, inscription = ?, lettering = ?,
          status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(input.name, input.modelId, input.color, input.size, inscription, lettering, status, id);
    } else {
      id = input.draftRequestId ?? randomUUID();
      db.prepare(`
        INSERT INTO partner_items (id, partner_id, slug, name, model_id, color, size, inscription, lettering, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, partner.identityId, `item-${id}`, input.name, input.modelId, input.color, input.size, inscription, lettering, input.status);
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
  const samples = new Set(db.prepare(`
    SELECT s.revision FROM sample_orders s JOIN partner_items i ON i.id=s.item_id
    JOIN orders o ON o.id=s.order_id LEFT JOIN order_fulfillment f ON f.order_id=o.id
    WHERE i.partner_id=? AND i.status='draft' AND ${activeOrder}
  `).all(partner.identityId).map(row => String(row.revision)));
  const photos = new Map(db.prepare(`
    SELECT p.revision,p.id FROM card_photos p
    JOIN partner_constructor_designs d ON d.id=p.revision AND d.current=1
    JOIN partner_items i ON i.id=d.item_id
    WHERE i.partner_id=? AND p.selected=1 AND p.image IS NOT NULL
    ORDER BY p.side='front'
  `).all(partner.identityId).map(row => [String(row.revision),String(row.id)]));
  const counts = db.prepare(`
    WITH paid AS (
      SELECT oi.order_id, oi.partner_item_id
      FROM order_items oi
      JOIN commissions c ON c.order_id = oi.order_id AND c.partner_id = oi.partner_id
      WHERE oi.partner_id = ? AND NOT EXISTS (SELECT 1 FROM order_fulfillment f WHERE f.order_id=oi.order_id AND f.stage='cancelled')
    )
    SELECT NULL AS itemId, COUNT(DISTINCT order_id) AS count FROM paid
    UNION ALL
    SELECT partner_item_id AS itemId, COUNT(DISTINCT order_id) AS count
      FROM paid GROUP BY partner_item_id
  `).all(partner.identityId) as { itemId: string | null; count: number }[];
  const record = db.prepare(`SELECT r.documents FROM partner_signatures s
    JOIN partner_signature_records r USING(challenge_id) JOIN partners p ON p.identity_id=s.partner_id
    WHERE s.partner_id=? AND s.accepted_at=p.offer_accepted_at`).get(partner.identityId);
  const copies = record ? JSON.parse(String(record.documents)) : undefined;
  const paidOrderCounts = {
    all: counts.find((row) => row.itemId === null)?.count ?? 0,
    byItem: Object.fromEntries(counts.flatMap((row) => row.itemId ? [[row.itemId, row.count]] : [])),
  };

  return {
    partner,
    notifications: getNotifications(partner.identityId, "partner", { limit: 3, unreadOnly: true }).notifications,
    unreadNotificationCount: Number(db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE owner_id=? AND audience='partner' AND read_at IS NULL AND dismissed_at IS NULL")
      .get(partner.identityId)?.count ?? 0),
    items: items.map((item) => serializeItem(item, itemLinks(item), samples, photos)), paidOrderCounts,
    signedTexts: copies && { offer: copies.offer?.text, signing: copies.signing?.text, data: copies.data?.text },
    payouts: payoutSummary(partner.identityId),
    ...getPartnerMetrics(db, partner.identityId),
  };
}
