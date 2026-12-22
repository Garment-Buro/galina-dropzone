import { z } from "zod";
import type { ConstructorDraftState } from "./types";

export const maxDesignBytes = 5_000_000;
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const dimension = z.number().positive().max(4096);
const point = z.number().min(-4096).max(8192);
const dimensions = z.object({ width: dimension, height: dimension });
const bounds = dimensions.extend({ x: point, y: point });
const centimeters = z.number().positive().max(1000);
const vanillaImage = z.string().regex(/^\/gb-constructor\/(models|decorations)\/[a-zA-Z0-9_/.-]+\.(?:png|webp|jpe?g)$/).max(160);
const photo = z.string().regex(/^\/api\/design\/photos\/[a-f0-9-]{36}$/);
const raster = z.string().max(2_000_000).regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/);
const view = z.enum(["front", "back"]);
const modelImage = z.union([vanillaImage, z.string().regex(/^\/api\/constructor\/model\/[1-9]\d{0,5}$/)]);
const views = z.object({ front: modelImage, back: modelImage });
const range = z.object({ min: centimeters, max: centimeters });
const decoration = z.object({
    uid: identifier,
    variantId: identifier,
    categoryId: z.enum(["prints", "rivets", "distress", "zippers", "pullers", "embroidery"]).optional(),
    view,
    name: z.string().max(200),
    price: z.number().min(0).max(100000),
    image: z.union([vanillaImage, raster, photo]),
    originalId: z.uuid().optional(),
    originalWidth: dimension.optional(),
    originalHeight: dimension.optional(),
    widthCm: centimeters,
    heightCm: centimeters,
    x: point,
    y: point,
    scale: z.number().positive().max(60),
    rotation: z.number().min(-36000).max(36000),
    text: z.object({
        content: z.string().max(200),
        editable: z.boolean().optional(),
        maxLength: z.int().min(1).max(48).optional(),
        fontId: z.enum(["manrope", "inter", "mono", "serif"]),
        fontSize: z.number().min(12).max(120),
        color: z.string().regex(/^#[0-9a-f]{6}$/i),
    }).refine(text => !text.editable || (
        text.maxLength !== undefined && text.content.length <= text.maxLength
        && text.content.trim().length > 0 && !/[\r\n]/.test(text.content)
    ), { message: "Поле покупателя должно содержать пример в одну строку в пределах лимита." }).optional(),
});

export const constructorDraftSchema = z.object({
    activeView: view,
    canvasPixelSize: dimensions,
    modelBounds: bounds,
    customization: z.object({
        kind: z.literal("constructor"),
        selectedSize: z.enum(["XS", "S", "M", "L", "XL", "XXL"]),
        selectedColor: z.string().min(1).max(80),
        selectedMaterialId: z.int().nonnegative().optional(),
        modelImages: views,
        canvas: z.object({ widthCm: centimeters, heightCm: centimeters }),
        garment: z.object({ widthCm: centimeters, heightCm: centimeters }),
        fit: z.object({
            selectedSize: z.string().max(10),
            sleeveMode: z.enum(["standard", "height"]),
            lengthCm: centimeters,
            garmentLengthCm: centimeters.optional(),
            widthCm: centimeters,
            lengthRange: range,
            widthRange: range,
        }).optional(),
        geometry: z.object({ canvasPixelSize: dimensions, modelBounds: bounds }).optional(),
        decorations: z.array(decoration).max(100).refine(items => new Set(items.map(item => item.uid)).size === items.length),
        totalPrice: z.number().min(0).max(1000000),
        comment: z.string().max(300).optional(),
    }),
}) satisfies z.ZodType<ConstructorDraftState>;

export const publicationSchema = z.object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(1000),
    edition: z.int().min(1).max(10000),
    price: z.int().min(1).max(1000000),
});

export const constructorSaveSchema = z.object({
    publication: publicationSchema.optional(),
    requestId: z.uuid(),
    itemId: z.uuid().optional(),
    previousRevision: z.uuid().optional(),
    productId: z.int().positive(),
    name: z.string().trim().min(1).max(80),
    status: z.enum(["draft", "published"]),
    draft: constructorDraftSchema,
});

export type ConstructorSave = z.infer<typeof constructorSaveSchema>;
export type ConstructorItem = { id: string; slug: string; name: string; status: "draft" | "published" };
export type SavedConstructor = { revision: string; productId: number; item: ConstructorItem; draft: ConstructorDraftState };

export function constructorPreview(revision: string, side: "front" | "back" = "front") {
    return `/api/gb-preview/${revision}/${side}`;
}
