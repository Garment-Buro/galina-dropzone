import type { NextRequest } from "next/server";
import { isK52QaAxis, k52AxisNames, k52QaAxes } from "@/lib/gb-constructor/k52-dimensions";
import { k52IssueResponse, parseK52PatternIssue } from "@/lib/gb-constructor/k52-pattern-issue";
import { fetchK52Preview, k52PreviewPort } from "@/lib/server/k52-preview";
import { qaCutEnabled } from "@/lib/server/production/qa-cut";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noCache = { "Cache-Control": "no-store" };
const axes = k52AxisNames(true);
const allowed = new Set([...axes, "format", "calculationId"]);

export async function GET(request: NextRequest) {
    const port = k52PreviewPort();
    if (!port) {
        const response = k52IssueResponse({ code: "unavailable" });
        return new Response(response.body, { status: 404, headers: response.headers });
    }
    const query = request.nextUrl.searchParams;
    const calculationId = query.get("calculationId");
    const format = query.get("format");
    if ([...query.keys()].some((key) => !allowed.has(key) || query.getAll(key).length !== 1)
        || (calculationId !== null && !/^[0-9a-f]{64}$/.test(calculationId))
        || (format !== null && format !== "dxf" && format !== "json")) {
        return k52IssueResponse({ code: "invalid" });
    }
    const allowQa = qaCutEnabled();
    for (const axis of axes) {
        const raw = query.get(axis);
        if (raw === null) continue;
        if (isK52QaAxis(axis) && !allowQa) return k52IssueResponse({ code: "unsupported", axis });
        if (!/^-?\d{1,2}$/.test(raw) || Math.abs(Number(raw)) > k52QaAxes[axis].limit) {
            return k52IssueResponse({ code: "range", axis });
        }
    }

    try {
        const response = await fetchK52Preview(query, request.signal);
        if (!response.ok) {
            const body = (response.status === 400 || response.status === 422) ? await response.json().catch(() => null) : null;
            return k52IssueResponse(parseK52PatternIssue(response.status, body));
        }
        if (format !== "dxf" && !allowQa) {
            // The upstream process has separate flags. Do not expose its QA metadata on public routes.
            const body = await response.json() as Record<string, unknown>;
            if (body.release !== false) return k52IssueResponse({ code: "unavailable" });
            const publicAxes = k52AxisNames(false);
            const pared = (input: unknown) => Object.fromEntries(publicAxes.map(axis=>[
                axis, input && typeof input === "object" ? (input as Record<string, unknown>)[axis] : undefined,
            ]));
            const { revision, calculationId, bodyDeltaMm, bodyView, sleeveView, allView, pieces, sleeveProjection } = body;
            return Response.json({ revision, calculationId, bodyDeltaMm, dimensions: pared(body.dimensions),
                limits: pared(body.limits), release: false, bodyView, sleeveView, allView, pieces, sleeveProjection }, { headers: noCache });
        }
        const headers = new Headers(noCache);
        for (const name of ["Content-Type", "Content-Disposition"]) {
            const value = response.headers.get(name);
            if (value) headers.set(name, value);
        }
        return new Response(response.body, { status: response.status, headers });
    } catch {
        return k52IssueResponse({ code: "unavailable" });
    }
}
