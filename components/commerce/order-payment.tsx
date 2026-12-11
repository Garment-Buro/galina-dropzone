"use client";

import { ArrowRight, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ActionLink, CommerceError, CommerceFrame } from "@/components/commerce/frame";
import { OrderLines, OrderLinesSkeleton } from "@/components/commerce/order-lines";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { api } from "@/lib/api";
import { paymentMethods, pickupPoint } from "@/lib/checkout";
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

export function OrderPayment({ id }: { id: string }) {
  const [order, setOrder] = useState<Order>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [inCabinet, setInCabinet] = useState(false);
  const paying = useRef(false);
  const paid = order?.status === "paid";

  useEffect(() => {
    let active = true;
    const operation = new AbortController();
    api.getOrder(id).then(({ order }) => {
      if (active) setOrder(order);
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "Не удалось загрузить заказ.");
    });
    void api.customerOrder(id, operation.signal).then(() => {
      if (active) setInCabinet(true);
    }).catch(() => { if (active) setInCabinet(false); });
    return () => { active = false; operation.abort(); };
  }, [id, retry]);

  async function pay() {
    if (!order || paid || paying.current) return;
    paying.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await api.payOrder(order.id);
      setOrder(response.order);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось подтвердить оплату.");
    } finally {
      paying.current = false;
      setBusy(false);
    }
  }

  return (
    <CommerceFrame title={paid ? "Заказ оплачен" : "Тестовая оплата"} backHref={routes.catalog} backLabel="В каталог" narrow>
      {paid && (
        <div role="status" className="mb-6 flex items-center gap-3 rounded-lg border border-accent/25 bg-accent/5 p-4 text-sm font-bold">
          <Check className="shrink-0 text-accent" size={24} aria-hidden="true" />
          Платёж подтверждён в демо.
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
            <span className="text-sm font-bold">{paid ? "Оплачено" : "К оплате"}</span>
            <strong className="text-[1.65rem] font-extrabold tabular-nums">{formatMoney(order.total)}</strong>
          </div>
          {paid ? (
            <ActionLink href={inCabinet ? routes.customerOrder(order.id) : routes.catalog}>
              {inCabinet ? "Открыть заказ в кабинете" : "Вернуться в каталог"}
            </ActionLink>
          ) : (
            <>
              <p className="text-xs leading-relaxed text-muted-foreground">Деньги не списываются. В этом заказе оплата имитируется.</p>
              <Button className="dz-primary w-full justify-between" onClick={() => void pay()} loading={busy}>
                Подтвердить тестовую оплату <ArrowRight aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      )}
    </CommerceFrame>
  );
}
