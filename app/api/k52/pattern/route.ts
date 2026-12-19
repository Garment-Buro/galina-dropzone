import type { NextRequest } from "next/server";
import { k52PreviewPort } from "@/lib/server/k52-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noCache = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
    const port = k52PreviewPort();
    if (!port) return Response.json({ error: "Расчёт К52 выключен." }, { status: 404, headers: noCache });
    const query = request.nextUrl.searchParams;
    const allowed = new Set(["lengthMm", "format", "calculationId"]);
    const calculationId = query.get("calculationId");
    if ([...query.keys()].some((key) => !allowed.has(key) || query.getAll(key).length !== 1)
        || (calculationId !== null && !/^[0-9a-f]{64}$/.test(calculationId))) {
        return Response.json({ error: "Проверьте параметры расчёта." }, { status: 400, headers: noCache });
    }

    const upstream = new URL(`http://127.0.0.1:${port}/pattern`);
    upstream.search = query.toString();
    try {
        const response = await fetch(upstream, {
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
        });
        const headers = new Headers(noCache);
        for (const name of ["Content-Type", "Content-Disposition"]) {
            const value = response.headers.get(name);
            if (value) headers.set(name, value);
        }
        return new Response(response.body, { status: response.status, headers });
    } catch {
        return Response.json({ error: "Сервис расчёта временно недоступен. Попробуйте ещё раз." }, { status: 503, headers: noCache });
    }
}
