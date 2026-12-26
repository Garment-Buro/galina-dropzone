"use client";

import { ArrowRight, ChevronRight, X } from "lucide-react";
import { useId, type ComponentProps, type ReactNode, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input, type InputProps } from "@/components/ui/input";
import {
  Drawer, DrawerClose, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle,
} from "@/components/ui/drawer";
import { getDocumentText, type DocumentId } from "@/lib/partner-documents";
import { cn } from "@/lib/utils";
import styles from "./partner.module.css";

export function PartnerSheet({ title, onClose, children, desktopCentered, className, showBar, eyebrow, footer, finalFocus }: {
  title: string | null;
  onClose: () => void;
  children: ReactNode;
  desktopCentered?: boolean;
  className?: string;
  showBar?: boolean;
  eyebrow?: string;
  footer?: ReactNode;
  finalFocus?: ComponentProps<typeof DrawerPopup>["finalFocus"];
}) {
  return (
    <Drawer open={title !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DrawerPopup
        className={cn("mx-auto max-h-[min(86dvh,48rem)] max-w-full border-x sm:max-w-[32rem]", desktopCentered && styles.centeredSheet, className)}
        showBar={showBar}
        variant={desktopCentered ? "responsive" : "default"}
        desktopFrom={800}
        finalFocus={finalFocus}
      >
        <DrawerHeader className="relative pt-6 pr-16">
          {eyebrow && <p>{eyebrow}</p>}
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
        {footer && <DrawerFooter className="z-10 shrink-0">{footer}</DrawerFooter>}
      </DrawerPopup>
    </Drawer>
  );
}

export function PrimaryAction({ children, onClick, disabled, type = "button", className, ref }: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <Button ref={ref} className={cn("dz-primary w-full justify-between text-left", className)} type={type} onClick={onClick} disabled={disabled}>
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

const ipEstimate = { amount: "3 760 ₽", tax: "240 ₽" };

export function ConsentField({ label, ariaLabel = label, checked, onChange, children }: {
  label: string;
  ariaLabel?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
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

export function DemoDocument({ document, legacy }: { document: DocumentId; legacy?: boolean }) {
  return (
    <>
      <p>{getDocumentText(document, legacy)}</p>
      <p className={styles.muted}>Предварительная версия документа.</p>
    </>
  );
}

export function TaxCalculation() {
  return (
    <>
      <p>Расчёт для условного бюджета Ателье на партнёра в 4 000 ₽.</p>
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
      <p className={styles.muted}>Итог для ИП зависит от налогового режима и взносов.</p>
    </>
  );
}
