import { DEFAULT_DECORATION_CATALOG } from "./config/defaultDecorations";
import type { ConstructorProduct } from "./product";

const presetPrices = new Map(DEFAULT_DECORATION_CATALOG.map(({ id, price }) => [id, price]));
export const customDecorationBasePrice = 80;

export function constructorQuote(product: ConstructorProduct, placements: readonly { uid: string; variantId: string; scale: number }[]) {
    const decorations = placements.map(({ uid, variantId, scale }) => {
        const basePrice = presetPrices.get(variantId) ?? customDecorationBasePrice;
        return { uid, price: Math.max(basePrice, Math.round(basePrice * scale)) };
    });
    const customizationPrice = decorations.reduce((sum, item) => sum + item.price, 0);
    return { basePrice: product.price, customizationPrice, totalPrice: product.price + customizationPrice, decorations };
}
