import type { NextRequest } from "next/server";
import QRCode from "qrcode";
import { getStaff } from "@/lib/server/production/auth";

export async function GET(request:NextRequest) {
  const path=request.nextUrl.searchParams.get("path") ?? "";
  if (!getStaff(request) || !/^\/production(?:\/label\?token=[\w-]{43}|\?project=\d+(?:&unit=\d+#unit-\d+)?)$/.test(path)) {
    return new Response(null,{status:403});
  }
  const origin=process.env.DROPZONE_PUBLIC_ORIGIN || request.nextUrl.protocol+"//"+request.headers.get("host");
  const size=request.nextUrl.searchParams.get("size")==="512" ? 512 : 256;
  const bytes=await QRCode.toBuffer(new URL(path,origin).href,{width:size,margin:3,errorCorrectionLevel:"M"});
  return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"image/png","Cache-Control":"private, no-store"}});
}
