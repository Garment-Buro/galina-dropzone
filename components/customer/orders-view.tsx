import { CalendarDays, Check, ChevronDown, ChevronRight, Copy, MessageCircle, Package, Truck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { DesignViewer } from "@/components/commerce/design-viewer";
import { api } from "@/lib/api";
import { CabinetLink, navigateCabinet } from "@/components/partner/cabinet-link";
import { CabinetPanel } from "@/components/partner/cabinet-shell";
import { Button } from "@/components/ui/button";
import { useSegmentedNavigation } from "@/components/ui/use-segmented-navigation";
import { models } from "@/lib/catalog";
import { formatCheckoutPhone, paymentMethods, pickupPoint } from "@/lib/checkout";
import { garmentColors, routes, type CartDisplay, type CartItem, type CustomerOrder } from "@/lib/contracts";
import {
  customerOrderShortNumber, customerOrderStatusLabels, customerOrderSteps,
  formatCustomerDate, isCurrentCustomerOrder,
} from "@/lib/customer-orders";
import { cn, formatMoney } from "@/lib/utils";
import { CustomerEmpty } from "./customer-empty";
import styles from "./customer.module.css";

export function CustomerFilters({ label, filters, draggableSelection = false }: {
  label: string;
  filters: { title: string; href: string; count: number; current: boolean }[];
  draggableSelection?: boolean;
}) {
  const activeIndex = filters.findIndex(({ current }) => current);
  const { offset, highlightedIndex, dragging, handlers } = useSegmentedNavigation<HTMLElement>(activeIndex, (index) => {
    navigateCabinet(filters[index].href, { scroll: false });
  });
  const FilterLink = draggableSelection ? CabinetLink : Link;

  return (
    <nav className={styles.filters} aria-label={label}
      data-draggable={draggableSelection || undefined} data-dragging={draggableSelection && dragging || undefined}
      style={draggableSelection ? { "--filter-count": filters.length, "--filter-offset": offset } as CSSProperties : undefined}
      {...(draggableSelection ? handlers : undefined)}
      onDragStart={draggableSelection ? (event) => event.preventDefault() : undefined}
    >
      {filters.map(({ href, title, count, current }, index) => (
        <FilterLink key={href} href={href} scroll={false} aria-current={current ? "page" : undefined}
          draggable={draggableSelection ? false : undefined} data-segment={draggableSelection || undefined}
          data-highlighted={draggableSelection && highlightedIndex === index || undefined}
        >
          {title} <span className={styles.filterCount}>{count}</span>
        </FilterLink>
      ))}
    </nav>
  );
}

export function CustomerGarment({ item, large }: { item: CartDisplay; large?: boolean }) {
  const model = models.find(({ image }) => image === item.image);
  return (
    <span className={large ? styles.wardrobePhoto : styles.thumbnail}>
      <GarmentPhoto src={item.image} alt="" color={item.color} originalColor={model?.defaultColor ?? item.color} />
    </span>
  );
}

export function customerGarmentColor(item: CartDisplay) {
  return garmentColors.find(({ id }) => id === item.color)?.name;
}

export function CustomerOrderStatus({ order }: { order: CustomerOrder }) {
  const { stage } = order.fulfillment;
  const tone = stage === "delivered" ? "complete" : stage === "cancelled" ? "stopped" : "current";
  return <span className={styles.indicator} data-tone={tone}>{customerOrderStatusLabels[stage]}</span>;
}

function itemSize(item: CartItem) {
  return item.selection.kind === "product" ? item.selection.size : item.selection.design.size;
}

function OrderIntro({ order }: { order: CustomerOrder }) {
  const [first, ...others] = order.items;
  const number = customerOrderShortNumber(order.id);
  return (
    <Link href={routes.customerOrder(order.id)} className={styles.summaryLink}>
      <div className={styles.summaryCopy}>
        <strong className={styles.orderNumber}>№ {number}</strong>
        {first && <p className={styles.orderCaption}>{first.name} · {customerGarmentColor(first)} · {itemSize(first)}</p>}
        {others.length > 0 && <p className={styles.orderCaption}>Других позиций {others.length}</p>}
      </div>
      {first && <CustomerGarment item={first} />}
    </Link>
  );
}

function OrderProgress({ order, detail = false }: { order: CustomerOrder; detail?: boolean }) {
  const stage = order.fulfillment.stage;
  const active = customerOrderSteps.findIndex((step) => step.stage === stage);
  const label = stage === "awaiting_payment" && order.fulfillment.paymentReview ? "Платёж на сверке" :
    order.fulfillment.paymentHeld ? "Сумма зарезервирована" :
    stage === "awaiting_payment" && order.fulfillment.reservationExpired ? "Резерв истёк" : customerOrderStatusLabels[stage];

  if (detail && stage === "awaiting_payment" && !order.fulfillment.reservationExpired) return null;
  return (
    <section aria-label={`Статус заказа: ${label}`}>
      {(!detail || active < 0) && <p className={styles.statusText}>{label}</p>}
      {active >= 0 && (
        <ol className={styles.steps}>
          {customerOrderSteps.map(({ stage, label }, index) => {
            const caption = detail && stage === "confirmed" ? "Принят"
              : detail && stage === "in_production" ? "Пошив" : label;
            const step = index < active ? "complete" : index === active ? "current" : "upcoming";
            return (
              <li key={stage} data-step={step} aria-current={step === "current" ? "step" : undefined}>
                <span className={styles.stepDot} aria-hidden="true">{step === "complete" && <Check />}</span>
                <span className={styles.stepLabel}>{caption}{step === "complete" && <span className="sr-only"> — завершено</span>}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function OrderLinks({ order }: { order: CustomerOrder }) {
  const { plannedShipAt } = order.fulfillment;
  const href = routes.customerOrder(order.id);
  return (
    <div className={styles.orderLinks}>
      {plannedShipAt && (
        <div className={styles.orderRow}>
          <CalendarDays aria-hidden="true" />
          <strong>Плановая отправка</strong>
          <time dateTime={plannedShipAt}>{formatCustomerDate(plannedShipAt)}</time>
        </div>
      )}
      <Link href={`${href}#delivery`} className={styles.orderRow}>
        <Truck aria-hidden="true" />
        <span><strong>Доставка</strong><small>Адрес и отслеживание</small></span>
        <ChevronRight className={styles.chevron} aria-hidden="true" />
      </Link>
      <Link href={routes.customerOrderHelp(order.id)} className={styles.orderRow}>
        <MessageCircle aria-hidden="true" />
        <span><strong>Поддержка по заказу</strong></span>
        <ChevronRight className={styles.chevron} aria-hidden="true" />
      </Link>
    </div>
  );
}

function HistoryOrder({ order }: { order: CustomerOrder }) {
  const [first] = order.items;
  const date = order.fulfillment.deliveredAt ?? order.createdAt;
  return (
    <CabinetPanel className={styles.orderCard}>
      <Link href={routes.customerOrder(order.id)} className={styles.historyLink}>
        {first ? <CustomerGarment item={first} /> : <Package aria-hidden="true" />}
        <span className={styles.summaryCopy}>
          <strong className={styles.orderNumber}>№ {customerOrderShortNumber(order.id)}</strong>
          {first && <span className={styles.orderCaption}>{first.name}</span>}
          <time className={styles.muted} dateTime={date}>{order.fulfillment.deliveredAt ? "Получен " : "Оформлен "}{formatCustomerDate(date)}</time>
          <CustomerOrderStatus order={order} />
        </span>
        <ChevronRight className={styles.chevron} aria-hidden="true" />
      </Link>
    </CabinetPanel>
  );
}

export function CustomerOrdersView({ orders, history }: { orders: CustomerOrder[]; history: boolean }) {
  const current = orders.filter(isCurrentCustomerOrder);
  const past = orders.filter((order) => !isCurrentCustomerOrder(order));
  const visible = history ? past : current;

  return (
    <div className={styles.flow}>
      <CustomerFilters label="Показать заказы" draggableSelection filters={[
        { title: "Активные", href: routes.customerOrders, count: current.length, current: !history },
        { title: "История", href: `${routes.customerOrders}?filter=history`, count: past.length, current: history },
      ]} />
      {visible.length ? (
        <ul className={styles.orderList}>
          {visible.map((order) => (
            <li key={order.id}>
              {history ? <HistoryOrder order={order} /> : (
                <CabinetPanel className={styles.orderCard}>
                  <div className={styles.orderHighlight}>
                    <OrderIntro order={order} />
                    <OrderProgress order={order} />
                  </div>
                  <OrderLinks order={order} />
                </CabinetPanel>
              )}
            </li>
          ))}
        </ul>
      ) : history ? (
        <CustomerEmpty variant="history" title="История пока пуста"
          description="Здесь появятся доставленные и отменённые заказы." />
      ) : (
        <CustomerEmpty variant="orders" title="Нет активных заказов"
          description="Здесь появятся заказы, которые ещё в работе."
          action={{ href: routes.catalog, label: "В каталог", variant: "secondary" }} />
      )}
    </div>
  );
}

function OrderPaymentMethod({ order }: { order: CustomerOrder }) {
  const [last4, setLast4] = useState<string | null>(null);
  const method = order.checkout?.payment;
  const showCard = method === "card" && order.checkout?.mode !== "demo"
    && (order.status === "paid" || order.fulfillment.paymentHeld);
  useEffect(() => {
    if (!showCard) return;
    const controller = new AbortController();
    // Skip a discarded render before starting an external provider lookup.
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const { last4 } = await api.customerOrderCard(order.id, controller.signal);
        if (!controller.signal.aborted) setLast4(last4);
      } catch {
        // The saved payment method remains available if YooKassa is offline.
      }
    });
    return () => controller.abort();
  }, [order.id, showCard]);

  if (showCard && last4) return <>Карта *{last4}</>;
  return method ? paymentMethods[method] : "—";
}

function Tracking({ number, url }: { number?: string; url?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    if (!number) return;
    try {
      await navigator.clipboard.writeText(number);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <dd>
      <span className={styles.tracking}>
        {url ? <a href={url} target="_blank" rel="noreferrer">{number || "Отследить отправление"}</a>
          : <span>{number || "Трек-номер пока не указан"}</span>}
        {number && (
          <button type="button" className={styles.copyTracking} onClick={copy} aria-label="Скопировать трек-номер">
            {state === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </button>
        )}
      </span>
      <span role="status" className={state === "failed" ? styles.copyError : "sr-only"}>
        {state === "copied" ? "Трек-номер скопирован" : state === "failed" ? "Не удалось скопировать. Выделите номер вручную." : ""}
      </span>
    </dd>
  );
}

function OrderContents({ order }: { order: CustomerOrder }) {
  const { fulfillment, checkout } = order;
  return (
    <CabinetPanel className={styles.detailPanel}>
      <h2>Состав заказа</h2>
      <ul className={styles.orderItems}>
        {order.items.map(item => {
          const fit = item.selection.kind === "product" ? item.selection.fit : undefined;
          const color = garmentColors.find(candidate => candidate.id === item.color);
          return (
            <li key={item.id}>
              <DesignViewer image={item.image} name={item.name} className={styles.zoomItem}>
                <CustomerGarment item={item} />
              </DesignViewer>
              <div className={styles.itemCopy}>
                <h3>{item.name}</h3>
                <p className={styles.itemOptions}>
                  <span>Размер {itemSize(item)}</span>
                  {color && <span><i style={{ backgroundColor: color.hex }} />{color.name}</span>}
                </p>
                {item.inscription && <p className={styles.itemInscription}>Надпись «{item.inscription}»</p>}
                <p className={styles.itemPrice}>
                  <span>{item.quantity} шт.{item.quantity > 1 && ` × ${formatMoney(item.price)}`}</span>
                  <strong>{formatMoney(item.price * item.quantity)}</strong>
                </p>
              </div>
              {fit && (
                <details className={styles.fit}>
                  <summary>Параметры пошива <ChevronDown aria-hidden="true" /></summary>
                  <dl className={styles.facts}>
                    <div><dt>Рост</dt><dd>{fit.lengthCm} см</dd></div>
                    {fit.garmentLengthCm != null && <div><dt>Длина изделия</dt><dd>{fit.garmentLengthCm} см</dd></div>}
                    <div><dt>Ширина</dt><dd>{fit.widthCm} см</dd></div>
                    {!models.some(model => model.id === "rhinestone-denim" && model.image === item.image) && (
                      <div><dt>Рукава</dt><dd>{fit.sleeveMode === "height" ? "Под рост" : "Стандартные"}</dd></div>
                    )}
                  </dl>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      <div className={styles.orderTotal}>
        <span>{checkout?.deliveryPrice ? "Итого с доставкой" : "Итого"}</span>
        <strong>{formatMoney(order.total)}</strong>
      </div>
      {(!!fulfillment.refunded || !!fulfillment.refundPending) && <dl className={styles.facts}>
        {!!fulfillment.refunded && <div><dt>Возвращено</dt><dd>{formatMoney(fulfillment.refunded)}</dd></div>}
        {!!fulfillment.refundPending && <div><dt>Возврат в обработке</dt><dd>{formatMoney(fulfillment.refundPending)}</dd></div>}
      </dl>}
    </CabinetPanel>
  );
}

export function CustomerOrderView({ order }: { order: CustomerOrder }) {
  const { checkout, fulfillment } = order;
  const updatedAt = fulfillment.updatedAt ?? order.createdAt;
  const canPay = fulfillment.stage === "awaiting_payment" && !fulfillment.paymentHeld && !fulfillment.paymentReview && !fulfillment.reservationExpired;
  return (
    <div className={styles.flow}>
      <CabinetPanel className={styles.orderCard}>
        <div className={styles.orderHighlight}>
          <h2 className={styles.orderTitle}>№ {customerOrderShortNumber(order.id)}</h2>
          <OrderProgress order={order} detail />
        </div>
        <div className={styles.detailPanel}>
          <dl className={styles.facts}>
            <div><dt>Оформлен</dt><dd><time dateTime={order.createdAt}>{formatCustomerDate(order.createdAt)}</time></dd></div>
            <div><dt>Статус обновлён</dt><dd><time dateTime={updatedAt}>{formatCustomerDate(updatedAt)}</time></dd></div>
            <div><dt>Оплата</dt><dd>{order.status === "paid" ? "Подтверждена" : fulfillment.paymentReview ? "На сверке" : fulfillment.paymentHeld ? "Сумма зарезервирована" : "Не оплачено"}</dd></div>
            <div><dt>Способ оплаты</dt><dd><OrderPaymentMethod key={order.id} order={order} /></dd></div>
          </dl>
          {canPay && <Button className={cn(styles.detailAction, "mt-3")} render={<Link href={routes.order(order.id)} />}>Перейти к оплате</Button>}
        </div>
      </CabinetPanel>
      <CabinetPanel className={styles.detailPanel}>
        <h2 id="delivery" tabIndex={-1}>Доставка</h2>
        <dl className={styles.facts}>
          {checkout && <>
            <div><dt>Способ</dt><dd>{checkout.delivery.method === "pickup" ? `Пункт выдачи ${pickupPoint.name}` : "Курьер СДЭК"}</dd></div>
            <div><dt>Адрес</dt><dd>{checkout.deliveryAddress}</dd></div>
            <div><dt>Получатель</dt><dd>{checkout.recipient.name}</dd></div>
            <div><dt>Телефон</dt><dd>{formatCheckoutPhone(checkout.recipient.phone)}</dd></div>
            <div><dt>Стоимость доставки</dt><dd>{checkout.deliveryPrice ? formatMoney(checkout.deliveryPrice) : "Бесплатно"}</dd></div>
          </>}
          {fulfillment.plannedShipAt && <div><dt>Плановая отправка</dt><dd><time dateTime={fulfillment.plannedShipAt}>{formatCustomerDate(fulfillment.plannedShipAt)}</time></dd></div>}
          {fulfillment.deliveredAt && <div><dt>Получен</dt><dd><time dateTime={fulfillment.deliveredAt}>{formatCustomerDate(fulfillment.deliveredAt)}</time></dd></div>}
          <div>
            <dt>Отслеживание</dt>
            <Tracking key={fulfillment.trackingNumber} number={fulfillment.trackingNumber} url={fulfillment.trackingUrl} />
          </div>
          {fulfillment.carrierStatus && <div><dt>Статус СДЭК</dt><dd>{fulfillment.carrierStatus}</dd></div>}
        </dl>
        {!checkout && <p className={cn(styles.muted, "mt-2")}>Адрес и получатель для этого заказа не сохранены.</p>}
      </CabinetPanel>
      <OrderContents order={order} />
      <Button variant="outline" className={cn(styles.detailAction, "justify-self-start")} render={<Link href={routes.customerOrderHelp(order.id)} />}>
        <MessageCircle aria-hidden="true" /> Поддержка по заказу
      </Button>
    </div>
  );
}
