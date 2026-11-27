import { getCatalogProduct, getModel } from "@/lib/catalog";
import type { GarmentColor, Product, Size } from "@/lib/contracts";
import { database } from "@/lib/server/db";

export interface ItemRow {
  id: string;
  partner_id: string;
  slug: string;
  name: string;
  model_id: string;
  color: GarmentColor;
  size: Size;
  inscription: string;
  status: "draft" | "published";
}

export function findPublishedItem(slug: string) {
  return database().prepare("SELECT * FROM partner_items WHERE slug = ? AND status = 'published'")
    .get(slug) as ItemRow | undefined;
}

export function getPublicProduct(slug: string): Product | null {
  const catalogProduct = getCatalogProduct(slug);
  if (catalogProduct) return catalogProduct;

  const item = findPublishedItem(slug);
  const model = item && getModel(item.model_id);
  if (!item || !model) return null;

  return {
    slug: item.slug,
    source: "partner",
    name: item.name,
    description: model.description,
    image: model.image,
    price: model.price,
    modelId: model.id,
    sizes: model.sizes,
    defaultSize: item.size,
    color: item.color,
    inscription: item.inscription,
  };
}
