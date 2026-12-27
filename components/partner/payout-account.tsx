"use client";

import { CreditCard, PencilLine, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { Button, buttonVariants, type ButtonProps } from "@/components/ui/button";
import { SettingsPanel, SettingsPopup } from "@/components/customer/settings-popup";
import storefrontStyles from "@/components/storefront/storefront.module.css";
import { Drawer, DrawerTrigger } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { payoutAccountLimit, routes, type PartnerPayoutAccount, type PartnerPayoutChange, type PartnerProfile } from "@/lib/contracts";
import { payoutDetailsSchema } from "@/lib/partner-account";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { cn } from "@/lib/utils";
import cabinetStyles from "./cabinet.module.css";
import styles from "./partner.module.css";

export function payoutAccountLabel(partner: PartnerProfile) {
  if (!partner.payoutLast4) return "Реквизиты не добавлены";
  if (partner.payoutReady === false) return "Данные счёта неполные";
  if (partner.payoutAgreement === false) return "Нужно обновить договор";
  return `Счёт •• ${partner.payoutLast4}`;
}

export function PayoutDetailsAction({ partner, from, onSaved, children, className, variant, disabled, descriptionId }: {
  partner: PartnerProfile;
  from: "profile" | "finance";
  onSaved: (partner: PartnerProfile) => void;
  children: ReactNode;
  className?: string;
  variant?: ButtonProps["variant"];
  disabled?: boolean;
  descriptionId?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const saving = useRef(false);

  return (
    <Drawer onOpenChange={(open, details) => { if (!open && saving.current) details.cancel(); }}>
      <DrawerTrigger ref={trigger} aria-label="Реквизиты для выплат" aria-describedby={descriptionId}
        render={<Button className={className} variant={variant} disabled={disabled} />}
      >
        {children}
      </DrawerTrigger>
      <SettingsPopup initialFocus={heading} finalFocus={trigger}>
        <PayoutAccounts partner={partner} from={from} heading={heading} saving={saving} onSaved={onSaved} />
      </SettingsPopup>
    </Drawer>
  );
}

type AccountEditor =
  | { kind: "add"; id: string }
  | { kind: "edit" | "delete"; account: PartnerPayoutAccount };

const accountRow = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-muted p-3 @max-[19rem]:grid-cols-[minmax(0,1fr)_auto]";
const primaryAction = "-ms-1.5 h-auto min-h-8 whitespace-normal text-start @max-[19rem]:ms-0 @max-[19rem]:px-0";
const primaryLabel = "Сделать основным";

function PayoutSkeleton({ count, canEdit }: { count: number; canEdit: boolean }) {
  // Both labels can wrap on narrow screens and at larger system font sizes.
  return (
    <>
      <p className="sr-only" role="status">Загружаем реквизиты…</p>
      <ul className="grid gap-2" aria-hidden="true" inert>
        {Array.from({ length: Math.min(count, 16) }, (_, index) => (
          <li key={index} className={accountRow}>
            <Skeleton className="size-10 @max-[19rem]:hidden!" />
            <div className="min-w-0">
              <strong className="relative block tabular-nums">
                <span className="invisible">Счёт •• 0000</span>
                <Skeleton className="absolute top-1/2 h-3.5 w-26 max-w-full -translate-y-1/2" />
              </strong>
              {index === 0 ? (
                <div className={cn(styles.muted, "grid h-[1lh] items-center")}><Skeleton className="h-3 w-16" /></div>
              ) : canEdit && (
                <span className={cn(buttonVariants({ variant: "link", className: primaryAction }))}>
                  <span className="invisible">{primaryLabel}</span>
                  <Skeleton className="absolute inset-x-3 h-3" />
                </span>
              )}
            </div>
            {canEdit && <div className="flex w-20 justify-around sm:w-18"><Skeleton className="size-5" /><Skeleton className="size-5" /></div>}
          </li>
        ))}
      </ul>
      <Skeleton className={storefrontStyles.aboutAuthSubmit} />
    </>
  );
}

function PayoutAccounts({ partner, from, heading, saving, onSaved }: {
  partner: PartnerProfile;
  from: "profile" | "finance";
  heading: RefObject<HTMLHeadingElement | null>;
  saving: RefObject<boolean>;
  onSaved: (partner: PartnerProfile) => void;
}) {
  // An absent primary account already tells us the list is empty.
  const [accounts, setAccounts] = useState<PartnerPayoutAccount[] | undefined>(partner.payoutLast4 ? undefined : []);
  const [editor, setEditor] = useState<AccountEditor | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef(false);
  const [confirmation, setConfirmation] = useState<{ change: PartnerPayoutChange; challengeId: string }>();
  const canEdit = partner.verifiedEmail && partner.profileComplete && partner.payoutAgreement !== false;
  const canRemoveMask = (account: PartnerPayoutAccount) =>
    partner.verifiedEmail && partner.payoutAgreement === false && account.complete === false &&
    (!account.primary || accounts?.every(item => item.complete === false));

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (accounts) return;
    const operation = new AbortController();
    void api.payoutAccounts(operation.signal).then(({ accounts }) => {
      if (!operation.signal.aborted) setAccounts(accounts);
    }).catch(() => {
      if (!operation.signal.aborted) setError("Не удалось загрузить реквизиты.");
    });
    return () => operation.abort();
  }, [accounts, attempt]);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [editor, heading]);

  function showEditor(next: AccountEditor | null) {
    setError("");
    setConfirmation(undefined);
    setEditor(next);
  }

  async function save(change: PartnerPayoutChange, code?: string) {
    const mask = change.action === "delete" && accounts?.find(item => item.id === change.id && canRemoveMask(item));
    if ((!canEdit && !mask) || saving.current) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      let result;
      if (mask) {
        result = await api.removeLegacyPayoutMask(mask.id);
      } else if (!confirmation || !code) {
        const { challengeId } = await api.requestPayoutCode(change);
        if (active.current) setConfirmation({ change, challengeId });
        return;
      } else {
        result = await api.changePayoutAccount({ ...confirmation, code });
      }
      setConfirmation(undefined);
      if (!active.current) return;
      setAccounts(result.accounts);
      setEditor(null);
      heading.current?.focus({ preventScroll: true });
      onSaved(result.partner);
    } catch (reason) {
      if (active.current) {
        setError(reason instanceof Error ? reason.message
          : change.action === "delete" ? "Не удалось удалить счёт." : "Не удалось сохранить реквизиты.");
      }
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || saving.current) return;
    if (editor.kind === "delete") {
      void save({ action: "delete", id: editor.account.id });
      return;
    }
    const form = new FormData(event.currentTarget);
    const details = payoutDetailsSchema.safeParse({
      bankBik: String(form.get("bankBik") ?? "").replace(/\s/g, ""),
      accountNumber: String(form.get("accountNumber") ?? "").replace(/\s/g, ""),
    });
    if (!details.success) {
      setError(details.error.issues[0].message);
      return;
    }
    const id = editor.kind === "add" ? editor.id : editor.account.id;
    void save({ ...details.data, id, action: editor.kind });
  }

  const deleting = editor?.kind === "delete";
  const replacement = deleting && editor.account.primary
    ? accounts?.find(a => a.id !== editor.account.id && a.complete !== false)
    : undefined;
  const setupHint = partner.payoutAgreement === false && partner.profileComplete && partner.verifiedEmail
    ? !partner.payoutReady ? "Для выплат нужны БИК и номер счёта."
      : partner.taxStatus === "ip" ? "Укажи НДС в данных ИП." : "Обнови договор для выплат."
    : undefined;
  const title = editor ? { add: "Добавить счёт", edit: "Изменить счёт", delete: "Удалить счёт?" }[editor.kind]
    : "Реквизиты для выплат";

  return (
    <SettingsPanel title={confirmation ? "Подтверди изменение" : title} heading={heading} description={
      confirmation ? "Код отправлен на номер из договора." :
      deleting ? <>Счёт •• {editor.account.last4}.{replacement && ` Основным станет счёт •• ${replacement.last4}.`}</>
        : editor?.kind === "edit" ? `Замена счёта •• ${editor.account.last4}.`
        : editor ? "Укажи счёт на своё имя." : setupHint
    }>
      <div className={storefrontStyles.aboutAuthForm}>
        {confirmation ? (
          <form className="grid gap-3" onSubmit={event => {
            event.preventDefault();
            void save(confirmation.change, String(new FormData(event.currentTarget).get("code")));
          }}>
            <label className="grid gap-1">Код из СМС
              <Input nativeInput name="code" autoComplete="one-time-code" inputMode="numeric"
                pattern="[0-9]{6}" maxLength={6} required autoFocus />
            </label>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <Button type="submit" loading={pending}>Подтвердить</Button>
            <Button type="button" variant="link" disabled={pending} onClick={() => void save(confirmation.change)}>Получить новый код</Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => showEditor(null)}>Отмена</Button>
          </form>
        ) : editor ? (
          <form className="grid gap-3" onSubmit={submit}>
            {!deleting && <fieldset className="grid gap-3" disabled={pending}>
              <label className="grid gap-1">
                БИК банка
                <Input nativeInput size="lg" name="bankBik" inputMode="numeric" autoComplete="off"
                  placeholder="9 цифр" maxLength={14} required />
              </label>
              <label className="grid gap-1">
                Номер счёта
                <Input nativeInput size="lg" name="accountNumber" inputMode="numeric" autoComplete="off"
                  placeholder="20 цифр, не номер карты" maxLength={28} required />
              </label>
            </fieldset>}
            {error && <p className={styles.error} role="alert">{error}</p>}
            <Button className={deleting ? "w-full" : "dz-primary w-full"} type="submit"
              variant={deleting ? "destructive" : "default"} loading={pending}>
              {deleting ? "Удалить" : "Сохранить"}
            </Button>
            <Button variant="ghost" disabled={pending} onClick={() => showEditor(null)}>{deleting ? "Отмена" : "К списку счетов"}</Button>
          </form>
        ) : (
          <>
            {accounts && accounts.length > 0 && (
              <ul className="grid gap-2">
                {accounts.map((account) => (
                  <li key={account.id} className={accountRow}>
                    <span className="grid size-10 place-items-center rounded-lg bg-popover @max-[19rem]:hidden"><CreditCard aria-hidden="true" className="size-5" /></span>
                    <div className="min-w-0">
                      <strong className="block tabular-nums">Счёт •• {account.last4}</strong>
                      {account.complete === false ? <p className={styles.muted}>Неполные данные</p> : account.primary ? <p className={styles.muted}>Основной</p> : canEdit && (
                        <Button type="button" variant="link" className={primaryAction} disabled={pending}
                          onClick={() => void save({ action: "primary", id: account.id })}>
                          {primaryLabel}
                        </Button>
                      )}
                    </div>
                    {(canEdit || canRemoveMask(account)) && (
                      <div className="flex">
                        {canEdit && <Button type="button" size="icon-lg" variant="ghost" disabled={pending} aria-label={`Изменить счёт •• ${account.last4}`}
                          onClick={() => showEditor({ kind: "edit", account })}><PencilLine aria-hidden="true" /></Button>}
                        <Button type="button" size="icon-lg" variant="ghost" disabled={pending} aria-label={`Удалить счёт •• ${account.last4}`}
                          className="text-destructive-foreground hover:text-destructive-foreground"
                          onClick={() => showEditor({ kind: "delete", account })}><Trash2 aria-hidden="true" /></Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {error && <p className={styles.error} role="alert">{error}</p>}
            {!accounts && (error ? (
              <Button variant="outline" onClick={() => { setError(""); setAttempt((value) => value + 1); }}>Повторить</Button>
            ) : (
              <PayoutSkeleton count={partner.payoutAccountCount ?? 1} canEdit={canEdit} />
            ))}
            {accounts && (canEdit ? (
              <Button type="button" className={storefrontStyles.aboutAuthSubmit} disabled={pending || accounts.length >= payoutAccountLimit}
                onClick={() => showEditor({ kind: "add", id: crypto.randomUUID() })}>
                {accounts.length >= payoutAccountLimit
                  ? `Лимит счетов — ${payoutAccountLimit}`
                  : <><Plus aria-hidden="true" /> Добавить счёт</>}
              </Button>
            ) : (
              <Button className={cn(storefrontStyles.aboutAuthSubmit, partner.verifiedEmail && cabinetStyles.orangeAction)}
                render={<Link href={partner.verifiedEmail ? `${routes.register}?from=${from}&edit=1` : partnerEmailHref("profile")} />}>
                {partner.verifiedEmail ? partner.profileComplete ? "Обновить данные партнёра" : "Заполнить данные партнёра" : "Подтвердить почту"}
              </Button>
            ))}
          </>
        )}
      </div>
    </SettingsPanel>
  );
}
