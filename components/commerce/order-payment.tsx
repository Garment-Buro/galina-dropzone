"use client";

import { ArrowRight, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ActionLink, CommerceError, CommerceFrame } from "@/components/commerce/frame";
import { OrderLines, OrderLinesSkeleton } from "@/components/commerce/order-lines";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { api, checkoutRequest } from "@/lib/api";
import type { PaymentInfo } from "@/lib/server/checkout-payment";
import { formatDeliveryTime, paymentMethods, pickupPoint } from "@/lib/checkout";
import { routes, type Order } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";

const orderLayout = "grid gap-5";
const checkoutDetails = "dz-panel grid gap-3 p-4 text-sm sm:grid-cols-3";
const orderTotal = "flex items-baseline justify-between gap-3";

function OrderPaymentSkeleton() {
  return (
    <>
      <p className="sr-only" role="status">Загружаем заказ</p>
      <div className={`${orderLayout} ${skeletonStyles.delayed}`} aria-busy="true" aria-hidden="true">
        <Skeleton className="h-4 w-52 max-w-full" />
        <OrderLinesSkeleton />
        <div className={checkoutDetails}>
          <div className="grid content-start">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-14" />
          </div>
          <div className="grid content-start">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-3/5" />
            <Skeleton className="h-4 w-3/4" />
          </div>
          <div className="grid content-start">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-5 w-4/5" />
          </div>
        </div>
        <div className={orderTotal}>
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-10 w-24" />
        </div>
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-[3.375rem] rounded-lg" />
      </div>
    </>
  );
}

