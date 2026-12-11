import { getCatalogProduct, getModel } from "@/lib/catalog";
import { sizes, type GarmentColor, type Lettering, type Product, type Size } from "@/lib/contracts";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { constructorPreview } from "@/lib/gb-constructor/snapshot";
import { buyerColor, currentConstructorDesign } from "@/lib/server/partner-constructor";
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
  lettering: string | null;
  status: "draft" | "published";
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
  if (catalogProduct) return catalogProduct;

  const item = findPublishedItem(slug);
  if (!item) return null;
  const design = currentConstructorDesign(item.id);
  if (design) {
    const product = constructorProduct(design.product_id);
    const variants = product?.variants.filter(variant =>
      variant.stock_quantity > 0 && buyerColor(variant.color_hex) === design.color,
    );
    const availableSizes = sizes.filter(size => size === design.size || variants?.some(variant => variant.size === size));
    return {
      slug: item.slug, source: "partner", name: item.name, description: product?.title ?? item.name,
      modelId: item.model_id, image: constructorPreview(design.id), price: design.price,
      sizes: availableSizes, defaultSize: design.size, color: design.color, inscription: "",
      constructorDesignId: design.id,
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
    modelId: model.id,
    sizes: model.sizes,
    defaultSize: item.size,
    color: item.color,
    inscription: item.inscription,
    lettering: itemLettering(item),
  };
}
