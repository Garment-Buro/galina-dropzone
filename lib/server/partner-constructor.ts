import { getProductDimensions, getModelBounds, getFitRangeForSize } from "@/lib/gb-constructor/utils/constructor";
import { claimOriginal, originalForSave } from "./design-originals";
import { renderSide } from "./design-render";
import sharp from "sharp";
import { type GarmentColor, type PartnerProfile, type Size } from "@/lib/contracts";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { DEFAULT_DECORATION_CATALOG } from "@/lib/gb-constructor/config/defaultDecorations";
import { constructorQuote } from "@/lib/gb-constructor/pricing";
import { constructorVariantImages, constructorVariant } from "@/lib/gb-constructor/selection";
import type { ConstructorItem, ConstructorSave, SavedConstructor } from "@/lib/gb-constructor/snapshot";
import { getProductImageList } from "@/lib/gb-constructor/utils/constructor";
import { database, transaction } from "./db";
import { RequestError } from "./errors";
import { prepareK52Pattern } from "./k52-preview";
import { qaCutEnabled,qaPngEnabled } from "./production/qa-cut";
import { prepareQaBackPrint,prepareQaPngBackPrint,storeQaBackPrint } from "./k52-qa-back-print";
import { storeQaBicep2d } from "./k52-qa-bicep-2d";

