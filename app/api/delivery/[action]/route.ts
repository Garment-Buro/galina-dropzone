import type { NextRequest } from "next/server";
import { checkoutJson, checkoutOrigin, checkoutSession } from "@/lib/server/checkout-api";
import { cdekMode, checkoutMode } from "@/lib/server/checkout-store";
import { calculateDelivery, cities, pointsForCity } from "@/lib/server/cdek";
import { quoteOrderLines } from "@/lib/server/commerce";
import { deliveryTargetSchema, orderSchema, uuidSchema } from "@/lib/server/validation";
import { RequestError } from "@/lib/server/errors";

export const runtime = "nodejs";

type Context = { params: Promise<{ action: string }> };
const quote = orderSchema.pick({ items: true }).extend({ delivery: deliveryTargetSchema });

export async function GET(request: NextRequest, { params }: Context) {
  return checkoutJson(request, async () => {
    const { action } = await params;
    const search = request.nextUrl.searchParams;
    if (action === "config") return { mode: checkoutMode(), ...(cdekMode() !== checkoutMode() && { deliveryMode: cdekMode() }) };
    if (action === "cities") {
      const query = (search.get("q") || "").trim();
      if (query.length < 2 || query.length > 100) throw new RequestError("Введите название города.");
      return { cities: await cities(query) };
    }
    const code = Number(search.get("city"));
    if (action === "points" && Number.isSafeInteger(code) && code > 0) return { points: await pointsForCity(code) };
    throw new RequestError("Проверьте параметры доставки.");
  });
}

export async function POST(request: NextRequest, { params }: Context) {
  return checkoutJson(request, async () => {
    checkoutOrigin(request);
    if ((await params).action !== "quote") throw new RequestError("Метод не найден.", 404);
    const input = quote.safeParse(await request.json().catch(() => null)).data;
    if (!input) throw new RequestError("Проверьте параметры доставки и состав заказа.");
    const shopper = uuidSchema.safeParse(request.cookies.get("dropzone_shopper")?.value).data;
    const lines = quoteOrderLines(input.items, shopper, checkoutSession(request));
    return { quote: await calculateDelivery(input.delivery, lines) };
  });
}
