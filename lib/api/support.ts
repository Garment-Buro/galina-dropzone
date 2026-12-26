import { requestJson } from "./http";

export type TicketMode = "customer" | "admin" | "production";
export type TicketFile = { id: number; name: string; size: number };
export type TicketSummary = {
  has_unread?: boolean;
  preview?: string;
  preview_author?: string;
  id: number;
  kind: "support" | "production_problem";
  subject: string;
  status: string;
  order_id: number | null;
  order_reference?: string | null;
  version: number;
  created_at: string;
  updated_at: string;
};
export type TicketDetail = TicketSummary & {
  message: string;
  initial_author: string;
  attachments: TicketFile[];
  next_after: number | null;
  messages: {
    id: number;
    body: string;
    author_role: string;
    attachments: TicketFile[];
    visibility: string;
    created_at: string;
  }[];
  routing_targets?: { value: string; label: string }[];
  order?: {
    id: number;
    user_id: number | null;
    status: string;
    customer: string;
    email: string | null;
    phone: string | null;
    items: { title: string; size: string; color: string; quantity: number }[];
  } | null;
};
export type TicketPage = { items: TicketSummary[]; next_offset: number | null; total?: number };

export type TicketAuthorizer = <T>(call: (headers: Record<string, string>) => Promise<T>) => Promise<T>;

export const ticketRoot = (mode: TicketMode) => mode === "customer" ? "/support"
  : mode === "production" ? "/production/admin/problems" : "/production/admin/support";
// Save attachments in the same request as the message. No public staging
// URL or orphan upload is needed when the sender cancels a draft.
function post(headers: Record<string, string>, body: unknown, files?: File[]): RequestInit {
  if (!files?.length) return {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const form = new FormData();
  form.set("payload", JSON.stringify(body));
  for (const file of files) form.append("file", file);
  return { method: "POST", headers, body: form };
}

export function createTicketApi(mode: TicketMode, authorize: TicketAuthorizer) {
  const root = ticketRoot(mode);
  return {
    list: (offset: number, signal?: AbortSignal, limit = 30) => authorize((headers) =>
      requestJson<TicketPage>(`${root}?offset=${offset}&limit=${limit}`, { cache: "no-store", signal, headers })),
    detail: (id: number, options: { after?: number | null; signal?: AbortSignal } = {}) => authorize((headers) =>
      requestJson<TicketDetail>(
        `${root}/${id}${options.after == null ? "" : `?after=${options.after}`}`,
        { cache: "no-store", signal: options.signal, headers },
      )),
    reply: (id: number, action: "messages" | "route", body: unknown, files?: File[]) => authorize((headers) =>
      requestJson<TicketDetail>(`${root}/${id}/${action}`, post(headers, body, files))),
    create: (body: unknown, files?: File[]) => authorize((headers) =>
      requestJson<TicketSummary>(root, post(headers, body, files))),
  };
}

export type TicketApi = ReturnType<typeof createTicketApi>;
