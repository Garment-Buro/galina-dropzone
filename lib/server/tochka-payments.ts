import { readFileSync } from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { z } from "zod";
import { validSettlementAccount } from "@/lib/partner-account";

const requestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const bankStatus = z.enum(["WaitingForCreate", "Created", "Paid", "Canceled", "Rejected"]);
export type BankStatus = z.infer<typeof bankStatus>;
export interface PaymentClient {
  createForSign(body: string): Promise<{ requestId: string; signingUrl: string | null }>;
  status(requestId: string): Promise<BankStatus>;
}

export class PaymentError extends Error {
  constructor(readonly reason: "access_denied" | "invalid_payment" | "unknown_response" | "status_mismatch") {
    super(reason);
  }
}

// Tochka returns either the preview or an OAuth wrapper containing the same preview.
// An unexpected link must never discard a usable requestId or redirect an operator.
export function signingUrl(value: unknown, requestId: string): string | null {
  if (typeof value !== "string" || value.length > 4096 || /[\\\s#]/.test(value)) return null;
  try {
    const url = new URL(value);
    const trusted = (u: URL) => !u.username && !u.password && !u.hash &&
      (u.origin === "https://i.tochka.com" || u.origin === "https://enter.tochka.com");
    if (!trusted(url)) return null;
    let preview = url;
    if (url.pathname === "/api/v1/auth/oauth/start") {
      if (url.hostname !== "i.tochka.com" || url.searchParams.size !== 1) return null;
      const path = url.searchParams.get("path");
      if (!path || /[\\\s#]/.test(path)) return null;
      preview = new URL(path);
    }
    if (!trusted(preview) || preview.pathname !== "/bank/m/payment-preview/" + requestId) return null;
    if (preview.searchParams.size && (preview.searchParams.size !== 1 ||
        !/^[a-zA-Z0-9]{1,9}$/.test(preview.searchParams.get("customerCode") ?? ""))) return null;
    return url.href;
  } catch { return null; }
}

export function paymentClient(call: (path: string, body?: string) => Promise<unknown>): PaymentClient {
  return {
    async createForSign(body) {
      const result = await call("for-sign", body);
      const response = z.object({ Data: z.object({ requestId: requestIdSchema, redirectURL: z.unknown().optional() }) }).safeParse(result);
      if (!response.success) throw new PaymentError("unknown_response");
      const { requestId, redirectURL } = response.data.Data;
      return { requestId, signingUrl: signingUrl(redirectURL, requestId) };
    },
    async status(requestId) {
      if (!requestIdSchema.safeParse(requestId).success) throw new PaymentError("status_mismatch");
      const result = await call("status/" + requestId);
      const response = z.object({ Data: z.object({ requestId: requestIdSchema, status: bankStatus }) }).safeParse(result);
      if (!response.success) throw new PaymentError("unknown_response");
      if (response.data.Data.requestId !== requestId) throw new PaymentError("status_mismatch");
      return response.data.Data.status;
    },
  };
}

// Fixed host, no redirects and no retries. This client has no signing or execution method.
function bankRequest(token: string, ca: Buffer, path: string, body?: string) {
  return new Promise<unknown>((resolve, reject) => {
    const req = request({
      hostname: "enter.tochka.com", path: "/uapi/payment/v1.0/" + path,
      method: body === undefined ? "GET" : "POST", signal: AbortSignal.timeout(20000), ca, rejectUnauthorized: true,
      headers: { Authorization: "Bearer " + token, Accept: "application/json",
        ...(body !== undefined && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }) },
    }, res => {
      res.on("error", reject);
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new PaymentError(res.statusCode === 401 || res.statusCode === 403 ? "access_denied"
          : res.statusCode === 400 ? "invalid_payment" : "unknown_response"));
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        if ((size += chunk.length) > 256 * 1024) res.destroy(new PaymentError("unknown_response"));
        else chunks.push(chunk);
      });
      res.on("end", () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
        catch { reject(new PaymentError("unknown_response")); }
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}

export function payerAccount(accountId: string) {
  const [accountCode, bankCode] = accountId.split("/");
  if (!/^\d{20}\/\d{9}$/.test(accountId) || !validSettlementAccount(bankCode, accountCode)) {
    throw new Error("Invalid payout account");
  }
  return { accountCode, bankCode };
}

export function livePaymentClient() {
  const token = readFileSync("/run/secrets/dropzone_tochka_jwt", "utf8").trim();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token === "sandbox.jwt.token") throw new Error("Invalid bank token");
  const ca = readFileSync(join(process.cwd(), "assets", "tochka-root.pem"));
  return paymentClient((path, body) => bankRequest(token, ca, path, body));
}
