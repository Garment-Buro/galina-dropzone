import { buyerColor } from "@/lib/gb-constructor/colors";
import { checkFitLength, guideForModel } from "./fit-guide";
import { getProductDimensions, getModelBounds, getFitRangeForSize } from "@/lib/gb-constructor/utils/constructor";
import { claimOriginal, originalForSave } from "./design-originals";
import { renderSide } from "./design-render";
import { photoLimit, photoPath } from "@/lib/gb-constructor/photos";
import { type GarmentColor, type PartnerProfile, type Size } from "@/lib/contracts";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { isPilotModel } from "@/lib/production/pilotModels";
import { publicConstructorCatalog } from "./constructor-catalog";
import { record } from "./production/assortment-store";
import { DEFAULT_DECORATION_CATALOG } from "@/lib/gb-constructor/config/defaultDecorations";
import { constructorQuote } from "@/lib/gb-constructor/pricing";
import { constructorVariantImages, constructorVariant } from "@/lib/gb-constructor/selection";
import type { ConstructorItem, ConstructorSave, SavedConstructor } from "@/lib/gb-constructor/snapshot";
import { getProductImageList } from "@/lib/gb-constructor/utils/constructor";
import { database, transaction } from "./db";
import { RequestError } from "./errors";

const presets = new Map(DEFAULT_DECORATION_CATALOG.map((preset) => [preset.id, preset]));

type DesignRow = {
    id: string;
    item_id: string;
    product_id: number;
    document: string;
    price: number;
    size: Size;
    color: GarmentColor;
    status: ConstructorItem["status"];
};
type ItemRow = ConstructorItem & { partner_id: string };
type PublicDesign = Omit<DesignRow, "document">;

export function currentConstructorDesign(itemId: string): PublicDesign | undefined {
    return database().prepare(`
        SELECT id, item_id, product_id, price, size, color, status
        FROM partner_constructor_designs WHERE item_id = ? AND current = 1
    `).get(itemId) as PublicDesign | undefined;
}

function readOwnedItem(owner: string, id: string): ItemRow {
    const row = database().prepare("SELECT id, slug, name, status, partner_id FROM partner_items WHERE id = ? AND partner_id = ?")
        .get(id, owner) as ItemRow | undefined;
    if (!row) throw new RequestError("Вещь не найдена в вашем кабинете.", 404);
    return row;
}

export function loadPartnerConstructor(owner: string, itemId: string): SavedConstructor | { legacy: true } {
    const { id, slug, name, status } = readOwnedItem(owner, itemId);
    const row = database().prepare("SELECT * FROM partner_constructor_designs WHERE item_id = ? AND current = 1")
        .get(itemId) as DesignRow | undefined;
    if (!row) return { legacy: true };
    return { item: { id, slug, name, status }, productId: row.product_id, revision: row.id, draft: JSON.parse(row.document) };
}

