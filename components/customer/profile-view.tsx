"use client";

import {
  ArrowLeftRight, ArrowRight, Bell, FileText, Info, LifeBuoy, LogOut, Mail,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { CabinetPanel } from "@/components/partner/cabinet-shell";
import { cabinetSupportEmail } from "@/components/partner/payout-account";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ActionRowContent, EditableProfileIdentity, ProfileSection } from "@/components/ui/profile-ui";
import profile from "@/components/ui/profile.module.css";
import { api } from "@/lib/api";
import { checkoutPolicies } from "@/lib/checkout";
import { routes, type CustomerAccount, type CustomerOrder, type CustomerSettings } from "@/lib/contracts";
import type { CustomerProfileSection } from "@/lib/customer-navigation";
import { documents } from "@/lib/partner-documents";
import type { ProfileAppearanceUpdate } from "@/lib/profile-appearance";
import { CustomerOrderUpdates } from "./notifications";
import { CustomerSettingsDrawer } from "./settings-drawer";
import styles from "./profile.module.css";

export type CustomerProfileChange = { settings: CustomerSettings } | Partial<Pick<CustomerAccount, "displayName" | "avatarId">>;

const informationRows = [
  { section: "support", icon: LifeBuoy, label: "Поддержка" },
  { section: "legal", icon: FileText, label: "Правовая информация" },
  { section: "about", icon: Info, label: "О приложении" },
] as const;

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : "Не удалось выполнить действие. Попробуй ещё раз.";
}

function ProfileLink({ icon, label, href }: { icon: LucideIcon; label: string; href: string }) {
  return (
    <Button variant="ghost" className={profile.actionRow} render={<Link href={href} />}>
      <ActionRowContent icon={icon} label={label} chevron />
    </Button>
  );
}

function PersonalProfile({ customer, settingsSection, onCustomerChanged, onLogout, onSessionLost }: {
  customer: CustomerAccount;
  settingsSection?: "addresses" | "payments";
  onCustomerChanged: (change: CustomerProfileChange) => void;
  onLogout: () => Promise<void>;
  onSessionLost: () => void;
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
            <CustomerSettingsDrawer section="addresses" routeOpen={settingsSection === "addresses"} onSessionLost={onSessionLost} />
            <CustomerSettingsDrawer section="payments" routeOpen={settingsSection === "payments"} onSessionLost={onSessionLost} />
            <ProfileLink icon={Bell} label="Уведомления" href={routes.customerProfile("notifications")} />
            <ProfileLink icon={ArrowLeftRight} label="Перейти в бизнес-профиль" href={routes.partner} />
          </div>
        </ProfileSection>
        <ProfileSection title="Информация">
          <div className={styles.profileRows}>
            {informationRows.map(({ section, ...row }) => <ProfileLink key={section} {...row} href={routes.customerProfile(section)} />)}
            <Button type="button" variant="ghost" className={`${profile.actionRow} ${profile.logout}`}
              onClick={() => void logout()} disabled={leaving} aria-busy={leaving || undefined}
            >
              <ActionRowContent icon={LogOut} label="Выйти из кабинета" />
            </Button>
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
        </ProfileSection>
      </div>
    </div>
  );
}

type SettingsProps = { settings: CustomerSettings; onSaved: (next: CustomerSettings) => void };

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

function NotificationSettings({ settings, orders, onSaved }: SettingsProps & { orders: readonly CustomerOrder[] }) {
  const id = useId();
  const [enabled, setEnabled] = useState(settings.orderNotifications);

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
        <CustomerOrderUpdates orders={orders} enabled={settings.orderNotifications} />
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

export function CustomerProfileView({ section, customer, settings, orders = [], orderId, onCustomerChanged, onLogout, onSessionLost }: {
  section?: CustomerProfileSection;
  customer: CustomerAccount;
  settings?: CustomerSettings;
  orders?: readonly CustomerOrder[];
  orderId?: string;
  onCustomerChanged: (change: CustomerProfileChange) => void;
  onLogout: () => Promise<void>;
  onSessionLost: () => void;
}) {
  const onSaved = (next: CustomerSettings) => onCustomerChanged({ settings: next });

  switch (section) {
    case "notifications": return settings && <NotificationSettings settings={settings} orders={orders} onSaved={onSaved} />;
    case "support": return <Support order={orders.find((order) => order.id === orderId)} />;
    case "legal": return <Legal />;
    case "about": return <About />;
    default: return <PersonalProfile customer={customer} settingsSection={section} onCustomerChanged={onCustomerChanged}
      onLogout={onLogout} onSessionLost={onSessionLost} />;
  }
}
