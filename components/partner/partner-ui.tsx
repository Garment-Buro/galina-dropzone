"use client";

import { ArrowRight, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input, type InputProps } from "@/components/ui/input";
import {
  Drawer, DrawerClose, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle,
} from "@/components/ui/drawer";
import { routes, taxStatuses, type TaxStatus } from "@/lib/contracts";
import { formatDocumentDate, getDocumentText, type DocumentId } from "@/lib/partner-documents";
import { cn } from "@/lib/utils";
import styles from "./partner.module.css";

export function PartnerSheet({ title, onClose, children, desktopCentered }: {
  title: string | null;
  onClose: () => void;
  children: ReactNode;
  desktopCentered?: boolean;
}) {
  return (
    <Drawer open={title !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DrawerPopup
        className={cn("mx-auto max-h-[min(86dvh,48rem)] max-w-[32rem] border-x", styles.sheet, desktopCentered && styles.centeredSheet)}
      >
        <DrawerHeader className="relative pt-6 pr-16">
          <DrawerTitle className="text-xl leading-tight font-extrabold tracking-tight sm:text-2xl">{title}</DrawerTitle>
          <DrawerClose
            aria-label="Закрыть"
            className="absolute top-4 right-4"
            render={<Button type="button" variant="ghost" size="icon-lg" />}
          >
            <X aria-hidden />
          </DrawerClose>
        </DrawerHeader>
        <DrawerPanel className="space-y-4 text-sm leading-relaxed">{children}</DrawerPanel>
      </DrawerPopup>
    </Drawer>
  );
}

export function PartnerHeader({ onBack, cabinetLink = false, backToCabinet = false }: {
  onBack?: () => void;
  cabinetLink?: boolean;
  backToCabinet?: boolean;
}) {
  return (
    <header className={styles.top}>
      {onBack
        ? <button type="button" className={styles.back} onClick={onBack} aria-label="Назад">‹</button>
        : <Link
            className={styles.back} href={backToCabinet ? routes.partner : routes.home}
            aria-label={backToCabinet ? "В кабинет" : "На главную"}
          >‹</Link>}
      <Link className={styles.brand} href={routes.home}>АТЕЛЬЕ КОЛЛАБА</Link>
      {cabinetLink
        ? <Link className={styles.cabinetEntry} href={routes.partner}>Кабинет</Link>
        : <span className={cn("dz-label", styles.demo)}>Демо</span>}
    </header>
  );
}

export function PrimaryAction({ children, onClick, disabled, type = "button" }: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <Button className="dz-primary w-full justify-between text-left" type={type} onClick={onClick} disabled={disabled}>
      {children}
      <ArrowRight aria-hidden />
    </Button>
  );
}

export function Option({ title, caption, mark, onClick, disabled }: {
  title: string;
  caption: string;
  mark: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className={styles.option} onClick={onClick} disabled={disabled}>
      <span className={styles.optionMark} aria-hidden>{mark}</span>
      <span className={styles.optionText}><strong>{title}</strong><small>{caption}</small></span>
      <ChevronRight className="size-4 shrink-0" aria-hidden />
    </button>
  );
}

export function AccountField({ label, hint, ...props }: InputProps & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className={styles.accountField}>
      <label htmlFor={id}>{label}</label>
      <Input {...props} id={id} aria-describedby={hint ? `${id}-hint` : undefined} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function PlainAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" className={styles.textLink} onClick={onClick}>{children}</button>;
}

const taxCards = [
  { status: "person", amount: "2 677 ₽", caption: "Без оформления ИП" },
  { status: "self", amount: "3 760 ₽", caption: "После налога 6%" },
] as const;
const ipEstimate = { amount: "3 760 ₽", tax: "240 ₽" };

