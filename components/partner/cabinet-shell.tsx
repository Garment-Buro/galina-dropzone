"use client";

import { ChevronLeft, UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerDescription, DrawerHeader, DrawerPopup, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { routes, type PartnerDashboard } from "@/lib/contracts";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { cn } from "@/lib/utils";
import { CabinetLink, navigateCabinet } from "./cabinet-link";
import styles from "./cabinet.module.css";
import partnerStyles from "./partner.module.css";

const assets = {
  products: [21, 21],
  analytics: [21, 21],
  finance: [21, 21],
  bell: [20, 20],
  "open-sales": [30, 34],
  coins: [59, 59],
  visits: [16, 16],
  orders: [16, 16],
  conversion: [16, 16],
  telegram: [14, 14],
  instagram: [14, 14],
  source: [14, 14],
} as const;

export type CabinetAsset = keyof typeof assets;

export function CabinetIcon({ name, className }: { name: CabinetAsset; className?: string }) {
  const [width, height] = assets[name];
  return (
    <span className={cn(styles.icon, className)} style={{ "--icon-width": width, "--icon-height": height } as CSSProperties}>
      <Image src={"/partner/cabinet-" + name + ".svg"} alt="" width={width} height={height} loading="eager" unoptimized />
    </span>
  );
}

const tabs = [
  { section: "products", label: "Товары", href: routes.partner },
  { section: "analytics", label: "Аналитика", href: routes.partnerAnalytics },
  { section: "finance", label: "Финансы", href: routes.partnerFinance },
] as const;

export type CabinetSection = (typeof tabs)[number]["section"];

type NavPointer = PointerEvent<HTMLUListElement>;
type NavPreview = { index: number; offset: number };
type NavGesture = { id: number; x: number; y: number; index: number; preview: NavPreview | null };
const dragThreshold = 4;

function tabPreview({ currentTarget, clientX, clientY }: NavPointer): NavPreview | null {
  const { left, right, top, bottom, width } = currentTarget.getBoundingClientRect();
  if (clientX < left || clientX >= right || clientY < top || clientY >= bottom) return null;

  const point = (clientX - left) / (width / tabs.length);
  const index = Math.min(tabs.length - 1, Math.floor(point));
  const offset = Math.min(tabs.length - 1, Math.max(0, point - .5));
  return { index, offset };
}

function movedHorizontally(gesture: NavGesture, { clientX, clientY }: NavPointer, index: number) {
  const x = Math.abs(clientX - gesture.x);
  const y = Math.abs(clientY - gesture.y);
  return x > 0 && x >= y && (x >= dragThreshold || index !== gesture.index);
}

function CabinetBottomNav({ active }: { active?: CabinetSection }) {
  const gesture = useRef<NavGesture | null>(null);
  const suppressClick = useRef(false);
  const [dragPreview, setDragPreview] = useState<NavPreview | null>(null);
  const [pending, setPending] = useState<{ previous?: CabinetSection; next: CabinetSection } | null>(null);

  if (pending && pending.previous !== active) setPending(null);
  const selected = pending?.previous === active ? pending?.next ?? active : active;
  const selectedIndex = tabs.findIndex(({ section }) => section === selected);
  const offset = dragPreview?.offset ?? Math.max(0, selectedIndex);
  const highlightedIndex = dragPreview?.index ?? selectedIndex;

  function startGesture(event: NavPointer) {
    if (!event.isPrimary || gesture.current) return;
    suppressClick.current = false;
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[data-cabinet-tab]");
    if (!link || !event.currentTarget.contains(link)) return;
    const index = tabs.findIndex(({ section }) => section === link.dataset.cabinetTab);
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, index, preview: null };
    // Capture on the link so a stationary press keeps its native click target.
    if (event.isTrusted) link.setPointerCapture(event.pointerId);
  }

  function moveGesture(event: NavPointer) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;

    const preview = tabPreview(event);
    if (!preview || (!start.preview && !movedHorizontally(start, event, preview.index))) return;
    start.preview = preview;
    setDragPreview(preview);
  }

  function endGesture(event: NavPointer) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;

    gesture.current = null;
    const releasedTab = tabPreview(event);
    // Finish the highlighted choice even if the pointer has left the rail.
    const selectedPreview = start.preview ?? (releasedTab && movedHorizontally(start, event, releasedTab.index) ? releasedTab : null);
    suppressClick.current = selectedPreview !== null || releasedTab?.index !== start.index || Math.abs(event.clientY - start.y) >= dragThreshold;
    setDragPreview(null);

    if (!selectedPreview) return;
    const { section, href } = tabs[selectedPreview.index];
    if (!releasedTab && section === active) return;
    setPending(section === active ? null : { previous: active, next: section });
    navigateCabinet(href);
  }

  function cancelGesture(event: NavPointer) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    suppressClick.current = true;
    setDragPreview(null);
  }

  function stopDragClick(event: MouseEvent<HTMLUListElement>) {
    if (event.detail === 0 || !suppressClick.current) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <nav aria-label="Разделы кабинета" className={styles.nav}>
      <ul className={styles.navItems}
        data-dragging={dragPreview !== null || undefined}
        data-highlight-visible={dragPreview !== null || selectedIndex >= 0 || undefined}
        style={{ "--cabinet-nav-offset": `${offset * 100}%` } as CSSProperties}
        onPointerDown={startGesture} onPointerMove={moveGesture} onPointerUp={endGesture}
        onPointerCancel={cancelGesture} onLostPointerCapture={cancelGesture} onClickCapture={stopDragClick}
        onDragStart={(event) => event.preventDefault()}
      >
        {tabs.map(({ section, label, href }, index) => (
          <li key={section}>
            <CabinetLink href={href} data-cabinet-tab={section} data-highlighted={highlightedIndex === index || undefined}
              aria-current={active === section ? "page" : undefined} draggable={false}
            >
              <CabinetIcon name={section} />
              <span>{label}</span>
            </CabinetLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

type CabinetBack = { href: string; label: string };

function CabinetNotifications({ unreadCount = 0 }: { unreadCount?: number }) {
  const bell = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasUnread = Number.isSafeInteger(unreadCount) && unreadCount > 0;
  const label = hasUnread ? `Уведомления, непрочитано ${unreadCount}` : "Уведомления";

  return (
    <Drawer>
      <DrawerTrigger ref={bell} aria-label={label}
        render={<Button variant="ghost" size="icon-lg" className={styles.headerAction} />}
      >
        <CabinetIcon name="bell" />
        {hasUnread && <span aria-hidden="true" className={styles.notificationBadge}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </DrawerTrigger>
      <DrawerPopup aria-modal="true" variant="responsive" backdrop="dim" desktopFrom={800} showBar
        className={cn("mx-auto sm:max-w-[28rem]", partnerStyles.centeredSheet)}
        initialFocus={heading} finalFocus={bell}
      >
        <DrawerHeader className="text-center">
          <DrawerTitle ref={heading} tabIndex={-1} className="text-xl leading-tight font-extrabold tracking-tight">
            Уведомления
          </DrawerTitle>
          <DrawerDescription>
            {hasUnread ? `Непрочитано ${unreadCount}. Список уведомлений пока недоступен.` : "Пока уведомлений нет"}
          </DrawerDescription>
        </DrawerHeader>
      </DrawerPopup>
    </Drawer>
  );
}

function CabinetHeader({ back, showNavigation, guest, unreadCount, profileCurrent, loading }: {
  back?: CabinetBack;
  showNavigation: boolean;
  guest: boolean;
  unreadCount?: number;
  profileCurrent?: "page" | "location";
  loading?: boolean;
}) {
  return (
    <header className={styles.header}>
      {back && (
        <Button
          variant="ghost" size="icon-lg" className={styles.headerAction} aria-label={back.label}
          render={back.href === routes.home ? <Link href={back.href} /> : <CabinetLink href={back.href} />}
        ><ChevronLeft aria-hidden="true" /></Button>
      )}
      <div className={styles.headerText}>
        <Link className={styles.brand} href={routes.home}>Ателье Коллаба</Link>
      </div>
      {showNavigation && (loading ? (
        <div className={styles.headerActions}>
          <Skeleton className={styles.headerPlaceholder} />
          <Skeleton className={styles.headerPlaceholder} />
        </div>
      ) : (
        <div className={styles.headerActions}>
          {guest ? (
            <Button variant="ghost" size="icon-lg" className={styles.headerAction} aria-label="Уведомления"
              render={<Link href={partnerEmailHref()} />}
            >
              <CabinetIcon name="bell" />
            </Button>
          ) : <CabinetNotifications unreadCount={unreadCount} />}
          <Button
            variant="ghost" size="icon-lg" className={styles.headerAction} aria-label="Профиль"
            aria-current={profileCurrent}
            render={guest ? <Link href={partnerEmailHref("profile")} /> : <CabinetLink href={routes.partnerProfile} />}
          >
            <UserRound aria-hidden="true" />
          </Button>
        </div>
      ))}
    </header>
  );
}

export function CabinetShell({ title, hideTitle, back, profileCurrent, section, data, preview = false, loading, children }: {
  title: string;
  hideTitle?: boolean;
  back?: CabinetBack;
  profileCurrent?: "page" | "location";
  section?: CabinetSection;
  data?: PartnerDashboard;
  preview?: boolean;
  loading?: "cabinet" | "standalone";
  children: ReactNode;
}) {
  const showNavigation = Boolean(data || preview || loading === "cabinet");

  return (
    <div className={styles.cabinet} data-page-surface="cabinet" data-cabinet-standalone={!showNavigation || undefined}
      data-cabinet-loading={loading || undefined} data-section={section}
    >
      <div className={styles.frame}>
        <CabinetHeader back={back} profileCurrent={profileCurrent} showNavigation={showNavigation}
          guest={preview} unreadCount={data?.unreadNotificationCount} loading={Boolean(loading)} />
        {loading && <span className="sr-only" role="status">Загружаем данные</span>}
        <main className={styles.main} aria-busy={loading ? true : undefined}>
          <h1 className={hideTitle ? "sr-only" : styles.pageTitle} aria-live="polite">
            {loading && !hideTitle ? (
              <span className={styles.loadingTitle}>
                <span className={styles.loadingTitleMeasure}>{title}</span>
                <Skeleton className={styles.loadingTitleBar} />
              </span>
            ) : title}
          </h1>
          {children}
        </main>
      </div>
      {showNavigation && <CabinetBottomNav active={section} />}
    </div>
  );
}

export function CabinetPanel({ children, className, tone }: {
  children: ReactNode;
  className?: string;
  tone?: "dark" | "muted";
}) {
  return <div className={cn(styles.panel, className)} data-tone={tone}>{children}</div>;
}

export function CabinetSectionHeading({ id, title, action }: { id: string; title: string; action?: ReactNode }) {
  return <div className={styles.sectionHeading}><h2 id={id}>{title}</h2>{action}</div>;
}

export function CabinetStat({ label, value, icon, tone }: {
  label: string;
  value: string;
  icon?: CabinetAsset;
  tone?: "dark";
}) {
  return (
    <div className={styles.stat} data-tone={tone}>
      {icon && <CabinetIcon name={icon} />}
      <div><dt>{label}</dt><dd>{value}</dd></div>
    </div>
  );
}
