import { randomUUID } from "node:crypto";
import { payoutAccountIssue, taxIdentitySchema } from "@/lib/partner-account";
import { partnerVatOptions, type PartnerVat, type PartnerTaxIdentity } from "@/lib/contracts";
import { checkoutStore } from "./checkout-store";
import { RequestError } from "./errors";
import { transaction } from "./db";
import { checkPayoutTax } from "./partner-tax";
import { openAccount, sealPayout } from "./payout-crypto";
import { dueOrders, duePartners, payoutsEnabled, payoutWindow } from "./payout-ledger";
import { livePaymentClient, payerAccount, PaymentError, type PaymentClient } from "./tochka-payments";

type Settings = {
  accountId: string;
  bank: PaymentClient;
  verify: (identity: PartnerTaxIdentity) => Promise<boolean>;
};

function recipient(id: string) {
  const row = checkoutStore().prepare(`
    SELECT c.name,c.birth_date AS birthDate,t.inn,t.ogrnip,p.tax_status AS taxStatus,
      s.challenge_id AS signature,strftime('%d.%m.%Y',s.accepted_at,'+3 hours') AS accepted,
      r.npd,json_extract(r.documents,'$.vat') AS vat,a.id,a.sealed,a.last4
    FROM partners p JOIN partner_credentials c ON c.partner_id=p.identity_id
    JOIN partner_tax_details t ON t.partner_id=p.identity_id
    JOIN partner_signatures s ON s.partner_id=p.identity_id AND s.accepted_at=p.offer_accepted_at
    JOIN partner_signature_records r ON r.challenge_id=s.challenge_id AND r.tax_status=p.tax_status
    JOIN partner_payout_accounts a ON a.partner_id=p.identity_id AND a.is_primary=1
    WHERE p.identity_id=? AND p.verification_method='fns' AND p.verified_email IS NOT NULL
      AND json_extract(r.documents,'$.commission')='sale-minus-unit-cost' AND a.sealed IS NOT NULL
  `).get(id);
  if (!row || typeof row.accepted !== "string") return;
  const { name, birthDate, inn, ogrnip, taxStatus } = row;
  const identity = taxIdentitySchema.parse({ name, birthDate, inn, ogrnip: ogrnip ?? undefined, taxStatus });
  const account = openAccount(id, String(row.id), String(row.sealed));
  if (account.accountNumber.slice(-4) !== row.last4 || identity.name.length < 5) return;
  // Only ordinary domestic RUB business and personal settlement accounts.
  if (payoutAccountIssue(identity.taxStatus, account.accountNumber)) return;
  const npd = row.npd === 1;
  const vat = npd ? "none" : partnerVatOptions.find(value => value === row.vat) ?? "review";
  return { id, identity, account, npd, vat, accepted: row.accepted, signature: row.signature, sealed: row.sealed };
}

type Recipient = NonNullable<ReturnType<typeof recipient>>;

function hold(id: string, now: number, reason: string) {
  checkoutStore().prepare(`INSERT INTO payout_checks(partner_id,cycle,retry_at,reason) VALUES(?,?,?,?)
    ON CONFLICT(partner_id) DO UPDATE SET cycle=excluded.cycle,retry_at=excluded.retry_at,reason=excluded.reason`)
    .run(id, payoutWindow(now).cycle, now + 3600000, reason);
}

const moscowDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" });

// All amounts in the ledger are whole roubles. Round the included portion once
// for the entire payment, in kopecks, without changing the amount owed.
function vatText(amount: number, vat: Exclude<PartnerVat, "review">) {
  if (vat === "none") return "Без НДС.";
  const rate = BigInt(vat);
  const divisor = 100n + rate;
  const kopecks = (BigInt(amount) * 100n * rate + divisor / 2n) / divisor;
  return "В т.ч. НДС " + vat + "% " + kopecks / 100n + "," + String(kopecks % 100n).padStart(2, "0") + " руб.";
}

