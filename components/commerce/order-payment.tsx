"use client";

import { ArrowRight, Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./checkout.module.css";
import { CheckoutWidget } from "@/components/commerce/checkout-widget";
import { ActionLink, CommerceError, CommerceFrame } from "@/components/commerce/frame";
import { OrderLines, OrderLinesSkeleton } from "@/components/commerce/order-lines";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { api, ApiRequestError, checkoutRequest } from "@/lib/api";
import type { PaymentInfo } from "@/lib/server/checkout-payment";
import { formatCheckoutPhone, formatDeliveryTime, paymentMethods, pickupPoint } from "@/lib/checkout";
import { routes, type CustomerOrder, type Order } from "@/lib/contracts";
import { onExternalStorefrontSessionChange } from "@/lib/storefront-profile-cache";
import { formatMoney } from "@/lib/utils";

const orderLayout = "grid gap-5";
const checkoutDetails = "dz-panel grid gap-3 p-4 text-base sm:grid-cols-3";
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

type PaymentProps = { id: string; reservationMinutes: number };
type PaymentStart = { payment: PaymentInfo; confirmationToken?: string; redirect?: string };

export function OrderPayment(props: PaymentProps) {
  const [session, setSession] = useState(0);
  useEffect(() => {
    const reset = () => setSession(previous => previous + 1);
    const unsubscribe = onExternalStorefrontSessionChange(reset);
    const restored = (event: PageTransitionEvent) => { if (event.persisted) reset(); };
    window.addEventListener("pageshow", restored);
    return () => {
      unsubscribe();
      window.removeEventListener("pageshow", restored);
    };
  }, []);
  return <OrderPaymentContent key={props.id + ":" + session} {...props} />;
}

function OrderPaymentContent({ id, reservationMinutes }: PaymentProps) {
  const [order, setOrder] = useState<Order | CustomerOrder>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [payment, setPayment] = useState<PaymentInfo>();
  const [checking, setChecking] = useState(true);
  const [checkFailed, setCheckFailed] = useState(false);
  const [expired, setExpired] = useState(false);
  const paying = useRef<AbortController | null>(null);
  const [token, setToken] = useState<string>();
  const [polls, setPolls] = useState(0);
  const [returning, setReturning] = useState(false);

  const customerOrder = order && "fulfillment" in order ? order : undefined;
  const inCabinet = !!customerOrder;
  const deadline = customerOrder ? Date.parse(customerOrder.createdAt) + reservationMinutes * 60_000 : 0;
  const cancelled = customerOrder?.fulfillment.stage === "cancelled";
  const paymentHeld = customerOrder?.fulfillment.paymentHeld;
  const refunded = payment?.refunded ?? customerOrder?.fulfillment.refunded ?? 0;
  const demo = order?.checkout?.mode === "demo";
  const test = order?.checkout?.mode === "sandbox" || demo;
  const paid = order?.status === "paid" || payment?.status === "paid";
  const releasing = !paid && payment?.status === "releasing";
  const capturing = !paid && payment?.status === "capturing";
  const held = !paid && !releasing && (
    payment?.status === "held" || capturing || (!!paymentHeld && (!payment || payment.status === "pending"))
  );
  const resolved = paid || cancelled || held || releasing;
  const pending = payment?.status === "pending" && !token && (returning || !!payment.providerId);
  const polling = !paid && polls < 4 && ((!cancelled && pending && returning) || capturing || releasing);

  const widgetError = useCallback(() => {
    setToken(undefined);
    setError("Не удалось открыть форму ЮKassa. Проверьте статус платежа и повторите попытку.");
  }, []);

  useEffect(() => {
    setReturning(new URLSearchParams(window.location.search).get("payment") === "return");
    return () => paying.current?.abort();
  }, []);

  useEffect(() => {
    let active = true;
    setChecking(true);
    setCheckFailed(false);
    const operation = new AbortController();
    void (async () => {
      const customer = await api.customerOrder(id, operation.signal).catch((failure: unknown) => {
        if (failure instanceof ApiRequestError && [401, 403, 404].includes(failure.status)) return undefined;
        throw failure;
      });
      if (!active) return;
      const current = customer ?? await checkoutRequest<{ order: Order }>(`orders/${encodeURIComponent(id)}`, undefined, "GET", operation.signal);
      if (!active) return;
      setOrder(current.order);
      if (!customer) {
        setPayment(undefined);
        setToken(undefined);
        return;
      }
      if (current.order.checkout?.mode && current.order.checkout.mode !== "demo" && current.order.status !== "paid") {
        const { payment } = await checkoutRequest<{ payment: PaymentInfo }>("payments/refresh", { id }, "POST", operation.signal);
        if (!active) return;
        setPayment(payment);
        if (payment.status !== "pending") setToken(undefined);
      }
    })().catch((failure: unknown) => {
      if (!active) return;
      setCheckFailed(true);
      if (failure instanceof ApiRequestError && [401, 403, 404].includes(failure.status)) {
        setOrder(undefined);
        setPayment(undefined);
        setToken(undefined);
      }
      setError(failure instanceof Error ? failure.message : "Не удалось загрузить заказ.");
    }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; operation.abort(); };
  }, [id, retry, polls]);

  useEffect(() => {
    if (!polling || checking || busy || error) return;
    const timer = setTimeout(() => setPolls(value => value + 1), 2000 * (polls + 1));
    return () => clearTimeout(timer);
  }, [polling, checking, busy, error, polls]);

  useEffect(() => {
    if (!deadline || paid || held || releasing) return;
    if (Date.now() >= deadline) { setExpired(true); return; }
    const timer = setTimeout(() => setExpired(true), deadline - Date.now());
    return () => clearTimeout(timer);
  }, [deadline, paid, held, releasing]);

  useEffect(() => {
    if (expired || resolved) setToken(undefined);
  }, [expired, resolved]);

  async function pay() {
    if (!order || resolved || token || expired || checking || checkFailed || paying.current) return;
    const operation = new AbortController();
    paying.current = operation;
    setBusy(true);
    setError("");
    try {
      if (demo) {
        const response = await api.payOrder(order.id);
        setOrder(response.order);
      } else {
        const response = await checkoutRequest<PaymentStart>("payments/start", { id }, "POST", operation.signal);
        if (operation.signal.aborted) return;
        setPayment(response.payment);
        setReturning(false);
        if (response.payment.status === "pending") {
          if (response.confirmationToken) setToken(response.confirmationToken);
          else if (response.redirect) window.location.assign(response.redirect);
          else setReturning(true);
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось подтвердить оплату.");
    } finally {
      paying.current = null;
      setBusy(false);
    }
  }

  const sampleItem = order?.sampleItemId;
  const returnHref = sampleItem ? routes.partnerItem(sampleItem) : routes.catalog;
  const title = cancelled ? "Заказ отменён" : paid ? "Заказ оплачен" : releasing ? "Отмена платежа" :
    held ? "Сумма зарезервирована" : test ? "Тестовая оплата" : "Оплата заказа";

  return (
    <CommerceFrame mainClassName={styles.paymentPage} badge={test ? "Демо" : ""} title={title} backHref={returnHref} backLabel={sampleItem ? "К карточке вещи" : "В каталог"} narrow>
      {sampleItem && <p className="mb-4 text-sm font-semibold text-orange-900">Бизнес-профиль · Заказ образца</p>}
      {sampleItem && customerOrder?.fulfillment.trackingNumber && <p className="mb-4">Трек СДЭК · {customerOrder.fulfillment.trackingUrl
        ? <a className="underline" href={customerOrder.fulfillment.trackingUrl} target="_blank" rel="noreferrer">{customerOrder.fulfillment.trackingNumber}</a>
        : customerOrder.fulfillment.trackingNumber}</p>}
      {paid && !cancelled && (
        <div role="status" className="mb-6 flex items-center gap-3 rounded-lg border border-accent/25 bg-accent/5 p-4 text-sm font-semibold">
          <Check className="shrink-0 text-accent" size={24} aria-hidden="true" />
          {test ? "Платёж подтверждён в демо." : "ЮKassa подтвердила оплату."}
        </div>
      )}
      {releasing && <p role="status" className="mb-6">ЮKassa снимает блокировку суммы на карте. Повторно платить не нужно.</p>}
      {held && !cancelled && (
        <p role="status" className="mb-6 rounded-lg border border-accent/25 bg-accent/5 p-4 text-sm">
          {capturing ? "Производство подтверждено. Ждём подтверждения списания от ЮKassa." :
            "Банк заблокировал сумму на карте. Спишем деньги после подтверждения производства."}
        </p>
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
          <p className="text-sm break-all text-muted-foreground">
            Номер заказа <span className="font-mono">{order.id}</span>
          </p>
          <OrderLines items={order.items} />
          {order.checkout && (
            <dl className={checkoutDetails}>
              <div>
                <dt className="font-semibold">Доставка</dt>
                <dd>{order.checkout.delivery.method === "pickup" ? `Пункт выдачи ${pickupPoint.name}` : "Курьер СДЭК"}</dd>
                <dd className="break-words text-sm text-muted-foreground">{order.checkout.deliveryAddress}</dd>
                {order.checkout.productionDays && <dd className="text-sm">Изготовление · {order.checkout.productionDays} дн.</dd>}
                <dd className="text-sm">В пути · {formatDeliveryTime(order.checkout)}</dd>
                <dd className="text-sm">{order.checkout.deliveryPrice ? formatMoney(order.checkout.deliveryPrice) : "Бесплатно"}</dd>
              </div>
              <div>
                <dt className="font-semibold">Получатель</dt>
                <dd className="break-words">{order.checkout.recipient.name}</dd>
                <dd className="text-sm text-muted-foreground">{formatCheckoutPhone(order.checkout.recipient.phone)}</dd>
              </div>
              <div>
                <dt className="font-semibold">Способ оплаты</dt>
                <dd>{paymentMethods[order.checkout.payment]}</dd>
              </div>
            </dl>
          )}
          <div className={orderTotal}>
            <span className="text-base font-semibold">{cancelled || releasing ? "Сумма заказа" : paid ? "Оплачено" : held ? "В резерве" : "К оплате"}</span>
            <strong className="text-[1.375rem] font-bold tabular-nums">{formatMoney(order.total)}</strong>
          </div>
          {refunded > 0 && <p>Возвращено {formatMoney(refunded)}</p>}
          {!resolved && (!checkFailed || token) && (
            payment?.status === "attention" ? <p role="status">Платёж на сверке. Повторно оплачивать заказ не нужно.</p> :
              expired ? <p role="status">Время оплаты истекло. Если деньги списаны, проверьте статус платежа.</p> :
              !order.checkout?.mode || (!demo && !inCabinet) ? <p>По вопросам оплаты обратитесь в поддержку.</p> :
              pending && polling && !error ? <p role="status">Проверяем платёж в ЮKassa…</p> : <>
                {payment?.status === "cancelled" && <p role="status">Платёж отменён. Попробуйте ещё раз.</p>}
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {test ? "Деньги не списываются. Оплата тестовая." : order.checkout.payment === "sbp" ? "После подтверждения в банке деньги спишутся сразу." : "Банк зарезервирует сумму на карте. Спишем её после подтверждения производства."}
                  {deadline > 0 && " Время на оплату до " + new Date(deadline).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) + "."}
                </p>
                {token ? (
                  <>
                    <p className="text-sm">Выберите сохранённую карту или введите новую. Чтобы использовать её в следующий раз, отметьте сохранение карты в форме ЮKassa.</p>
                    <CheckoutWidget orderId={id} token={token} onError={widgetError} />
                  </>
                ) : (
                  <Button className="dz-primary w-full justify-between" onClick={() => void pay()} loading={busy || checking}>
                    {demo ? "Подтвердить тестовую оплату" : pending ? "Продолжить оплату" : "Перейти к оплате"} <ArrowRight aria-hidden="true" />
                  </Button>
                )}
              </>
          )}
          {!demo && (!resolved || error || capturing || releasing) && (
            <Button variant="outline" disabled={busy || checking} onClick={() => { setError(""); setRetry(value => value + 1); }}>
              Проверить статус платежа
            </Button>
          )}
          {(inCabinet || resolved) && (
            <ActionLink href={sampleItem ? returnHref : inCabinet ? routes.customerOrder(order.id) : routes.catalog}>
              {sampleItem ? "Вернуться к вещи в бизнес-профиле" : inCabinet ? "Открыть заказ в кабинете" : "Вернуться в каталог"}
            </ActionLink>
          )}
        </div>
      )}
    </CommerceFrame>
  );
}
