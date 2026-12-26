import { createHash } from "node:crypto";
import { availableStock,sizeStock } from "./batches";
import { textFields } from "./design-render";
import { getCatalogProduct, getModel } from "@/lib/catalog";
import { sizes, type GarmentColor, type Lettering, type Product, type Size } from "@/lib/contracts";
import { guideForModel } from "./fit-guide";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { constructorPreview } from "@/lib/gb-constructor/snapshot";
import { currentConstructorDesign } from "@/lib/server/partner-constructor";
import { database } from "@/lib/server/db";

export function designDocument(revision:string):import("@/lib/gb-constructor/types").ConstructorDraftState {
  const row = database().prepare("SELECT document FROM partner_constructor_designs WHERE id=?").get(revision);
  if (!row) throw new Error("Missing design revision");
  return JSON.parse(String(row.document));
}

export function designCoverSide({ customization }: ReturnType<typeof designDocument>) {
  const { decorations } = customization;
  return decorations.length && decorations.every(layer => layer.view === "back") ? "back" : "front";
}

export interface ItemRow {
  id: string;
  partner_id: string;
  slug: string;
  name: string;
  model_id: string;
  color: GarmentColor;
  size: Size;
  inscription: string;
  lettering: string | null;
  status: "draft" | "published";
}

// A rename does not change the production revision of a legacy item.
export function itemRevision(item: ItemRow, designId?: string) {
  return designId ?? createHash("sha256").update(JSON.stringify([
    item.id, item.model_id, item.size, item.color, item.inscription, item.lettering,
  ])).digest("hex");
}

export function findPublishedItem(slug: string) {
  return database().prepare("SELECT * FROM partner_items WHERE slug = ? AND status = 'published'")
    .get(slug) as ItemRow | undefined;
}

export function itemLettering(item: ItemRow): Lettering[] | undefined {
  return item.lettering === null ? undefined : JSON.parse(item.lettering) as Lettering[];
}

export function getPublicProduct(slug: string): Product | null {
  const catalogProduct = getCatalogProduct(slug);
  if (catalogProduct) return { ...catalogProduct, fitGuide: guideForModel(catalogProduct.modelId) };

  const item = findPublishedItem(slug);
  return item ? partnerProduct(item) : null;
}

// The manufacturing cost belongs to the revision. Editing commercial terms
// must not invalidate an approved sample or retroactively change order prices.
export function publicationSettings(id: string, cost: number) {
  const row = database().prepare("SELECT description, edition, price FROM publication_settings WHERE item_id=?")
    .get(id) as { description: string; edition: number; price: number } | undefined;
  return row && { ...row, price: Math.max(cost, row.price) };
}

export function partnerProduct(item: ItemRow): Product | null {
  const design = currentConstructorDesign(item.id);
  if (design) {
    const product = constructorProduct(design.product_id);
    const draft = designDocument(design.id);
    const coverSide = designCoverSide(draft);
    const settings = publicationSettings(item.id, design.price);
    const photos = item.status === "published" ? database().prepare(
      "SELECT id,side FROM card_photos WHERE revision=? AND selected=1 AND image IS NOT NULL"
    ).all(design.id) : [];
    const stockBySize:Partial<Record<Size,number>> = {};
    const availableSizes = sizes.filter(size => {
      const opening = sizeStock(design.product_id, size, design.color);
      if (size !== design.size && !opening) return false;
      stockBySize[size] = availableStock(item.model_id, size, design.color, opening);
      return true;
    });
    const defaultSize=design.size;
    const fit=draft.customization.fit;
    const defaultFit=fit?.selectedSize===defaultSize ? {
      sleeveMode:fit.sleeveMode,lengthCm:fit.lengthCm,widthCm:fit.widthCm,garmentLengthCm:fit.garmentLengthCm,
    } : undefined;
    return {
      slug: item.slug, source: "partner", name: item.name, description: settings?.description || product?.title || item.name,
      modelId: item.model_id, fitGuide: guideForModel(item.model_id), image: constructorPreview(design.id,coverSide), coverSide, price: settings?.price ?? design.price,
      sizes: availableSizes, stockBySize, defaultSize, defaultFit, color: design.color, inscription: "",
      constructorDesignId: design.id,
      ...(photos.length && { cardPhotos: Object.fromEntries(photos.map(row => [row.side, "/api/design/photo/" + row.id])) }),
      textFields: textFields(draft),
    };
  }
  const model = getModel(item.model_id);
  if (!model) return null;

  return {
    slug: item.slug,
    source: "partner",
    name: item.name,
    description: model.description,
    image: model.image,
    price: model.price,
    modelId: model.id, fitGuide: guideForModel(model.id),
    sizes: model.sizes,
    defaultSize: item.size,
    color: item.color,
    inscription: item.inscription,
    lettering: itemLettering(item),
  };
}
