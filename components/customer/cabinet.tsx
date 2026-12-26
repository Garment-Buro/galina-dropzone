"use client";

import { UserRound } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CabinetFrame, CabinetHeaderLink, CabinetIcon, CabinetNotifications, CabinetPanel, type CabinetTab } from "@/components/partner/cabinet-shell";
import { StorefrontIcon } from "@/components/storefront/storefront-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { api, ApiRequestError } from "@/lib/api";
import { routes, type CustomerAccount, type CustomerConfiguration, type CustomerOrder, type CustomerSettings } from "@/lib/contracts";
import { isCustomerSettingsDrawer, readCustomerView, type CustomerView } from "@/lib/customer-navigation";
import { onExternalStorefrontSessionChange } from "@/lib/storefront-profile-cache";
import { CustomerNotificationFeed } from "./notifications";
import { CustomerOrderView, CustomerOrdersView } from "./orders-view";
import { CustomerProfileView, type CustomerProfileChange } from "./profile-view";
import { CustomerSignIn } from "./sign-in";
import { CustomerWardrobeView, type WardrobeFilter } from "./wardrobe-view";
import styles from "./customer.module.css";

const tabs: readonly CabinetTab[] = [
  { section: "wardrobe", label: "Мой шкаф", href: routes.customerWardrobe, icon: <StorefrontIcon name="wardrobe" /> },
  { section: "orders", label: "Заказы", href: routes.customerOrders, icon: <CabinetIcon name="orders" /> },
  { section: "profile", label: "Профиль", href: routes.customer, icon: <UserRound aria-hidden="true" /> },
];

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : "Не удалось загрузить данные. Попробуй ещё раз.";
}

function LoadingRows({ delayed = false }: { delayed?: boolean }) {
  return (
    <div className={delayed ? `${styles.loading} ${skeletonStyles.delayed}` : styles.loading} aria-hidden="true">
      <Skeleton />
      <Skeleton />
    </div>
  );
}

export function CustomerCabinetLoading() {
  return <CabinetFrame title="Личный кабинет" kind="customer" loading="standalone"><LoadingRows /></CabinetFrame>;
}

function CustomerCabinetError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <CabinetPanel className={styles.loginCopy}>
      <p className={styles.error} role="alert">{message}</p>
      <Button type="button" onClick={retry}>Повторить</Button>
    </CabinetPanel>
  );
}

type SectionData = {
  order?: CustomerOrder;
  orders?: CustomerOrder[];
  settings?: CustomerSettings;
  configurations?: CustomerConfiguration[];
};

function CustomerSection({ view, customer, orderId, filter, revision, onCustomerChanged, onLogout, onSessionLost }: {
  view: CustomerView;
  customer: CustomerAccount;
  orderId?: string;
  filter: string | null;
  revision: number;
  onCustomerChanged: (change: CustomerProfileChange) => void;
  onLogout: () => Promise<void>;
  onSessionLost: () => void;
}) {
  const [data, setData] = useState<SectionData>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const detail = view.kind === "order" ? view.id : undefined;
  const profileSection = view.kind === "profile" ? view.section : undefined;
  const loadOrders = view.kind === "orders" || view.kind === "wardrobe" || profileSection === "support";
  const loadSettings = profileSection === "notifications";
  const loadConfigurations = view.kind === "wardrobe";
  const supportOrder = profileSection === "support" ? orderId : undefined;
  const needsData = Boolean(detail || loadOrders || loadSettings || loadConfigurations);

  useEffect(() => {
    if (!needsData) return;
    const operation = new AbortController();
    const { signal } = operation;
    setError("");

    void Promise.all([
      detail ? api.customerOrder(detail, signal) : undefined,
      loadOrders ? api.customerOrders(signal) : undefined,
      loadSettings ? api.customerSettings(signal) : undefined,
      loadConfigurations ? api.customerConfigurations(signal) : undefined,
    ]).then(([order, orders, settings, configurations]) => {
      if (!signal.aborted) setData({ ...order, ...orders, ...settings, ...configurations });
    }).catch((reason: unknown) => {
      if (signal.aborted) return;
      if (reason instanceof ApiRequestError && reason.status === 401) onSessionLost();
      else setError(errorText(reason));
    });

    return () => operation.abort();
  }, [detail, loadConfigurations, loadOrders, loadSettings, needsData, onSessionLost, retry, revision]);

  useEffect(() => {
    if (!detail || !data?.order || window.location.hash !== "#delivery") return;
    const heading = document.getElementById("delivery");
    heading?.scrollIntoView();
    heading?.focus({ preventScroll: true });
  }, [detail, data?.order]);

  function applyProfileChange(change: CustomerProfileChange) {
    if ("settings" in change) setData((current) => ({ ...current, settings: change.settings }));
    else onCustomerChanged(change);
  }

  if (error) return <CustomerCabinetError message={error} retry={() => setRetry((count) => count + 1)} />;
  if (needsData && !data) return <><span className="sr-only" role="status">Загружаем данные</span><LoadingRows delayed /></>;

  if (view.kind === "orders") return <CustomerOrdersView orders={data?.orders ?? []} history={filter === "history"} />;
  if (view.kind === "order") return data?.order && <CustomerOrderView order={data.order} />;
  if (view.kind === "wardrobe") {
    const wardrobeFilter: WardrobeFilter = filter === "created" || filter === "purchased" ? filter : "all";
    return <CustomerWardrobeView orders={data?.orders ?? []} configurations={data?.configurations ?? []} filter={wardrobeFilter}
      onDelete={(id) => setData((current) => current && ({
        ...current, configurations: current.configurations?.filter((item) => item.id !== id),
      }))} />;
  }

  return <CustomerProfileView section={profileSection} customer={customer} settings={data?.settings}
    orders={data?.orders} orderId={supportOrder}
    onCustomerChanged={applyProfileChange} onLogout={onLogout} onSessionLost={onSessionLost} />;
}

