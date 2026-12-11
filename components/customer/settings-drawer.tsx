"use client";

import { ArrowLeft, CreditCard, MapPin, PencilLine, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import storefrontStyles from "@/components/storefront/storefront.module.css";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Drawer, DrawerClose, DrawerDescription, DrawerPanel, DrawerPopup, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { ActionRowContent, RowIcon } from "@/components/ui/profile-ui";
import profileStyles from "@/components/ui/profile.module.css";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { api, ApiRequestError } from "@/lib/api";
import { paymentMethodIds, paymentMethods, type PaymentMethod } from "@/lib/checkout";
import { routes, type CustomerAddress, type CustomerSettings } from "@/lib/contracts";
import { cn } from "@/lib/utils";
import styles from "./settings-drawer.module.css";

type SettingsSection = "addresses" | "payments";
type Step =
  | { kind: "list" }
  | { kind: "address"; address?: CustomerAddress }
  | { kind: "payment"; method?: PaymentMethod }
  | { kind: "delete-address"; address: CustomerAddress }
  | { kind: "delete-payment"; method: PaymentMethod };

const listStep: Step = { kind: "list" };
const sections = {
  addresses: { title: "Мои адреса", icon: MapPin, description: "Сохранённые адреса можно выбрать при оформлении доставки." },
  payments: { title: "Способы оплаты", icon: CreditCard, description: "Основной способ подставится при оформлении заказа." },
};

function stepTitle(step: Step, section: SettingsSection) {
  switch (step.kind) {
    case "address": return step.address ? "Изменить адрес" : "Добавить адрес";
    case "payment": return step.method ? "Изменить способ оплаты" : "Добавить способ оплаты";
    case "delete-address": return "Удалить адрес?";
    case "delete-payment": return "Удалить способ оплаты?";
    default: return sections[section].title;
  }
}

export function CustomerSettingsDrawer({ section, routeOpen, onSessionLost }: {
  section: SettingsSection;
  routeOpen: boolean;
  onSessionLost: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const saving = useRef(false);
  const { title, icon } = sections[section];

  return (
    <Drawer open={routeOpen || open} onOpenChange={(next, details) => {
      if (!next && saving.current) {
        details.cancel();
        return;
      }
      setOpen(next);
      if (!next && routeOpen) router.replace(routes.customer, { scroll: false });
    }}>
      <DrawerTrigger ref={trigger} render={<Button variant="ghost" className={profileStyles.actionRow} />}>
        <ActionRowContent icon={icon} label={title} chevron />
      </DrawerTrigger>
      <DrawerPopup variant="responsive" backdrop="dim" showBar bottomSurface="var(--popover)"
        className={cn(storefrontStyles.aboutDrawer, styles.drawer)} initialFocus={heading} finalFocus={trigger}>
        <SettingsContent section={section} heading={heading} saving={saving} onSessionLost={onSessionLost} />
      </DrawerPopup>
    </Drawer>
  );
}

function SettingsContent({ section, heading, saving, onSessionLost }: {
  section: SettingsSection;
  heading: RefObject<HTMLHeadingElement | null>;
  saving: RefObject<boolean>;
  onSessionLost: () => void;
}) {
  const [step, setStep] = useState<Step>(listStep);
  const [settings, setSettings] = useState<CustomerSettings>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    const operation = new AbortController();
    void api.customerSettings(operation.signal).then(({ settings }) => {
      if (!operation.signal.aborted) setSettings(settings);
    }).catch((reason: unknown) => {
      if (operation.signal.aborted) return;
      if (reason instanceof ApiRequestError && reason.status === 401) onSessionLost();
      else setError("Не удалось загрузить настройки.");
    });
    return () => operation.abort();
  }, [attempt, onSessionLost]);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [heading, step]);

  function show(next: Step) {
    setError("");
    setStep(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || step.kind === "list") return;
    const form = new FormData(event.currentTarget);
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      let updated: { settings: CustomerSettings };
      switch (step.kind) {
        case "address": {
          const label = String(form.get("label") ?? "").trim();
          const address = String(form.get("address") ?? "").trim();
          if (!label || address.length < 5) {
            setError(!label ? "Введи название адреса." : "Введи адрес длиной не меньше 5 символов.");
            return;
          }
          updated = await api.saveCustomerAddress({ id: step.address?.id, label, address });
          break;
        }
        case "delete-address":
          updated = await api.deleteCustomerAddress(step.address.id);
          break;
        case "payment": {
          const method = paymentMethodIds.find((id) => id === form.get("method"));
          if (!method) return;
          updated = await api.changeCustomerPaymentMethod({
            action: "save", method, previousMethod: step.method, preferred: form.has("preferred"),
          });
          break;
        }
        case "delete-payment":
          updated = await api.changeCustomerPaymentMethod({ action: "delete", method: step.method });
          break;
      }
      if (!active.current) return;
      setSettings(updated.settings);
      show(listStep);
    } catch (reason) {
      if (!active.current) return;
      if (reason instanceof ApiRequestError && reason.status === 401) onSessionLost();
      else setError(reason instanceof Error ? reason.message : "Не удалось сохранить изменения. Попробуй ещё раз.");
    } finally {
      saving.current = false;
      if (active.current) setBusy(false);
    }
  }

  const listing = step.kind === "list";
  const removing = step.kind === "delete-address" || step.kind === "delete-payment";
  const description = listing ? sections[section].description : step.kind === "delete-address" ? step.address.address
    : step.kind === "delete-payment" ? paymentMethods[step.method] : undefined;

  return (
    <DrawerPanel className={storefrontStyles.aboutAuthPanel} scrollFade={false}>
      <div className={cn(storefrontStyles.aboutAuthHeading, styles.heading)}>
        {!listing && <Button type="button" size="icon" variant="secondary" className={styles.back}
          aria-label="К списку" disabled={busy} onClick={() => show(listStep)}><ArrowLeft aria-hidden="true" /></Button>}
        <DrawerClose aria-label="Закрыть" disabled={busy}
          render={<Button variant="secondary" size="icon" className={styles.close} />}><X aria-hidden="true" /></DrawerClose>
        <DrawerTitle ref={heading} tabIndex={-1} className={storefrontStyles.aboutAuthTitle}>{stepTitle(step, section)}</DrawerTitle>
        {description && <DrawerDescription className={storefrontStyles.aboutAuthDescription}>{description}</DrawerDescription>}
      </div>
      {settings ? listing ? (
        <SettingsList section={section} settings={settings} show={show} />
      ) : (
        <form className={storefrontStyles.aboutAuthForm} onSubmit={(event) => void submit(event)}>
          {step.kind === "address" && <AddressFields address={step.address} disabled={busy} />}
          {step.kind === "payment" && <PaymentFields method={step.method} settings={settings} disabled={busy} />}
          {error && <p className={storefrontStyles.aboutAuthError} role="alert">{error}</p>}
          <Button type="submit" variant={removing ? "destructive" : "default"} className={storefrontStyles.aboutAuthSubmit} loading={busy}>
            {removing ? "Удалить" : "Сохранить"}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => show(listStep)}>Отмена</Button>
        </form>
      ) : error ? (
        <div className={storefrontStyles.aboutAuthForm}>
          <p className={storefrontStyles.aboutAuthError} role="alert">{error}</p>
          <Button variant="outline" onClick={() => { setError(""); setAttempt((value) => value + 1); }}>Повторить</Button>
        </div>
      ) : (
        <>
          <p className="sr-only" role="status">Загружаем настройки…</p>
          <div className={cn(storefrontStyles.aboutAuthForm, skeletonStyles.delayed)} aria-hidden="true">
            <Skeleton className={styles.placeholder} />
          </div>
        </>
      )}
    </DrawerPanel>
  );
}

