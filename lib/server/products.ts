import { availableStock,sizeStock } from "./batches";
import { textFields } from "./design-render";
import { getCatalogProduct, getModel } from "@/lib/catalog";
import { sizes, type GarmentColor, type Lettering, type Product, type Size } from "@/lib/contracts";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { constructorPreview } from "@/lib/gb-constructor/snapshot";
import { buyerColor, currentConstructorDesign } from "@/lib/server/partner-constructor";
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
  return item ? partnerProduct(item) : null;
}

export function partnerProduct(item: ItemRow): Product | null {
  const design = currentConstructorDesign(item.id);
  if (design) {
    const product = constructorProduct(design.product_id);
    const draft = designDocument(design.id);
    const coverSide = designCoverSide(draft);
    const variants = product?.variants.filter(variant =>
      variant.stock_quantity > 0 && buyerColor(variant.color_hex) === design.color,
    );
    const availableSizes = sizes.filter(size => size === design.size || variants?.some(variant => variant.size === size));
    const stockBySize:Partial<Record<Size,number>> = {};
    for (const size of availableSizes) {
      stockBySize[size] = availableStock(item.model_id,size,design.color,sizeStock(design.product_id,size,design.color));
    }
    const defaultSize=design.size;
    const fit=draft.customization.fit;
    const defaultFit=fit?.selectedSize===defaultSize ? {
      sleeveMode:fit.sleeveMode,lengthCm:fit.lengthCm,widthCm:fit.widthCm,
    } : undefined;
    return {
      slug: item.slug, source: "partner", name: item.name, description: product?.title ?? item.name,
      modelId: item.model_id, image: constructorPreview(design.id,coverSide), coverSide, price: design.price,
      sizes: availableSizes, stockBySize, defaultSize, defaultFit, color: design.color, inscription: "",
      constructorDesignId: design.id,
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
    modelId: model.id,
    sizes: model.sizes,
    defaultSize: item.size,
    color: item.color,
    inscription: item.inscription,
    lettering: itemLettering(item),
  };
}
