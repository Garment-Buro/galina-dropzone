import { photoStudio } from "./photo-store";
import { publicationSchema } from "@/lib/gb-constructor/snapshot";
import { sampleChangeTicket } from "./support";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { PartnerProfile, PurchaseSelection } from "@/lib/contracts";
import { authorSamplePrice, type PartnerRelease } from "@/lib/partner-release";
import { printQuality } from "./design-layout";
import { checkoutStore } from "./checkout-store";
import { activeOrder } from "./batches";
import { database,transaction } from "./db";
import { currentConstructorDesign } from "./partner-constructor";
import { designDocument,partnerProduct,publicationSettings,type ItemRow } from "./products";
import { RequestError } from "./errors";
import { validateFields } from "./design-render";

const revision = z.string().min(1).max(64);
export const releaseAction = z.discriminatedUnion("action",[
  publicationSchema.extend({action:z.literal("settings"), revision}),
  z.object({action:z.literal("rename"),name:z.string().trim().min(1).max(80),revision}),
  z.object({action:z.literal("publish"),revision}),
  z.object({action:z.literal("approve"),revision}),
  z.object({action:z.literal("changes"),comment:z.string().trim().min(1).max(1000),revision}),
]);

function quality(revision:string,productId:number) {
  const draft = designDocument(revision);
  const preflight = printQuality(draft);
  const notes = preflight.notes;
  let issue = productId>=6 ? preflight.issue : undefined;
  try { validateFields(draft,{},true); } catch (error) {
    issue = error instanceof Error ? error.message : "Проверьте надписи.";
  }
  return {notes,issue};
}

export function getRelease(owner:string,id:string,profileComplete:boolean):PartnerRelease {
  const db = checkoutStore();
  const item = db.prepare("SELECT * FROM partner_items WHERE id=? AND partner_id=?").get(id,owner) as ItemRow|undefined;
  const product = item && partnerProduct(item);
  if (!item || !product) throw new RequestError("Вещь не найдена в твоём кабинете.",404);
  const design = product.constructorDesignId;
  // Legacy items have no design UUID. Fingerprint only production attributes, so renaming keeps approval.
  const revision = design ?? createHash("sha256").update(JSON.stringify([id,item.model_id,item.size,item.color,item.inscription,item.lettering])).digest("hex");
  const sample = db.prepare(`SELECT s.order_id AS orderId, s.decision, s.comment,
    COALESCE(f.stage,CASE WHEN o.status='paid' THEN 'confirmed' ELSE 'awaiting_payment' END) AS stage,
    CASE WHEN o.status='paid' THEN NULL
      WHEN cp.status IN ('capturing','releasing') THEN cp.status
      WHEN cp.status='held' AND h.action='cancel' THEN 'releasing'
      WHEN cp.status='held' AND h.action='capture' THEN 'capturing'
      WHEN cp.status='held' AND h.expires_at>? THEN 'held'
      WHEN cp.status IN ('held','attention') THEN 'attention' END AS paymentState,
    f.tracking_number AS trackingNumber, f.planned_ship_at AS plannedShipAt
    FROM sample_orders s JOIN orders o ON o.id=s.order_id LEFT JOIN order_fulfillment f ON f.order_id=o.id
    LEFT JOIN checkout_payments cp ON cp.order_id=o.id LEFT JOIN checkout_holds h ON h.order_id=o.id
    WHERE s.item_id=? AND s.revision=? AND ${activeOrder} ORDER BY o.rowid DESC LIMIT 1`).get(Date.now(),id,revision) as PartnerRelease["sample"];
  const earlier = db.prepare(`SELECT s.order_id FROM sample_orders s JOIN orders o ON o.id=s.order_id
    WHERE s.item_id=? AND s.revision<>? ORDER BY o.rowid DESC LIMIT 1`).get(id,revision);
  const cost = currentConstructorDesign(id)?.price;
  const settings = cost !== undefined ? publicationSettings(id, cost) : undefined;
  return {id,product,revision,cost,
    studio: design && /^garment-buro-[678]$/.test(product.modelId) ? photoStudio(design) : undefined,
    settings: settings && { name: item.name, ...settings },
    samplePrice: settings && cost !== undefined ? authorSamplePrice(cost) : product.price,
    published:item.status==="published",profileComplete,sample,
    earlier:earlier?.order_id as string|undefined,
    sampleSelection:{kind:"product",slug:item.slug,size:item.size,sample:true,constructorDesignId:design},
    ...(design ? quality(design,Number(product.modelId.split("-").at(-1))) : {notes:[]}),
  };
}

export function sampleForOrder(selection:Extract<PurchaseSelection,{kind:"product"}>,owner?:string) {
  const row = database().prepare("SELECT id FROM partner_items WHERE slug=? AND partner_id=? AND status='draft'")
    .get(selection.slug,owner ?? null);
  if (!owner || !row) throw new RequestError("Заказать образец может только автор черновика.",403);
  const release = getRelease(owner,String(row.id),false);
  if (release.issue) throw new RequestError(release.issue);
  if (release.sample) throw new RequestError("Образец этой версии уже заказан. Открой его в кабинете.",409);
  if (selection.size!==release.product.defaultSize || selection.customization || selection.visitId || selection.fit ||
      selection.constructorDesignId!==release.product.constructorDesignId)
    throw new RequestError("Заказывай образец текущего макета без изменений.",409);
  return release;
}

export function changeRelease(partner:PartnerProfile,id:string,input:z.infer<typeof releaseAction>) {
  return transaction(db=>{
    const current = getRelease(partner.identityId,id,partner.profileComplete);
    if (current.revision!==input.revision) throw new RequestError("Макет изменился. Обнови страницу.",409);
    if (current.published) {
      if (input.action==="publish") return current;
      throw new RequestError("Опубликованную вещь нельзя изменять.",409);
    }
    const sample = current.sample;
    if (input.action==="settings") {
      if (current.cost === undefined || input.price < current.cost) throw new RequestError("Цена не может быть ниже стоимости производства.");
      db.prepare("UPDATE partner_items SET name=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(input.name, id);
      db.prepare(`INSERT INTO publication_settings(item_id,description,edition,price) VALUES(?,?,?,?)
        ON CONFLICT(item_id) DO UPDATE SET description=excluded.description,edition=excluded.edition,price=excluded.price`)
        .run(id,input.description,input.edition,input.price);
    } else if (input.action==="rename") {
      db.prepare("UPDATE partner_items SET name=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(input.name,id);
    } else if (input.action==="publish") {
      if (!partner.profileComplete || !partner.verifiedEmail) throw new RequestError("Заполни данные партнёра.",403);
      if (current.issue) throw new RequestError(current.issue,409);
      if (sample?.decision === "changes") throw new RequestError("Внесите запрошенные правки в макет перед публикацией.",409);
      db.prepare("UPDATE partner_items SET status='published',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      db.prepare("UPDATE partner_constructor_designs SET status='published' WHERE item_id=? AND current=1 AND id=?").run(id,current.revision);
    } else {
      if (sample?.stage!=="delivered" || sample.decision) throw new RequestError("Нужен полученный образец без решения.",409);
      if (input.action==="changes") sampleChangeTicket(partner.identityId,sample.orderId,current.product.name,input.comment);
      db.prepare("UPDATE sample_orders SET decision=?,comment=?,decided_at=CURRENT_TIMESTAMP WHERE order_id=?")
        .run(input.action==="approve" ? "approved" : "changes",input.action==="changes" ? input.comment : null,sample.orderId);
    }
    return getRelease(partner.identityId,id,partner.profileComplete);
  });
}
