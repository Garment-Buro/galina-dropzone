"use client";

import { useMemo } from "react";
import { createTicketApi, type TicketMode } from "@/lib/api/support";
import { useProductionAuthStore } from "@/store/productionAuthStore";

export function useTicketApi(mode: TicketMode) {
  const run = useProductionAuthStore(state => state.runAuthenticated);
  // Both entry points use HttpOnly sessions. Only CRM calls are tied to the
  // staff session epoch, so changing operators invalidates in-flight replies.
  return useMemo(() => createTicketApi(mode, call => mode !== "customer"
    ? run(() => call({})) : call({})), [mode, run]);
}
