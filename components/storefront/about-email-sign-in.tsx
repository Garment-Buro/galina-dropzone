"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type RefObject, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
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
type FormError = { kind: "email" | RequestKind; cause: Error };

function requestError(cause: unknown) {
  return cause instanceof Error ? cause : new Error("Не удалось выполнить действие. Попробуйте ещё раз.");
}

function secondsUntil(resendAt: string) {
  return Math.max(0, Math.ceil((Date.parse(resendAt) - Date.now()) / 1000));
}

function formatCountdown(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function AboutEmailSignIn({ open, heading, onBack, onAuthenticated, returnAfterEmail = routes.partner, passwordLoginInNewTab = false }: {
  open: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  onBack?: () => void;
  onAuthenticated?: () => Promise<void> | void;
  returnAfterEmail?: string;
  passwordLoginInNewTab?: boolean;
}) {
  const router = useRouter();
  const fieldId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [email, setEmail] = useState("");
  const [codeStep, setCodeStep] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [pending, setPending] = useState<RequestKind | null>(null);
  const [error, setError] = useState<FormError | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setCode("");
      setError(null);
      setPending(null);
      return;
    }
    return () => {
      request.current?.abort();
      request.current = null;
    };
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
      setCodeStep(false);
      setChallenge(null);
      setCode("");
      setRemaining(0);
      setError(null);
      setPending(null);
    });
    heading.current?.focus({ preventScroll: true });
  }

  async function sendCode() {
    if (!open || request.current) return;
    const address = email.trim();
    if (!codeStep && (!address || input.current?.validity.typeMismatch)) {
      setError({ kind: "email", cause: new Error("Введите корректный email.") });
      return;
    }

    const operation = new AbortController();
    request.current = operation;
    flushSync(() => {
      setEmail(address);
      setCodeStep(true);
      setChallenge(null);
      setCode("");
      setRemaining(0);
      setError(null);
      setPending("request");
    });
    input.current?.focus({ preventScroll: true });

    try {
      const updated = await api.requestPartnerEmailCode(address, operation.signal);
      if (request.current !== operation) return;
      setChallenge(updated);
      setRemaining(secondsUntil(updated.resendAt));
    } catch (cause) {
      if (request.current === operation) setError({ kind: "request", cause: requestError(cause) });
    } finally {
      if (request.current === operation) {
        request.current = null;
        setPending(null);
      }
    }
  }

  async function verifyCode(challengeId: string, value: string) {
    if (!open || request.current || value.length !== codeLength) return;
    const operation = new AbortController();
    request.current = operation;
    setPending("verify");
    setError(null);

    try {
      await api.verifyPartnerEmailCode(challengeId, value, operation.signal);
      if (request.current !== operation) return;
      if (onAuthenticated) {
        await onAuthenticated();
      } else {
        router.push(returnAfterEmail);
        request.current = null;
      }
    } catch (cause) {
      if (request.current !== operation) return;
      setError({ kind: "verify", cause: requestError(cause) });
      if (cause instanceof ApiRequestError && cause.status === 400 && document.activeElement === input.current) {
        input.current?.select();
      }
    } finally {
      if (request.current === operation) {
        request.current = null;
        setPending(null);
      }
    }
  }

  const verifyOnComplete = useEffectEvent(verifyCode);
  const challengeId = challenge?.challengeId;
  useEffect(() => {
    if (open && challengeId && code.length === codeLength) void verifyOnComplete(challengeId, code);
  }, [open, challengeId, code]);

  const status = error?.cause instanceof ApiRequestError ? error.cause.status : undefined;
  const invalidCode = error?.kind === "verify" && status === 400;
  const retryVerification = error?.kind === "verify" && (status === undefined || status >= 500 || (status === 409 && passwordLoginInNewTab));
  const suggestGmail = !codeStep && /^[^@\s]+@gmail\.ru$/i.test(email.trim());
  const step = codeStep ? "code" : "email";
  const inputId = `${fieldId}-${step}`;
  const inputDescription = [codeStep && descriptionId, error && errorId].filter(Boolean).join(" ") || undefined;
  const back = codeStep ? editEmail : onBack;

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
            {codeStep ? "Введи код из письма" : "Вход по почте"}
          </DrawerTitle>
          <DrawerDescription id={descriptionId} className={styles.aboutAuthDescription}>
            {codeStep ? <>Код из 6 цифр для <strong>{email}</strong></> : "Введи email, мы отправим код для входа."}
          </DrawerDescription>
        </div>
        <form key={step} noValidate className={styles.aboutAuthForm} onSubmit={(event) => {
          event.preventDefault();
          if (!codeStep) void sendCode();
        }}>
          <div className={styles.aboutAuthField} data-code={codeStep} data-invalid-code={invalidCode || undefined}>
            <label htmlFor={inputId} className={codeStep ? "sr-only" : styles.aboutAuthFieldLabel}>
              {codeStep ? "Код из письма" : "Электронная почта"}
            </label>
            <Input
              ref={input}
              id={inputId}
              unstyled
              nativeInput
              className={codeStep ? styles.aboutAuthCodeInput : styles.aboutAuthEmailInput}
              name={step}
              type={codeStep ? "text" : "email"}
              inputMode={codeStep ? "numeric" : "email"}
              autoComplete={codeStep ? "one-time-code" : "username"}
              autoCapitalize="none"
              spellCheck={false}
              maxLength={codeStep ? undefined : 254}
              placeholder={codeStep ? undefined : "name@example.com"}
              required
              readOnly={pending === "verify"}
              value={codeStep ? code : email}
              aria-invalid={error?.kind === "email" || invalidCode || undefined}
              aria-describedby={inputDescription}
              onChange={(event) => {
                const text = event.target.value;
                if (!codeStep) {
                  setError(null);
                  setEmail(text);
                  return;
                }
                const digits = text.replace(/[^0-9]/g, "").slice(0, codeLength);
                if (digits === code) return;
                if (error?.kind === "verify") setError(null);
                setCode(digits);
              }}
            />
            {codeStep && (
              <div className={styles.aboutAuthSlots} aria-hidden="true">
                {codeSlots.map((index) => <span key={index} data-current={index === Math.min(code.length, codeLength - 1)}>{code[index]}</span>)}
              </div>
            )}
          </div>
          {suggestGmail && (
            <div className={styles.aboutAuthActions}>
              <p role="status">Для почты Google обычно используют @gmail.com. Проверьте адрес.</p>
              <Button type="button" variant="link" onClick={() => {
                setEmail(email.trim().replace(/@gmail\.ru$/i, "@gmail.com"));
                setError(null);
                input.current?.focus();
              }}>Заменить на @gmail.com</Button>
            </div>
          )}
          {error && (
            <div className={styles.aboutAuthActions}>
              <p id={errorId} className={styles.aboutAuthError} role="alert">{error.cause.message}</p>
              {error.kind === "verify" && status === 409 && (
                <Button variant="link" render={<Link href={returnAfterEmail === routes.partnerSaveDraft ? routes.partnerDraftLogin : routes.partnerLogin}
                  target={passwordLoginInNewTab ? "_blank" : undefined} rel={passwordLoginInNewTab ? "noopener" : undefined} />}>
                  {passwordLoginInNewTab ? "Открыть вход с паролем в новой вкладке" : "Открыть вход с паролем"}
                </Button>
              )}
              {retryVerification && challengeId && (
                <Button type="button" variant="link" onClick={() => void verifyCode(challengeId, code)}>
                  Проверить код ещё раз
                </Button>
              )}
            </div>
          )}
          {!codeStep ? (
            <Button type="submit" className={styles.aboutAuthSubmit} disabled={email.trim() === ""}>
              Получить код
            </Button>
          ) : (
            <div className={styles.aboutAuthActions}>
              {pending === "request" ? <p role="status">Отправляем код…</p> : remaining > 0 ? (
                <p role="timer">Отправить код повторно через {formatCountdown(remaining)}</p>
              ) : (
                <Button type="button" variant="link" disabled={Boolean(pending)} onClick={() => void sendCode()}>
                  Отправить код повторно
                </Button>
              )}
              {pending === "verify" && <p role="status">Проверяем код…</p>}
            </div>
          )}
        </form>
      </DrawerPanel>
    </>
  );
}
