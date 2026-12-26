"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ActionRowContent } from "@/components/ui/profile-ui";
import profile from "@/components/ui/profile.module.css";
import { api, ApiRequestError } from "@/lib/api";
import { routes, type AccountNotification, type NotificationAudience } from "@/lib/contracts";
import { formatCustomerDate } from "@/lib/customer-orders";
import { cn } from "@/lib/utils";
import styles from "./profile.module.css";

export function NotificationPreview({ notifications, href, update, emptyMessage }: {
  notifications: AccountNotification[];
  href: string;
  update?: (id: string, read: boolean) => Promise<void>;
  emptyMessage?: string;
}) {
  const [pendingId, setPendingId] = useState<string>();
  const [error, setError] = useState("");

  async function changeRead(id: string, read: boolean) {
    if (!update || pendingId) return;
    setPendingId(id);
    setError("");
    try {
      await update(id, read);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось обновить уведомление.");
    } finally {
      setPendingId(undefined);
    }
  }

  return <ul className={cn(styles.profileRows, styles.notificationRows)}>
    {!notifications.length && <li><p className={cn(styles.muted, "px-3 py-2 text-center")}>{emptyMessage ?? "Пока уведомлений нет"}</p></li>}
    {notifications.slice(0, 3).map(item => (
      <li key={item.id} data-read={Boolean(item.readAt) || undefined}>
        <Link href={item.href} className={styles.notificationLink} onClick={() => {
          if (update && !item.readAt) void update(item.id, true).catch(() => {});
        }}>
          <ActionRowContent icon={Bell} label={item.title}
            detail={<>{item.detail && <span className="block">{item.detail}</span>}<time dateTime={item.createdAt}>{formatCustomerDate(item.createdAt)}</time></>}
            chevron
          />
        </Link>
        {update && <Button size="sm" variant="ghost" disabled={Boolean(pendingId)} onClick={() => void changeRead(item.id, !item.readAt)}>
          {item.readAt ? "Отметить непрочитанным" : "Отметить прочитанным"}
        </Button>}
      </li>
    ))}
    {error && <li><p className={styles.error} role="alert">{error}</p></li>}
    <li><Button variant="ghost" className={profile.actionRow} render={<Link href={href} />}>
      <ActionRowContent icon={Bell} label="Все уведомления" chevron />
    </Button></li>
  </ul>;
}

export function CustomerNotificationFeed({ revision, onSessionLost, onUnreadCountChange }: {
  revision: number;
  onSessionLost: () => void;
  onUnreadCountChange?: (count: number) => void;
}) {
  const [feed, setFeed] = useState<{ notifications: AccountNotification[]; unreadCount: number; enabled: boolean } | { error: string }>();
  const [attempt, setAttempt] = useState(0);
  const update = useCallback(async (id: string, read: boolean) => {
    const result = await api.updateCustomerNotifications({ id, read });
    setFeed(current => current ? { ...current, notifications: result.notifications.filter(item => !item.readAt).slice(0, 3), unreadCount: result.unreadCount } : current);
  }, []);

  useEffect(() => {
    if (feed && !("error" in feed)) onUnreadCountChange?.(feed.unreadCount);
  }, [feed, onUnreadCountChange]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([api.customerNotifications(controller.signal), api.customerSettings(controller.signal)]).then(([notifications, { settings }]) => {
      if (!controller.signal.aborted) setFeed({ ...notifications, notifications: notifications.notifications.filter(item => !item.readAt).slice(0, 3), enabled: settings.orderNotifications });
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      if (reason instanceof ApiRequestError && reason.status === 401) onSessionLost();
      else setFeed({ error: "Не удалось загрузить уведомления." });
    });
    return () => controller.abort();
  }, [attempt, onSessionLost, revision]);

  if (!feed) return <p className={cn(styles.muted, "text-center")} role="status">Загружаем уведомления…</p>;
  if ("error" in feed) return <div className="grid justify-items-center gap-2">
    <p className={styles.error} role="alert">{feed.error}</p>
    <Button variant="outline" onClick={() => { setFeed(undefined); setAttempt(value => value + 1); }}>Повторить</Button>
  </div>;
  return <NotificationPreview notifications={feed.notifications} href={routes.customerProfile("notifications")} update={update}
    emptyMessage={!feed.enabled ? "Обновления заказов выключены." : "Пока уведомлений нет"} />;
}
export function NotificationCenter({ audience }: { audience: NotificationAudience }) {
  const [items, setItems] = useState<AccountNotification[]>();
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = audience === "customer" ? api.customerNotifications : api.partnerNotifications;
    void load(controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setItems(result.notifications);
        setUnreadCount(result.unreadCount);
        setError("");
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof ApiRequestError && reason.status === 401
        ? "Войди в кабинет, чтобы посмотреть свои уведомления."
        : "Не удалось загрузить уведомления.");
    });
    return () => controller.abort();
  }, [audience, attempt]);

  async function update(input: { id?: string; read?: boolean; delete?: boolean; markAllRead?: boolean; clearRead?: boolean }) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const save = audience === "customer" ? api.updateCustomerNotifications : api.updatePartnerNotifications;
      const result = await save(input);
      setItems(result.notifications);
      setUnreadCount(result.unreadCount);
      window.dispatchEvent(new CustomEvent("cabinet-notifications", { detail: { audience, ...result } }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось обновить уведомления.");
    } finally {
      setPending(false);
    }
  }

  if (error && !items) return <div className={styles.notificationCenter}>
    <p className={styles.error} role="alert">{error}</p>
    <Button variant="outline" onClick={() => { setItems(undefined); setAttempt(value => value + 1); }}>Повторить</Button>
  </div>;
  if (!items) return <p className={styles.muted} role="status">Загружаем уведомления…</p>;

  return <div className={styles.notificationCenter}>
    <div className={styles.notificationControls}>
      <span>{unreadCount ? `Непрочитано: ${unreadCount}` : "Все уведомления прочитаны"}</span>
      <div>
        {unreadCount > 0 && <Button variant="outline" disabled={pending} onClick={() => void update({ markAllRead: true })}>Прочитать все</Button>}
        {items.some(item => item.readAt) && <Button variant="outline" disabled={pending} onClick={() => void update({ clearRead: true })}>Убрать прочитанные</Button>}
      </div>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!items.length ? <p className={styles.muted}>Пока уведомлений нет.</p> : (
      <ul className={cn(styles.profileRows, styles.notificationRows)}>
        {items.map(item => <li key={item.id} data-read={Boolean(item.readAt) || undefined}>
          <Link href={item.href} className={styles.notificationLink}>
            <ActionRowContent icon={Bell} label={item.title}
              detail={<>{item.detail && <span className="block">{item.detail}</span>}<time dateTime={item.createdAt}>{formatCustomerDate(item.createdAt)}</time></>}
              chevron
            />
          </Link>
          <div className={styles.notificationActions}>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => void update({ id: item.id, read: !item.readAt })}>
              {item.readAt ? "Отметить непрочитанным" : "Отметить прочитанным"}
            </Button>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => void update({ id: item.id, delete: true })}>Убрать</Button>
          </div>
        </li>)}
      </ul>
    )}
  </div>;
}
