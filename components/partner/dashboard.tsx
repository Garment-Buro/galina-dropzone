"use client";

import { ArrowUpRight, ChartNoAxesColumnIncreasing, Check, ChevronRight, Copy, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { getModel } from "@/lib/catalog";
import {
  garmentColors, routes, type PartnerDashboard,
  type LegacyIdentityId, type PartnerCredentials, type PartnerItem, type PartnerLink, type Utm,
} from "@/lib/contracts";
import { formatPartnerAge, partnerPasswordMaxLength } from "@/lib/partner-account";
import { formatMoney } from "@/lib/utils";
import { AnalyticsSummary, LinkAttribution, PartnerItemAnalytics, utmFields } from "./analytics";
import { PartnerDocumentsView } from "./documents-view";
import { PartnerProfileView } from "./profile-view";
import {
  AccountField, Option, PartnerHeader, PartnerSheet, PrimaryAction,
} from "./partner-ui";
import styles from "./partner.module.css";

type PartnerView = { kind: "overview" } | { kind: "profile" } | { kind: "documents"; documentId?: string } | { kind: "itemAnalytics"; itemId: string };

const emptyUtm: Utm = { utm_source: "", utm_medium: "", utm_campaign: "" };

function PartnerLogin({ onLogin }: { onLogin: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [legacyProfiles, setLegacyProfiles] = useState<Awaited<ReturnType<typeof api.legacyProfiles>>["profiles"]>([]);

  useEffect(() => {
    let active = true;
    void api.legacyProfiles().then(({ profiles }) => {
      if (active) setLegacyProfiles(profiles);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function login(input: PartnerCredentials | LegacyIdentityId) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      if (typeof input === "string") await api.loginLegacy(input);
      else await api.login(input);
      await onLogin();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void login({ email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") });
  }

  return (
    <main className={`dz-page ${styles.loginPage}`}>
      <h1 className={styles.title}>Войти в кабинет</h1>
      <form className={styles.accountForm} onSubmit={submit}>
        <AccountField label="Email" name="email" type="email" autoComplete="username" maxLength={254} required />
        <AccountField label="Пароль" name="password" type="password" autoComplete="current-password" maxLength={partnerPasswordMaxLength} required />
        <PrimaryAction type="submit" disabled={pending}>{pending ? "Входим…" : "Войти"}</PrimaryAction>
      </form>
      {legacyProfiles.length > 0 && (
        <details className={styles.legacyProfiles}>
          <summary>Ранее созданные демо-профили</summary>
          {legacyProfiles.map(({ id, name, age }) => (
            <Option key={id} title={name} caption={formatPartnerAge(age)} mark="АС" onClick={() => void login(id)} disabled={pending} />
          ))}
        </details>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      <Link className={styles.textLink} href={routes.register}>Стать партнёром</Link>
    </main>
  );
}

export function PartnerDashboardView({ view = { kind: "overview" } }: { view?: PartnerView }) {
  const revision = useRef(0);
  const [data, setData] = useState<PartnerDashboard | null>(null);
  const [ready, setReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [linkItem, setLinkItem] = useState<PartnerItem | null>(null);
  const [sheetError, setSheetError] = useState("");
  const [pending, setPending] = useState(false);
  const [utm, setUtm] = useState<Utm>(emptyUtm);
  const [createdLink, setCreatedLink] = useState<PartnerLink | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [copyFallback, setCopyFallback] = useState<PartnerLink | null>(null);
  const [itemFilter, setItemFilter] = useState("");

  const refresh = useCallback(async (checkSession = false) => {
    const current = ++revision.current;
    setRefreshing(true);
    setLoadError("");
    try {
      if (checkSession && !(await api.session()).partner) {
        if (current === revision.current) setData(null);
        return;
      }
      const dashboard = await api.dashboard();
      if (current === revision.current) setData(dashboard);
    } catch (reason) {
      if (current === revision.current) setLoadError((reason as Error).message);
    } finally {
      if (current === revision.current) {
        setReady(true);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const reload = () => { if (document.visibilityState === "visible") void refresh(true); };
    void refresh(true);
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", reload);
    return () => {
      revision.current++;
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [refresh]);

  function closeSheet() {
    if (pending) return;
    setLinkItem(null);
    setSheetError("");
  }

  function openLinks(item: PartnerItem) {
    setUtm(emptyUtm);
    setCopiedLink(null);
    setCreatedLink(null);
    setCopyFallback(null);
    setLinkItem(item);
  }

  async function createLink(event: FormEvent<HTMLFormElement>, itemId: string) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setSheetError("");
    try {
      const { link } = await api.createLink(itemId, utm);
      setData((previous) => previous && {
        ...previous,
        items: previous.items.map((item) => item.id === itemId && !item.links.some((existing) => existing.id === link.id)
          ? { ...item, links: [...item.links, link] }
          : item),
      });
      setCreatedLink(link);
      setUtm(emptyUtm);
      void refresh();
    } catch (reason) {
      setSheetError((reason as Error).message);
    } finally {
      setPending(false);
    }
  }

  function absoluteLink(link: PartnerLink) {
    return new URL(link.path, window.location.origin).href;
  }

  async function copyLink(link: PartnerLink) {
    try {
      await navigator.clipboard.writeText(absoluteLink(link));
      setCopiedLink(link.id);
      setCopyFallback(null);
    } catch {
      setCopyFallback(link);
      setCopiedLink(null);
    }
  }

  function copyButton(link: PartnerLink) {
    const copied = copiedLink === link.id;
    return (
      <Button type="button" variant="outline" className="min-h-10" onClick={() => void copyLink(link)}>
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        {copied ? "Ссылка скопирована" : "Скопировать ссылку"}
      </Button>
    );
  }

  function copyFallbackField(link: PartnerLink) {
    if (copyFallback?.id !== link.id) return null;
    return <Input aria-label="Ссылка для копирования" readOnly value={absoluteLink(link)} onFocus={(event) => event.target.select()} />;
  }

  if (!ready || !data) {
    return (
      <>
        <PartnerHeader />
        {ready && !loadError ? <PartnerLogin onLogin={refresh} /> : (
          <main className={`dz-page ${styles.loginPage}`}>
            <h1 className={styles.title}>Кабинет партнёра</h1>
            {loadError ? (
              <><p className={styles.error} role="alert">{loadError}</p><Button onClick={() => void refresh(true)}>Повторить</Button></>
            ) : <p className={styles.muted} role="status">Загружаем кабинет…</p>}
          </main>
        )}
      </>
    );
  }

  if (view.kind === "documents") {
    return <PartnerDocumentsView partner={data.partner} documentId={view.documentId} />;
  }

  if (view.kind === "profile") {
    return <PartnerProfileView partner={data.partner} loadError={loadError} onUpdate={(partner) => {
      setData((previous) => previous?.partner.identityId === partner.identityId ? { ...previous, partner } : previous);
      void refresh();
    }} />;
  }

  if (view.kind === "itemAnalytics") {
    return <PartnerItemAnalytics data={data} itemId={view.itemId} refreshing={refreshing} loadError={loadError} onRefresh={() => void refresh()} />;
  }

  const { items, analytics } = data;
  const rows = itemFilter ? analytics.filter((row) => row.itemId === itemFilter) : analytics;
  const paidOrders = itemFilter ? (data.paidOrderCounts.byItem[itemFilter] ?? 0) : data.paidOrderCounts.all;

  return (
    <div className={styles.dashboard}>
      <PartnerHeader />
      <main className={`dz-page ${styles.dashboardMain}`}>
        <div className={styles.dashboardIntro}>
          <div>
            <h1 className={styles.title}>Кабинет партнёра</h1>
            <p className={styles.muted}>Создавай вещи, делись ссылками и следи за продажами.</p>
          </div>
          <Button className="dz-primary" render={<Link href={routes.partnerConstructor} />}><Plus aria-hidden /> Создать вещь</Button>
        </div>

        {loadError && <p className={styles.error} role="alert">{loadError}</p>}
        <div className={styles.dashboardGrid}>
          <nav className={styles.workspaceNav} aria-label="Разделы кабинета">
            <div className={styles.workspaceNavGroup}>
              <ul>
                <li><Link href={routes.partnerProfile}>Профиль <ChevronRight size={15} aria-hidden /></Link></li>
                <li><Link href={routes.partnerDocuments}>Документы и политики <ChevronRight size={15} aria-hidden /></Link></li>
              </ul>
            </div>
          </nav>
          <div className={styles.dashboardContent}>
            <section aria-labelledby="partner-items">
              <div className={styles.sectionHeading}>
                <h2 className={styles.sectionTitle} id="partner-items">Мои вещи</h2>
                <span className="dz-label text-muted-foreground">{items.length}</span>
              </div>
              {items.length === 0 ? (
                <div className={styles.empty}>
                  <p>Здесь появятся твои черновики и опубликованные вещи.</p>
                  <Link className={styles.textLink} href={routes.partnerConstructor}>Создать первую вещь →</Link>
                </div>
              ) : (
                <div className={styles.itemList}>
                  {items.map((item) => (
                    <article key={item.id} className={styles.item}>
                      <div className={styles.itemSummary}>
                        <div className={styles.itemThumbnail}>
                          <GarmentPhoto
                            src={item.image}
                            alt=""
                            color={item.color}
                            originalColor={getModel(item.modelId)?.defaultColor ?? item.color}
                            className={styles.itemImage}
                            loading="lazy"
                          />
                        </div>
                        <div>
                          <p className="dz-label text-muted-foreground">{item.status === "published" ? "Опубликована" : "Черновик"}</p>
                          <h3>{item.name}</h3>
                          <p className={styles.muted}>{garmentColors.find((color) => color.id === item.color)?.name} · {item.size} · {formatMoney(item.price)}</p>
                        </div>
                      </div>
                      <div className={styles.itemActions}>
                        <Button variant="outline" className="min-h-10" render={<Link href={routes.editItem(item.id)} />}>
                          Редактировать
                        </Button>
                        <Button variant="outline" className="min-h-10" render={<Link href={routes.partnerItemAnalytics(item.id)} />}>
                          <ChartNoAxesColumnIncreasing aria-hidden /> Аналитика
                        </Button>
                        {item.status === "published" && (
                          <>
                            <Button variant="outline" className="min-h-10" render={<Link href={routes.product(item.slug)} />}>
                              Открыть вещь <ArrowUpRight aria-hidden />
                            </Button>
                            <Button className="min-h-10" onClick={() => openLinks(item)}>Создать UTM-ссылку</Button>
                          </>
                        )}
                      </div>
                      {item.links.length > 0 && (
                        <ul className={styles.savedLinks} aria-label={`Ссылки для вещи ${item.name}`}>
                          {item.links.map((link) => (
                            <li key={link.id}>
                              <div className={styles.savedLinkRow}><LinkAttribution utm={link} />{copyButton(link)}</div>
                              {copyFallbackField(link)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="partner-analytics">
              <div className={styles.sectionHeading}>
                <h2 className={styles.sectionTitle} id="partner-analytics">Аналитика</h2>
                <Button type="button" variant="outline" disabled={refreshing} onClick={() => void refresh()}>
                  <RefreshCw aria-hidden /> Обновить
                </Button>
              </div>
              {items.length > 1 && (
                <label className={styles.analyticsFilter}>
                  Вещь
                  <select value={itemFilter} onChange={(event) => setItemFilter(event.target.value)}>
                    <option value="">Все вещи</option>
                    {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              )}
              <AnalyticsSummary rows={rows} paidOrders={paidOrders} />
            </section>
          </div>
        </div>
      </main>
      <div className="sr-only" role="status">{copiedLink && "Ссылка скопирована"}</div>
      <PartnerSheet title={linkItem ? "Создать UTM-ссылку" : null} onClose={closeSheet}>
        {linkItem && (
          <>
            <p>Вещь <b>{linkItem.name}</b></p>
            <form className={styles.utmForm} onSubmit={(event) => void createLink(event, linkItem.id)}>
              {utmFields.map(({ key, label, placeholder }) => (
                <label key={key} className={styles.utmInput}>
                  <span>{label} <code>{key}</code></span>
                  <Input
                    name={key}
                    value={utm[key]}
                    maxLength={80}
                    onChange={(event) => setUtm((values) => ({ ...values, [key]: event.target.value }))}
                    placeholder={placeholder}
                  />
                </label>
              ))}
              <PrimaryAction type="submit" disabled={pending || !Object.values(utm).some((value) => value.trim())}>
                Создать ссылку
              </PrimaryAction>
            </form>
            {createdLink && (
              <div className={styles.createdLink}>
                <p>Ссылка создана</p>
                <Input aria-label="UTM-ссылка" readOnly value={absoluteLink(createdLink)} onFocus={(event) => event.target.select()} />
                {copyButton(createdLink)}
              </div>
            )}
          </>
        )}
        {sheetError && <p className={styles.error} role="alert">{sheetError}</p>}
      </PartnerSheet>
    </div>
  );
}