export function CustomerCabinet() {
  const pathname = usePathname();
  const query = useSearchParams();
  const view = readCustomerView(pathname.split("/").slice(2));
  const [customer, setCustomer] = useState<CustomerAccount | null>();
  const [loginOpen, setLoginOpen] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  useEffect(() => {
    setUnreadNotificationCount(0);
    if (!customer) return;
    const controller = new AbortController();
    void api.customerNotifications(controller.signal).then(result => {
      if (!controller.signal.aborted) setUnreadNotificationCount(result.unreadCount);
    }).catch(() => { /* The drawer handles retries and session expiry. */ });
    return () => controller.abort();
  }, [customer, revision]);

  const signIn = useRef<HTMLButtonElement>(null);
  const sessionRequest = useRef<AbortController | null>(null);

  const loadSession = useCallback(async () => {
    sessionRequest.current?.abort();
    const operation = new AbortController();
    sessionRequest.current = operation;
    try {
      const { customer } = await api.getCustomer(operation.signal);
      if (operation.signal.aborted) return;
      setCustomer(customer);
      setError("");
      setCheckingSession(false);
      setRevision((value) => value + 1);
      return customer;
    } catch (reason) {
      if (!operation.signal.aborted) throw reason;
    } finally {
      if (sessionRequest.current === operation) sessionRequest.current = null;
    }
  }, []);

  const reload = useCallback((force = false) => {
    if (!force && sessionRequest.current && !sessionRequest.current.signal.aborted) return;
    void loadSession().catch((reason: unknown) => {
      setCustomer(undefined);
      setCheckingSession(false);
      setError(errorText(reason));
    });
  }, [loadSession]);

  useEffect(() => {
    const conceal = () => {
      sessionRequest.current?.abort();
      setCheckingSession(true);
    };
    const refresh = () => { if (document.visibilityState === "visible") reload(); };
    const visibility = () => { if (document.visibilityState === "hidden") conceal(); else refresh(); };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) { conceal(); reload(true); } };
    const unsubscribe = onExternalStorefrontSessionChange(() => { conceal(); refresh(); });
    reload();
    window.addEventListener("focus", refresh);
    window.addEventListener("pagehide", conceal);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      sessionRequest.current?.abort();
      unsubscribe();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pagehide", conceal);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [reload]);

  const loseSession = useCallback(() => {
    sessionRequest.current?.abort();
    setCustomer(null);
    setCheckingSession(false);
  }, []);

  if (!view) return null;
  const orderId = query.get("order") ?? undefined;
  const relatedOrder = orderId && /^[a-z\d-]{1,128}$/i.test(orderId) ? orderId : undefined;

  if (!customer) {
    if (error) return (
      <CabinetFrame title={view.title} kind="customer">
        <CustomerCabinetError message={error} retry={() => reload(true)} />
      </CabinetFrame>
    );
    if (customer === undefined) return <CustomerCabinetLoading />;
    return (
      <CabinetFrame title={view.title} kind="customer">
        <CabinetPanel className={styles.loginCopy}>
          <p>Войди по почте, чтобы посмотреть свои заказы, вещи и настройки профиля.</p>
          <Button ref={signIn} onClick={() => setLoginOpen(true)} aria-haspopup="dialog">Войти по почте</Button>
        </CabinetPanel>
        <CustomerSignIn open={loginOpen} trigger={signIn} onOpenChange={setLoginOpen} onAuthenticated={() => {
          setLoginOpen(false);
          setCustomer(undefined);
          reload(true);
        }} />
      </CabinetFrame>
    );
  }

  if (checkingSession) return <CustomerCabinetLoading />;

  const settingsDrawer = view.kind === "profile" && isCustomerSettingsDrawer(view.section);
  const profileCurrent = view.kind === "profile" ? view.section && !settingsDrawer ? "location" : "page" : undefined;
  const section = view.kind === "order" ? "orders" : view.kind;
  const contentWidth = section === "orders" ? "orders" : profileCurrent === "location" ? "settings" : undefined;

  return (
    <CabinetFrame title={settingsDrawer ? "Профиль" : view.title} kind="customer" tabs={tabs} section={section}
      contentWidth={contentWidth}
      actions={(
        <>
          <CabinetNotifications unreadCount={unreadNotificationCount} href={routes.customerProfile("notifications")} audience="customer"
            onUnreadCountChange={setUnreadNotificationCount}>
            <CustomerNotificationFeed revision={revision} onSessionLost={loseSession} onUnreadCountChange={setUnreadNotificationCount} />
          </CabinetNotifications>
          <CabinetHeaderLink label="Профиль" current={profileCurrent} href={routes.customer}><UserRound aria-hidden="true" /></CabinetHeaderLink>
        </>
      )}>
      <CustomerSection key={`${customer.email}:${settingsDrawer ? routes.customer : pathname}:${view.kind === "profile" && view.section === "support" ? relatedOrder ?? "" : ""}`}
        customer={customer} view={view} orderId={relatedOrder} filter={query.get("filter")} revision={revision}
        onCustomerChanged={(change) => {
          if (!("settings" in change)) setCustomer((current) => current?.email === customer.email ? { ...current, ...change } : current);
        }}
        onSessionLost={loseSession} onLogout={async () => { await api.logout(); loseSession(); }} />
    </CabinetFrame>
  );
}
