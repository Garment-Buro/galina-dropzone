"use client";

import { ArrowLeft, ChevronRight, LoaderCircle, LogOut, Settings, Store, UserRound, Check } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { api, type StorefrontProfile } from "@/lib/api";
import { routes } from "@/lib/contracts";
import { formatDocumentDate } from "@/lib/partner-documents";
import { formatMoney } from "@/lib/utils";
import { AboutEmailSignIn } from "./about-email-sign-in";
import styles from "./storefront-account.module.css";
import storefront from "./storefront.module.css";

type ProfileResult = { profile: StorefrontProfile | null } | { error: string };
const accountName = "Твой профиль";

function canOpenAccount() {
  const { pathname, search } = window.location;
  return pathname === routes.home && new URLSearchParams(search).get("about") !== "1"
    && !document.querySelector('[data-slot="drawer-popup"][data-open]');
}

export function StorefrontAccount() {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<"menu" | "personal">("menu");
  const [result, setResult] = useState<ProfileResult | null>(null);
  const [opening, setOpening] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const cache = useRef<ProfileResult | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const profileRequest = useRef<AbortController | null>(null);
  const logoutRequest = useRef<AbortController | null>(null);
  const openRequested = useRef(false);
  const profile = result && "profile" in result ? result.profile : null;
  const profileError = result && "error" in result ? result.error : null;
  const view = profileError !== null ? "error" : profile ? section : "signin";

  const remember = useCallback((next: ProfileResult) => {
    cache.current = next;
    setResult(next);
  }, []);

  const cancelOpening = useCallback(() => {
    if (!openRequested.current) return;
    openRequested.current = false;
    setOpening(false);
  }, []);

  const revealIfRequested = useCallback(() => {
    if (!openRequested.current) return;
    cancelOpening();
    if (canOpenAccount()) setOpen(true);
  }, [cancelOpening]);

  const abortProfileRequest = useCallback(() => {
    profileRequest.current?.abort();
    profileRequest.current = null;
  }, []);

  const abortLogout = useCallback(() => {
    if (!logoutRequest.current) return;
    logoutRequest.current.abort();
    logoutRequest.current = null;
    cache.current = null;
    setLoggingOut(false);
  }, []);

  const close = useCallback(() => {
    abortLogout();
    setOpen(false);
  }, [abortLogout]);

  const loadProfile = useCallback(async (action?: "sign-in" | "retry") => {
    const afterSignIn = action === "sign-in";
    if (logoutRequest.current || (profileRequest.current && !afterSignIn)) return;
    profileRequest.current?.abort();
    const operation = new AbortController();
    profileRequest.current = operation;

    try {
      const { profile: next } = await api.me(operation.signal);
      if (profileRequest.current !== operation) return;
      if (afterSignIn && !next) throw new Error("Не удалось открыть кабинет. Попробуй войти ещё раз.");
      if (afterSignIn) setSection("menu");
      remember({ profile: next });
    } catch (reason) {
      if (profileRequest.current !== operation) return;
      const failure = { error: reason instanceof Error ? reason.message : "Не удалось открыть кабинет." };
      if (action || openRequested.current) remember(failure);
      else cache.current = failure;
    } finally {
      if (profileRequest.current === operation) {
        profileRequest.current = null;
        setRetrying(false);
        revealIfRequested();
      }
    }
  }, [remember, revealIfRequested]);

  useEffect(() => {
    let active = document.visibilityState === "visible";
    let pageWasHidden = false;

    function suspend() {
      if (!active) return;
      active = false;
      const cached = cache.current;
      cache.current = null;
      abortProfileRequest();
      cancelOpening();
      setRetrying(false);
      if (cached && "profile" in cached && cached.profile) {
        close();
        setResult(null);
      }
    }
    function refresh() {
      if (active || document.visibilityState !== "visible") return;
      active = true;
      void loadProfile();
    }
    function visibility() {
      if (document.visibilityState === "visible") refresh();
      else suspend();
    }
    function hide() {
      pageWasHidden = true;
      suspend();
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      if (!pageWasHidden) suspend();
      pageWasHidden = false;
      refresh();
    }
    function followAnotherAction(event: PointerEvent) {
      if (event.target instanceof Node && !trigger.current?.contains(event.target)) cancelOpening();
    }

    if (active) void loadProfile();
    window.addEventListener("blur", suspend);
    window.addEventListener("focus", refresh);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("pointerdown", followAnotherAction, true);
    return () => {
      abortProfileRequest();
      logoutRequest.current?.abort();
      logoutRequest.current = null;
      window.removeEventListener("blur", suspend);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("pointerdown", followAnotherAction, true);
    };
  }, [abortProfileRequest, cancelOpening, close, loadProfile]);

  useLayoutEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true });
  }, [open, view]);

  function show() {
    if (open || openRequested.current || !canOpenAccount()) return;
    setLogoutError("");
    setSection("menu");
    if (cache.current && !profileRequest.current && !logoutRequest.current) {
      setResult(cache.current);
      setOpen(true);
      return;
    }

    openRequested.current = true;
    setOpening(true);
    trigger.current?.focus({ preventScroll: true });
    void loadProfile();
  }

  async function logout() {
    if (logoutRequest.current) return;
    abortProfileRequest();
    const operation = new AbortController();
    logoutRequest.current = operation;
    setLoggingOut(true);
    setLogoutError("");
    try {
      await api.logout(operation.signal);
      if (logoutRequest.current !== operation) return;
      cache.current = { profile: null };
      setOpen(false);
    } catch (reason) {
      if (logoutRequest.current === operation) {
        setLogoutError(reason instanceof Error ? reason.message : "Не удалось выйти из кабинета.");
      }
    } finally {
      if (logoutRequest.current === operation) {
        logoutRequest.current = null;
        setLoggingOut(false);
        revealIfRequested();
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
        aria-busy={opening || undefined}
        onBlur={cancelOpening}
        onClick={show}
      >
        {opening ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <UserRound aria-hidden="true" />}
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
          {result && (view === "signin" ? (
            <AboutEmailSignIn open={open} heading={heading} onBack={close} onAuthenticated={() => loadProfile("sign-in")} />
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
                      <Button type="button" variant="ghost" className={styles.profileRow} onClick={() => setSection("personal")}>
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
                    {logoutError && <p className={styles.error} role="alert">{logoutError}</p>}
                  </>
                ) : view === "personal" && profile ? (
                  <>
                    <div className={styles.personalHeader}>
                      <Button type="button" size="icon-xl" variant="secondary" className={styles.back} onClick={() => setSection("menu")} aria-label="Назад">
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
                    <p className={styles.error} role="alert">{profileError}</p>
                    <Button type="button" disabled={retrying} onClick={() => { setRetrying(true); void loadProfile("retry"); }}>
                      {retrying ? "Пробуем ещё раз…" : "Попробовать ещё раз"}
                    </Button>
                  </div>
                )}
              </DrawerPanel>
            </>
          ))}
        </DrawerPopup>
      </Drawer>
    </>
  );
}
