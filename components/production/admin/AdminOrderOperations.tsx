"use client";

import { useRef, useState } from "react";
import { PiCreditCard, PiTruck } from "react-icons/pi";
import { useAdminResource } from "@/hooks/production/useAdminResource";
import { request } from "@/lib/api/http";
import { date } from "@/lib/production/adminTypes";
import type { OrderOperations } from "@/lib/server/production/operations";
import { formatMoney } from "@/lib/utils";
import { useProductionAuthStore } from "@/store/productionAuthStore";
import styles from "./ProductionAdmin.module.css";
import panel from "./OrderOperations.module.css";

const payments = { held: "Сумма зарезервирована", capturing: "Подтверждение списания", releasing: "Снятие резерва", pending: "Ожидает оплаты", paid: "Оплачен", cancelled: "Платёж отменён", attention: "Нужна сверка" };
const shipments = {
  creating: "Регистрация", registered: "Зарегистрировано", shipped: "В пути", delivered: "Получено",
  attention: "Нужна сверка", cancelled: "Отменено в СДЭК",
};

export function AdminOrderOperations({ id, onChange }: { id: number; onChange: () => void }) {
  const path = "orders/" + id + "/operations";
  const { data, error, reload } = useAdminResource<OrderOperations>(path);
  const run = useProductionAuthStore(state => state.runAuthenticated);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [amount, setAmount] = useState("");
  const [plan, setPlan] = useState<string>();
  const lock = useRef(false);
  const last = useRef<{ key: string; id: string } | null>(null);
  async function send(action: string, extra: Record<string, unknown> = {}, confirmText?: string) {
    if (lock.current || (confirmText && !window.confirm(confirmText))) return;
    lock.current = true;
    setBusy(true);
    setFailure("");
    // Retain the operation ID across a network timeout and a deliberate retry.
    const key = JSON.stringify([action, extra]);
    if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() };
    const body = JSON.stringify({ action, operationId: last.current.id, ...extra });
    try {
      const result = await run(() => request("/production/admin/" + path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
      }));
      if (action === "waybill") {
        const url = URL.createObjectURL(await result.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = "cdek-" + id + ".pdf";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const resultState = await result.json() as OrderOperations;
        if (action === "refund" && !resultState.pending.length && resultState.payment.refunded === data?.payment.refunded) {
          setFailure("Возврат не выполнен. Проверьте историю платежа.");
        }
        if (action === "refund") setAmount("");
      }
      last.current = null;
      onChange();
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "Проверьте статус операции.");
    } finally {
      lock.current = false;
      setBusy(false);
      reload();
    }
  }
  if (!data) return <section className={styles.orderInfoCard}>
    {error || "Загрузка операций…"} {error && <button type="button" onClick={reload}>Обновить</button>}
  </section>;
  const { payment, shipment, active, stage, remaining, pending, packed, canCancel } = data;
  const paid = payment.status === "paid";
  const ready = paid && remaining > 0 && !pending.length && !["cancelled", "shipped", "delivered"].includes(stage);
  const planned = plan ?? data.planned?.slice(0, 10) ?? "";
  const maxRefund = paid && !["shipped","delivered","cancelled"].includes(stage) ? remaining-1 : remaining;
  const refundable = !pending.length && Number.isSafeInteger(Number(amount)) && Number(amount) > 0 && Number(amount) <= maxRefund;
  return <section className={styles.orderInfoCard + " " + panel.operations} aria-busy={busy}>
    <div className={styles.orderSectionHeading}><PiCreditCard aria-hidden /><h3>Операции с заказом</h3></div>
    {!active && <p>Интеграции для этого заказа отключены.</p>}
    <strong>{payments[payment.status]}{payment.demo && " · Демо"}</strong>
    {payment.providerId && <small>ЮKassa · {payment.providerId}</small>}
    {payment.detail && <p>{payment.detail}</p>}
    {payment.refunded > 0 && <p>Возвращено {formatMoney(payment.refunded)}</p>}
    <fieldset disabled={busy || !active}>
      <div>
        {!payment.demo && <button type="button" onClick={() => send("payment")}>Сверить оплату</button>}
        {payment.demo && stage === "awaiting_payment" && <button type="button"
          onClick={() => send("simulate", {}, "Подтвердить оплату без списания денег в деморежиме?")}>Тестовая оплата</button>}
        {payment.status === "attention" && remaining > 0 && !pending.length && stage !== "cancelled" &&
          <button type="button" onClick={() => send("accept", {}, "Проверить наличие и принять опоздавший платёж?")}>Принять позднюю оплату</button>}
        {canCancel && <button type="button" className={panel.warning} onClick={() => send("cancel", { amount: remaining },
          remaining ? "Отменить заказ и вернуть " + formatMoney(remaining) + " покупателю?" : "Отменить заказ и освободить резерв?")}>
          {remaining ? "Отменить и вернуть " + formatMoney(remaining) : "Отменить заказ"}
        </button>}
      </div>
      {pending.map(item => <button type="button" key={item.operationId} onClick={() => send("checkRefund", { operationId: item.operationId })}>
        Сверить возврат · {formatMoney(item.amount)}
      </button>)}
      {maxRefund > 0 && !pending.length && <div>
        <label>Сумма возврата до {formatMoney(maxRefund)}
          <input type="number" min="1" max={maxRefund} step="1" value={amount} onChange={event => setAmount(event.target.value)} />
        </label>
        <button type="button" disabled={!refundable} onClick={() => send("refund", { amount: Number(amount) },
          "Вернуть " + formatMoney(Number(amount)) + " без отмены заказа?")}>Вернуть без отмены</button>
      </div>}
      <div className={styles.orderSectionHeading}><PiTruck aria-hidden /><h3>Отправление СДЭК</h3></div>
      {ready && <div>
        <label>Плановая отправка<input type="date" value={planned} onChange={event => setPlan(event.target.value)} /></label>
        <button type="button" disabled={!planned} onClick={() => send("plan", { date: planned })}>Сохранить дату</button>
      </div>}
      {!shipment && ready && (packed ?
        <button type="button" onClick={() => send("shipment", {}, payment.demo ? "Создать тестовое отправление?" : "Передать заказ и данные получателя в СДЭК?")}>Создать отправление</button>
        : <small>Оформление доступно после упаковки в цехе.</small>)}
      {shipment && <>
        <strong>{shipments[shipment.status]} {shipment.trackingNumber}</strong>
        <p>{shipment.detail}</p>
        <div>
          {!shipment.demo && <>
            <button type="button" onClick={() => send("tracking")}>Сверить с СДЭК</button>
            {shipment.providerId && shipment.status !== "cancelled" &&
              <button type="button" onClick={() => send("waybill")}>Накладная PDF</button>}
          </>}
          {shipment.demo && stage !== "cancelled" && stage !== "delivered" &&
            <button type="button" onClick={() => send(stage === "shipped" ? "delivered" : "shipped")}>
              {stage === "shipped" ? "Тестовая выдача" : "Тестовая отправка"}
            </button>}
        </div>
      </>}
    </fieldset>
    {busy && <p role="status">Ожидаем подтверждение…</p>}
    {failure && <p className={panel.warning} role="alert">{failure}</p>}
    {data.history.length > 0 && <details>
      <summary>История операций</summary>
      {data.history.map((item, index) => <p key={index}><small>{date(item.at)} · {item.actor}</small><br />{item.action}</p>)}
    </details>}
  </section>;
}

