"use client";

import { useRef, useState, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { PartnerProfile } from "@/lib/contracts";
import { PartnerSheet, PrimaryAction } from "./partner-ui";
import styles from "./partner.module.css";

export function PayoutAction({ partner, onUpdate, children, className, variant, disabled }: {
  partner: PartnerProfile;
  onUpdate: (profile: PartnerProfile) => void;
  children: ReactNode;
  className?: string;
  variant?: ButtonProps["variant"];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(false);

  function close() {
    if (request.current) return;
    setOpen(false);
    setError("");
  }

  async function connect() {
    if (request.current) return;
    request.current = true;
    setPending(true);
    setError("");
    try {
      const { partner: updated } = await api.connectPayout();
      onUpdate(updated);
      setOpen(false);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      request.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <Button className={className} variant={variant} onClick={() => setOpen(true)} disabled={disabled} aria-haspopup="dialog">
        {children}
      </Button>
      <PartnerSheet title={open ? "Реквизиты для выплат" : null} onClose={close} desktopCentered>
        <p>{partner.payoutLast4 ? "Счёт подключён в демо. В кабинете видны последние четыре цифры номера." : "В демо подключается вымышленный банковский счёт партнёра."}</p>
        <div className={styles.taxDescription}><b>Тестовый счёт •• {partner.payoutLast4 ?? "0024"}</b></div>
        {partner.payoutLast4 ? (
          <PrimaryAction onClick={close}>Готово</PrimaryAction>
        ) : (
          <PrimaryAction disabled={pending} onClick={() => void connect()}>Подключить тестовый счёт</PrimaryAction>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </PartnerSheet>
    </>
  );
}
