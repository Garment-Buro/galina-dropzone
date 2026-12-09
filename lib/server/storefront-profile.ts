import type { Order, PartnerProfile } from "@/lib/contracts";
import { database } from "@/lib/server/db";

type StorefrontOrder = Pick<Order, "id" | "status" | "total"> & { createdAt: string };
type StorefrontProfile = { name: string | null; email: string | null; orders: StorefrontOrder[] };

export function getStorefrontProfile(partner: PartnerProfile | null): StorefrontProfile | null {
  if (!partner) return null;
  if (!partner.verifiedEmail || !partner.email) return { name: null, email: null, orders: [] };

  const db = database();
  let name = partner.profileComplete ? partner.name : null;
  if (!name) {
    const recipient = db.prepare(`
      SELECT trim(json_extract(checkout, '$.recipient.name')) AS name
      FROM orders
      WHERE buyer_partner_id = ?
        AND CASE WHEN json_valid(checkout) THEN
          json_type(checkout, '$.recipient.name') = 'text'
          AND length(trim(json_extract(checkout, '$.recipient.name'))) BETWEEN 2 AND 100
        ELSE 0 END
      ORDER BY created_at DESC, rowid DESC
      LIMIT 1
    `).get(partner.identityId) as { name: string } | undefined;
    name = recipient?.name ?? null;
  }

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
  `).all(partner.identityId) as StorefrontOrder[];

  return { name, email: partner.email, orders };
}
