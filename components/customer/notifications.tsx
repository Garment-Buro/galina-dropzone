"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DrawerClose } from "@/components/ui/drawer";
import { ActionRowContent } from "@/components/ui/profile-ui";
import profile from "@/components/ui/profile.module.css";
import { api, ApiRequestError } from "@/lib/api";
import { routes, type CustomerOrder } from "@/lib/contracts";
import { customerOrderShortNumber, customerOrderStatusLabels, formatCustomerDate } from "@/lib/customer-orders";
import { cn } from "@/lib/utils";
import styles from "./profile.module.css";

function orderUpdateTime(order: CustomerOrder) {
  return order.fulfillment.updatedAt ?? order.paidAt ?? order.createdAt;
}

export function CustomerOrderUpdates({ orders, enabled, inDrawer = false }: {
  orders: readonly CustomerOrder[];
  enabled: boolean;
  inDrawer?: boolean;
}) {
  const emptyClass = cn(styles.muted, inDrawer && "text-center");
  if (!enabled) return <p className={emptyClass}>Обновления заказов выключены.</p>;
  if (!orders.length) return <p className={emptyClass}>{inDrawer ? "Пока уведомлений нет" : "Пока нет обновлений."}</p>;

  const recentOrders = [...orders].sort((a, b) => orderUpdateTime(b).localeCompare(orderUpdateTime(a))).slice(0, 10);
  return (
    <ul className={cn(styles.profileRows, inDrawer && "[--cabinet-nav-active:var(--muted)]")}>
      {recentOrders.map((order) => {
        const time = orderUpdateTime(order);
        const link = <Link href={routes.customerOrder(order.id)} />;
        return (
          <li key={order.id}>
            <Button variant="ghost" className={profile.actionRow}
              render={inDrawer ? <DrawerClose render={link} nativeButton={false} role="link" /> : link}>
              <ActionRowContent icon={Bell} label={customerOrderStatusLabels[order.fulfillment.stage]}
                detail={<>{customerOrderShortNumber(order.id)} · <time dateTime={time}>{formatCustomerDate(time)}</time></>}
                chevron
              />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

type NotificationFeed = { orders: CustomerOrder[]; enabled: boolean } | { error: string };

export function CustomerNotificationFeed({ revision, onSessionLost }: { revision: number; onSessionLost: () => void }) {
  const [feed, setFeed] = useState<NotificationFeed>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const operation = new AbortController();
    const { signal } = operation;
    void Promise.all([api.customerOrders(signal), api.customerSettings(signal)]).then(([{ orders }, { settings }]) => {
      if (!signal.aborted) setFeed({ orders, enabled: settings.orderNotifications });
    }).catch((reason: unknown) => {
      if (signal.aborted) return;
      if (reason instanceof ApiRequestError && reason.status === 401) onSessionLost();
      else setFeed({ error: "Не удалось загрузить уведомления." });
    });
    return () => operation.abort();
  }, [attempt, revision, onSessionLost]);

  if (!feed) return <p className={cn(styles.muted, "text-center")} role="status">Загружаем уведомления…</p>;
  if ("error" in feed) return (
    <div className="grid justify-items-center gap-2">
      <p className={styles.error} role="alert">{feed.error}</p>
      <Button variant="outline" onClick={() => {
        setFeed(undefined);
        setAttempt((value) => value + 1);
      }}>Повторить</Button>
    </div>
  );
  return <CustomerOrderUpdates orders={feed.orders} enabled={feed.enabled} inDrawer />;
}
