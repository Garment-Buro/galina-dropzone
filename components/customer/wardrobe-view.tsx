import { ChevronRight } from "lucide-react";
import { ProductLink } from "@/components/storefront/product-link";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CabinetPanel } from "@/components/partner/cabinet-shell";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { routes, type CartDisplay, type CustomerConfiguration, type CustomerOrder, type PurchaseSelection } from "@/lib/contracts";
import { customerOrderShortNumber, customerOrderStatusLabels, customerOrderSteps, isCurrentCustomerOrder } from "@/lib/customer-orders";
import { CustomerEmpty } from "./customer-empty";
import { CustomerFilters, CustomerGarment, customerGarmentColor } from "./orders-view";
import styles from "./customer.module.css";

export type WardrobeFilter = "all" | "purchased" | "created";

function WardrobeCard({ item, selection, href, status, purchased, meta, action }: {
  item: CartDisplay;
  selection: PurchaseSelection;
  href: string;
  status: string;
  purchased?: boolean;
  meta?: string;
  action?: ReactNode;
}) {
  const size = selection.kind === "custom" ? selection.design.size : selection.size;
  const color = customerGarmentColor(item);

  return (
    <CabinetPanel className={styles.wardrobeCard}>
      <ProductLink href={href}>
        <CustomerGarment item={item} large />
        <div className={styles.wardrobeCopy}>
          <strong className={styles.wardrobeName}>{item.name}</strong>
          <p className={styles.wardrobeMeta}>{color ? `${color} · ${size}` : size}{meta ? ` · ${meta}` : ""}</p>
          {item.inscription && <p className={styles.wardrobeMeta}>{item.inscription}</p>}
          <div className={styles.wardrobeFoot}>
            <span className={styles.indicator} data-tone={purchased ? "complete" : undefined}>{status}</span>
            <ChevronRight className={styles.chevron} aria-hidden="true" />
          </div>
        </div>
      </ProductLink>
      {action}
    </CabinetPanel>
  );
}

function SavedConfiguration({ configuration, onDelete }: { configuration: CustomerConfiguration; onDelete: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { id, selection } = configuration;
  const slug = selection.kind === "product" ? selection.slug : selection.design.modelId;

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteCustomerConfiguration(id);
      onDelete(id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось удалить конфигурацию.");
      setBusy(false);
    }
  }

  return (
    <WardrobeCard item={configuration} selection={selection} href={routes.customerConfiguration(slug, id)} status="Моя конфигурация"
      action={(
        <>
          <Button type="button" variant="ghost" aria-busy={busy || undefined} aria-disabled={busy || undefined} className={styles.configurationAction}
            aria-label={`Удалить конфигурацию: ${configuration.name}`} onClick={() => void remove()}>Удалить</Button>
          {error && <p className={`${styles.configurationError} ${styles.error}`} role="alert">{error}</p>}
        </>
      )} />
  );
}

export function CustomerWardrobeView({ orders, configurations, filter, onDelete }: {
  orders: CustomerOrder[];
  configurations: CustomerConfiguration[];
  filter: WardrobeFilter;
  onDelete: (id: string) => void;
}) {
  const orderItems = orders.flatMap((order) => order.items.map((item) => ({
    order, item, purchased: order.status === "paid" && order.fulfillment.stage !== "cancelled",
  })));
  const purchased = orderItems.filter((entry) => entry.purchased);
  const visibleItems = filter === "purchased" ? purchased : filter === "created" ? [] : orderItems;
  const visibleConfigurations = filter === "purchased" ? [] : configurations;
  const current = orders.find(isCurrentCustomerOrder);
  const stage = current?.fulfillment.stage;
  const step = customerOrderSteps.findIndex((entry) => entry.stage === stage);

  return (
    <div className={styles.flow}>
      <CustomerFilters label="Показать вещи в шкафу" draggableSelection filters={[
        { title: "Все", href: routes.customerWardrobe, count: orderItems.length + configurations.length, current: filter === "all" },
        { title: "Купленные", href: `${routes.customerWardrobe}?filter=purchased`, count: purchased.length, current: filter === "purchased" },
        { title: "Созданные", href: `${routes.customerWardrobe}?filter=created`, count: configurations.length, current: filter === "created" },
      ]} />
      {filter === "all" && current && stage && (
        <CabinetPanel tone="dark" className={styles.banner}>
          <div>
            <h2>{customerOrderStatusLabels[stage]}</h2>
            <p>{current.items[0]?.name ?? "Заказ"} · № {customerOrderShortNumber(current.id)}</p>
          </div>
          <Button variant="outline" size="icon-lg" render={<Link href={routes.customerOrder(current.id)} aria-label="Открыть актуальный заказ" />}>
            <ChevronRight aria-hidden="true" />
          </Button>
          {step >= 0 && <div className={styles.bannerMeter} aria-hidden="true"><span style={{ width: `${(step + 1) / customerOrderSteps.length * 100}%` }} /></div>}
        </CabinetPanel>
      )}
      {visibleItems.length || visibleConfigurations.length ? (
        <ul className={styles.wardrobeGrid}>
          {visibleItems.map(({ order, item, purchased }) => (
            <li key={`${order.id}:${item.id}`}>
              <WardrobeCard item={item} selection={item.selection} href={routes.customerOrder(order.id)} purchased={purchased}
                status={purchased ? "Куплено" : customerOrderStatusLabels[order.fulfillment.stage]}
                meta={`№ ${customerOrderShortNumber(order.id)}${item.quantity > 1 ? ` · ${item.quantity} шт.` : ""}`} />
            </li>
          ))}
          {visibleConfigurations.map((configuration) => (
            <li key={configuration.id}><SavedConfiguration configuration={configuration} onDelete={onDelete} /></li>
          ))}
        </ul>
      ) : filter === "created" ? (
        <CustomerEmpty variant="configuration" title="Пока нет конфигураций"
          description="Сохрани свою версию вещи в конструкторе, чтобы вернуться к ней позже."
          action={{ href: routes.product("atelier-collaba"), label: "Настроить вещь", variant: "secondary" }} />
      ) : (
        <CustomerEmpty variant={filter === "purchased" ? "purchases" : "wardrobe"}
          title={filter === "purchased" ? "Пока нет покупок" : "Шкаф пока пуст"}
          description={filter === "purchased" ? "Здесь будут вещи из оплаченных заказов." : "Здесь будут вещи из заказов и сохранённые конфигурации."}
          action={{ href: routes.catalog, label: "В каталог", variant: "secondary" }} />
      )}
    </div>
  );
}
