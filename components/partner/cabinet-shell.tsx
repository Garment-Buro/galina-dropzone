"use client";

import { ChevronLeft, UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { routes, type PartnerDashboard } from "@/lib/contracts";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { cn } from "@/lib/utils";
import { CabinetLink } from "./cabinet-link";
import { PartnerSheet } from "./partner-ui";
import styles from "./cabinet.module.css";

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

function CabinetBottomNav({ active }: { active?: CabinetSection }) {
  return (
    <nav aria-label="Разделы кабинета" className={styles.nav}>
      <ul className={styles.navItems}>
        {tabs.map(({ section, label, href }) => (
          <li key={section}>
            <CabinetLink href={href} aria-current={active === section ? "page" : undefined}>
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

function CabinetHeader({ back, showNavigation, guest, onNotifications, profileCurrent = false }: {
  back?: CabinetBack;
  showNavigation: boolean;
  guest: boolean;
  onNotifications?: () => void;
  profileCurrent?: boolean;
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
        {showNavigation
          ? <CabinetLink className={styles.brand} href={routes.partner}>Atelier Collaba</CabinetLink>
          : <Link className={styles.brand} href={routes.home}>Atelier Collaba</Link>}
        <p>Партнёр Garment Buro</p>
      </div>
      {showNavigation && (
        <div className={styles.headerActions}>
          <Button variant="ghost" size="icon-lg" className={styles.headerAction} onClick={onNotifications} aria-label="Уведомления"
            aria-haspopup={guest ? undefined : "dialog"} render={guest ? <Link href={partnerEmailHref()} /> : undefined}
          >
            <CabinetIcon name="bell" />
          </Button>
          <Button
            variant="ghost" size="icon-lg" className={styles.headerAction} aria-label="Профиль"
            aria-current={profileCurrent ? "page" : undefined}
            render={guest ? <Link href={partnerEmailHref("profile")} /> : <CabinetLink href={routes.partnerProfile} />}
          >
            <UserRound aria-hidden="true" />
          </Button>
        </div>
      )}
    </header>
  );
}

export function CabinetShell({ title, hideTitle, back, profileCurrent, section, data, preview = false, children }: {
  title: string;
  hideTitle?: boolean;
  back?: CabinetBack;
  profileCurrent?: boolean;
  section?: CabinetSection;
  data?: PartnerDashboard;
  preview?: boolean;
  children: ReactNode;
}) {
  const [notifications, setNotifications] = useState(false);
  return (
    <div className={styles.cabinet} data-page-surface="cabinet" data-cabinet-standalone={!data && !preview || undefined} data-section={section}>
      <div className={styles.frame}>
        <CabinetHeader back={back} profileCurrent={profileCurrent} showNavigation={Boolean(data || preview)}
          guest={preview} onNotifications={data ? () => setNotifications(true) : undefined} />
        <main className={styles.main}>
          <h1 className={hideTitle ? "sr-only" : styles.pageTitle} aria-live="polite">{title}</h1>
          {children}
        </main>
      </div>
      {(data || preview) && <CabinetBottomNav active={section} />}
      {data && (
        <PartnerSheet title={notifications ? "Уведомления" : null} onClose={() => setNotifications(false)} desktopCentered>
          <p>Партнёрский аккаунт активирован.</p>
          {!data.partner.profileComplete
            ? <Link className="underline" href={routes.register}>Заполнить данные партнёра</Link>
            : !data.partner.payoutLast4 && <CabinetLink className="underline" href={routes.partnerFinance} onClick={() => setNotifications(false)}>Подключить тестовый счёт</CabinetLink>}
        </PartnerSheet>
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
