"use client";

import { BriefcaseBusiness, FileText, Info, LifeBuoy, Pencil, Zap, type LucideIcon } from "lucide-react";
import { useId, useRef, type ChangeEvent, type FormEventHandler, type ReactNode } from "react";
import storefront from "@/components/storefront/storefront.module.css";
import { ActionRowContent } from "@/components/ui/profile-ui";
import profile from "@/components/ui/profile.module.css";
import { Input, type InputProps } from "@/components/ui/input";
import { registrationTaxStatuses, routes, type RegistrationTaxStatus } from "@/lib/contracts";
import { cn } from "@/lib/utils";
import styles from "./registration.module.css";

export const partnerStatusOptions = {
  self: {
    title: "Самозанятый",
    description: "Без ИП · плачу НПД",
    icon: Zap,
  },
  ip: {
    title: "ИП",
    description: "В том числе ИП на НПД",
    icon: BriefcaseBusiness,
  },
} satisfies Record<RegistrationTaxStatus, {
  title: string;
  description: string;
  icon: LucideIcon;
}>;

export function RegistrationCard({ children, appearance, className }: {
  children: ReactNode;
  appearance?: "muted" | "highlight";
  className?: string;
}) {
  return <div className={cn(styles.card, className)} data-appearance={appearance}>{children}</div>;
}

export function RegistrationHelp({ onPrivacy, onIssue }: {
  onPrivacy: () => void;
  onIssue: () => void;
}) {
  return (
    <div className={styles.helpList}>
      <button type="button" className={profile.actionRow} onClick={onPrivacy}>
        <ActionRowContent icon={FileText} label="Политика обработки данных" chevron />
      </button>
      <button type="button" className={profile.actionRow} onClick={onIssue}>
        <ActionRowContent icon={Info} label="Проблема с проверкой" chevron />
      </button>
      <a className={profile.actionRow} href={routes.partnerRegistrationSupport}>
        <ActionRowContent icon={LifeBuoy} label="Связаться с поддержкой" chevron />
      </a>
    </div>
  );
}

export function SigningCodeField({ code, onChange, error, disabled }: {
  code: string;
  onChange: (value: string) => void;
  error?: string;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <>
      <div className={storefront.aboutAuthField} data-code="true" data-invalid-code={!!error || undefined}>
        <label htmlFor={id} className="sr-only">Код из шести цифр</label>
        <Input id={id} className={storefront.aboutAuthCodeInput} nativeInput unstyled name="signingCode"
          inputMode="numeric" autoComplete="one-time-code" required readOnly={disabled}
          value={code} aria-invalid={!!error || undefined} aria-describedby={error ? id + "-error" : undefined}
          onChange={event => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))} />
        <div className={storefront.aboutAuthSlots} aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map(index => (
            <span key={index} data-current={index === Math.min(code.length, 5)}>{code[index]}</span>
          ))}
        </div>
      </div>
      {error && <p className={storefront.aboutAuthError} id={id + "-error"} role="alert">{error}</p>}
    </>
  );
}

export function RegistrationDetailRow({ icon: Icon, title, caption, children, success = false }: {
  icon: LucideIcon;
  title: string;
  caption?: ReactNode;
  children?: ReactNode;
  success?: boolean;
}) {
  return (
    <div className={styles.detailRow} data-success={success || undefined}>
      <Icon aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        {caption && <p>{caption}</p>}
        {children}
      </div>
    </div>
  );
}

export function RegistrationField({
  label, hint, error, layout = "stacked", editOnBlur = false, suffix, className, ...props
}: InputProps & {
  label: string;
  hint?: string;
  error?: string;
  layout?: "stacked" | "line" | "number" | "name" | "credential";
  editOnBlur?: boolean;
  suffix?: ReactNode;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputSuffix = suffix ?? (editOnBlur && typeof props.value === "string" && props.value.trim() ? (
    <button
      type="button" className={cn(styles.fieldSuffix, styles.editSuffix)}
      aria-label={`Редактировать поле «${label}»`} onClick={() => inputRef.current?.focus()}
      disabled={props.disabled}
    >
      <Pencil aria-hidden="true" />
    </button>
  ) : null);
  const description = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");

  return (
    <div className={cn(styles.inlineField, className)} data-layout={layout}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.inlineInput} data-suffix={editOnBlur || Boolean(suffix) || undefined}>
        <Input
          {...props} ref={inputRef} id={id} nativeInput unstyled
          aria-invalid={Boolean(error) || undefined} aria-describedby={description || undefined}
          className={styles.inlineControl}
        />
        {inputSuffix}
      </div>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {error && <small id={`${id}-error`} className={styles.fieldError} role="alert">{error}</small>}
    </div>
  );
}

function dateDigits(value: string) {
  return value.replace(/\D/g, "");
}

export function birthDateToIso(value: string) {
  const date = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  return date ? `${date[3]}-${date[2]}-${date[1]}` : null;
}

