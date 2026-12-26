"use client";

import { Bell, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ActionRowContent } from "@/components/ui/profile-ui";
import { Skeleton } from "@/components/ui/skeleton";
import profile from "@/components/ui/profile.module.css";
import { api, ApiRequestError } from "@/lib/api";
import type { AccountNotification, NotificationAudience, NotificationUpdate } from "@/lib/contracts";
import { formatCustomerDate } from "@/lib/customer-orders";
import { cn } from "@/lib/utils";
import styles from "./profile.module.css";

type Feed = { notifications: AccountNotification[]; unreadCount: number };
type PreviewOptions = Partial<Feed> & { revision?: number; onSessionLost?: () => void };

export function useNotificationFeed(audience: NotificationAudience, preview?: PreviewOptions) {
  const { notifications, unreadCount = 0, revision, onSessionLost } = preview ?? {};
  const [data, setData] = useState<Feed | undefined>(notifications && { notifications, unreadCount });
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const customerPreview = audience === "customer" && Boolean(preview);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const refresh = (event: Event) => {
      const result = (event as CustomEvent<Feed & { audience: NotificationAudience }>).detail;
      if (result.audience !== audience) return;
      // A late initial GET must not replace a more recent read or dismissal.
      controller.abort();
      setData(result);
      setError("");
    };
    window.addEventListener("cabinet-notifications", refresh);
    if (notifications) {
      setData({ notifications, unreadCount });
    } else {
      const load = audience === "customer" ? api.customerNotifications : api.partnerNotifications;
      void load(signal).then(result => {
        if (signal.aborted) return;
        setData(result);
        if (customerPreview && !result.unreadCount) {
          void api.customerSettings(signal).then(({ settings }) => {
            if (!signal.aborted) setDisabled(!settings.orderNotifications);
          }).catch(() => {});
        }
      }).catch((reason: unknown) => {
        if (signal.aborted) return;
        if (reason instanceof ApiRequestError && reason.status === 401 && onSessionLost) onSessionLost();
        else setError("Не удалось загрузить уведомления.");
      });
    }
    return () => {
      controller.abort();
      window.removeEventListener("cabinet-notifications", refresh);
    };
  }, [audience, attempt, customerPreview, notifications, onSessionLost, revision, unreadCount]);

  const update = useCallback(async (input: NotificationUpdate) => {
    const save = audience === "customer" ? api.updateCustomerNotifications : api.updatePartnerNotifications;
    try {
      const result = await save(input);
      window.dispatchEvent(new CustomEvent("cabinet-notifications", { detail: { audience, ...result } }));
    } catch {
      setError("Не удалось обновить уведомления.");
    }
  }, [audience]);

  return { data, disabled, error, update, retry: () => { setError(""); setAttempt(value => value + 1); } };
}

type FeedState = ReturnType<typeof useNotificationFeed>;

function FeedStatus({ feed }: { feed: FeedState }) {
  if (feed.error) return <div className="grid justify-items-center gap-2">
    <p className={styles.error} role="alert">{feed.error}</p>
    <Button variant="outline" onClick={feed.retry}>Повторить</Button>
  </div>;
  return <div role="status" aria-label="Загрузка уведомлений"><Skeleton className="h-16" /></div>;
}

function NotificationLink({ item, onRead }: { item: AccountNotification; onRead: (id: string) => void }) {
  return (
    <Link href={item.href} className={cn(profile.actionRow, styles.notificationLink)}
      onClick={() => { if (!item.readAt) onRead(item.id); }}>
      <ActionRowContent icon={Bell} label={item.title}
        detail={<>{item.detail && <span className="block">{item.detail}</span>}<time dateTime={item.createdAt}>{formatCustomerDate(item.createdAt)}</time></>}
        chevron
      />
    </Link>
  );
}

export function NotificationPreview({ feed }: { feed: FeedState }) {
  if (!feed.data || feed.error) return <FeedStatus feed={feed} />;
  const items = feed.data.notifications.filter(item => !item.readAt).slice(0, 3);
  if (!items.length) return <p className={cn(styles.muted, "px-3 py-2 text-center")}>
    {feed.disabled ? "Обновления заказов выключены." : "Пока уведомлений нет"}
  </p>;
  return <ul className={cn(styles.profileRows, styles.notificationRows)}>
    {items.map(item => <li key={item.id}>
      <NotificationLink item={item} onRead={id => void feed.update({ id, read: true })} />
    </li>)}
  </ul>;
}

export function NotificationCenter({ audience }: { audience: NotificationAudience }) {
  const feed = useNotificationFeed(audience);
  const { data, error, update } = feed;
  const list = useRef<HTMLUListElement>(null);
  const [pending, setPending] = useState(false);
  const save = useCallback(async (input: NotificationUpdate) => {
    setPending(true);
    await update(input);
    setPending(false);
  }, [update]);

  useEffect(() => {
    if (!data?.unreadCount || !list.current || pending || error) return;
    const rows = list.current;
    const nav = rows.closest('[data-page-surface="cabinet"]')?.querySelector(":scope > nav");
    let observer: IntersectionObserver | undefined;
    const observe = () => {
      observer?.disconnect();
      if (document.hidden) return;
      const bottom = nav?.getBoundingClientRect().height ?? 0;
      observer = new IntersectionObserver((entries, current) => {
        if (document.hidden || current !== observer) return;
        const readIds = entries.filter(entry => entry.intersectionRatio >= 0.75)
          .map(entry => (entry.target as HTMLElement).dataset.unread!).slice(0, 100);
        if (readIds.length) {
          current.disconnect();
          void save({ readIds });
        }
      }, { threshold: 0.75, rootMargin: `0px 0px -${bottom}px 0px` });
      rows.querySelectorAll("[data-unread]").forEach(row => observer?.observe(row));
    };
    const resize = new ResizeObserver(observe);
    if (nav) resize.observe(nav);
    else observe();
    document.addEventListener("visibilitychange", observe);
    return () => {
      observer?.disconnect();
      observer = undefined;
      resize.disconnect();
      document.removeEventListener("visibilitychange", observe);
    };
  }, [data, error, pending, save]);

  if (!data) return <FeedStatus feed={feed} />;
  const { notifications: items, unreadCount } = data;
  if (!items.length) return <p className={styles.muted}>Пока уведомлений нет.</p>;

  return <div className={styles.notificationCenter}>
    <div className={styles.notificationControls}>
      <span>{unreadCount ? `Непрочитано: ${unreadCount}` : "Все уведомления прочитаны"}</span>
      <Button variant="outline" size="sm" disabled={pending || unreadCount === items.length}
        onClick={() => void save({ clearRead: true })}>Убрать прочитанные</Button>
    </div>
    {error && <FeedStatus feed={feed} />}
    <ul ref={list} className={cn(styles.profileRows, styles.notificationRows)}>
      {items.map(item => <li key={item.id} data-unread={item.readAt ? undefined : item.id}>
        <NotificationLink item={item} onRead={id => { if (!pending) void save({ id, read: true }); }} />
        <Button variant="ghost" size="icon-lg" aria-label={`Убрать уведомление «${item.title}»`}
          disabled={pending} onClick={() => void save({ id: item.id, delete: true })}><X /></Button>
      </li>)}
    </ul>
  </div>;
}
