import { constructorModelImage, publicConstructorCatalog } from "@/lib/server/constructor-catalog";
import { getRelease, changeRelease, releaseAction } from "@/lib/server/partner-release";
import { freezeOrderImages } from "@/lib/server/design-previews";
import { uploadCookie } from "@/lib/server/design-originals";
import { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import { constructorSaveSchema, maxDesignBytes } from "@/lib/gb-constructor/snapshot";
import { profileAppearanceUpdateSchema } from "@/lib/profile-appearance";
import { createOrder, getCustomerOrder, getCustomerOrders, getOrder, payOrder, recordVisit } from "@/lib/server/commerce";
import {
  changeCustomerPaymentMethod, deleteCustomerAddress, deleteCustomerConfiguration, getCustomerConfiguration, getCustomerConfigurations, getCustomerSettings,
  saveCustomerAddress, saveCustomerConfiguration, updateCustomerPreferences,
} from "@/lib/server/customer";
import { loadPartnerConstructor, partnerConstructorPreview, savePartnerConstructor } from "@/lib/server/partner-constructor";
import { RequestError } from "@/lib/server/errors";
import { cdekMode, checkoutMode, checkoutStore } from "@/lib/server/checkout-store";
import { recheckDelivery } from "@/lib/server/cdek";
import { checkPaymentSettings, customerCardLast4 } from "@/lib/server/checkout-payment";
import { quoteOrderLines } from "@/lib/server/commerce";
import { payoutAccountIssue, taxIdentitySchema } from "@/lib/partner-account";
import { signingNumber, signingScope, verifyTaxStatus } from "@/lib/server/partner-tax";
import { requestPartnerEmailCode, requestSigningSms, verifyPartnerEmailCode, verifySigningCode } from "@/lib/server/partner-email-code";
import { getCustomerAccount, getStorefrontProfile } from "@/lib/server/storefront-profile";
import {
  activatePartner, createPartnerLink, getDashboard, getLegacyProfiles, getPartner, getPartnerPayoutAccounts, loginLegacyPartner, loginPartner, logoutPartner,
  partnerSessionCookie, removeLegacyPayoutMask, requirePartner, savePartnerItem, sessionMaxAge, updatePartnerDetails, updatePartnerPayoutAccounts, updateProfileAppearance,
} from "@/lib/server/partners";
import {
  activationSchema, agreementSchema, customerAddressSchema, customerConfigurationSchema, customerPaymentChangeSchema, customerPreferencesSchema, emailCodeRequestSchema,
  emailCodeVerifySchema, itemSchema, linkSchema, loginSchema, notificationUpdateSchema, orderSchema,
  partnerDetailsUpdateSchema, partnerPayoutChangeSchema, confirmedPayoutChangeSchema, uuidSchema, visitSchema,
} from "@/lib/server/validation";
import { getNotifications, updateNotifications } from "@/lib/server/notifications";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ path: string[] }> };
const partnerCookie = partnerSessionCookie;
const shopperCookie = "dropzone_shopper";
const publicOrigin = process.env.DROPZONE_PUBLIC_ORIGIN
  ? new URL(process.env.DROPZONE_PUBLIC_ORIGIN).origin
  : undefined;
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  secure: publicOrigin?.startsWith("https://") ?? false,
} as const;