export function TaxOptions({
  age, selected, onChange, onMinorIp, onCalculation, selfEmployedVerified, onVerifySelf,
}: {
  age: number;
  selected: TaxStatus;
  onChange: (status: TaxStatus) => void;
  onMinorIp: () => void;
  onCalculation: () => void;
  selfEmployedVerified: boolean;
  onVerifySelf: () => void;
}) {
  const name = useId();
  const descriptions: Record<TaxStatus, ReactNode> = {
    person: "Ничего оформлять не нужно. Ателье рассчитает налоги и взносы.",
    self: selfEmployedVerified
      ? "Статус самозанятого подтверждён в демо. Налог уплачиваешь самостоятельно."
      : "Уже самозанятый? Подтверди статус. Если нет, можно оформить его через доступный сервис.",
    ip: `При условном налоге 6% из 4 000 ₽ останется ${ipEstimate.amount}. Фактическая сумма зависит от налогового режима и взносов ИП.`,
  };
  const ipCard = (
    <>
      <b>У меня ИП</b>
      <span className={styles.compactEstimate}><strong>{ipEstimate.amount}</strong><small>Пример при ставке 6%</small></span>
    </>
  );

  return (
    <>
      <fieldset>
        <legend className={styles.fieldLabel}>Сколько останется из бюджета 4 000 ₽</legend>
        <div className={styles.taxGrid}>
          {taxCards.map(({ status, amount, caption }) => (
            <label key={status} className={styles.taxCard}>
              <input type="radio" name={name} value={status} checked={selected === status} onChange={() => onChange(status)} />
              <b>{taxStatuses[status]}</b>
              <strong>{amount}</strong>
              <small>{caption}</small>
            </label>
          ))}
          {age < 18 ? (
            <button type="button" className={cn(styles.taxCard, styles.taxCardCompact)} onClick={onMinorIp}>
              {ipCard}
              <ChevronRight className="size-4" aria-hidden />
            </button>
          ) : (
            <label className={cn(styles.taxCard, styles.taxCardCompact)}>
              <input type="radio" name={name} value="ip" checked={selected === "ip"} onChange={() => onChange("ip")} />
              {ipCard}
            </label>
          )}
        </div>
        <div className={styles.taxFoot}>
          <PlainAction onClick={onCalculation}>Как рассчитано?</PlainAction>
        </div>
      </fieldset>
      <div className={styles.taxDescription}>
        <p>{descriptions[selected]}</p>
        {selected === "self" && !selfEmployedVerified && (
          <PlainAction onClick={onVerifySelf}>Подключить самозанятость →</PlainAction>
        )}
      </div>
    </>
  );
}

export function ConsentField({ label, ariaLabel = label, checked, onChange, children }: {
  label: string;
  ariaLabel?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={styles.consent}>
      <Checkbox
        id={id}
        aria-label={ariaLabel}
        checked={checked}
        onCheckedChange={onChange}
        className="size-5 sm:size-5"
      />
      <div><label htmlFor={id}>{label}</label>{children}</div>
    </div>
  );
}

export function DemoDocument({ document, acceptedAt, legacy }: { document: DocumentId; acceptedAt?: string; legacy?: boolean }) {
  return (
    <>
      {acceptedAt && (
        <p className={styles.muted}>
          Принято в демо <time dateTime={acceptedAt}>{formatDocumentDate(acceptedAt)}</time>
        </p>
      )}
      <p>{getDocumentText(document, legacy)}</p>
      <p className={styles.muted}>Демонстрационный проект документа.</p>
    </>
  );
}

export function TaxCalculation() {
  return (
    <>
      <p>Расчёт для условного бюджета Ателье на партнёра в 4 000 ₽.</p>
      <h3 className="font-bold">Физлицо</h3>
      <dl className={styles.calculation}>
        <div><dt>Страховые взносы Ателье</dt><dd>923 ₽</dd></div>
        <div><dt>Вознаграждение до НДФЛ</dt><dd>3 077 ₽</dd></div>
        <div><dt>НДФЛ 13%</dt><dd>400 ₽</dd></div>
        <div><dt>На карту</dt><dd>2 677 ₽</dd></div>
      </dl>
      <h3 className="font-bold">Самозанятый</h3>
      <dl className={styles.calculation}>
        <div><dt>Перевод от Ателье</dt><dd>4 000 ₽</dd></div>
        <div><dt>Налог 6% (самостоятельно)</dt><dd>240 ₽</dd></div>
        <div><dt>После налога</dt><dd>3 760 ₽</dd></div>
      </dl>
      <h3 className="font-bold">ИП</h3>
      <dl className={styles.calculation}>
        <div><dt>Перевод от Ателье</dt><dd>4 000 ₽</dd></div>
        <div><dt>Условный налог 6%</dt><dd>{ipEstimate.tax}</dd></div>
        <div><dt>Пример после налога</dt><dd>{ipEstimate.amount}</dd></div>
      </dl>
      <p className={styles.muted}>Для физлица в примере взяты взносы 30% и НДФЛ 13% без льгот, комиссий и вычетов. Итог для ИП зависит от налогового режима и взносов.</p>
    </>
  );
}

export function SelfEmployment({ openNew, confirm }: {
  openNew: () => void;
  confirm: () => void;
}) {
  return (
    <>
      <p>Выбери тестовый сценарий. В рабочем сервисе статус проверит подключённый провайдер.</p>
      <Option title="Уже самозанятый" caption="Проверить статус в демо" mark="✓" onClick={confirm} />
      <Option title="Оформить самозанятость" caption="Смоделировать переход в банк или Мой налог" mark="+" onClick={openNew} />
    </>
  );
}

export function SelfEmploymentApply({ confirm, cancel }: {
  confirm: () => void;
  cancel: () => void;
}) {
  return (
    <>
      <p>В рабочем сервисе ты перейдёшь к официальному провайдеру. Вернуться можно после подтверждения статуса. Оформление добровольное.</p>
      <PrimaryAction onClick={confirm}>Смоделировать успешное оформление</PrimaryAction>
      <PlainAction onClick={cancel}>Пока остаться физлицом</PlainAction>
    </>
  );
}