export function OrderPayment({ id, reservationMinutes }: { id: string; reservationMinutes: number }) {
  const [order, setOrder] = useState<Order>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [inCabinet, setInCabinet] = useState(false);
  const [payment, setPayment] = useState<PaymentInfo>();
  const [checking, setChecking] = useState(true);
  const [refunded, setRefunded] = useState(0);
  const [cancelled, setCancelled] = useState(false);
  const [deadline, setDeadline] = useState(0);
  const [expired, setExpired] = useState(false);
  const demo = order?.checkout?.mode === "demo";
  const test = order?.checkout?.mode === "sandbox" || demo;
  const paying = useRef(false);
  const paid = order?.status === "paid";

  useEffect(() => {
    let active = true;
    setChecking(true);
    const operation = new AbortController();
    void (async () => {
      const customer = await api.customerOrder(id, operation.signal).catch(() => undefined);
      const current = customer ?? await api.getOrder(id);
      if (!active) return;
      setOrder(current.order);
      if (!customer) return;
      setInCabinet(true);
      setCancelled(customer.order.fulfillment.stage === "cancelled");
      setRefunded(customer.order.fulfillment.refunded ?? 0);
      setDeadline(Date.parse(customer.order.createdAt) + reservationMinutes * 60_000);
      if (current.order.checkout?.mode && current.order.checkout.mode !== "demo" && current.order.status !== "paid") {
        const { payment } = await checkoutRequest<{ payment: PaymentInfo }>("payments/refresh", { id }, "POST", operation.signal);
        if (!active) return;
        setPayment(payment);
        if (payment.status === "paid") setOrder({ ...current.order, status: "paid" });
      }
    })().catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "Не удалось загрузить заказ.");
    }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; operation.abort(); };
  }, [id, retry, reservationMinutes]);

  useEffect(() => {
    if (!deadline || paid) return;
    if (Date.now() >= deadline) { setExpired(true); return; }
    const timer = setTimeout(() => setExpired(true), deadline - Date.now());
    return () => clearTimeout(timer);
  }, [deadline, paid]);

  async function pay() {
    if (!order || paid || cancelled || expired || checking || paying.current) return;
    paying.current = true;
    setBusy(true);
    setError("");
    try {
      if (demo) {
        const response = await api.payOrder(order.id);
        setOrder(response.order);
      } else {
        const response = await checkoutRequest<{ payment: PaymentInfo; redirect?: string }>("payments/start", { id });
        setPayment(response.payment);
        if (response.payment.status === "paid") setOrder({ ...order, status: "paid" });
        else if (response.redirect) window.location.assign(response.redirect);
        else if (response.payment.status === "pending") setError("Проверяем платёж. Повторите проверку чуть позже.");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось подтвердить оплату.");
    } finally {
      paying.current = false;
      setBusy(false);
    }
  }

  return (
    <CommerceFrame badge={test ? "Демо" : ""} title={cancelled ? "Заказ отменён" : paid ? "Заказ оплачен" : test ? "Тестовая оплата" : "Оплата заказа"} backHref={routes.catalog} backLabel="В каталог" narrow>
      {paid && !cancelled && (
        <div role="status" className="mb-6 flex items-center gap-3 rounded-lg border border-accent/25 bg-accent/5 p-4 text-sm font-bold">
          <Check className="shrink-0 text-accent" size={24} aria-hidden="true" />
          {test ? "Платёж подтверждён в демо." : "ЮKassa подтвердила оплату."}
        </div>
      )}
      {error && <div className="mb-4"><CommerceError message={error} /></div>}
      {!order && (error ? (
        <Button
          variant="outline"
          className="hover:bg-muted"
          onClick={() => {
            setError("");
            setRetry((value) => value + 1);
          }}
        >
          Попробовать снова
        </Button>
      ) : (
        <OrderPaymentSkeleton />
      ))}
      {order && (
        <div className={orderLayout}>
          <p className="text-xs break-all text-muted-foreground">
            Номер заказа <span className="font-mono">{order.id}</span>
          </p>
          <OrderLines items={order.items} />
          {order.checkout && (
            <dl className={checkoutDetails}>
              <div>
                <dt className="font-bold">Доставка</dt>
                <dd>{order.checkout.delivery.method === "pickup" ? `Пункт выдачи ${pickupPoint.name}` : "Курьер"}</dd>
                <dd className="break-words text-xs text-muted-foreground">{order.checkout.deliveryAddress}</dd>
                {order.checkout.productionDays && <dd className="text-xs">Изготовление · {order.checkout.productionDays} дн.</dd>}
                <dd className="text-xs">В пути · {formatDeliveryTime(order.checkout)}</dd>
                <dd className="text-xs">{order.checkout.deliveryPrice ? formatMoney(order.checkout.deliveryPrice) : "Бесплатно"}</dd>
              </div>
              <div>
                <dt className="font-bold">Получатель</dt>
                <dd className="break-words">{order.checkout.recipient.name}</dd>
                <dd className="text-xs text-muted-foreground">{order.checkout.recipient.phone}</dd>
              </div>
              <div>
                <dt className="font-bold">Способ оплаты</dt>
                <dd>{paymentMethods[order.checkout.payment]}</dd>
              </div>
            </dl>
          )}
          <div className={orderTotal}>
            <span className="text-sm font-bold">{cancelled ? "Сумма заказа" : paid ? "Оплачено" : "К оплате"}</span>
            <strong className="text-[1.65rem] font-extrabold tabular-nums">{formatMoney(order.total)}</strong>
          </div>
          {refunded > 0 && <p>Возвращено {formatMoney(refunded)}</p>}
          {paid || cancelled ? (
            <ActionLink href={inCabinet ? routes.customerOrder(order.id) : routes.catalog}>
              {inCabinet ? "Открыть заказ в кабинете" : "Вернуться в каталог"}
            </ActionLink>
          ) : (
            <>
              {payment?.status === "attention" ? <p role="status">Платёж на сверке. Повторно оплачивать заказ не нужно.</p> :
                expired ? <p role="status">Время оплаты истекло. Если деньги списаны, проверьте статус платежа.</p> :
                !order.checkout?.mode ? <p>По вопросам оплаты обратитесь в поддержку.</p> : <>
                  {payment?.status === "cancelled" && <p role="status">Платёж отменён. Попробуйте ещё раз.</p>}
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {test ? "Деньги не списываются. Оплата тестовая." : "Оплата на защищённой странице ЮKassa."}
                    {deadline > 0 && " Резерв до " + new Date(deadline).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) + "."}
                  </p>
                  <Button className="dz-primary w-full justify-between" onClick={() => void pay()} loading={busy || checking}>
                    {demo ? "Подтвердить тестовую оплату" : "Перейти к оплате"} <ArrowRight aria-hidden="true" />
                  </Button>
                </>}
              {!demo && <Button variant="outline" disabled={busy || checking} onClick={() => { setError(""); setRetry(value => value + 1); }}>
                Проверить статус платежа
              </Button>}
              {inCabinet && <ActionLink href={routes.customerOrder(order.id)}>Открыть заказ в кабинете</ActionLink>}
            </>
          )}
        </div>
      )}
    </CommerceFrame>
  );
}