function json<T>(body: T, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function read<T>(request: NextRequest, schema: ZodType<T>) {
  const result = schema.safeParse(await request.json().catch(() => null));
  if (!result.success) throw new RequestError("Проверьте значения полей.");
  return result.data;
}

function withCookie<T>(body: T, key: string, value: string, maxAge: number, status = 200) {
  const response = json(body, status);
  response.cookies.set(key, value, { ...cookieOptions, maxAge });
  return response;
}

function verifiedBuyerId(token?: string) {
  const partner = getPartner(token);
  return partner?.verifiedEmail ? partner.identityId : undefined;
}

function requireCustomerId(token?: string) {
  const ownerId = verifiedBuyerId(token);
  if (!ownerId) throw new RequestError("Войди в личный кабинет по почте.", 401);
  return ownerId;
}

async function handle(request: NextRequest, context: RouteContext) {
  try {
    const { path } = await context.params;
    const endpoint = path.join("/");
    const method = request.method;
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    const requestOrigin = publicOrigin ?? (host ? `${request.nextUrl.protocol}//${host}` : request.nextUrl.origin);
    if (method !== "GET" && origin && origin !== requestOrigin) {
      throw new RequestError("Действие доступно со страницы пилота.", 403);
    }
    const token = request.cookies.get(partnerCookie)?.value;
    const shopperId = uuidSchema.safeParse(request.cookies.get(shopperCookie)?.value).data;
    const key = `${method} ${endpoint}`;

    switch (key) {
      case "GET constructor/catalog":
        return json(publicConstructorCatalog());
      case "GET customer":
        return json({ customer: getCustomerAccount(getPartner(token)) });
      case "GET customer/orders":
        return json({ orders: getCustomerOrders(requireCustomerId(token)) });
      case "GET customer/notifications":
        return json(getNotifications(requireCustomerId(token), "customer"));
      case "POST customer/notifications": {
        const input = await read(request, notificationUpdateSchema);
        return json(updateNotifications(requireCustomerId(token), "customer", input));
      }
      case "GET customer/settings":
        return json({ settings: getCustomerSettings(requireCustomerId(token)) });
      case "POST customer/addresses": {
        const ownerId = requireCustomerId(token);
        const input = await read(request, customerAddressSchema);
        return json({ settings: saveCustomerAddress(ownerId, input) });
      }
      case "POST customer/preferences": {
        const ownerId = requireCustomerId(token);
        const input = await read(request, customerPreferencesSchema);
        return json({ settings: updateCustomerPreferences(ownerId, input) });
      }
      case "POST customer/payment-methods": {
        const ownerId = requireCustomerId(token);
        return json({ settings: changeCustomerPaymentMethod(ownerId, await read(request, customerPaymentChangeSchema)) });
      }
      case "GET customer/configurations":
        return json({ configurations: getCustomerConfigurations(requireCustomerId(token)) });
      case "POST customer/configurations": {
        const ownerId = requireCustomerId(token);
        const { selection, id } = await read(request, customerConfigurationSchema);
        return json({ configuration: saveCustomerConfiguration(ownerId, selection, id) });
      }
      case "GET partner/session":
        return json({ partner: getPartner(token) });
      case "GET partner/me":
      case "GET partner/storefront-profile":
        return json({ profile: getStorefrontProfile(getPartner(token)) });
      case "GET partner/legacy":
        return json({ profiles: getLegacyProfiles() });
      case "POST partner/check-tax":
        return json(await verifyTaxStatus(requirePartner(token), await read(request, taxIdentitySchema)));
      case "POST partner/signing-code": {
        const input = await read(request, agreementSchema);
        const scope = signingScope(requirePartner(token), input);
        return json(await requestSigningSms(input.email, publicOrigin ? request.headers.get("x-real-ip") : null, scope, input.signingPhone));
      }
      case "POST partner/activate":
      case "POST partner/details": {
        const input = key === "POST partner/details"
          ? await read(request, partnerDetailsUpdateSchema) : await read(request, activationSchema);
        const scope = signingScope(requirePartner(token), input);
        verifySigningCode(input.challengeId, input.signingCode, publicOrigin ? request.headers.get("x-real-ip") : null, scope, input.email);
        if (input.expectedOfferAcceptedAt !== undefined) return json({ partner: updatePartnerDetails(input, token) });
        return json({ partner: activatePartner(input, token) }, 201);
      }
      case "POST partner/profile-appearance":
        return json({ partner: updateProfileAppearance(await read(request, profileAppearanceUpdateSchema), token) });
      case "POST partner/email-code/request": {
        const { email } = await read(request, emailCodeRequestSchema);
        // The public Nginx endpoint overwrites X-Real-IP. Never trust a client-supplied forwarding chain.
        const address = publicOrigin ? request.headers.get("x-real-ip") : null;
        return json(await requestPartnerEmailCode(email, address));
      }
      case "POST partner/email-code/verify": {
        const { challengeId, code } = await read(request, emailCodeVerifySchema);
        const address = publicOrigin ? request.headers.get("x-real-ip") : null;
        const { partner: account, token: newToken } = verifyPartnerEmailCode(challengeId, code, address, token);
        return withCookie({ account }, partnerCookie, newToken, sessionMaxAge);
      }
      case "POST partner/login": {
        const input = await read(request, loginSchema);
        const { partner, token: newToken } = "identityId" in input
          ? loginLegacyPartner(input.identityId, token)
          : await loginPartner(input, token);
        return withCookie({ partner }, partnerCookie, newToken, sessionMaxAge);
      }
      case "DELETE partner/session":
        logoutPartner(token);
        return withCookie({ ok: true }, partnerCookie, "", 0);
      case "GET partner/payout-accounts":
        return json({ accounts: getPartnerPayoutAccounts(requirePartner(token).identityId) });
      case "POST partner/payout-code":
      case "POST partner/payout-accounts": {
        const partner = requirePartner(token);
        const phone = signingNumber(partner.identityId);
        if (!phone || !partner.verifiedEmail || !partner.email || !partner.payoutAgreement) {
          throw new RequestError("Подтверди данные партнёра и обнови договор в профиле.", 403);
        }
        const address = publicOrigin ? request.headers.get("x-real-ip") : null;
        const scope = (change: unknown) => JSON.stringify(["payout", partner.identityId, partner.offerAcceptedAt, change]);
        if (key === "POST partner/payout-code") {
          const change = await read(request, partnerPayoutChangeSchema);
          if ("accountNumber" in change) {
            const issue = payoutAccountIssue(partner.taxStatus, change.accountNumber);
            if (issue) throw new RequestError(issue);
          }
          return json(await requestSigningSms(partner.email, address, scope(change), phone, true));
        }
        const input = await read(request, confirmedPayoutChangeSchema);
        verifySigningCode(input.challengeId, input.code, address, scope(input.change), partner.email);
        return json(updatePartnerPayoutAccounts(input.change, token));
      }
      case "GET partner/dashboard":
        return json(getDashboard(requirePartner(token)));
      case "GET partner/notifications":
        return json(getNotifications(requirePartner(token).identityId, "partner"));
      case "POST partner/notifications": {
        const input = await read(request, notificationUpdateSchema);
        return json(updateNotifications(requirePartner(token).identityId, "partner", input));
      }
      case "POST partner/constructor": {
        const partner = requirePartner(token);
        if (Number(request.headers.get("content-length")) > maxDesignBytes) {
          throw new RequestError("Макет слишком большой.", 413);
        }
        const reader = request.body?.getReader();
        const decoder = new TextDecoder();
        let body = "";
        let bytes = 0;
        if (reader) {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maxDesignBytes) {
              await reader.cancel();
              throw new RequestError("Макет слишком большой.", 413);
            }
            body += decoder.decode(value, { stream: true });
          }
          body += decoder.decode();
        }
        let payload: unknown;
        try { payload = JSON.parse(body); } catch { throw new RequestError("Не удалось прочитать макет."); }
        const design = constructorSaveSchema.safeParse(payload);
        if (!design.success) throw new RequestError("Проверьте размер, цвет и изображения макета.");
        return json(await savePartnerConstructor(partner, design.data, request.cookies.get(uploadCookie)?.value));
      }
      case "POST partner/items": {
        const partner = requirePartner(token);
        return json({ item: savePartnerItem(partner, await read(request, itemSchema)) });
      }
      case "POST partner/links": {
        const partner = requirePartner(token);
        return json({ link: createPartnerLink(partner, await read(request, linkSchema)) }, 201);
      }
      case "POST visits": {
        const { visitId, shopper } = recordVisit(await read(request, visitSchema), shopperId);
        return withCookie({ visitId }, shopperCookie, shopper, sessionMaxAge, 201);
      }
      case "POST orders": {
        const owner = requireCustomerId(token);
        const { expectedEmail, ...input } = await read(request, orderSchema);
        if (expectedEmail && getPartner(token)?.email !== expectedEmail)
          throw new RequestError("Аккаунт изменился. Проверьте данные заказа.", 401);
        if (!input.checkout) throw new RequestError("Выберите доставку и получателя.");
        if (cdekMode() !== "demo" && !checkoutStore().prepare("SELECT 1 FROM orders WHERE request_id=? AND buyer_partner_id=?")
          .get(input.requestId, owner)) {
          checkPaymentSettings();
          await recheckDelivery(input.checkout, quoteOrderLines(input.items, shopperId, owner));
        }
        const { order, shopper } = createOrder(input, shopperId, owner);
        await freezeOrderImages(order.items,owner);
        return withCookie({ order }, shopperCookie, shopper, sessionMaxAge, 201);
      }
    }

    if (path[0]==="partner" && path[1]==="items" && path.length===3 && (method==="GET" || method==="POST")) {
      const partner = requirePartner(token);
      return json(method==="GET" ? getRelease(partner.identityId,path[2],partner.profileComplete)
        : changeRelease(partner,path[2],await read(request,releaseAction)));
    }
    if (method === "GET" && path[0] === "constructor" && path[1] === "model" && path.length === 3) {
      const file = constructorModelImage(path[2]);
      return new Response(file.bytes, { headers: {
        "Content-Type": file.contentType, "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
      } });
    }
    if (method === "GET" && path[0] === "gb-preview" && path.length === 3 && (path[2] === "front" || path[2] === "back")) {
      return partnerConstructorPreview(path[1], path[2], getPartner(token)?.identityId ?? null);
    }
    if (method === "GET" && path[0] === "partner" && path[1] === "constructor" && path.length === 3) {
      return json(loadPartnerConstructor(requirePartner(token).identityId, path[2]));
    }
    if (method === "GET" && path[0] === "partner" && path[1] === "documents" && path.length === 3) {
      const partner = requirePartner(token);
      const { downloadPartnerDocument } = await import("@/lib/server/partner-document-pdf");
      return await downloadPartnerDocument(partner, path[2]);
    }

    if (method === "GET" && path[0] === "customer" && path[1] === "orders" && path[3] === "card" && path.length === 4) {
      const id = uuidSchema.safeParse(path[2]).data;
      if (id) return json({ last4: await customerCardLast4(id, requireCustomerId(token)) });
    }

    if (method === "DELETE" && path.length === 3 && path[0] === "partner" && path[1] === "payout-masks") {
      const id = uuidSchema.safeParse(path[2]).data;
      if (id) return json(removeLegacyPayoutMask(id, token));
    }

    if (path[0] === "customer" && path.length === 3) {
      const id = uuidSchema.safeParse(path[2]).data;
      if (id && method === "GET" && path[1] === "orders") {
        return json({ order: getCustomerOrder(id, requireCustomerId(token)) });
      }
      if (id && method === "GET" && path[1] === "configurations") {
        return json({ configuration: getCustomerConfiguration(requireCustomerId(token), id) });
      }
      if (id && method === "DELETE" && path[1] === "addresses") {
        return json({ settings: deleteCustomerAddress(requireCustomerId(token), id) });
      }
      if (id && method === "DELETE" && path[1] === "configurations") {
        deleteCustomerConfiguration(requireCustomerId(token), id);
        return json({ ok: true });
      }
    }

    const orderId = uuidSchema.safeParse(path[1]).data;
    if (path[0] === "orders" && orderId) {
      if (method === "GET" && path.length === 2) return json({ order: getOrder(orderId, shopperId, verifiedBuyerId(token)) });
      if (method === "POST" && path.length === 3 && path[2] === "pay") {
        const owner = requireCustomerId(token);
        const order = getCustomerOrder(orderId,owner);
        if (checkoutMode() !== "demo" || order.checkout?.mode !== "demo") {
          throw new RequestError("Статус этого заказа подтверждается платёжной системой.", 409);
        }
        // A previous request may have stopped between the reservation and rendering.
        await freezeOrderImages(order.items,owner);
        return json({ order: payOrder(orderId, shopperId, owner) });
      }
    }
    throw new RequestError("Маршрут не найден.", 404);
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    console.error("DropZone API", error);
    return json({ error: "Ошибка сервера. Попробуйте ещё раз." }, 500);
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
