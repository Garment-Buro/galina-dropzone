import data from "./catalog.json";
import { readConstructorProduct } from "./product";

export const constructorCatalog = data.map((product) => readConstructorProduct(product, product.id));
export const constructorProduct = (id: number) => constructorCatalog.find((product) => product.id === id);
