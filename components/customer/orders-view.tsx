import { CalendarDays, Check, ChevronRight, MessageCircle, Package, Truck } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { OrderLines } from "@/components/commerce/order-lines";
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

function OrderIntro({ order, link }: { order: CustomerOrder; link?: boolean }) {
  const [first, ...others] = order.items;
  const number = customerOrderShortNumber(order.id);
  const content = (
    <>
      <div className={styles.summaryCopy}>
        <strong className={styles.orderNumber}>№ {number}</strong>
        {first && <p className={styles.orderCaption}>{first.name} · {customerGarmentColor(first)} · {itemSize(first)}</p>}
        {others.length > 0 && <p className={styles.orderCaption}>Других позиций {others.length}</p>}
      </div>
      {first && <CustomerGarment item={first} />}
    </>
  );
  return link ? <Link href={routes.customerOrder(order.id)} className={styles.summaryLink}>{content}</Link>
    : <div className={styles.orderIntro}>{content}</div>;
}

function OrderProgress({ order }: { order: CustomerOrder }) {
  const stage = order.fulfillment.stage;
  const active = customerOrderSteps.findIndex((step) => step.stage === stage);
  const label = stage === "awaiting_payment" && order.fulfillment.paymentReview ? "Платёж на сверке" :
    order.fulfillment.paymentHeld ? "Сумма зарезервирована" :
    stage === "awaiting_payment" && order.fulfillment.reservationExpired ? "Резерв истёк" : customerOrderStatusLabels[stage];

  return (
    <section aria-label={`Статус заказа: ${label}`}>
      <p className={styles.statusText}>{label}</p>
      {active >= 0 && (
        <ol className={styles.steps}>
          {customerOrderSteps.map(({ stage, label }, index) => {
            const step = index < active ? "complete" : index === active ? "current" : "upcoming";
            return (
              <li key={stage} data-step={step} aria-current={step === "current" ? "step" : undefined}>
                <span className={styles.stepDot} aria-hidden="true">{step === "complete" && <Check />}</span>
                <span className={styles.stepLabel}>{label}{step === "complete" && <span className="sr-only"> — завершено</span>}</span>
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
                    <OrderIntro order={order} link />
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

export function CustomerOrderView({ order }: { order: CustomerOrder }) {
  const { checkout, fulfillment } = order;
  const canPay = fulfillment.stage === "awaiting_payment" && !fulfillment.paymentHeld && !fulfillment.paymentReview && !fulfillment.reservationExpired;
  return (
    <div className={styles.flow}>
      <CabinetPanel className={styles.orderCard}>
        <div className={styles.orderHighlight}>
          <OrderIntro order={order} />
          <OrderProgress order={order} />
        </div>
        <div className={styles.detailPanel}>
          <dl className={styles.facts}>
            <div><dt>Полный номер</dt><dd>{order.id}</dd></div>
            <div><dt>Оформлен</dt><dd><time dateTime={order.createdAt}>{formatCustomerDate(order.createdAt)}</time></dd></div>
            {fulfillment.updatedAt && <div><dt>Статус обновлён</dt><dd><time dateTime={fulfillment.updatedAt}>{formatCustomerDate(fulfillment.updatedAt)}</time></dd></div>}
            <div><dt>Сумма заказа</dt><dd><strong>{formatMoney(order.total)}</strong></dd></div>
            <div><dt>Оплата</dt><dd>{order.status === "paid" ? "Подтверждена" : fulfillment.paymentReview ? "На сверке" : fulfillment.paymentHeld ? "Сумма зарезервирована" : "Не оплачено"}</dd></div>
            {Boolean(fulfillment.refunded) && <div><dt>Возвращено</dt><dd>{formatMoney(fulfillment.refunded!)}</dd></div>}
            {Boolean(fulfillment.refundPending) && <div><dt>Возврат в обработке</dt><dd>{formatMoney(fulfillment.refundPending!)}</dd></div>}
            {order.paidAt && <div><dt>Дата оплаты</dt><dd><time dateTime={order.paidAt}>{formatCustomerDate(order.paidAt)}</time></dd></div>}
            {checkout && <div><dt>Способ оплаты</dt><dd>{paymentMethods[checkout.payment]}</dd></div>}
          </dl>
          {canPay && <Button className={cn(styles.detailAction, "mt-3")} render={<Link href={routes.order(order.id)} />}>Перейти к оплате</Button>}
        </div>
      </CabinetPanel>
      <CabinetPanel className={styles.detailPanel}>
        <h2>Состав заказа</h2>
        <OrderLines items={order.items} />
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
            <dd>{fulfillment.trackingUrl ? (
              <a href={fulfillment.trackingUrl} target="_blank" rel="noreferrer">{fulfillment.trackingNumber || "Отследить отправление"}</a>
            ) : fulfillment.trackingNumber || "Трек-номер пока не указан"}</dd>
          </div>
          {fulfillment.carrierStatus && <div><dt>Статус СДЭК</dt><dd>{fulfillment.carrierStatus}</dd></div>}
        </dl>
        {!checkout && <p className={cn(styles.muted, "mt-2")}>Адрес и получатель для этого заказа не сохранены.</p>}
      </CabinetPanel>
      <Button variant="outline" className={cn(styles.detailAction, "justify-self-start")} render={<Link href={routes.customerOrderHelp(order.id)} />}>
        <MessageCircle aria-hidden="true" /> Поддержка по заказу
      </Button>
    </div>
  );
}
