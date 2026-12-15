import legacyData from "./catalog.json";
import { readConstructorProduct, type ConstructorProduct } from "./product";

const sizes = ["XS", "S", "M", "L", "XL"];
const pilotStockPerSize = 10;

function hoodie(id: number, slug: string, cut: string, title: string) {
  const product: ConstructorProduct = {
    schema_version: 1,
    id,
    title,
    price: 3900,
    stock_quantity: sizes.length * pilotStockPerSize,
    sizes,
    media_assets: ["front", "back"].map((side, index) => ({
      id: id * 100 + index,
      url: `/gb-constructor/models/${slug}-${side}.jpeg`,
      content_type: "image/jpeg",
    })),
    images: [0, 1].map(index => ({
      media_id: id * 100 + index,
      role: "desktop_slider_images",
      sort_order: index,
    })),
    variants: sizes.map((size, index) => ({
      id: id * 100 + index,
      size,
      color: "Черный",
      color_hex: "#1A1A1A",
      stock_quantity: pilotStockPerSize,
      width_cm: null,
      height_cm: null,
      images: [],
    })),
  };
  return { ...product, cut, look: `/gb-constructor/looks/${slug}` };
}

export const constructorCatalog = [
  hoodie(6, "oversize", "Оверсайз", "Худи оверсайз на молнии"),
  hoodie(7, "straight", "Прямое", "Прямое худи на молнии"),
  hoodie(8, "slim", "Приталенное", "Приталенное худи на молнии"),
];

// Saved designs reference immutable model IDs, including the first five Garment Buro bases.
const legacyProducts = legacyData.map(product => readConstructorProduct(product, product.id));
export const constructorProduct = (id: number) =>
  constructorCatalog.find(product => product.id === id) ?? legacyProducts.find(product => product.id === id);


export type ConstructorMaterial = {
  id: number;
  name: string;
  description: string;
  color: string;
};
export type ConstructorCatalogProduct = (typeof constructorCatalog)[number] & {
  categoryId: number;
  materials: ConstructorMaterial[];
};
export type ConstructorCatalog = {
  categories: { id: number; name: string }[];
  products: ConstructorCatalogProduct[];
};

export async function loadConstructorCatalog(signal?: AbortSignal): Promise<ConstructorCatalog> {
  const response = await fetch("/api/constructor/catalog", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Не удалось загрузить каталог основ. Попробуйте ещё раз.");
  const catalog: ConstructorCatalog = await response.json();
  for (const product of catalog.products) readConstructorProduct(product, product.id);
  return catalog;
}
