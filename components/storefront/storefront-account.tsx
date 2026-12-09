"use client";

import { ArrowLeft, ChevronRight, LogOut, Settings, Store, UserRound, Check } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { api, type StorefrontProfile } from "@/lib/api";
import { routes } from "@/lib/contracts";
import { formatDocumentDate } from "@/lib/partner-documents";
import { formatMoney } from "@/lib/utils";
import { AboutEmailSignIn } from "./about-email-sign-in";
import styles from "./storefront-account.module.css";
import storefront from "./storefront.module.css";

type AccountView = "loading" | "signin" | "menu" | "personal" | "error";
const accountName = "Твой профиль";

export function StorefrontAccount() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<AccountView>("loading");
  const [profile, setProfile] = useState<StorefrontProfile | null>(null);
  const [error, setError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  useLayoutEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true });
  }, [open, view]);

  async function loadProfile(afterSignIn = false) {
    request.current?.abort();
    const operation = new AbortController();
    request.current = operation;

    try {
      const { profile: next } = await api.storefrontProfile(operation.signal);
      if (operation.signal.aborted) return;
      if (afterSignIn && !next) throw new Error("Не удалось открыть кабинет. Попробуй войти ещё раз.");
      setProfile(next);
      setView(next ? "menu" : "signin");
    } catch (reason) {
      if (operation.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "Не удалось открыть кабинет.");
      setView("error");
    } finally {
      if (request.current === operation) request.current = null;
    }
  }

  function show() {
    if (open) return;
    setError("");
    setProfile(null);
    setView("loading");
    setOpen(true);
    void loadProfile();
  }

  function close() {
    request.current?.abort();
    request.current = null;
    setLoggingOut(false);
    setOpen(false);
  }

  async function logout() {
    if (request.current) return;
    const operation = new AbortController();
    request.current = operation;
    setLoggingOut(true);
    setError("");
    try {
      await api.logout(operation.signal);
      if (!operation.signal.aborted) close();
    } catch (reason) {
      if (!operation.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Не удалось выйти из кабинета.");
      }
    } finally {
      if (request.current === operation) {
        request.current = null;
        setLoggingOut(false);
      }
    }
  }

  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="ghost"
        className={`${storefront.bag} ${styles.trigger}`}
        aria-label="Кабинет"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={show}
      >
        <UserRound aria-hidden="true" />
      </Button>
      <Drawer open={open} onOpenChange={(next) => { if (!next) close(); }}>
        <DrawerPopup
          variant="responsive"
          showBar
          bottomSurface="var(--popover)"
          portalProps={{ className: storefront.aboutPortal }}
          className={`${storefront.aboutDrawer} ${styles.popup}`}
          data-account-view={view}
          initialFocus={heading}
          finalFocus={trigger}
        >
          {view === "signin" ? (
            <AboutEmailSignIn open={open} heading={heading} onBack={close} onAuthenticated={() => loadProfile(true)} />
          ) : (
            <>
              <DrawerClose render={<Button variant="outline" className={`sr-only focus-visible:not-sr-only ${storefront.aboutDismiss}`} />}>
                Закрыть
              </DrawerClose>
              <DrawerPanel className={styles.panel} scrollFade={false}>
                {view === "menu" && profile ? (
                  <>
                    <div className={styles.identity}>
                      <Image src="/storefront/profile-avatar.webp" width={80} height={80} alt="" unoptimized />
                      <div className={styles.identityText}>
                        <DrawerTitle ref={heading} tabIndex={-1} className={styles.name}>{profile.name || accountName}</DrawerTitle>
                        {profile.email && <p className={styles.email}>{profile.email}</p>}
                      </div>
                    </div>
                    <div className={styles.profiles}>
                      <Button type="button" variant="ghost" className={styles.profileRow} onClick={() => setView("personal")}>
                        <UserRound aria-hidden="true" />
                        <span><strong>Личный профиль</strong><small>Покупки</small></span>
                      </Button>
                      <Button variant="ghost" className={styles.profileRow} render={<Link href={routes.partner} onNavigate={close} aria-current="true" />}>
                        <Store aria-hidden="true" />
                        <span><strong>Бизнес-профиль</strong><small>Создание вещей и продажи</small></span>
                        <Check aria-hidden="true" className={styles.trailing} />
                      </Button>
                    </div>
                    <div className={styles.actions}>
                      <Button variant="ghost" className={styles.actionRow} render={<Link href={routes.partnerProfile} onNavigate={close} />}>
                        <Settings aria-hidden="true" />
                        <span>Настройки</span>
                        <ChevronRight aria-hidden="true" className={styles.trailing} />
                      </Button>
                      <Button type="button" variant="ghost" className={styles.actionRow} onClick={() => void logout()} disabled={loggingOut}>
                        <LogOut aria-hidden="true" />
                        <span>{loggingOut ? "Выходим…" : "Выйти"}</span>
                        <ChevronRight aria-hidden="true" className={styles.trailing} />
                      </Button>
                    </div>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                  </>
                ) : view === "personal" && profile ? (
                  <>
                    <div className={styles.personalHeader}>
                      <Button type="button" size="icon-xl" variant="secondary" className={styles.back} onClick={() => setView("menu")} aria-label="Назад">
                        <ArrowLeft aria-hidden="true" />
                      </Button>
                      <DrawerTitle ref={heading} tabIndex={-1} className={styles.name}>Личный профиль</DrawerTitle>
                    </div>
                    <h3 className={styles.ordersTitle}>Покупки</h3>
                    {profile.orders.length ? (
                      <ul className={styles.orders}>
                        {profile.orders.map((order) => (
                          <li key={order.id}>
                            <Link href={routes.order(order.id)} onNavigate={close} className={styles.orderRow}>
                              <span><strong>{formatDocumentDate(order.createdAt)}</strong><small>{order.status === "paid" ? "Оплачен" : "Ожидает оплаты"}</small></span>
                              <span>{formatMoney(order.total)}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : <p className={styles.status}>Здесь появятся твои заказы.</p>}
                  </>
                ) : (
                  <div className={styles.notice}>
                    <DrawerTitle ref={heading} tabIndex={-1} className={styles.name}>Кабинет</DrawerTitle>
                    {view === "error" ? (
                      <>
                        <p className={styles.error} role="alert">{error}</p>
                        <Button type="button" onClick={() => { setView("loading"); void loadProfile(); }}>Попробовать ещё раз</Button>
                      </>
                    ) : <p className={styles.status} role="status">Загрузка профиля…</p>}
                  </div>
                )}
              </DrawerPanel>
            </>
          )}
        </DrawerPopup>
      </Drawer>
    </>
  );
}
