import { routes, sizes, type GarmentModel, type Product, type Utm } from "@/lib/contracts";

export const models: readonly GarmentModel[] = [
  {
    id: "atelier-collaba",
    name: "Худи Atelier Collaba",
    description: "Худи свободного кроя с капюшоном и карманом спереди.",
    image: "/storefront/product/atelier-source.png",
    price: 16750,
    sizes,
    colors: ["graphite", "sand", "black", "milk"],
    defaultColor: "graphite",
  },
  {
    id: "rhinestone-denim",
    name: "Rhinestone Denim",
    description: "Свободные джинсы из тёмного денима с отделкой стразами.",
    image: "/storefront/rhinestone-denim.png",
    price: 8900,
    sizes,
    colors: ["black", "graphite", "indigo"],
    defaultColor: "black",
  },
  {
    id: "cropped-zip-hoodie",
    name: "Cropped Zip Hoodie",
    description: "Укороченное худи на молнии с объёмным капюшоном.",
    image: "/storefront/cropped-zip-hoodie.png",
    price: 7200,
    sizes,
    colors: ["black", "graphite", "milk"],
    defaultColor: "black",
  },
  {
    id: "workwear-jacket",
    name: "Workwear Jacket",
    description: "Куртка рабочего кроя из плотного денима.",
    image: "/storefront/workwear-jacket.png",
    price: 9900,
    sizes,
    colors: ["indigo", "black", "sand"],
    defaultColor: "indigo",
  },
  {
    id: "drop-shoulder-hoodie",
    name: "Drop Shoulder Hoodie",
    description: "Свободное худи со спущенным плечом.",
    image: "/storefront/drop-shoulder-hoodie.png",
    price: 6900,
    sizes,
    colors: ["sand", "graphite", "milk", "black"],
    defaultColor: "sand",
  },
  {
    id: "quarter-zip",
    name: "1/4 Zip",
    description: "Свитшот с короткой молнией и высоким воротом.",
    image: "/storefront/quarter-zip.png",
    price: 7600,
    sizes,
    colors: ["black", "graphite", "sand"],
    defaultColor: "black",
  },
];

export const catalog: readonly Product[] = models.map((model) => ({
  slug: model.id,
  source: "catalog",
  name: model.name,
  description: model.description,
  image: model.image,
  price: model.price,
  modelId: model.id,
  sizes: model.sizes,
  color: model.defaultColor,
  inscription: "",
}));

export function getModel(id: string) {
  return models.find((model) => model.id === id);
}

export function getCatalogProduct(slug: string) {
  return catalog.find((product) => product.slug === slug);
}

export function partnerLinkPath(slug: string, id: string, utm: Utm) {
  return `${routes.product(slug)}?${new URLSearchParams({ ref: id, ...utm })}`;
}
