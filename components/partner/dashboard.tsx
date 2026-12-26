"use client";

import { Check, Copy } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Drawer } from "@/components/ui/drawer";
import { SettingsPanel, SettingsPopup } from "@/components/customer/settings-popup";
import storefrontStyles from "@/components/storefront/storefront.module.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import {
  garmentColors, routes, type PartnerDashboard,
  type LegacyIdentityId, type PartnerCredentials, type PartnerItem, type PartnerLink, type PartnerProfile, type Utm,
} from "@/lib/contracts";
import { formatPartnerAge, partnerPasswordMaxLength } from "@/lib/partner-account";
import { saveGuestPartnerDraft } from "@/lib/guest-partner-draft";
import { documents, getProfileDocuments } from "@/lib/partner-documents";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { PartnerAnalytics, utmFields } from "./analytics";
import { navigateCabinet } from "./cabinet-link";
import { GuestAnalytics, GuestFinance } from "./cabinet-preview";
import { CabinetShell, type CabinetSection } from "./cabinet-shell";
import { CabinetContentSkeleton } from "./cabinet-skeleton";
import { cabinetPageTitles, readCabinetView } from "./cabinet-routing";
import { PartnerDocumentReader, PartnerDocumentsView } from "./documents-view";
import { PartnerFinance } from "./finance-view";
import { PartnerProducts, ProductActions } from "./products-view";
import { PartnerProfileView, ProfileSkeleton } from "./profile-view";
import { NotificationCenter } from "@/components/customer/notifications";
import { PartnerOffer } from "./partner-offer";
import { AccountField, Option, PrimaryAction } from "./partner-ui";
import styles from "./partner.module.css";

const emptyUtm: Utm = { utm_source: "", utm_medium: "", utm_campaign: "" };