// Each new batch covers exactly one partner and one call to Create Payment For Sign.
// The existing allocation ledger also protects orders reserved by older releases.
function reserve(candidate: Recipient, settings: Settings, cutoffTime: number, createdAt: number) {
  const { cutoff, cycle } = payoutWindow(cutoffTime);
  const { id, identity, account } = candidate;
  return transaction(db => {
    if (db.prepare("SELECT 1 FROM payout_transfers WHERE cycle=? AND partner_id=?").get(cycle, id)) return;
    // Details, delivery or refunds may have changed during the FNS request.
    const current = recipient(id);
    if (!current || current.signature !== candidate.signature || current.sealed !== candidate.sealed ||
        current.npd !== candidate.npd || current.vat !== candidate.vat || current.vat === "review") return;
    const orders = dueOrders(id, cutoff);
    if (!orders.length) return;
    const amount = orders.reduce((sum, order) => sum + order.amount, 0);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Invalid payout amount");
    const batch = randomUUID();
    db.prepare("INSERT INTO payout_batches(id,cycle,created_at,state,sealed_body) VALUES(?,?,?,'submitting','')")
      .run(batch, cycle, createdAt);
    const transfer = db.prepare(`INSERT INTO payout_transfers(batch_id,partner_id,cycle,amount,last4,status)
      VALUES(?,?,?,?,?,'processing')`).run(batch, id, cycle, amount, account.accountNumber.slice(-4)).lastInsertRowid;
    const allocate = db.prepare("INSERT INTO payout_allocations(order_id,partner_id,transfer_id) VALUES(?,?,?)");
    for (const order of orders) allocate.run(order.id, id, transfer);

    const paymentPurpose = "Оплата услуг по созданию дизайнов и продвижению товаров по партнёрской оферте" +
      " (акцепт " + current.accepted + "). " + vatText(amount, current.vat) + " Расчёт на " + cycle + " [DZ-" + transfer + "]";
    if (paymentPurpose.length > 210) throw new Error("Payment purpose too long");
    const body = JSON.stringify({ Data: {
      ...payerAccount(settings.accountId),
      counterpartyName: (identity.taxStatus === "ip" ? "ИП " : "") + identity.name,
      counterpartyINN: identity.inn, counterpartyKPP: "0",
      counterpartyAccountNumber: account.accountNumber, counterpartyBankBic: account.bankBik,
      paymentAmount: amount, paymentDate: moscowDate.format(createdAt), paymentPurpose, paymentPriority: "5",
      ...(identity.taxStatus === "self" ? { codePurpose: "1" } : {}),
    } });
    db.prepare("UPDATE payout_batches SET sealed_body=? WHERE id=?").run(sealPayout(["for-sign", batch], body), batch);
    db.prepare("DELETE FROM payout_checks WHERE partner_id=?").run(id);
    return { batch, body };
  });
}

function review(batch: string, issue: string) {
  transaction(db => {
    db.prepare("UPDATE payout_batches SET state='review',issue=? WHERE id=? AND state!='paid'").run(issue, batch);
    db.prepare("UPDATE payout_transfers SET status='review' WHERE batch_id=? AND status='processing'").run(batch);
  });
  console.warn("Payout requires reconciliation", batch, issue);
}

async function submit(bank: PaymentClient, batch: string, body: string) {
  try {
    const { requestId, signingUrl } = await bank.createForSign(body);
    transaction(db => {
      const sealed = signingUrl ? sealPayout(["sign", batch, requestId], signingUrl) : null;
      db.prepare(`INSERT INTO payout_drafts(batch_id,request_id,sealed_link,bank_status)
        VALUES(?,?,?,'WaitingForCreate')`).run(batch, requestId, sealed);
      db.prepare("UPDATE payout_batches SET state='processing' WHERE id=? AND state='submitting'").run(batch);
    });
  } catch (error) {
    // POST has no idempotency key. A timeout may mean the draft already exists.
    review(batch, error instanceof PaymentError ? error.reason : "missing_response");
    if (error instanceof PaymentError && error.reason === "access_denied") throw error;
  }
}

