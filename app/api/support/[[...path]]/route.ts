import type { NextRequest } from "next/server";
import { customerTickets } from "@/lib/server/support";

export const runtime = "nodejs";

async function handle(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const { path } = await context.params;
  return customerTickets(request, path ?? []);
}

export { handle as GET, handle as POST };