function PartnerLogin({ onLogin, withDraft }: { onLogin: () => Promise<void>; withDraft: boolean }) {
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
    <div className={styles.loginPage}>
      <Button className="dz-primary w-full" render={<Link href={partnerEmailHref(withDraft ? "draft" : undefined)} />}>
        Войти по коду из письма
      </Button>
      <details className={styles.legacyProfiles}>
        <summary>Вход с паролем</summary>
        <p className={styles.muted}>Для аккаунтов, в которых почта ещё не подтверждена кодом.</p>
        <form className={styles.accountForm} onSubmit={submit}>
          <AccountField label="Email" name="email" type="email" autoComplete="username" maxLength={254} required />
          <AccountField label="Пароль" name="password" type="password" autoComplete="current-password" maxLength={partnerPasswordMaxLength} required />
          <PrimaryAction type="submit" disabled={pending}>{pending ? "Входим…" : "Войти"}</PrimaryAction>
        </form>
      </details>
      {legacyProfiles.length > 0 && (
        <details className={styles.legacyProfiles}>
          <summary>Ранее созданные профили</summary>
          {legacyProfiles.map(({ id, name, age }) => (
            <Option key={id} title={name} caption={formatPartnerAge(age)} mark="АС" onClick={() => void login(id)} disabled={pending} />
          ))}
        </details>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}

function PartnerProductsContent({ data, loadError, onLinkCreated }: {
  data: PartnerDashboard;
  loadError: string;
  onLinkCreated: (itemId: string, link: PartnerLink) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [itemSheet, setItemSheet] = useState<{ id: string; kind: "manage" | "link" } | null>(null);
  const [sheetError, setSheetError] = useState("");
  const [pending, setPending] = useState(false);
  const [utm, setUtm] = useState<Utm>(emptyUtm);
  const [createdLink, setCreatedLink] = useState<PartnerLink | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [copyFallback, setCopyFallback] = useState<PartnerLink | null>(null);
  const sheetItem = itemSheet && data.items.find(({ id }) => id === itemSheet.id);

  function closeSheet() {
    if (pending) return;
    setItemSheet(null);
    setSheetError("");
  }

  function openLinks(item: PartnerItem) {
    setUtm(emptyUtm);
    setCopiedLink(null);
    setCreatedLink(null);
    setCopyFallback(null);
    setItemSheet({ id: item.id, kind: "link" });
  }

  async function createLink(event: FormEvent<HTMLFormElement>, itemId: string) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setSheetError("");
    try {
      const { link } = await api.createLink(itemId, utm);
      onLinkCreated(itemId, link);
      setCreatedLink(link);
      setUtm(emptyUtm);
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

  return (
    <>
      <PartnerProducts
        data={data} loadError={loadError} onManage={(item, button) => {
          trigger.current = button;
          setItemSheet({ id: item.id, kind: "manage" });
        }}
      />
      <div className="sr-only" role="status">{copiedLink && "Ссылка скопирована"}</div>
      <Drawer open={Boolean(sheetItem)} onOpenChange={(open, details) => {
        if (pending) details.cancel();
        else if (!open) closeSheet();
      }}>
        <SettingsPopup initialFocus={heading} finalFocus={trigger}>
          <SettingsPanel heading={heading} title={itemSheet?.kind === "link" ? "Создать UTM-ссылку" : "Изменить изделие"}
            description={sheetItem && [sheetItem.name, garmentColors.find(color => color.id === sheetItem.color)?.name, sheetItem.size].filter(Boolean).join(" · ")}>
            <div className={storefrontStyles.aboutAuthForm}>
              {sheetItem && itemSheet.kind === "manage" && (
                <ProductActions item={sheetItem} onCreateLink={openLinks} copyButton={copyButton} copyFallbackField={copyFallbackField} />
              )}
              {sheetItem && itemSheet.kind === "link" && (
                <>
                  <form className={styles.utmForm} onSubmit={(event) => void createLink(event, sheetItem.id)}>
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
                  <Button type="button" variant="outline" onClick={() => setItemSheet({ id: sheetItem.id, kind: "manage" })} disabled={pending}>
                    {createdLink ? "Готово" : "Отмена"}
                  </Button>
                </>
              )}
              {sheetError && <p className={styles.error} role="alert">{sheetError}</p>}
            </div>
          </SettingsPanel>
        </SettingsPopup>
      </Drawer>
    </>
  );
}

function PendingPartnerDraft({ owner, onSaved }: {
  owner: string;
  onSaved: (owner: string, item: PartnerItem | null) => void;
}) {
  const [originalOwner] = useState(owner);
  const task = useRef<ReturnType<typeof saveGuestPartnerDraft> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // A session change must neither replay the save nor display the previous partner's item.
    if (owner !== originalOwner) {
      onSaved(originalOwner, null);
      return;
    }
    let active = true;
    task.current ??= saveGuestPartnerDraft();
    void task.current.then((item) => {
      if (active) onSaved(originalOwner, item);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [attempt, onSaved, originalOwner, owner]);

  if (!failed) return <p className={styles.muted} role="status">Сохраняем черновик…</p>;

  return (
    <div className="mb-3 grid justify-items-start gap-2">
      <p className={styles.error} role="alert">Черновик пока не сохранился. Попробуй ещё раз.</p>
      <Button variant="outline" onClick={() => {
        task.current = null;
        setFailed(false);
        setAttempt((previous) => previous + 1);
      }}>Повторить сохранение</Button>
    </div>
  );
}

function documentsBack(reader: boolean) {
  return reader
    ? { href: routes.partnerDocuments, label: "Назад к списку документов" }
    : { href: routes.partnerProfile, label: "Назад в профиль" };
}

export function PartnerCabinetLoading({ standalone = false, readingDocument = false }: {
  standalone?: boolean;
  readingDocument?: boolean;
}) {
  const view = readCabinetView(usePathname());
  const title = standalone ? "Войти в кабинет" : cabinetPageTitles[view.kind];
  const section = standalone || view.kind === "profile" || view.kind === "notifications" || view.kind === "documents" ? undefined : view.kind;
  const back = view.kind === "documents" ? documentsBack(readingDocument) : undefined;

  return (
    <CabinetShell title={title} loading={standalone ? "standalone" : "cabinet"} section={section}
      hideTitle={!standalone && view.kind === "products"}
      contentWidth={view.kind === "documents" ? "documents" : undefined}
      back={standalone ? { href: routes.partner, label: "В кабинет" } : back}
    >
      {standalone ? (
        <div className={styles.loginPage}>
          <Skeleton className="h-[3.375rem]" />
          <Skeleton className="h-11" />
        </div>
      ) : view.kind === "profile" ? <ProfileSkeleton /> : view.kind === "notifications" ? <p className={styles.muted}>Загружаем уведомления…</p> : (
        <CabinetContentSkeleton section={view.kind} itemAnalytics={view.kind === "analytics" && Boolean(view.itemId)}
          readingDocument={readingDocument} />
      )}
    </CabinetShell>
  );
}

export function PartnerDashboardView() {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams();
  const view = readCabinetView(pathname, query);
  const login = view.kind === "products" && query.get("login") === "1";
  const pendingDraft = view.kind === "products" && query.get("save") === "draft";
  const privateView = view.kind === "documents" || view.kind === "profile" || view.kind === "notifications" || (view.kind === "analytics" && Boolean(view.itemId));
  const titleKey = view.kind === "analytics" && view.itemId ? "itemAnalytics" : view.kind;
  const revision = useRef(0);
  const [data, setData] = useState<PartnerDashboard | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [savedDraft, setSavedDraft] = useState<{ name: string; owner: string }>();
  const documentEntries = view.kind === "documents" && data ? getProfileDocuments(data.partner) : [];
  const selectedDocument = view.kind === "documents" ? documentEntries.find(({ id }) => id === view.documentId) : undefined;
  const pageTitle = selectedDocument ? documents[selectedDocument.id].title : cabinetPageTitles[titleKey];
  const refresh = useCallback(async (checkSession = false) => {
    const current = ++revision.current;
    try {
      const dashboard = checkSession && !(await api.session()).partner ? null : await api.dashboard();
      if (current === revision.current) {
        setData(dashboard);
        setLoadError("");
      }
    } catch (reason) {
      if (current === revision.current) setLoadError((reason as Error).message);
    } finally {
      if (current === revision.current) setReady(true);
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

  useEffect(() => {
    document.title = pageTitle + " — Ателье Коллаба";
  }, [pageTitle]);

  useEffect(() => {
    if (!ready || loadError) return;
    if (!data && privateView) router.replace(partnerEmailHref(view.kind === "analytics" ? undefined : "profile"));
    if (data && login) {
      navigateCabinet(pendingDraft ? routes.partnerSaveDraft : routes.partner, { replace: true });
    }
  }, [data, loadError, login, pendingDraft, privateView, ready, router, view.kind]);

  const finishSaving = useCallback((owner: string, item: PartnerItem | null) => {
    if (item) {
      setSavedDraft({ name: item.name, owner });
      // The first saved item must be visible before we leave the save route.
      setData((previous) => previous?.partner.identityId === owner &&
        !previous.items.some(({ id }) => id === item.id)
        ? { ...previous, items: [item, ...previous.items] } : previous);
    }
    navigateCabinet(routes.partner, { replace: true, scroll: false });
    if (item) void refresh();
  }, [refresh]);

  if (!ready) {
    return <PartnerCabinetLoading standalone={login || pendingDraft} readingDocument={view.kind === "documents" && Boolean(view.documentId)} />;
  }

  const offer = view.kind === "products" && !login && !pendingDraft && !data?.items.length && (
    <PartnerOffer key={data?.partner.identityId} choosingModel={query.get("create") === "1"} />
  );

  if (!data) {
    if (loadError) {
      return (
        <CabinetShell title={pageTitle} back={privateView ? undefined : { href: routes.home, label: "На главную" }}>
          <p className={styles.error} role="alert">{loadError}</p>
          <Button onClick={() => { setReady(false); void refresh(true); }}>Повторить</Button>
        </CabinetShell>
      );
    }
    if (privateView) return <PartnerCabinetLoading />;
    if (login || pendingDraft) {
      return (
        <CabinetShell title="Войти в кабинет" back={{ href: routes.partner, label: "В кабинет" }}>
          <PartnerLogin onLogin={refresh} withDraft={pendingDraft} />
        </CabinetShell>
      );
    }
    const section: CabinetSection = view.kind === "analytics" || view.kind === "finance" ? view.kind : "products";
    const guestTitles = { products: "Изделия", analytics: "Аналитика", finance: "Финансы" };
    return (
      <CabinetShell title={guestTitles[section]} hideTitle={section === "products"} section={section} preview
        back={{ href: routes.home, label: "На главную" }}
      >
        {section === "analytics" && <GuestAnalytics />}
        {section === "finance" && <GuestFinance />}
        {section === "products" && (
          <>
            <PartnerProducts />
            <Link className={styles.textLink} href={routes.partnerLogin}>Уже есть аккаунт? Войти</Link>
            {offer}
          </>
        )}
      </CabinetShell>
    );
  }

  function updateLinks(itemId: string, link: PartnerLink) {
    setData((previous) => previous?.partner.identityId === data?.partner.identityId && previous ? {
      ...previous,
      items: previous.items.map((item) => item.id === itemId && !item.links.some((existing) => existing.id === link.id)
        ? { ...item, links: [...item.links, link] }
        : item),
    } : previous);
    void refresh();
  }

  function updateProfile(partner: PartnerProfile) {
    setData((previous) => previous?.partner.identityId === partner.identityId ? { ...previous, partner } : previous);
    void refresh();
  }

  let title: string;
  let content: ReactNode;
  switch (view.kind) {
    case "documents":
      title = pageTitle;
      content = selectedDocument
        ? <PartnerDocumentReader entry={selectedDocument} legacy={!data.partner.email}
            signedText={selectedDocument.id === "offer" || selectedDocument.id === "data" || selectedDocument.id === "signing"
              ? data.signedTexts?.[selectedDocument.id] : undefined} />
        : <PartnerDocumentsView entries={documentEntries} />;
      break;
    case "notifications":
      title = "Уведомления";
      content = <NotificationCenter audience="partner" />;
      break;
    case "profile":
      title = "Профиль";
      content = <PartnerProfileView partner={data.partner} loadError={loadError} onProfileSaved={updateProfile} />;
      break;
    case "analytics":
      title = "Аналитика";
      content = (
        <PartnerAnalytics
          data={data} itemId={view.itemId} period={view.period} loadError={loadError}
          onRetry={() => void refresh(true)}
        />
      );
      break;
    case "finance":
      title = "Финансы";
      content = <PartnerFinance data={data} loadError={loadError} onProfileSaved={updateProfile} />;
      break;
    case "products":
      title = "Изделия";
      content = <PartnerProductsContent data={data} loadError={loadError} onLinkCreated={updateLinks} />;
      break;
  }

  return (
    <CabinetShell
      title={title}
      hideTitle={view.kind === "products"}
      contentWidth={view.kind === "documents" ? "documents" : undefined}
      back={view.kind === "documents" ? documentsBack(Boolean(selectedDocument)) : undefined}
      showBackToTop={view.kind === "documents"}
      profileCurrent={view.kind === "profile" ? "page" : view.kind === "documents" ? "location" : undefined}
      section={view.kind === "documents" || view.kind === "profile" || view.kind === "notifications" ? undefined : view.kind}
      data={data}
    >
      {view.kind === "products" && savedDraft?.owner === data.partner.identityId &&
        <p className={styles.muted} role="status">Черновик «{savedDraft.name}» сохранён.</p>}
      {pendingDraft && !login && <PendingPartnerDraft owner={data.partner.identityId} onSaved={finishSaving} />}
      {content}
      {offer}
    </CabinetShell>
  );
}
