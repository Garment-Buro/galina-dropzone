import { readFile } from "node:fs/promises";
import { join } from "node:path";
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

async function pngSource(source: string) {
    const bytes = source.startsWith("data:image/")
        ? Buffer.from(source.slice(source.indexOf(",") + 1), "base64")
        : await readFile(join(process.cwd(), "public", source));
    const image = sharp(bytes, { limitInputPixels: 16_777_216 });
    const { format } = await image.metadata();
    if (format !== "png" && format !== "jpeg" && format !== "webp") {
        throw new RequestError("Для украшения используйте PNG, JPEG или WebP.");
    }
    const { data, info } = await image.rotate().resize(1000, 1000, { fit: "inside", withoutEnlargement: true })
        .png().toBuffer({ resolveWithObject: true });
    return { uri: `data:image/png;base64,${data.toString("base64")}`, width: info.width, height: info.height };
}

async function designPreviews(draft: ConstructorSave["draft"]) {
    const { customization: { modelImages, decorations }, modelBounds, canvasPixelSize } = draft;
    const sources = new Map<string, ReturnType<typeof pngSource>>();
    function image(source: string) {
        const previous = sources.get(source);
        if (previous) return previous;
        const loading = pngSource(source);
        sources.set(source, loading);
        return loading;
    }
    const render = async (side: "front" | "back") => {
        const modelSrc = await image(modelImages[side]);
        const symbols = new Map<string, { id: string; svg: string }>();
        // Resolve unique raster sources sequentially to bound peak native image memory.
        const overlays: string[] = [];
        for (const decoration of decorations) {
            if (decoration.view !== side) continue;
            let symbol = symbols.get(decoration.image);
            if (!symbol) {
                const { uri, width, height } = await image(decoration.image);
                const id = `asset-${symbols.size}`;
                symbol = { id, svg: `<symbol id="${id}" viewBox="0 0 ${width} ${height}"><image href="${uri}" width="${width}" height="${height}"/></symbol>` };
                symbols.set(decoration.image, symbol);
            }
            const width = (decoration.originalWidth ?? 50) * decoration.scale;
            const height = (decoration.originalHeight ?? decoration.originalWidth ?? 50) * decoration.scale;
            overlays.push(`<use href="#${symbol.id}" x="${decoration.x - width / 2}" y="${decoration.y - height / 2}" width="${width}" height="${height}" transform="rotate(${decoration.rotation} ${decoration.x} ${decoration.y})"/>`);
        }
        const { x, y, width, height } = modelBounds;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 ${canvasPixelSize.width} ${canvasPixelSize.height}"><defs>${Array.from(symbols.values(), symbol => symbol.svg).join("")}</defs><image href="${modelSrc.uri}" x="${x}" y="${y}" width="${width}" height="${height}"/>${overlays.join("")}</svg>`;
        return sharp(Buffer.from(svg)).trim({ background: "#00000000" }).webp({ quality: 92 }).toBuffer();
    };
    return { front: await render("front"), back: await render("back") };
}

export async function savePartnerConstructor(partner: PartnerProfile, input: ConstructorSave) {
    const owner = partner.identityId;
    const { requestId, productId, name, draft } = input;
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
    const status = existing && existing.status === "published" ? "published" : input.status;
    if (status === "published" && !partner.profileComplete) throw new RequestError("Заполни данные партнёра в профиле.", 403);
    const product = constructorProduct(productId);
    if (!product) throw new RequestError("Модель недоступна.");
    const customization = draft.customization;
    const size = customization.selectedSize;
    const selection = { size, color: customization.selectedColor };
    const variant = constructorVariant(product, selection);
    if (!variant?.stock_quantity) throw new RequestError("Размер или цвет недоступны.");
    const variantImages = constructorVariantImages(product, selection);
    const images = variantImages.length >= 2 ? variantImages : getProductImageList(product);
    customization.modelImages = { front: images[0], back: images[1] };

    for (const decoration of customization.decorations) {
        const preset = presets.get(decoration.variantId);
        if (preset) {
            decoration.image = preset.src;
            decoration.categoryId = preset.categoryId;
        } else if (!decoration.image.startsWith("data:image/")) {
            throw new RequestError("Загрузите файл для пользовательского украшения.");
        }
    }

    const quote = constructorQuote(product, customization.decorations);
    customization.totalPrice = quote.totalPrice;
    const prices = new Map(quote.decorations.map(({ uid, price }) => [uid, price]));
    customization.decorations.forEach((item) => { item.price = prices.get(item.uid)!; });
    const color = buyerColor(variant.color_hex);
    const modelId = `garment-buro-${productId}`;
    const slug = existing ? existing.slug : `item-${id}`;
    const previews = await designPreviews(draft).catch(() => {
        throw new RequestError("Не удалось подготовить изображения вещи. Проверьте загруженные файлы.");
    });

    return transaction((db) => {
        const replay = existingResult();
        if (replay) return replay;
        if (existing) {
            const current = currentConstructorDesign(id);
            if (!current || current.id !== input.previousRevision) {
                throw new RequestError("Вещь изменена в другом окне. Откройте свежую версию в кабинете.", 409);
            }
            db.prepare("UPDATE partner_items SET name = ?, model_id = ?, color = ?, size = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                .run(name, modelId, color, size, status, id);
            db.prepare("UPDATE partner_constructor_designs SET current = 0 WHERE item_id = ? AND current = 1").run(id);
            // Old published revisions remain available for previous orders. Superseded draft images have no consumers.
            db.prepare("DELETE FROM partner_constructor_designs WHERE item_id = ? AND current = 0 AND status = 'draft'").run(id);
        } else {
            db.prepare("INSERT INTO partner_items (id, partner_id, slug, name, model_id, color, size, inscription, status) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)")
                .run(id, owner, slug, name, modelId, color, size, status);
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
