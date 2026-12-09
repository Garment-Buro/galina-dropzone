"use client";

import { useState, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { PartnerSheet, PrimaryAction } from "./partner-ui";
import styles from "./partner.module.css";

export function PayoutDetailsAction({ last4, children, className, variant, disabled }: {
  last4: string | null;
  children: ReactNode;
  className?: string;
  variant?: ButtonProps["variant"];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  function close() {
    setOpen(false);
  }

  return (
    <>
      <Button className={className} variant={variant} onClick={() => setOpen(true)} disabled={disabled} aria-haspopup="dialog">
        {children}
      </Button>
      <PartnerSheet title={open ? "Реквизиты для выплат" : null} onClose={close} desktopCentered>
        <div className={styles.taxDescription}><b>{last4 ? `Счёт •• ${last4}` : "Реквизиты не добавлены"}</b></div>
        <p>Выплаты пока недоступны.</p>
        <PrimaryAction onClick={close}>Готово</PrimaryAction>
      </PartnerSheet>
    </>
  );
}
