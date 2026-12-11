import { z } from "zod";
import { getModel } from "@/lib/catalog";
import { isCheckoutPhone, paymentMethodIds } from "@/lib/checkout";
import { sizes, garmentColors, inscriptionLimit, orderQuantityLimit, type GarmentDesign } from "@/lib/contracts";
import { SIZE_FIT_RANGES } from "@/lib/gb-constructor/constants";
import { letteringSchema } from "@/lib/lettering-schema";
import { credentialsSchema, partnerDetailsSchema, partnerEmailSchema, payoutDetailsSchema } from "@/lib/partner-account";
import { RequestError } from "@/lib/server/errors";

export const uuidSchema = z.uuid();
export const slugSchema = z.string().max(80).regex(/^[a-z0-9-]+$/);
const legacyLoginSchema = z.strictObject({ identityId: z.enum(["adult", "minor"]) });
export const loginSchema = z.union([credentialsSchema, legacyLoginSchema]);
export const emailCodeRequestSchema = z.strictObject({ email: partnerEmailSchema });
export const emailCodeVerifySchema = z.strictObject({
  challengeId: z.uuidv4(),
  code: z.string().regex(/^[0-9]{6}$/),
});
const taxStatusSchema = z.enum(["person", "self", "ip"]);
const verificationMethodSchema = z.enum(["bank", "gosuslugi", "support"]);
const garmentColorSchema = z.enum(garmentColors.map((color) => color.id));

const designSchema = z.object({
  modelId: slugSchema,
  color: garmentColorSchema,
  size: z.enum(sizes),
  inscription: z.string().trim().max(inscriptionLimit),
});

const utmField = z.string().trim().max(80);
export const utmSchema = z.object({
  utm_source: utmField,
  utm_medium: utmField,
  utm_campaign: utmField,
});

export const activationSchema = partnerDetailsSchema.extend({
  password: partnerDetailsSchema.shape.password.optional(),
  verificationMethod: verificationMethodSchema,
  taxStatus: taxStatusSchema,
  offerConsent: z.boolean(),
  dataConsent: z.boolean(),
  parentConsent: z.boolean(),
  selfEmployedVerified: z.boolean(),
  payoutDetails: payoutDetailsSchema.optional(),
});

export const partnerDetailsUpdateSchema = activationSchema.omit({ password: true }).extend({
  expectedOfferAcceptedAt: z.iso.datetime(),
  signingCode: z.string().regex(/^[0-9]{6}$/),
});

export const profileUpdateSchema = z.strictObject({ action: z.literal("payout") });

export const partnerPayoutChangeSchema = z.discriminatedUnion("action", [
  payoutDetailsSchema.extend({ action: z.enum(["add", "edit"]), id: uuidSchema }),
  z.strictObject({ action: z.enum(["primary", "delete"]), id: uuidSchema }),
]);

export const itemSchema = designSchema.extend({
  id: uuidSchema.optional(),
  draftRequestId: uuidSchema.optional(),
  name: z.string().trim().min(1).max(80),
  status: z.enum(["draft", "published"]),
  lettering: letteringSchema.optional(),
}).refine(({ id, draftRequestId, status }) => !draftRequestId || (!id && status === "draft"));

export const linkSchema = utmSchema.extend({ itemId: uuidSchema });
export const visitSchema = utmSchema.partial().extend({
  slug: slugSchema,
  ref: uuidSchema.optional(),
  viewId: uuidSchema,
});

export const purchaseSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("product"), slug: slugSchema, size: z.enum(sizes), visitId: uuidSchema.optional(), constructorDesignId: uuidSchema.optional(),
    fit: z.object({
      sleeveMode: z.enum(["standard", "height"]),
      lengthCm: z.int(),
      widthCm: z.int(),
    }).optional(),
    customization: z.object({
      color: garmentColorSchema,
      lettering: letteringSchema,
    }).optional(),
  }),
  z.object({ kind: z.literal("custom"), design: designSchema }),
]).refine(selection => {
  if (selection.kind !== "product" || !selection.fit) return true;
  const { length, width } = SIZE_FIT_RANGES[selection.size];
  const { lengthCm, widthCm } = selection.fit;
  return lengthCm >= length.min && lengthCm <= length.max && widthCm >= width.min && widthCm <= width.max;
});

const deliveryAddressSchema = z.string().trim().min(5).max(200);
const checkoutSchema = z.object({
  delivery: z.discriminatedUnion("method", [
    z.object({ method: z.literal("pickup") }),
    z.object({ method: z.literal("courier"), address: deliveryAddressSchema }),
  ]),
  recipient: z.object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().max(32).refine(isCheckoutPhone),
  }),
  payment: z.enum(paymentMethodIds),
  offerAccepted: z.literal(true),
  privacyAccepted: z.literal(true),
});

export const checkoutDetailsSchema = checkoutSchema.extend({
  deliveryPrice: z.int().min(0),
  deliveryAddress: deliveryAddressSchema,
});

export const orderSchema = z.object({
  requestId: uuidSchema,
  items: z.array(z.object({ selection: purchaseSchema, quantity: z.int().min(1).max(orderQuantityLimit) })).min(1).max(30),
  checkout: checkoutSchema.optional(),
});

export const customerAddressSchema = z.strictObject({
  id: uuidSchema.optional(),
  label: z.string().trim().min(1).max(60),
  address: deliveryAddressSchema,
});

export const customerPreferencesSchema = z.strictObject({
  preferredPayment: z.enum(paymentMethodIds).nullable().optional(),
  orderNotifications: z.boolean().optional(),
}).refine(({ preferredPayment, orderNotifications }) => preferredPayment !== undefined || orderNotifications !== undefined);

export const customerPaymentChangeSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("save"), method: z.enum(paymentMethodIds), previousMethod: z.enum(paymentMethodIds).optional(), preferred: z.boolean() }),
  z.strictObject({ action: z.literal("delete"), method: z.enum(paymentMethodIds) }),
]);

export const customerConfigurationSchema = z.strictObject({
  id: uuidSchema.optional(),
  selection: purchaseSchema,
});

export function requireModel(design: GarmentDesign) {
  const model = getModel(design.modelId);
  if (!model || !model.sizes.includes(design.size) || !model.colors.includes(design.color)) {
    throw new RequestError("Модель, размер или цвет недоступны.");
  }
  return model;
}