function isoDateParts(value: string) {
  const plain = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(plain);
  if (iso) return iso;

  const compact = /^((?:19|20)\d{2})(\d{2})(\d{2})$/.exec(plain);
  if (!compact) return null;
  const [, year, month, day] = compact;
  const isoValue = `${year}-${month}-${day}`;
  const parsed = new Date(`${isoValue}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === isoValue ? compact : null;
}

export function RegistrationBirthDate({ value, error, onChange }: {
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  function applyMask(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const raw = input.value;
    const cursor = input.selectionStart ?? raw.length;
    let digits = dateDigits(raw);
    let digitsBeforeCursor = dateDigits(raw.slice(0, cursor)).length;
    const iso = isoDateParts(raw);
    if (iso) {
      const [, year, month, day] = iso;
      digits = day + month + year;
      digitsBeforeCursor = digits.length;
    } else if (digits === dateDigits(value) && raw.length < value.length) {
      // When deletion hits a separator, remove the adjacent digit as well.
      const { inputType } = event.nativeEvent as InputEvent;
      const removedDigit = inputType === "deleteContentBackward" ? digitsBeforeCursor - 1
        : inputType === "deleteContentForward" ? digitsBeforeCursor : -1;
      if (removedDigit >= 0 && removedDigit < digits.length) {
        digits = digits.slice(0, removedDigit) + digits.slice(removedDigit + 1);
        digitsBeforeCursor = removedDigit;
      }
    }

    const masked = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join(".");
    onChange(masked);
    if (raw !== masked) {
      const digitPositions = Array.from(masked.matchAll(/\d/g), ({ index }) => index + 1);
      const caret = digitsBeforeCursor ? digitPositions[digitsBeforeCursor - 1] ?? masked.length : 0;
      input.value = masked;
      input.setSelectionRange(caret, caret);
    }
  }

  return (
    <RegistrationField
      label="Дата рождения" name="birthDate" type="text" layout="line" dir="ltr" editOnBlur
      autoComplete="bday" inputMode="numeric" placeholder="ДД.ММ.ГГГГ" required
      value={value} error={error} onChange={applyMask}
    />
  );
}

export function RegistrationStep({ children, footer, onSubmit }: {
  children: ReactNode;
  footer: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
}) {
  const content = (
    <>
      <div className={styles.stepBody}>{children}</div>
      {footer}
    </>
  );
  return onSubmit
    ? <form className={styles.content} noValidate onSubmit={onSubmit}>{content}</form>
    : <div className={styles.content}>{content}</div>;
}

export function RegistrationFooter({ children, caption }: { children: ReactNode; caption?: ReactNode }) {
  return <footer className={styles.footer}>{children}{caption && <p>{caption}</p>}</footer>;
}

type ChoiceCardProps<Value extends string> = {
  name: string;
  value: Value;
  label: string;
  description?: string;
  icon?: LucideIcon;
  checked: boolean;
  onChange: (value: Value) => void;
};

function ChoiceCard<Value extends string>({ name, value, label, description, icon: Icon, checked, onChange }: ChoiceCardProps<Value>) {
  const id = useId();
  return (
    <label className={cn(styles.choice, Icon && styles.statusChoice)}>
      {Icon && <Icon aria-hidden="true" className={styles.choiceIcon} />}
      <span className={styles.choiceText}>
        <strong id={`${id}-label`}>{label}</strong>
        {description && <span id={`${id}-description`}>{description}</span>}
      </span>
      <input
        type="radio" name={name} value={value} checked={checked} onChange={() => onChange(value)}
        aria-labelledby={`${id}-label`} aria-describedby={description ? `${id}-description` : undefined}
      />
    </label>
  );
}

export function PartnerStatusChoices({ value, onChange }: {
  value: RegistrationTaxStatus | null;
  onChange: (status: RegistrationTaxStatus) => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.statusChoices}>
      <legend className="sr-only">Твой статус</legend>
      {registrationTaxStatuses.map((status) => {
        const { title, description, icon } = partnerStatusOptions[status];
        return <ChoiceCard key={status} name={name} value={status} label={title} description={description} icon={icon} checked={value === status} onChange={onChange} />;
      })}
    </fieldset>
  );
}

export function RegistrationProgress({ step, fraction }: {
  step: number;
  fraction: number;
}) {
  const progressLabels = ["Статус", "Данные", "Выплаты", "Договор"];
  return (
    <ol className={styles.progress} aria-label="Этапы регистрации">
      {progressLabels.map((label, index) => {
        const percent = index < step ? 100 : index === step ? Math.round(fraction * 100) : 0;
        return (
          <li key={label} aria-current={index === step ? "step" : undefined}>
            <span className={styles.progressTrack} aria-hidden="true">
              <span className={styles.progressFill} style={{ inlineSize: `${percent}%` }} />
            </span>
            <span>{label}{index === step && <span className="sr-only">, {percent}%</span>}</span>
          </li>
        );
      })}
    </ol>
  );
}
