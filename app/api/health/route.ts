import { database } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  database().prepare("SELECT 1").get();
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
