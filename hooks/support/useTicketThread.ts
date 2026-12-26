"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ticketRoot, type TicketDetail, type TicketMode } from "@/lib/api/support";
import { useTicketApi } from "./useTicketApi";

// Messages are append-only. Read past the last known ID so polling and replies
// never reset a long conversation to its first page.
export function useTicketThread(id: number, mode: TicketMode, onChanged?: () => void) {
  const api = useTicketApi(mode);
  const [data, setData] = useState<TicketDetail>();
  const current = useRef<TicketDetail | undefined>(undefined);
  const [loadError, setLoadError] = useState("");
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(n => n + 1), []);

  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const previous = current.current;
      const messages = previous?.id === id ? [...previous.messages] : [];
      let after = messages.at(-1)?.id;
      for (;;) {
        const page = await api.detail(id, { after, signal });
        if (signal.aborted) return;
        messages.push(...page.messages);
        if (page.next_after === null) {
          current.current = { ...page, messages };
          setData(current.current);
          setLoadError("");
          return;
        }
        after = page.next_after;
      }
    }
    void read().catch(error => {
      if (!signal.aborted) setLoadError(error instanceof Error ? error.message : "Не удалось загрузить переписку");
    });
    return () => controller.abort();
  }, [api, id, revision, busy]);

  useEffect(() => {
    let source: EventSource | undefined;
    let retry: number | undefined;
    const disconnect = () => {
      source?.close();
      window.clearTimeout(retry);
    };
    function connect() {
      disconnect();
      if (document.hidden) return;
      source = new EventSource(`/api${ticketRoot(mode)}/${id}/events`);
      source.onmessage = event => {
        setConnected(true);
        if (Number(event.data) !== current.current?.version) reload();
      };
      source.onerror = () => {
        setConnected(false);
        disconnect();
        retry = window.setTimeout(connect, 3000);
      };
    }
    connect();
    document.addEventListener("visibilitychange", connect);
    window.addEventListener("online", connect);
    return () => {
      disconnect();
      document.removeEventListener("visibilitychange", connect);
      window.removeEventListener("online", connect);
    };
  }, [reload, id, mode]);

  async function save(change: () => Promise<TicketDetail>) {
    setBusy(true);
    try {
      const updated = await change();
      if (updated.next_after === null) {
        current.current = updated;
        setData(updated);
        setLoadError("");
      }
      onChanged?.();
    } finally {
      setBusy(false);
      reload();
    }
  }

  return { data, mode, api, busy, save, connected, loadError };
}

export type TicketThread = ReturnType<typeof useTicketThread>;