export function buyerColor(hex: string | null): GarmentColor {
    return /^#(?:f|e)/i.test(hex ?? "") ? "milk" : "black";
}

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
        const row = database().prepare("SELECT item_id, document FROM partner_constructor_designs WHERE id = ?")
            .get(requestId) as { item_id: string; document: string } | undefined;
        if (!row) return null;
        const { slug, name, status } = readOwnedItem(owner, row.item_id);
        const previous = (JSON.parse(row.document) as ConstructorSave["draft"]).customization.k52;
        const submitted = draft.customization.k52;
        if ((previous || submitted) && (!previous || !submitted || previous.calculationId !== submitted.calculationId ||
            previous.dimensions.lengthMm !== submitted.dimensions.lengthMm ||
            previous.dimensions.widthMm !== submitted.dimensions.widthMm ||
            previous.dimensions.sleeveMm !== submitted.dimensions.sleeveMm ||
            (previous.dimensions.bicepMm ?? 0) !== (submitted.dimensions.bicepMm ?? 0) ||
            (previous.dimensions.hemMm ?? 0) !== (submitted.dimensions.hemMm ?? 0) || previous.fixturePrint !== submitted.fixturePrint ||
            JSON.stringify(previous.qaPng ?? null)!==JSON.stringify(submitted.qaPng ?? null))) {
            throw new RequestError("Эта попытка сохранения относится к другому расчёту K52.",409);
        }
        return { item: { id: row.item_id, slug, name, status }, revision: requestId };
    }

    if (draft.customization.k52?.qaPng && !qaPngEnabled()) throw new RequestError("Пробный PNG доступен только на учебном стенде.",409);
    const replay = existingResult();
    if (replay) return replay;
    const existing = input.itemId && readOwnedItem(owner, input.itemId);
    if (existing && existing.status === "published") throw new RequestError("Опубликованную вещь нельзя изменять.",409);
    if (input.status !== "draft") throw new RequestError("Сначала согласуй образец на странице вещи.",409);
    const status = "draft" as const;
    const name = existing ? existing.name : input.name;
    const product = constructorProduct(productId);
    if (!product) throw new RequestError("Модель недоступна.");
    const customization = draft.customization;
    if (customization.k52 && (productId !== 6 || customization.decorations.length)) {
        throw new RequestError("Проверочный образец размеров доступен для К52 без декора.", 422);
    }
    if (customization.k52?.fixturePrint && !qaCutEnabled()) throw new RequestError("Пробный принт доступен только на учебном стенде.",409);
    if (customization.k52?.dimensions.bicepMm && !qaCutEnabled()) throw new RequestError("Пробная ширина рукава доступна только на учебном стенде.",409);
    if (customization.k52?.dimensions.hemMm && !qaCutEnabled()) throw new RequestError("Пробная ширина низа доступна только на учебном стенде.",409);
    const k52Pattern = customization.k52 ? await prepareK52Pattern(customization.k52) : null;
    const qaPrint = k52Pattern && (customization.k52?.qaPng
        ? await prepareQaPngBackPrint(k52Pattern.bytes,requestId,k52Pattern.calculationId,customization.k52.qaPng,owner)
        : customization.k52?.fixturePrint ? prepareQaBackPrint(k52Pattern.bytes,requestId,k52Pattern.calculationId) : null);
    const size = customization.selectedSize;
    const selection = { size, color: customization.selectedColor };
    const variant = constructorVariant(product, selection);
    if (!variant?.stock_quantity) throw new RequestError("Размер или цвет недоступны.");
    const variantImages = constructorVariantImages(product, selection);
    const images = variantImages.length >= 2 ? variantImages : getProductImageList(product);
    customization.modelImages = { front: images[0], back: images[1] };

    // Do not accept client-supplied physical dimensions, artwork sources or price overrides.
    if (productId >= 6) {
        const fit = customization.fit;
        const range = getFitRangeForSize(size);
        if (fit && (fit.selectedSize !== size || fit.widthCm<range.width.min || fit.widthCm>range.width.max ||
            fit.lengthCm<range.length.min || fit.lengthCm>range.length.max)) throw new RequestError("Проверьте мерки в размерах.");
        const garment = getProductDimensions(product,size,selection.color);
        if (fit) garment.widthCm = fit.widthCm;
        const box = getModelBounds(garment);
        if (draft.canvasPixelSize.width!==800 || draft.canvasPixelSize.height!==800 ||
            Math.abs(draft.modelBounds.width-box.width)>1 || Math.abs(draft.modelBounds.height-box.height)>1)
            throw new RequestError("Проверьте масштаб макета и выбранный размер.");
        draft.modelBounds = box;
        customization.garment = garment;
        customization.canvas = {widthCm:80,heightCm:80};
        customization.geometry = {canvasPixelSize:draft.canvasPixelSize,modelBounds:box};
    }
    const normalized = new Map<string,string>();
    for (const decoration of customization.decorations) {
        const preset = presets.get(decoration.variantId);
        if (!preset) decoration.categoryId = 'prints';
        if (preset) {
            if (decoration.originalId || decoration.text) throw new RequestError("Проверьте источник украшения.");
            decoration.originalWidth = preset.defaultWidth;
            decoration.originalHeight = preset.defaultHeight ?? preset.defaultWidth;
            decoration.image = preset.src;
            decoration.categoryId = preset.categoryId;
        } else if (decoration.originalId) {
            if (decoration.text) throw new RequestError("Некорректный тип слоя.");
            const original = originalForSave(decoration.originalId,owner,uploader);
            if (!normalized.has(original.id)) {
                if (normalized.size >= 5) throw new RequestError("В макете доступно до пяти своих изображений.");
                const small = await sharp(original.bytes).autoOrient().resize(960,960,{fit:"inside",withoutEnlargement:true})
                    .webp({quality:90}).toBuffer();
                normalized.set(original.id,`data:image/webp;base64,${small.toString("base64")}`);
            }
            decoration.image = normalized.get(original.id)!;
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
    const previews = {front: await renderSide(draft,productId,"front"), back: await renderSide(draft,productId,"back")};

    return transaction((db) => {
        const replay = existingResult();
        if (replay) return replay;
        for (const originalId of normalized.keys()) claimOriginal(db,originalId,owner,uploader);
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
        }
        db.prepare(`INSERT INTO partner_constructor_designs
            (id, item_id, product_id, document, price, size, color, status, current, front, back)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
            .run(requestId, id, productId, JSON.stringify(draft), quote.totalPrice, size, color, status, previews.front, previews.back);
        if (k52Pattern) {
            db.prepare("INSERT INTO constructor_k52_patterns(revision,calculation_id,filename,bytes) VALUES(?,?,?,?)")
                .run(requestId, k52Pattern.calculationId, k52Pattern.filename, k52Pattern.bytes);
            if (qaPrint) storeQaBackPrint(db,qaPrint);
            if (k52Pattern.qa2d) storeQaBicep2d(db,requestId,k52Pattern.calculationId,k52Pattern.qa2d);
        }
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
