"use client";

import {
  ArrowLeftRight, ArrowRight, Bell, CreditCard, FileText, Info, LifeBuoy, LogOut, Mail, MapPin, PencilLine, Plus, Trash2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CabinetPanel } from "@/components/partner/cabinet-shell";
import { PartnerSheet } from "@/components/partner/partner-ui";
import { cabinetSupportEmail } from "@/components/partner/payout-account";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ActionRowContent, EditableProfileIdentity, ProfileSection, RowIcon } from "@/components/ui/profile-ui";
import profile from "@/components/ui/profile.module.css";
import { api } from "@/lib/api";
import { checkoutPolicies, paymentMethodIds, paymentMethods, type PaymentMethod } from "@/lib/checkout";
import {
  routes, type CustomerAccount, type CustomerAddress, type CustomerOrder, type CustomerSettings,
} from "@/lib/contracts";
import type { CustomerProfileSection } from "@/lib/customer-navigation";
import { customerOrderShortNumber, customerOrderStatusLabels, formatCustomerDate } from "@/lib/customer-orders";
import { documents } from "@/lib/partner-documents";
import type { ProfileAppearanceUpdate } from "@/lib/profile-appearance";
import styles from "./profile.module.css";

export type CustomerProfileChange = { settings: CustomerSettings } | Partial<Pick<CustomerAccount, "displayName" | "avatarId">>;

const shoppingRows = [
  { section: "addresses", icon: MapPin, label: "Мои адреса" },
  { section: "payments", icon: CreditCard, label: "Способы оплаты" },
  { section: "notifications", icon: Bell, label: "Уведомления" },
] as const;

const informationRows = [
  { section: "support", icon: LifeBuoy, label: "Поддержка" },
  { section: "legal", icon: FileText, label: "Правовая информация" },
  { section: "about", icon: Info, label: "О приложении" },
] as const;

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : "Не удалось выполнить действие. Попробуй ещё раз.";
}

function ProfileLink({ icon, label, href, detail }: { icon: LucideIcon; label: string; href: string; detail?: ReactNode }) {
  return (
    <Button variant="ghost" className={profile.actionRow} render={<Link href={href} />}>
      <ActionRowContent icon={icon} label={label} detail={detail} chevron />
    </Button>
  );
}

function PersonalProfile({ customer, onCustomerChanged, onLogout }: {
  customer: CustomerAccount;
  onCustomerChanged: (change: CustomerProfileChange) => void;
  onLogout: () => Promise<void>;
}) {
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");

  async function saveAppearance(changes: ProfileAppearanceUpdate) {
    const { partner } = await api.updateProfileAppearance(changes);
    onCustomerChanged({ displayName: partner.displayName, avatarId: partner.avatarId });
  }

  async function logout() {
    if (leaving) return;
    setLeaving(true);
    setError("");
    try {
      await onLogout();
    } catch (reason) {
      setError(message(reason));
      setLeaving(false);
    }
  }

  return (
    <div className={profile.layout}>
      <EditableProfileIdentity profile={customer} onSave={saveAppearance} />
      <div className={profile.sections}>
        <ProfileSection title="Покупки">
          <div className={styles.profileRows}>
            {shoppingRows.map(({ section, ...row }) => <ProfileLink key={section} {...row} href={routes.customerProfile(section)} />)}
            <ProfileLink icon={ArrowLeftRight} label="Перейти в бизнес-профиль"
              href={customer.businessProfile ? routes.partner : routes.customerBusinessRegistration}
            />
          </div>
        </ProfileSection>
        <ProfileSection title="Информация">
          <div className={styles.profileRows}>
            {informationRows.map(({ section, ...row }) => <ProfileLink key={section} {...row} href={routes.customerProfile(section)} />)}
            <Button type="button" variant="ghost" className={`${profile.actionRow} ${profile.logout}`}
              onClick={() => void logout()} disabled={leaving} aria-busy={leaving || undefined}
            >
              <ActionRowContent icon={LogOut} label={leaving ? "Выходим…" : "Выйти из кабинета"} />
            </Button>
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
        </ProfileSection>
      </div>
    </div>
  );
}

