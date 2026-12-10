import { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";
import { createOrder, getOrder, payOrder, recordVisit } from "@/lib/server/commerce";
import { RequestError } from "@/lib/server/errors";
import { requestPartnerEmailCode, verifyPartnerEmailCode } from "@/lib/server/partner-email-code";
import { getStorefrontProfile } from "@/lib/server/storefront-profile";
import {
  activatePartner, createPartnerLink, getDashboard, getLegacyProfiles, getPartner, loginLegacyPartner, loginPartner, logoutPartner,
  connectPayout, partnerSessionCookie, requirePartner, savePartnerItem, sessionMaxAge, updatePartnerDetails,
} from "@/lib/server/partners";
import {
  activationSchema, emailCodeRequestSchema, emailCodeVerifySchema, itemSchema, linkSchema, loginSchema, orderSchema,
  partnerDetailsUpdateSchema, profileUpdateSchema, uuidSchema, visitSchema,
} from "@/lib/server/validation";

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
      case "GET partner/session":
        return json({ partner: getPartner(token) });
      case "GET partner/me":
      case "GET partner/storefront-profile":
        return json({ profile: getStorefrontProfile(getPartner(token)) });
      case "GET partner/legacy":
        return json({ profiles: getLegacyProfiles() });
      case "POST partner/activate": {
        const partner = activatePartner(await read(request, activationSchema), token);
        return json({ partner }, 201);
      }
      case "POST partner/details":
        return json({ partner: updatePartnerDetails(await read(request, partnerDetailsUpdateSchema), token) });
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
      case "POST partner/profile": {
        const partner = requirePartner(token);
        await read(request, profileUpdateSchema);
        return json({ partner: connectPayout(partner) });
      }
      case "GET partner/dashboard":
        return json(getDashboard(requirePartner(token)));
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
        const input = await read(request, orderSchema);
        const { order, shopper } = createOrder(input, shopperId, verifiedBuyerId(token));
        return withCookie({ order }, shopperCookie, shopper, sessionMaxAge, 201);
      }
    }

    if (method === "GET" && path[0] === "partner" && path[1] === "documents" && path.length === 3) {
      const partner = requirePartner(token);
      const { downloadPartnerDocument } = await import("@/lib/server/partner-document-pdf");
      return await downloadPartnerDocument(partner, path[2]);
    }

    const orderId = uuidSchema.safeParse(path[1]).data;
    if (path[0] === "orders" && orderId) {
      if (method === "GET" && path.length === 2) return json({ order: getOrder(orderId, shopperId, verifiedBuyerId(token)) });
      if (method === "POST" && path.length === 3 && path[2] === "pay") {
        return json({ order: payOrder(orderId, shopperId, verifiedBuyerId(token)) });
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
