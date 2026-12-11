"use client";

import { CreditCard, PencilLine, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { api } from "@/lib/api";
import { routes, type PartnerPayoutAccount, type PartnerPayoutChange, type PartnerProfile } from "@/lib/contracts";
import { payoutDetailsSchema } from "@/lib/partner-account";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { cn } from "@/lib/utils";
import styles from "./partner.module.css";

export const cabinetSupportEmail = "info@garment-buro.ru";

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
      <DrawerPopup aria-modal="true" variant="responsive" backdrop="dim" desktopFrom={800} showBar initialFocus={heading} finalFocus={trigger}
        className={cn("mx-auto max-h-[min(86dvh,48rem)] max-w-full border-x sm:max-w-[32rem]", styles.centeredSheet)}
      >
        <PayoutAccounts partner={partner} from={from} heading={heading} saving={saving} onSaved={onSaved} />
      </DrawerPopup>
    </Drawer>
  );
}

type AccountEditor =
  | { kind: "add"; id: string }
  | { kind: "edit" | "delete"; account: PartnerPayoutAccount };

function PayoutAccounts({ partner, from, heading, saving, onSaved }: {
  partner: PartnerProfile;
  from: "profile" | "finance";
  heading: RefObject<HTMLHeadingElement | null>;
  saving: RefObject<boolean>;
  onSaved: (partner: PartnerProfile) => void;
}) {
  const [accounts, setAccounts] = useState<PartnerPayoutAccount[]>();
  const [editor, setEditor] = useState<AccountEditor | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef(false);
  const canEdit = partner.verifiedEmail && partner.profileComplete;

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    const operation = new AbortController();
    void api.payoutAccounts(operation.signal).then(({ accounts }) => {
      if (!operation.signal.aborted) setAccounts(accounts);
    }).catch(() => {
      if (!operation.signal.aborted) setError("Не удалось загрузить реквизиты.");
    });
    return () => operation.abort();
  }, [attempt]);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [editor, heading]);

  function showEditor(next: AccountEditor | null) {
    setError("");
    setEditor(next);
  }

  async function save(change: PartnerPayoutChange) {
    if (!canEdit || saving.current) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      const { accounts, partner } = await api.changePayoutAccount(change);
      if (!active.current) return;
      setAccounts(accounts);
      setEditor(null);
      heading.current?.focus({ preventScroll: true });
      onSaved(partner);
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
    ? accounts?.find(({ id }) => id !== editor.account.id)
    : undefined;
  const title = editor ? { add: "Добавить счёт", edit: "Изменить счёт", delete: "Удалить счёт?" }[editor.kind]
    : "Реквизиты для выплат";

  return (
    <>
      <DrawerHeader className="pt-6">
        <DrawerTitle ref={heading} tabIndex={-1} className="text-xl leading-tight font-extrabold tracking-tight sm:text-2xl">
          {title}
        </DrawerTitle>
        <DrawerDescription>
          {deleting ? <>Счёт •• {editor.account.last4}.{replacement && ` Основным станет счёт •• ${replacement.last4}.`}</>
            : editor?.kind === "edit" ? `Замена счёта •• ${editor.account.last4}. Используй вымышленные реквизиты.`
            : editor ? "Используй вымышленные реквизиты."
            : "Тестовые счета. Сохраняются только последние четыре цифры номера счёта."}
        </DrawerDescription>
      </DrawerHeader>
      <DrawerPanel className="space-y-4 text-sm leading-relaxed" scrollFade={false}>
        {editor ? (
          <form className="grid gap-3" onSubmit={submit}>
            {!deleting && <fieldset className="grid gap-3" disabled={pending}>
              <label className="grid gap-1">
                Тестовый БИК банка
                <Input nativeInput size="lg" name="bankBik" inputMode="numeric" autoComplete="off"
                  placeholder="9 цифр" maxLength={14} required />
              </label>
              <label className="grid gap-1">
                Номер тестового счёта
                <Input nativeInput size="lg" name="accountNumber" inputMode="numeric" autoComplete="off"
                  placeholder="20 цифр" maxLength={28} required />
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
            {accounts && (accounts.length ? (
              <ul className="grid gap-2">
                {accounts.map((account) => (
                  <li key={account.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-muted p-3">
                    <span className="grid size-10 place-items-center rounded-lg bg-popover"><CreditCard aria-hidden="true" className="size-5" /></span>
                    <div className="min-w-0">
                      <strong>Счёт •• {account.last4}</strong>
                      {account.primary ? <p className={styles.muted}>Основной</p> : canEdit && (
                        <Button type="button" variant="link" className="-ms-1.5 h-auto min-h-8 whitespace-normal text-start" disabled={pending}
                          onClick={() => void save({ action: "primary", id: account.id })}>
                          Сделать основным
                        </Button>
                      )}
                    </div>
                    {canEdit && (
                      <div className="flex">
                        <Button type="button" size="icon-lg" variant="ghost" disabled={pending} aria-label={`Изменить счёт •• ${account.last4}`}
                          onClick={() => showEditor({ kind: "edit", account })}><PencilLine aria-hidden="true" /></Button>
                        <Button type="button" size="icon-lg" variant="ghost" disabled={pending} aria-label={`Удалить счёт •• ${account.last4}`}
                          className="text-destructive-foreground hover:text-destructive-foreground"
                          onClick={() => showEditor({ kind: "delete", account })}><Trash2 aria-hidden="true" /></Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className={styles.muted}>Реквизиты пока не добавлены.</p>)}
            {error && <p className={styles.error} role="alert">{error}</p>}
            {!accounts && (error ? (
              <Button variant="outline" onClick={() => { setError(""); setAttempt((value) => value + 1); }}>Повторить</Button>
            ) : (
              <>
                <p className="sr-only" role="status">Загружаем реквизиты…</p>
                <div className={skeletonStyles.delayed} aria-hidden="true"><Skeleton className="h-14 w-full rounded-xl" /></div>
              </>
            ))}
            {accounts && (canEdit ? (
              <Button type="button" className="dz-primary w-full" disabled={pending}
                onClick={() => showEditor({ kind: "add", id: crypto.randomUUID() })}>
                <Plus aria-hidden="true" /> Добавить счёт
              </Button>
            ) : (
              <Button variant="outline" className="w-full" render={<Link href={partner.verifiedEmail ? `${routes.register}?from=${from}` : partnerEmailHref("profile")} />}>
                {partner.verifiedEmail ? "Заполнить данные партнёра" : "Подтвердить почту"}
              </Button>
            ))}
            <DrawerClose disabled={pending} render={<Button variant="ghost" className="w-full" />}>Готово</DrawerClose>
          </>
        )}
      </DrawerPanel>
    </>
  );
}
