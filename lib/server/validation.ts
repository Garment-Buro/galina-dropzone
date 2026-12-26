import { signingPhone } from "@/lib/signing-phone";
import { z } from "zod";
import { getModel } from "@/lib/catalog";
import { isCheckoutPhone, isRecipientName, paymentMethodIds } from "@/lib/checkout";
import { partnerVatOptions, sizes, garmentColors, inscriptionLimit, orderQuantityLimit, type GarmentDesign } from "@/lib/contracts";
import { SIZE_FIT_RANGES } from "@/lib/gb-constructor/constants";
import { fieldStylesSchema, letteringSchema } from "@/lib/lettering-schema";
import { credentialsSchema, taxIdentitySchema, partnerEmailSchema, payoutDetailsSchema } from "@/lib/partner-account";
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

export const agreementSchema = taxIdentitySchema.safeExtend({
  vat: z.enum(partnerVatOptions).optional(),
  signingPhone: z.string().max(32).transform(signingPhone).pipe(z.string().min(1)),
  email: partnerEmailSchema,
  proof: z.string().max(128),
  offerConsent: z.literal(true),
  signingConsent: z.literal(true),
  dataConsent: z.literal(true),
  payoutDetails: payoutDetailsSchema.optional(),
  expectedOfferAcceptedAt: z.iso.datetime().optional(),
});

const signedAgreement = agreementSchema.safeExtend({
  challengeId: z.uuidv4(),
  signingCode: z.string().regex(/^[0-9]{6}$/),
});
export const activationSchema = signedAgreement.safeExtend({ expectedOfferAcceptedAt: z.undefined().optional() });
export const partnerDetailsUpdateSchema = signedAgreement.safeExtend({ expectedOfferAcceptedAt: z.iso.datetime() });

export const partnerPayoutChangeSchema = z.discriminatedUnion("action", [
  payoutDetailsSchema.safeExtend({ action: z.enum(["add", "edit"]), id: uuidSchema }),
  z.strictObject({ action: z.enum(["primary", "delete"]), id: uuidSchema }),
]);

export const confirmedPayoutChangeSchema = z.strictObject({
  change: partnerPayoutChangeSchema, challengeId: z.uuidv4(), code: z.string().regex(/^[0-9]{6}$/),
});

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
    sample: z.boolean().optional(),
    fit: z.object({
      sleeveMode: z.enum(["standard", "height"]),
      lengthCm: z.int().positive().max(1000),
      garmentLengthCm: z.number().positive().max(1000).optional(),
      widthCm: z.int(),
    }).optional(),
    customization: z.object({
      color: garmentColorSchema,
      lettering: letteringSchema,
      fieldStyles: fieldStylesSchema.optional(),
      fields: z.record(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), z.string().trim().min(1).max(48)).optional(),
    }).optional(),
  }),
  z.object({ kind: z.literal("custom"), design: designSchema }),
]).refine(selection => {
  if (selection.kind !== "product" || !selection.fit) return true;
  const { length, width } = SIZE_FIT_RANGES[selection.size];
  const { lengthCm, widthCm } = selection.fit;
  // Paired measurements are checked against the live model once the product is resolved.
  return (selection.fit.garmentLengthCm !== undefined || (lengthCm >= length.min && lengthCm <= length.max))
    && widthCm >= width.min && widthCm <= width.max;
});

const deliveryAddressSchema = z.string().trim().min(5).max(200);
const cityCode = z.int().positive();
export const deliveryTargetSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("pickup"), pointCode: z.string().trim().min(1).max(64).optional(), cityCode: cityCode.optional() }),
  z.object({ method: z.literal("courier"), address: deliveryAddressSchema, cityCode: cityCode.optional() }),
]);
const checkoutSchema = z.object({
  delivery: deliveryTargetSchema,
  quoteId: uuidSchema.optional(),
  anotherRecipient: z.boolean().optional(),
  remember: z.boolean().optional(),
  recipient: z.object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().max(32),
    noPatronymic: z.boolean().optional(),
  }),
  payment: z.enum(paymentMethodIds),
  offerAccepted: z.literal(true),
  privacyAccepted: z.literal(true),
});

export const checkoutDetailsSchema = checkoutSchema.extend({
  deliveryPrice: z.int().min(0),
  deliveryAddress: z.string().trim().min(1).max(512),
  city: z.object({ code: cityCode, city: z.string(), region: z.string().optional() }).optional(),
  mode: z.enum(["demo", "sandbox", "live"]).optional(),
  packages: z.array(z.object({ weight: z.int().positive(), length: z.int().positive(), height: z.int().positive(), width: z.int().positive() })).optional(),
  tariff: z.int().positive().optional(),
  senderCityCode: cityCode.optional(),
  periodMin: z.int().nonnegative().optional(),
  periodMax: z.int().nonnegative().optional(),
  productionDays: z.int().nonnegative().optional(),
});

export const orderSchema = z.object({
  expectedEmail: z.string().min(1).max(320).optional(),
  requestId: uuidSchema,
  items: z.array(z.object({ selection: purchaseSchema, quantity: z.int().min(1).max(orderQuantityLimit) })).min(1).max(30),
  // Historical orders may only contain a first name. Validate new orders on submission.
  checkout: checkoutSchema.extend({
    recipient: checkoutSchema.shape.recipient.extend({
      phone: checkoutSchema.shape.recipient.shape.phone.refine(isCheckoutPhone),
    }).refine(recipient => isRecipientName(recipient.name, recipient.noPatronymic), {
      path: ["name"], message: "Укажите ФИО получателя полностью.",
    }),
  }).optional(),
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

const notificationActionSchema = z.strictObject({
  id: uuidSchema.optional(),
  read: z.boolean().optional(),
  delete: z.boolean().optional(),
  markAllRead: z.boolean().optional(),
  clearRead: z.boolean().optional(),
}).refine(value => value.id ? value.read !== undefined || value.delete === true
  : (value.markAllRead === true || value.clearRead === true) && !(value.markAllRead && value.clearRead));

export const notificationUpdateSchema = z.union([
  notificationActionSchema,
  z.strictObject({ readIds: z.array(uuidSchema).min(1).max(100) }),
]);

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