async function reconcile(bank: PaymentClient, now: number) {
  const db = checkoutStore();
  for (const row of db.prepare(`SELECT id FROM payout_batches WHERE
    (state='submitting' AND created_at<?) OR (state='processing' AND registry_id IS NOT NULL)`).all(now - 120000)) {
    review(String(row.id), "missing_response");
  }
  const pending = db.prepare(`SELECT b.id,d.request_id,b.created_at FROM payout_batches b
    JOIN payout_drafts d ON d.batch_id=b.id WHERE b.state='processing'
    AND (b.checked_at IS NULL OR b.checked_at<=?) ORDER BY b.checked_at LIMIT 50`).all(now - 60000);
  for (const row of pending) {
    const batch = String(row.id);
    // Lease this GET across processes and ignore stale replies after another worker has advanced it.
    if (!db.prepare(`UPDATE payout_batches SET checked_at=? WHERE id=? AND state='processing'
        AND (checked_at IS NULL OR checked_at<=?)`).run(now, batch, now - 60000).changes) continue;
    try {
      const status = await bank.status(String(row.request_id));
      transaction(connection => {
        const state = status === "Paid" ? "paid"
          : status === "Canceled" || status === "Rejected" ? "review" : "processing";
        const issue = status === "Created" && now - Number(row.created_at) > 86400000 ? "check_payment" : null;
        const updated = connection.prepare(`UPDATE payout_batches SET state=?,issue=?
          WHERE id=? AND state='processing' AND checked_at=?`).run(state, issue, batch, now);
        if (!updated.changes) return;
        connection.prepare(`UPDATE payout_drafts SET bank_status=?,
          sealed_link=CASE WHEN ?='WaitingForCreate' THEN sealed_link END WHERE batch_id=?`).run(status, status, batch);
        connection.prepare(`UPDATE payout_transfers SET status=?,paid_at=?
          WHERE batch_id=? AND status='processing'`).run(state, state === "paid" ? now : null, batch);
      });
    } catch (error) {
      if (error instanceof PaymentError && error.reason === "status_mismatch") {
        review(batch, error.reason);
        continue;
      }
      db.prepare(`UPDATE payout_batches SET issue='status_unavailable'
        WHERE id=? AND state='processing' AND checked_at=?`).run(batch, now);
      console.warn("Payout status unavailable", batch);
      if (error instanceof PaymentError && error.reason === "access_denied") throw error;
    }
  }
}

export async function processPayouts(settings: Settings, fixedNow?: number) {
  const now = fixedNow ?? Date.now();
  await reconcile(settings.bank, now);
  payerAccount(settings.accountId);
  const due = duePartners(now);
  // Check a few partners in parallel, then create each draft independently.
  while (due.length) {
    const candidates = await Promise.all(due.splice(0, 3).map(async item => {
      try {
        const data = recipient(item.id);
        if (!data) { hold(item.id, now, "details"); return; }
        const npd = await settings.verify(data.identity);
        if (data.npd !== npd || (data.identity.taxStatus === "self" && !npd)) {
          hold(item.id, now, "tax");
          return;
        }
        if (data.vat === "review") { hold(item.id, now, "vat"); return; }
        return data;
      } catch (error) {
        hold(item.id, now, error instanceof RequestError && error.status === 400 ? "tax" : "verification");
      }
    }));
    for (const candidate of candidates) {
      if (!candidate) continue;
      const reserved = reserve(candidate, settings, now, fixedNow ?? Date.now());
      if (reserved) await submit(settings.bank, reserved.batch, reserved.body);
    }
  }
}

export function startPayoutWorker() {
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function tick() {
    try {
      if (!payoutsEnabled()) return;
      await processPayouts({ bank: livePaymentClient(), accountId: process.env.DROPZONE_TOCHKA_ACCOUNT_ID ?? "",
        verify: checkPayoutTax });
    } catch {
      console.error("Weekly payout job failed. Check payout configuration and reconciliation.");
    } finally {
      if (!stopped) timer = setTimeout(tick, 60000).unref();
    }
  }
  timer = setTimeout(tick, 5000).unref();
  return () => { stopped = true; clearTimeout(timer); };
}
