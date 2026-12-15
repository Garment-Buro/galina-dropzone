import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getPartner, partnerSessionCookie } from "./partners";
import { RequestError } from "./errors";

export function checkoutSession(request: NextRequest) {
  const account = getPartner(request.cookies.get(partnerSessionCookie)?.value);
  return account?.verifiedEmail ? account.identityId : undefined;
}

export function checkoutOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  const expected = process.env.DROPZONE_PUBLIC_ORIGIN
    ? new URL(process.env.DROPZONE_PUBLIC_ORIGIN).origin : request.nextUrl.protocol + "//" + request.headers.get("host");
  if (origin && origin !== expected) throw new RequestError("Откройте оформление на сайте ателье.", 403);
}

export async function checkoutJson(request: NextRequest, handler: () => Promise<object>) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (Number(request.headers.get("content-length")) > 256_000) throw new RequestError("Слишком большой запрос.", 413);
    return NextResponse.json(await handler(), { headers });
  } catch (error) {
    if (error instanceof RequestError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    return NextResponse.json({ error: "Не удалось выполнить запрос. Повторите попытку." }, { status: 500, headers });
  }
}
