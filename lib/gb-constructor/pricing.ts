import { DEFAULT_DECORATION_CATALOG } from "./config/defaultDecorations";
import type { ConstructorProduct } from "./product";

const presetPrices = new Map(DEFAULT_DECORATION_CATALOG.map(({ id, price }) => [id, price]));
export const customDecorationBasePrice = 80;

export function constructorDecorationPrice(variantId: string, scale: number) {
    const basePrice = presetPrices.get(variantId) ?? customDecorationBasePrice;
    return Math.max(basePrice, Math.round(basePrice * scale));
}

export function constructorQuote(product: ConstructorProduct, placements: readonly { uid: string; variantId: string; scale: number }[]) {
    const decorations = placements.map(({ uid, variantId, scale }) => {
        return { uid, price: constructorDecorationPrice(variantId, scale) };
    });
    const customizationPrice = decorations.reduce((sum, item) => sum + item.price, 0);
    return { basePrice: product.price, customizationPrice, totalPrice: product.price + customizationPrice, decorations };
}