type SettingsProps = { settings: CustomerSettings; onSaved: (next: CustomerSettings) => void };
type AddressAction = { type: "edit"; address?: CustomerAddress } | { type: "delete"; address: CustomerAddress };

function AddressSettings({ settings, onSaved }: SettingsProps) {
  const [editor, setEditor] = useState<{ action: AddressAction; key: number; open: boolean } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  function openEditor(action: AddressAction, trigger: HTMLButtonElement) {
    opener.current = trigger;
    setEditor((current) => ({ action, key: (current?.key ?? 0) + 1, open: true }));
  }

  function closeEditor() {
    setEditor((current) => current && { ...current, open: false });
  }

  return (
    <div className={styles.settings}>
      <ProfileSection title="Адреса доставки">
        {settings.addresses.length ? (
          <ul className={styles.addresses}>
            {settings.addresses.map((address) => (
              <li className={styles.address} key={address.id}>
                <RowIcon icon={MapPin} />
                <div>
                  <strong>{address.label}</strong>
                  <p>{address.address}</p>
                </div>
                <div className={styles.addressActions}>
                  <Button type="button" size="icon-lg" variant="ghost" aria-label={`Изменить адрес «${address.label}»`}
                    onClick={(event) => openEditor({ type: "edit", address }, event.currentTarget)}
                  ><PencilLine aria-hidden="true" /></Button>
                  <Button type="button" size="icon-lg" variant="ghost" aria-label={`Удалить адрес «${address.label}»`}
                    onClick={(event) => openEditor({ type: "delete", address }, event.currentTarget)}
                  ><Trash2 aria-hidden="true" /></Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className={styles.muted}>Добавь адрес, чтобы выбирать его при оформлении доставки.</p>}
        <Button ref={addButton} type="button" variant="outline" className={styles.actionButton}
          onClick={(event) => openEditor({ type: "edit" }, event.currentTarget)}
        >
          <Plus aria-hidden="true" /> Добавить адрес
        </Button>
      </ProfileSection>
      {editor && (
        <AddressEditor
          key={editor.key} action={editor.action} open={editor.open} onClose={closeEditor}
          finalFocus={() => opener.current?.isConnected ? opener.current : addButton.current}
          onSaved={(next) => {
            onSaved(next);
            closeEditor();
          }}
        />
      )}
    </div>
  );
}

function AddressEditor({ action, open, onClose, onSaved, finalFocus }: {
  action: AddressAction;
  open: boolean;
  onClose: () => void;
  onSaved: SettingsProps["onSaved"];
  finalFocus: () => HTMLElement | null;
}) {
  const id = useId();
  const [label, setLabel] = useState(action.address?.label ?? "");
  const [address, setAddress] = useState(action.address?.address ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const removing = action.type === "delete";
  const title = removing ? "Удалить адрес?" : action.address ? "Изменить адрес" : "Добавить адрес";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { settings } = action.type === "delete"
        ? await api.deleteCustomerAddress(action.address.id)
        : await api.saveCustomerAddress({ id: action.address?.id, label: label.trim(), address: address.trim() });
      onSaved(settings);
    } catch (reason) {
      setError(message(reason));
      setPending(false);
    }
  }

  return (
    <PartnerSheet title={open ? title : null} onClose={() => { if (!pending) onClose(); }}
      finalFocus={finalFocus} desktopCentered showBar
    >
      <form className={styles.form} onSubmit={(event) => void submit(event)}>
        {removing ? <p>{action.address.address}</p> : (
          <>
            <label className={styles.field} htmlFor={`${id}-label`}>
              Название
              <Input id={`${id}-label`} size="lg" value={label} onChange={(event) => setLabel(event.target.value)}
                placeholder="Например, Дом" maxLength={60} required disabled={pending}
              />
            </label>
            <label className={styles.field} htmlFor={`${id}-address`}>
              Адрес
              <Input id={`${id}-address`} size="lg" value={address} onChange={(event) => setAddress(event.target.value)}
                placeholder="Город, улица, дом, квартира" minLength={5} maxLength={200} required disabled={pending}
                autoComplete="street-address"
              />
            </label>
          </>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={profile.editorActions}>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Отмена</Button>
          <Button type="submit" variant={removing ? "destructive" : "default"} loading={pending}
            disabled={!removing && (!label.trim() || address.trim().length < 5)}
          >
            {removing ? "Удалить" : "Сохранить"}
          </Button>
        </div>
      </form>
    </PartnerSheet>
  );
}

function PreferenceForm({ changed, save, children, onSaved }: {
  changed: boolean;
  save: () => Promise<{ settings: CustomerSettings }>;
  onSaved: SettingsProps["onSaved"];
  children: (pending: boolean) => ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !changed) return;
    setPending(true);
    setSaved(false);
    setError("");
    try {
      const { settings } = await save();
      onSaved(settings);
      setSaved(true);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)}>
      {children(pending)}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {saved && !changed && <p className={styles.muted} role="status">Настройки сохранены</p>}
      <Button type="submit" className={styles.actionButton} loading={pending} disabled={!changed}>Сохранить</Button>
    </form>
  );
}

function PaymentSettings({ settings, onSaved }: SettingsProps) {
  const [method, setMethod] = useState<PaymentMethod | null>(settings.preferredPayment);
  const options = [...paymentMethodIds.map((value) => ({ value, label: paymentMethods[value] })), { value: null, label: "Выбирать при оформлении" }];

  return (
    <div className={styles.settings}>
      <ProfileSection title="Предпочтительный способ оплаты">
        <p className={styles.muted}>Выбранный способ подставится при оформлении следующего заказа.</p>
        <PreferenceForm changed={method !== settings.preferredPayment} onSaved={onSaved}
          save={() => api.updateCustomerPreferences({ preferredPayment: method })}
        >
          {(pending) => (
            <fieldset className={styles.options} disabled={pending}>
              <legend className="sr-only">Предпочтительный способ оплаты</legend>
              {options.map(({ value, label }) => (
                <label key={label} className={styles.option}>
                  <input type="radio" name="payment-method" checked={method === value} onChange={() => setMethod(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          )}
        </PreferenceForm>
      </ProfileSection>
    </div>
  );
}

function orderUpdateTime(order: CustomerOrder) {
  return order.fulfillment.updatedAt ?? order.paidAt ?? order.createdAt;
}

function NotificationSettings({ settings, orders, onSaved }: SettingsProps & { orders: readonly CustomerOrder[] }) {
  const id = useId();
  const [enabled, setEnabled] = useState(settings.orderNotifications);
  const recentOrders = settings.orderNotifications
    ? [...orders].sort((a, b) => orderUpdateTime(b).localeCompare(orderUpdateTime(a))).slice(0, 10)
    : [];

  return (
    <div className={styles.settings}>
      <ProfileSection title="Настройки уведомлений">
        <PreferenceForm changed={enabled !== settings.orderNotifications} onSaved={onSaved}
          save={() => api.updateCustomerPreferences({ orderNotifications: enabled })}
        >
          {(pending) => (
            <label htmlFor={id} className={styles.option}>
              <Checkbox id={id} checked={enabled} onCheckedChange={setEnabled} disabled={pending} />
              <span>Показывать обновления заказов в кабинете</span>
            </label>
          )}
        </PreferenceForm>
      </ProfileSection>
      <ProfileSection title="Последние обновления">
        {recentOrders.length ? (
          <ul className={styles.profileRows}>
            {recentOrders.map((order) => {
              const time = orderUpdateTime(order);
              return (
                <li key={order.id}>
                  <ProfileLink icon={Bell} label={customerOrderStatusLabels[order.fulfillment.stage]}
                    detail={<>{customerOrderShortNumber(order.id)} · <time dateTime={time}>{formatCustomerDate(time)}</time></>}
                    href={routes.customerOrder(order.id)}
                  />
                </li>
              );
            })}
          </ul>
        ) : <p className={styles.muted}>{settings.orderNotifications ? "Пока нет обновлений." : "Обновления заказов выключены."}</p>}
      </ProfileSection>
    </div>
  );
}

function Support({ order }: { order?: CustomerOrder }) {
  const subject = order ? `Вопрос по заказу ${order.id}` : "Вопрос для Ателье Коллаба";
  const body = order ? `&body=${encodeURIComponent(`Заказ ${order.id}\n\n`)}` : "";

  return (
    <div className={styles.settings}>
      <ProfileSection title={order ? subject : "Связаться с нами"}>
        <p className={styles.muted}>{order
          ? "Расскажи, что нужно уточнить по заказу. Номер уже добавлен в письмо."
          : "Напиши нам по вопросам о заказах, вещах или личном кабинете."}
        </p>
        <Button variant="outline" className={styles.actionButton}
          render={<a href={`mailto:${cabinetSupportEmail}?subject=${encodeURIComponent(subject)}${body}`} />}
        >
          <Mail aria-hidden="true" /> {cabinetSupportEmail}
        </Button>
      </ProfileSection>
      {!order && (
        <ProfileSection title="Заказы">
          <ProfileLink icon={LifeBuoy} label="Найти данные заказа" href={routes.customerOrders} />
        </ProfileSection>
      )}
    </div>
  );
}

function Legal() {
  return (
    <div className={styles.settings}>
      <CabinetPanel className={profile.panel}>
        <div className={styles.profileRows}>
          {[...Object.values(checkoutPolicies), documents.cookies].map(({ title, text }) => (
            <details key={title} className={styles.document}>
              <summary className={profile.actionRow}><ActionRowContent icon={FileText} label={title} chevron /></summary>
              <p>{text}</p>
            </details>
          ))}
        </div>
      </CabinetPanel>
    </div>
  );
}

function About() {
  return (
    <div className={styles.settings}>
      <ProfileSection title="Ателье Коллаба">
        <p className={styles.muted}>
          В ателье Garment Buro можно выбрать одежду, настроить вещь под себя и оформить тестовый заказ.
          В личном кабинете видны статусы заказов и сохранённые вещи.
        </p>
        <Button variant="outline" className={styles.actionButton} render={<Link href={routes.catalog} />}>
          Открыть витрину <ArrowRight aria-hidden="true" />
        </Button>
      </ProfileSection>
    </div>
  );
}

export function CustomerProfileView({ section, customer, settings, orders = [], orderId, onCustomerChanged, onLogout }: {
  section?: CustomerProfileSection;
  customer: CustomerAccount;
  settings?: CustomerSettings;
  orders?: readonly CustomerOrder[];
  orderId?: string;
  onCustomerChanged: (change: CustomerProfileChange) => void;
  onLogout: () => Promise<void>;
}) {
  const onSaved = (next: CustomerSettings) => onCustomerChanged({ settings: next });

  switch (section) {
    case "addresses": return settings && <AddressSettings settings={settings} onSaved={onSaved} />;
    case "payments": return settings && <PaymentSettings settings={settings} onSaved={onSaved} />;
    case "notifications": return settings && <NotificationSettings settings={settings} orders={orders} onSaved={onSaved} />;
    case "support": return <Support order={orders.find((order) => order.id === orderId)} />;
    case "legal": return <Legal />;
    case "about": return <About />;
    default: return <PersonalProfile customer={customer} onCustomerChanged={onCustomerChanged} onLogout={onLogout} />;
  }
}
