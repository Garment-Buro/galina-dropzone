"use client";

import { ArrowUp, ChevronLeft, UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { useSegmentedNavigation } from "@/components/ui/use-segmented-navigation";
import { routes, type AccountNotification, type NotificationAudience, type PartnerDashboard } from "@/lib/contracts";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { cn } from "@/lib/utils";
import { CabinetLink, navigateCabinet } from "./cabinet-link";
import { api } from "@/lib/api";
import { NotificationPreview } from "@/components/customer/notifications";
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

const partnerTabs = [
  { section: "products", label: "Изделия", href: routes.partner },
  { section: "analytics", label: "Аналитика", href: routes.partnerAnalytics },
  { section: "finance", label: "Финансы", href: routes.partnerFinance },
] as const;

export type CabinetSection = (typeof partnerTabs)[number]["section"];
export type CabinetTab = { section: string; label: string; href: string; icon: ReactNode };
const partnerNavigation = partnerTabs.map((tab) => ({ ...tab, icon: <CabinetIcon name={tab.section} /> }));

type CabinetLinkComponent = typeof Link | typeof CabinetLink;
type CabinetContentWidth = "orders" | "settings" | "documents";

function BackToTop({ heading }: { heading: RefObject<HTMLHeadingElement | null> }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const update = () => setVisible(window.scrollY > 48);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  if (!visible) return null;

  return (
    <Button className={styles.backToTop} size="icon-xl" aria-label="Наверх" title="Наверх" onClick={() => {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
    }}>
      <ArrowUp aria-hidden="true" />
    </Button>
  );
}

function CabinetBottomNav({ active, tabs, useCabinetHistory, children }: {
  active?: string;
  tabs: readonly CabinetTab[];
  useCabinetHistory?: boolean;
  children?: ReactNode;
}) {
  const router = useRouter();
  const TabLink = useCabinetHistory ? CabinetLink : Link;
  const activeIndex = tabs.findIndex(({ section }) => section === active);
  const { offset, highlightedIndex, dragging, handlers } = useSegmentedNavigation<HTMLUListElement>(activeIndex, (index) => {
    const { href } = tabs[index];
    if (useCabinetHistory) navigateCabinet(href);
    else router.push(href);
  });

  return (
    <nav aria-label="Разделы кабинета" className={styles.nav}>
      {children}
      <ul className={styles.navItems}
        data-dragging={dragging || undefined}
        data-highlight-visible={highlightedIndex >= 0 || undefined}
        style={{ "--cabinet-nav-offset": `${offset * 100}%`, "--cabinet-nav-count": tabs.length } as CSSProperties}
        {...handlers}
        onDragStart={(event) => event.preventDefault()}
      >
        {tabs.map(({ section, label, href, icon }, index) => (
          <li key={section}>
            <TabLink href={href} data-cabinet-tab={section} data-segment data-highlighted={highlightedIndex === index || undefined}
              aria-current={active === section ? "page" : undefined} draggable={false}
            >
              {icon}
              <span>{label}</span>
            </TabLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

type CabinetBack = { href: string; label: string };

export function CabinetNotifications({ unreadCount = 0, notifications, href, audience, onUnreadCountChange, children }: {
  unreadCount?: number;
  notifications?: AccountNotification[];
  href: string;
  audience: NotificationAudience;
  onUnreadCountChange?: (count: number) => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const bell = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [items, setItems] = useState(notifications);
  const [unread, setUnread] = useState(unreadCount);
  const hasUnread = Number.isSafeInteger(unread) && unread > 0;
  const label = hasUnread ? `Уведомления, непрочитано ${unread}` : "Уведомления";

  useEffect(() => { setItems(notifications); setUnread(unreadCount); }, [notifications, unreadCount]);

  useEffect(() => {
    const refresh = (event: Event) => {
      const result = (event as CustomEvent<{ audience: NotificationAudience; unreadCount: number; notifications: AccountNotification[] }>).detail;
      if (result.audience !== audience) return;
      setUnread(result.unreadCount);
      setItems(result.notifications.filter(item => !item.readAt).slice(0, 3));
      onUnreadCountChange?.(result.unreadCount);
    };
    window.addEventListener("cabinet-notifications", refresh);
    return () => window.removeEventListener("cabinet-notifications", refresh);
  }, [audience, onUnreadCountChange]);

  async function update(id: string, read: boolean) {
    const result = audience === "customer"
      ? await api.updateCustomerNotifications({ id, read })
      : await api.updatePartnerNotifications({ id, read });
    setItems(result.notifications.filter(item => !item.readAt).slice(0, 3));
    setUnread(result.unreadCount);
    onUnreadCountChange?.(result.unreadCount);
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger ref={bell} aria-label={label}
        render={<Button variant="ghost" size="icon-lg" className={styles.headerAction} />}
      >
        <CabinetIcon name="bell" />
        {hasUnread && <span aria-hidden="true" className={styles.notificationBadge}>{unread > 99 ? "99+" : unread}</span>}
      </DrawerTrigger>
      <DrawerPopup aria-modal="true" variant="responsive" backdrop="dim" desktopFrom={800} showBar
        className={cn("mx-auto sm:max-w-[28rem]", partnerStyles.centeredSheet)}
        data-cabinet-notifications=""
        onClick={event => {
          if (event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
        }}
        initialFocus={heading} finalFocus={bell}
      >
        <DrawerHeader className="text-center">
          <DrawerTitle ref={heading} tabIndex={-1} className="text-xl leading-tight font-extrabold tracking-tight">
            Уведомления
          </DrawerTitle>
          {!items?.length && !children && <DrawerDescription className="sr-only">
            {hasUnread ? `Непрочитано ${unread}` : "Пока уведомлений нет"}
          </DrawerDescription>}
        </DrawerHeader>
        {children ? <DrawerPanel>{children}</DrawerPanel> : (
          <DrawerPanel>
            <NotificationPreview notifications={items ?? []} href={href} update={update} />
          </DrawerPanel>
        )}
      </DrawerPopup>
    </Drawer>
  );
}

export function CabinetChatHeader({ onBack, disabled = false }: { onBack: () => void; disabled?: boolean }) {
  return (
    <header className={styles.header}>
      <Button variant="ghost" size="icon-lg" className={styles.headerAction} aria-label="Назад" disabled={disabled} onClick={onBack}>
        <ChevronLeft aria-hidden="true" />
      </Button>
      <div className={styles.headerText}>
        <Link className={styles.brand} href={routes.home}>Ателье Коллаба</Link>
      </div>
    </header>
  );
}

function CabinetHeader({ customer, back, backLink: BackLink = Link, actions, loading }: {
  back?: CabinetBack;
  customer: boolean;
  backLink?: CabinetLinkComponent;
  actions?: ReactNode;
  loading?: boolean;
}) {
  return (
    <header className={styles.header}>
      {back && (
        <Button
          variant="ghost" size="icon-lg" className={styles.headerAction} aria-label={back.label}
          render={<BackLink href={back.href} />}
        ><ChevronLeft aria-hidden="true" /></Button>
      )}
      <div className={styles.headerText}>
        <Link className={styles.brand} href={routes.home}>Ателье Коллаба</Link>
        <span className={styles.accountLabel}>{customer ? "Личный кабинет" : "Бизнес-профиль"}</span>
      </div>
      {actions && (loading ? (
        <div className={cn(styles.headerActions, skeletonStyles.delayed)}>
          <Skeleton className={styles.headerPlaceholder} />
          <Skeleton className={styles.headerPlaceholder} />
        </div>
      ) : (
        <div className={styles.headerActions}>{actions}</div>
      ))}
    </header>
  );
}

export function CabinetShell({ title, hideTitle, back, profileCurrent, section, data, externalRoute = false, preview = false,
  loading, contentWidth, showBackToTop, children }: {
  title: string;
  hideTitle?: boolean;
  back?: CabinetBack;
  profileCurrent?: "page" | "location";
  section?: CabinetSection;
  data?: PartnerDashboard;
  preview?: boolean;
  externalRoute?: boolean;
  contentWidth?: CabinetContentWidth;
  showBackToTop?: boolean;
  loading?: "cabinet" | "standalone";
  children: ReactNode;
}) {
  const showNavigation = Boolean(data || preview || loading === "cabinet");
  const actions = showNavigation && (<>
    {preview ? (
      <CabinetHeaderLink label="Уведомления" href={partnerEmailHref()}>
        <CabinetIcon name="bell" />
      </CabinetHeaderLink>
    ) : <CabinetNotifications unreadCount={data?.unreadNotificationCount} notifications={data?.notifications}
      href={routes.partnerNotifications} audience="partner" />}
    <CabinetHeaderLink label="Профиль" current={profileCurrent}
      href={preview ? partnerEmailHref("profile") : routes.partnerProfile} useCabinetHistory={!preview && !externalRoute}>
      <UserRound aria-hidden="true" />
    </CabinetHeaderLink>
  </>);

  return (
    <CabinetFrame title={title} hideTitle={hideTitle} back={back} actions={actions} section={section}
      contentWidth={contentWidth} showBackToTop={showBackToTop}
      tabs={showNavigation ? partnerNavigation : undefined} loading={loading} useCabinetHistory={!externalRoute}>
      {children}
    </CabinetFrame>
  );
}

export function CabinetHeaderLink({ href, label, current, useCabinetHistory, children }: {
  href: string;
  label: string;
  current?: "page" | "location";
  useCabinetHistory?: boolean;
  children: ReactNode;
}) {
  const HeaderLink = useCabinetHistory ? CabinetLink : Link;
  return (
    <Button variant="ghost" size="icon-lg" className={styles.headerAction} aria-label={label}
      aria-current={current} render={<HeaderLink href={href} />}>
      {children}
    </Button>
  );
}

export function CabinetFrame({ title, hideTitle, back, actions, section, tabs, useCabinetHistory, kind, contentWidth,
  showBackToTop, loading, children }: {
  title: string;
  hideTitle?: boolean;
  back?: CabinetBack;
  actions?: ReactNode;
  section?: string;
  tabs?: readonly CabinetTab[];
  useCabinetHistory?: boolean;
  kind?: "customer";
  contentWidth?: CabinetContentWidth;
  showBackToTop?: boolean;
  loading?: "cabinet" | "standalone";
  children: ReactNode;
}) {
  const backLink = useCabinetHistory && back?.href !== routes.home ? CabinetLink : Link;
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <div className={styles.cabinet} data-page-surface="cabinet" data-cabinet-standalone={!tabs || undefined}
      data-cabinet-loading={loading || undefined} data-section={section} data-account-kind={kind}
    >
      <div className={styles.frame}>
        <CabinetHeader customer={kind === "customer"} back={back} backLink={backLink} actions={actions} loading={Boolean(loading)} />
        {loading && <span className="sr-only" role="status">Загружаем данные</span>}
        <main className={styles.main} data-content-width={contentWidth} aria-busy={loading ? true : undefined}>
          <h1 ref={heading} tabIndex={showBackToTop ? -1 : undefined} className={hideTitle ? "sr-only" : styles.pageTitle} aria-live="polite">
            {loading && !hideTitle ? (
              <span className={cn(styles.loadingTitle, skeletonStyles.delayed)}>
                <span className={styles.loadingTitleMeasure}>{title}</span>
                <Skeleton className={styles.loadingTitleBar} />
              </span>
            ) : title}
          </h1>
          {loading ? <div className={skeletonStyles.delayed}>{children}</div> : children}
        </main>
      </div>
      {tabs && (
        <CabinetBottomNav active={section} tabs={tabs} useCabinetHistory={useCabinetHistory}>
          {showBackToTop && <BackToTop heading={heading} />}
        </CabinetBottomNav>
      )}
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