function SettingsList({ section, settings, show }: { section: SettingsSection; settings: CustomerSettings; show: (step: Step) => void }) {
  const addresses = section === "addresses";
  const entries = addresses ? settings.addresses.map((address) => ({
    id: address.id, label: address.label, detail: address.address,
    edit: { kind: "address", address } as const, remove: { kind: "delete-address", address } as const,
  })) : settings.savedPaymentMethods.map((method) => ({
    id: method, label: paymentMethods[method], detail: method === settings.preferredPayment ? "По умолчанию" : undefined,
    edit: { kind: "payment", method } as const, remove: { kind: "delete-payment", method } as const,
  }));
  const addLabel = addresses ? "Добавить адрес" : "Добавить способ оплаты";

  return (
    <div className={storefrontStyles.aboutAuthForm}>
      {entries.length ? (
        <ul className={styles.list}>
          {entries.map(({ id, label, detail, edit, remove }) => (
            <li className={styles.card} key={id}>
              <RowIcon icon={sections[section].icon} />
              <div className={styles.copy}>
                <strong>{label}</strong>
                {detail && <span>{detail}</span>}
              </div>
              <div className={styles.actions}>
                <Button type="button" size="icon" variant="ghost" aria-label={`Изменить «${label}»`} onClick={() => show(edit)}>
                  <PencilLine aria-hidden="true" />
                </Button>
                <Button type="button" size="icon" variant="ghost" aria-label={`Удалить «${label}»`} onClick={() => show(remove)}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className={styles.empty}>{addresses ? "Пока нет сохранённых адресов." : "Пока нет сохранённых способов оплаты."}</p>}
      {(addresses || entries.length < paymentMethodIds.length) && (
        <Button type="button" className={storefrontStyles.aboutAuthSubmit}
          onClick={() => show(addresses ? { kind: "address" } : { kind: "payment" })}>
          <Plus aria-hidden="true" /> {addLabel}
        </Button>
      )}
    </div>
  );
}

function AddressFields({ address, disabled }: { address?: CustomerAddress; disabled: boolean }) {
  return (
    <fieldset className={styles.fields} disabled={disabled}>
      <label className={storefrontStyles.aboutAuthField} data-code="false">
        <span className={storefrontStyles.aboutAuthFieldLabel}>Название</span>
        <Input unstyled nativeInput className={storefrontStyles.aboutAuthEmailInput} name="label"
          defaultValue={address?.label} placeholder="Например, Дом" maxLength={60} required />
      </label>
      <label className={storefrontStyles.aboutAuthField} data-code="false">
        <span className={storefrontStyles.aboutAuthFieldLabel}>Адрес</span>
        <Input unstyled nativeInput className={storefrontStyles.aboutAuthEmailInput} name="address" autoComplete="street-address"
          defaultValue={address?.address} placeholder="Город, улица, дом, квартира" minLength={5} maxLength={200} required />
      </label>
    </fieldset>
  );
}

function PaymentFields({ method, settings, disabled }: { method?: PaymentMethod; settings: CustomerSettings; disabled: boolean }) {
  const options = paymentMethodIds.filter((id) => id === method || !settings.savedPaymentMethods.includes(id));

  return (
    <fieldset className={styles.fields} disabled={disabled}>
      <legend className="sr-only">Способ оплаты</legend>
      {options.map((id) => (
        <label key={id} className={styles.option}>
          <input type="radio" name="method" value={id} defaultChecked={id === (method ?? options[0])} required />
          {paymentMethods[id]}
        </label>
      ))}
      <label className={styles.preferred}>
        <Checkbox name="preferred" defaultChecked={method ? method === settings.preferredPayment : !settings.savedPaymentMethods.length} disabled={disabled} />
        Использовать по умолчанию
      </label>
    </fieldset>
  );
}