export async function savePartnerConstructor(partner: PartnerProfile, input: ConstructorSave, uploader?:string) {
    const owner = partner.identityId;
    const { requestId, productId, draft } = input;
    const id = input.itemId ?? requestId;

    function existingResult() {
        const row = database().prepare("SELECT item_id FROM partner_constructor_designs WHERE id = ?")
            .get(requestId) as { item_id: string } | undefined;
        if (!row) return null;
        const { slug, name, status } = readOwnedItem(owner, row.item_id);
        return { item: { id: row.item_id, slug, name, status }, revision: requestId };
    }

    const replay = existingResult();
    if (replay) return replay;
    const existing = input.itemId && readOwnedItem(owner, input.itemId);
    if (existing && existing.status === "published") throw new RequestError("Опубликованную вещь нельзя изменять.",409);
    if (input.status !== "draft") throw new RequestError("Опубликуйте вещь из настроек публикации или карточки изделия.",409);
    const status = "draft" as const;
    const name = existing ? existing.name : input.publication?.name ?? input.name;
    const pilot = isPilotModel(productId);
    const base = pilot ? publicConstructorCatalog().products.find(row => row.id === productId) : undefined;
    const product = pilot ? base : constructorProduct(productId);
    if (!product) throw new RequestError("Модель недоступна.");
    const customization = draft.customization;
    const size = customization.selectedSize;
    const selection = { size, color: customization.selectedColor };
    const variant = constructorVariant(product, selection);
    if (!variant?.stock_quantity) throw new RequestError("Размер или цвет недоступны.");
    if (base) {
        const material = base.materials.find(row => row.color === selection.color &&
            (customization.selectedMaterialId === undefined || row.id === customization.selectedMaterialId));
        if (!material) throw new RequestError("Материал недоступен для этой основы и цвета.");
        customization.selectedMaterialId = material.id;
        // The API schema strips client material labels. Resolve them from the
        // live assortment and freeze them together with this immutable design.
        if (material.id) {
            const { name, code } = record("fabrics", material.id);
            Object.assign(customization, { material: { name, code } });
        }
    } else if (customization.selectedMaterialId) {
        throw new RequestError("Материал недоступен для этой основы.");
    }
    const variantImages = constructorVariantImages(product, selection);
    const images = variantImages.length >= 2 ? variantImages : getProductImageList(product);
    customization.modelImages = { front: images[0], back: images[1] };

    // Do not accept client-supplied physical dimensions, artwork sources or price overrides.
    if (productId >= 6) {
        const fit = customization.fit;
        const range = getFitRangeForSize(size);
        if (fit && (fit.selectedSize !== size || fit.widthCm<range.width.min || fit.widthCm>range.width.max ||
            (fit.garmentLengthCm === undefined && (fit.lengthCm<range.length.min || fit.lengthCm>range.length.max)))) throw new RequestError("Проверьте мерки в размерах.");
        const garment = getProductDimensions(product,size,selection.color);
        if (fit) {
            garment.widthCm = fit.widthCm;
            if (fit.garmentLengthCm !== undefined) {
                checkFitLength(size, fit, guideForModel(`garment-buro-${productId}`));
                garment.heightCm = fit.garmentLengthCm;
            }
        }
        const box = getModelBounds(garment);
        if (draft.canvasPixelSize.width!==800 || draft.canvasPixelSize.height!==800 ||
            Math.abs(draft.modelBounds.width-box.width)>1 || Math.abs(draft.modelBounds.height-box.height)>1)
            throw new RequestError("Проверьте масштаб макета и выбранный размер.");
        draft.modelBounds = box;
        customization.garment = garment;
        customization.canvas = {widthCm:80,heightCm:80};
        customization.geometry = {canvasPixelSize:draft.canvasPixelSize,modelBounds:box};
    }
    const originals = new Map<string, Uint8Array>();
    const photos = new Set<string>();
    for (const decoration of customization.decorations) {
        const preset = presets.get(decoration.variantId);
        if (!preset) decoration.categoryId = 'prints';
        if (!preset && !decoration.text) {
            photos.add(decoration.originalId ?? decoration.image);
            if (photos.size > photoLimit) throw new RequestError("В макете доступно до пяти своих изображений.");
        }
        if (preset) {
            if (decoration.originalId || decoration.text) throw new RequestError("Проверьте источник украшения.");
            decoration.originalWidth = preset.defaultWidth;
            decoration.originalHeight = preset.defaultHeight ?? preset.defaultWidth;
            decoration.image = preset.src;
            decoration.categoryId = preset.categoryId;
        } else if (decoration.originalId) {
            if (decoration.text) throw new RequestError("Некорректный тип слоя.");
            if (!originals.has(decoration.originalId)) {
                const original = await originalForSave(decoration.originalId, owner, uploader);
                originals.set(original.id, original.bytes);
            }
            decoration.image = photoPath(decoration.originalId);
        } else if (!decoration.image.startsWith("data:image/")) {
            throw new RequestError("Загрузите файл для пользовательского украшения.");
        }
        decoration.widthCm = (decoration.originalWidth ?? 50)*decoration.scale/10;
        decoration.heightCm = (decoration.originalHeight ?? decoration.originalWidth ?? 50)*decoration.scale/10;
    }
    // Incomplete drafts may be saved. Check printability before ordering the sample and before publication.

    const quote = constructorQuote(product, customization.decorations);
    customization.totalPrice = quote.totalPrice;
    const prices = new Map(quote.decorations.map(({ uid, price }) => [uid, price]));
    customization.decorations.forEach((item) => { item.price = prices.get(item.uid)!; });
    const color = buyerColor(variant.color_hex);
    const modelId = `garment-buro-${productId}`;
    const slug = existing ? existing.slug : `item-${id}`;
    const previews = {front: await renderSide(draft, productId, "front", {}, false, originals), back: await renderSide(draft, productId, "back", {}, false, originals)};

    return transaction((db) => {
        const replay = existingResult();
        if (replay) return replay;
        for (const originalId of originals.keys()) claimOriginal(db,originalId,owner,uploader);
        if (existing) {
            const current = currentConstructorDesign(id);
            if (!current || current.status === "published" || current.id !== input.previousRevision) {
                throw new RequestError("Вещь изменена в другом окне. Откройте свежую версию в кабинете.", 409);
            }
            db.prepare("UPDATE partner_items SET model_id = ?, color = ?, size = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                .run(modelId, color, size, status, id);
            db.prepare("UPDATE partner_constructor_designs SET current = 0 WHERE item_id = ? AND current = 1").run(id);
            // A superseded draft may still be in the workshop as an ordered sample.
        } else {
            db.prepare("INSERT INTO partner_items (id, partner_id, slug, name, model_id, color, size, inscription, status) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)")
                .run(id, owner, slug, name, modelId, color, size, status);
            // Guests can edit publication terms before signing in. Save them
            // atomically with the first revision, including after a redirect.
            if (input.publication) {
                const { description, edition, price } = input.publication;
                if (price < quote.totalPrice) throw new RequestError("Проверьте цену в настройках публикации.");
                db.prepare("INSERT INTO publication_settings(item_id, description, edition, price) VALUES(?,?,?,?)")
                    .run(id, description, edition, price);
            }
        }
        db.prepare(`INSERT INTO partner_constructor_designs
            (id, item_id, product_id, document, price, size, color, status, current, front, back)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
            .run(requestId, id, productId, JSON.stringify(draft), quote.totalPrice, size, color, status, previews.front, previews.back);
        return { item: { id, slug, status, name }, revision: requestId };
    });
}

export function partnerConstructorPreview(id: string, side: "front" | "back", owner: string | null) {
    const row = database().prepare(`
        SELECT d.${side} AS image, d.status FROM partner_constructor_designs d
        JOIN partner_items i ON i.id = d.item_id
        WHERE d.id = ? AND (d.status = 'published' OR i.partner_id = ?)
    `).get(id, owner) as { image: Uint8Array; status: ConstructorItem["status"] } | undefined;
    if (!row) throw new RequestError("Изображение вещи недоступно.", 404);
    return new Response(new Uint8Array(row.image), {
        headers: {
            "Content-Type": "image/webp",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": row.status === "published" ? "public, max-age=31536000, immutable" : "private, no-store",
        },
    });
}
