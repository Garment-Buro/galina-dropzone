"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { DrawerClose, DrawerDescription, DrawerPanel, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { api, ApiRequestError } from "@/lib/api";
import { routes } from "@/lib/contracts";
import styles from "./storefront.module.css";

const codeLength = 6;
const codeSlots = Array.from({ length: codeLength }, (_, index) => index);
type Challenge = Awaited<ReturnType<typeof api.requestPartnerEmailCode>>;
type RequestKind = "request" | "verify";

function secondsUntil(resendAt: string) {
  return Math.max(0, Math.ceil((Date.parse(resendAt) - Date.now()) / 1000));
}

function formatCountdown(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function AboutEmailSignIn({ open, heading, onBack, onAuthenticated, returnAfterEmail = routes.partner }: {
  open: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  onBack?: () => void;
  onAuthenticated?: () => Promise<void> | void;
  returnAfterEmail?: string;
}) {
  const router = useRouter();
  const fieldId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [email, setEmail] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [pending, setPending] = useState<RequestKind | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useLayoutEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, [open]);

  useEffect(() => {
    if (!challenge || !open) return;
    const timer = window.setInterval(() => {
      const seconds = secondsUntil(challenge.resendAt);
      setRemaining(seconds);
      if (seconds === 0) window.clearInterval(timer);
    }, 500);
    return () => window.clearInterval(timer);
  }, [challenge, open]);

  function editEmail() {
    request.current?.abort();
    request.current = null;
    flushSync(() => {
      setChallenge(null);
      setCode("");
      setError(null);
      setPending(null);
    });
    heading.current?.focus({ preventScroll: true });
  }

  async function submit(kind: RequestKind) {
    if (!open || request.current) return;
    if (kind === "verify" && (!challenge || code.length !== codeLength)) return;
    if (kind === "request" && !challenge && (!email.trim() || input.current?.validity.typeMismatch)) {
      setError(new Error("Введите корректный email."));
      return;
    }

    const operation = new AbortController();
    request.current = operation;
    setPending(kind);
    setError(null);

    try {
      if (kind === "verify" && challenge) {
        await api.verifyPartnerEmailCode(challenge.challengeId, code, operation.signal);
        if (request.current !== operation) return;
        if (onAuthenticated) {
          await onAuthenticated();
        } else {
          router.push(returnAfterEmail);
          request.current = null;
        }
      } else {
        const address = email.trim();
        const updated = await api.requestPartnerEmailCode(address, operation.signal);
        if (request.current !== operation) return;
        request.current = null;
        flushSync(() => {
          setEmail(address);
          setCode("");
          setChallenge(updated);
          setRemaining(secondsUntil(updated.resendAt));
          setPending(null);
        });
        input.current?.focus({ preventScroll: true });
      }
    } catch (cause) {
      if (request.current !== operation) return;
      setError(cause instanceof Error ? cause : new Error("Не удалось выполнить действие. Попробуйте ещё раз."));
    } finally {
      if (request.current === operation) {
        request.current = null;
        setPending(null);
      }
    }
  }

  const step = challenge ? "code" : "email";
  const inputId = `${fieldId}-${step}`;
  const back = challenge ? editEmail : onBack;

  return (
    <>
      <DrawerClose render={<Button variant="outline" className={`sr-only focus-visible:not-sr-only ${styles.aboutDismiss}`} />}>
        Закрыть
      </DrawerClose>
      <DrawerPanel className={styles.aboutAuthPanel} data-email-step={step} scrollFade={false}>
        <div className={styles.aboutAuthHeading} data-has-back={back ? "" : undefined} aria-live="polite">
          {back && (
            <Button type="button" size="icon-xl" variant="secondary" className={styles.aboutAuthBack} disabled={pending === "verify"} onClick={back} aria-label="Назад">
              <ArrowLeft aria-hidden="true" />
            </Button>
          )}
          <DrawerTitle ref={heading} tabIndex={-1} className={styles.aboutAuthTitle}>
            {challenge ? "Введи код из письма" : "Вход по почте"}
          </DrawerTitle>
          <DrawerDescription className={styles.aboutAuthDescription}>
            {challenge ? <>Отправили 6-значный код на <strong>{email}</strong></> : "Введи email, мы отправим код для входа."}
          </DrawerDescription>
        </div>
        <form key={step} noValidate className={styles.aboutAuthForm} onSubmit={(event) => {
          event.preventDefault();
          void submit(challenge ? "verify" : "request");
        }}>
          <div className={styles.aboutAuthField} data-code={Boolean(challenge)}>
            <label htmlFor={inputId} className={challenge ? "sr-only" : styles.aboutAuthFieldLabel}>
              {challenge ? "Код из письма" : "Электронная почта"}
            </label>
            <Input
              ref={input}
              id={inputId}
              unstyled
              nativeInput
              className={challenge ? styles.aboutAuthCodeInput : styles.aboutAuthEmailInput}
              name={step}
              type={challenge ? "text" : "email"}
              inputMode={challenge ? "numeric" : "email"}
              autoComplete={challenge ? "one-time-code" : "username"}
              autoCapitalize="none"
              spellCheck={false}
              maxLength={challenge ? undefined : 254}
              placeholder={challenge ? undefined : "name@example.com"}
              required
              readOnly={pending !== null}
              value={challenge ? code : email}
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setError(null);
                const text = event.target.value;
                if (challenge) setCode(text.replace(/[^0-9]/g, "").slice(0, codeLength));
                else setEmail(text);
              }}
            />
            {challenge && (
              <div className={styles.aboutAuthSlots} aria-hidden="true">
                {codeSlots.map((index) => <span key={index} data-current={index === Math.min(code.length, codeLength - 1)}>{code[index]}</span>)}
              </div>
            )}
          </div>
          {error && (
            <div className={styles.aboutAuthActions}>
              <p id={errorId} className={styles.aboutAuthError} role="alert">{error.message}</p>
              {challenge && error instanceof ApiRequestError && error.status === 409 && (
                <Button variant="link" render={<Link href={returnAfterEmail === routes.partnerSaveDraft ? routes.partnerDraftLogin : routes.partnerLogin} />}>
                  Открыть вход с паролем
                </Button>
              )}
            </div>
          )}
          <Button
            type="submit"
            className={styles.aboutAuthSubmit}
            disabled={Boolean(pending) || (challenge ? code.length !== codeLength : email.trim() === "")}
          >
            {pending === "verify" ? "Входим…" : pending === "request" && !challenge ? "Отправляем…" : challenge ? "Войти" : "Получить код"}
          </Button>
          {challenge && (
            <div className={styles.aboutAuthActions}>
              {remaining > 0 ? (
                <p role="timer">Отправить код повторно через {formatCountdown(remaining)}</p>
              ) : (
                <Button type="button" variant="link" disabled={Boolean(pending)} onClick={() => void submit("request")}>
                  {pending === "request" ? "Отправляем…" : "Отправить код повторно"}
                </Button>
              )}
              <Button type="button" variant="link" disabled={pending === "verify"} onClick={editEmail}>Изменить почту</Button>
            </div>
          )}
        </form>
      </DrawerPanel>
    </>
  );
}
