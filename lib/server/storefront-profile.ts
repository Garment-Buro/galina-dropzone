import type { CustomerAccount, PartnerProfile, StorefrontProfile } from "@/lib/contracts";
import { database } from "@/lib/server/db";

export function getCustomerAccount(partner: PartnerProfile | null): CustomerAccount | null {
  if (!partner?.verifiedEmail || !partner.email) return null;
  return {
    displayName: partner.displayName,
    avatarId: partner.avatarId,
    businessProfile: partner.profileComplete,
    email: partner.email,
  };
}

export function getStorefrontProfile(partner: PartnerProfile | null): StorefrontProfile | null {
  if (!partner) return null;
  const { displayName, avatarId } = partner;
  const businessProfile = partner.profileComplete;
  if (!partner.verifiedEmail || !partner.email) return { displayName, avatarId, businessProfile, email: null, orders: [] };

  const db = database();
  const orders = db.prepare(`
    SELECT id, status, total, strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS createdAt
    FROM orders
    WHERE buyer_partner_id = ?
      AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at) IS NOT NULL
      AND CASE
        WHEN checkout IS NULL OR checkout = '' THEN 1
        WHEN json_valid(checkout) THEN
          json_type(checkout, '$.recipient') = 'object'
          AND json_type(checkout, '$.delivery') = 'object'
        ELSE 0
      END
    ORDER BY created_at DESC, rowid DESC
    LIMIT 20
  `).all(partner.identityId) as StorefrontProfile["orders"];

  return { displayName, avatarId, businessProfile, email: partner.email, orders };
}
