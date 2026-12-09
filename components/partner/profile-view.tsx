import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { routes, taxStatuses, type PartnerProfile, type VerificationMethod } from "@/lib/contracts";
import { formatPartnerAge } from "@/lib/partner-account";
import { formatDocumentDate } from "@/lib/partner-documents";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { invalidateStorefrontProfile } from "@/lib/storefront-profile-cache";
import { PayoutAction } from "./payout-account";
import { CabinetLink } from "./cabinet-link";
import styles from "./partner.module.css";

const verificationNames: Record<VerificationMethod, string> = {
  bank: "Банк", gosuslugi: "Госуслуги", support: "Поддержка",
};

export function PartnerProfileView({ partner, loadError, onUpdate }: {
  partner: PartnerProfile;
  loadError: string;
  onUpdate: (profile: PartnerProfile) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const logoutRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    function abortLogout() {
      const operation = logoutRequest.current;
      if (!operation) return false;
      logoutRequest.current = null;
      operation.abort();
      invalidateStorefrontProfile();
      return true;
    }

    function suspend() {
      if (abortLogout()) setPending(false);
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") suspend();
    }

    window.addEventListener("blur", suspend);
    window.addEventListener("pagehide", suspend);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      abortLogout();
      window.removeEventListener("blur", suspend);
      window.removeEventListener("pagehide", suspend);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  async function logout() {
    if (logoutRequest.current) return;
    const operation = new AbortController();
    logoutRequest.current = operation;
    setPending(true);
    setError("");
    try {
      await api.logout(operation.signal);
      if (operation.signal.aborted) return;
      logoutRequest.current = null;
      router.replace(routes.accountEmail);
    } catch (reason) {
      if (operation.signal.aborted) return;
      logoutRequest.current = null;
      setError((reason as Error).message);
      setPending(false);
    }
  }

  const pageError = loadError || error;

  return (
    <div>
        {pageError && <p className={styles.error} role="alert">{pageError}</p>}
        <div className={styles.profileLayout}>
          <section className={styles.profilePanel} aria-labelledby="personal-details">
            <h2 className={styles.sectionTitle} id="personal-details">Данные профиля</h2>
            <dl className={styles.accountDetails}>
              {partner.name && <div><dt>Имя и фамилия</dt><dd>{partner.name}</dd></div>}
              {partner.email && <div><dt>Email</dt><dd>{partner.email}</dd></div>}
              {partner.birthDate ? (
                <div><dt>Дата рождения</dt><dd><time dateTime={partner.birthDate}>{formatDocumentDate(partner.birthDate)}</time></dd></div>
              ) : partner.age !== null && <div><dt>Возраст</dt><dd>{formatPartnerAge(partner.age)}</dd></div>}
              {partner.taxStatus && <div><dt>Налоговый статус</dt><dd>{taxStatuses[partner.taxStatus]}</dd></div>}
              {partner.verificationMethod && <div><dt>Способ подтверждения</dt><dd>{verificationNames[partner.verificationMethod]} · демо</dd></div>}
              {partner.parentConsent && <div><dt>Согласие родителя</dt><dd>Получено в демо</dd></div>}
            </dl>
            {partner.email && !partner.verifiedEmail && (
              <div className={styles.profileActions}>
                <Button variant="outline" className="min-h-11" render={<Link href={partnerEmailHref("profile")} />}>
                  Подтвердить почту
                </Button>
              </div>
            )}
            {!partner.profileComplete && (
              <div className={styles.profileActions}>
                <Button className="min-h-11" render={<CabinetLink href={`${routes.register}?from=profile`} />}>
                  Заполнить данные партнёра
                </Button>
              </div>
            )}
          </section>
          <section className={styles.profilePanel} aria-labelledby="account-management">
            <h2 className={styles.sectionTitle} id="account-management">Управление аккаунтом</h2>
            <dl className={styles.accountDetails}>
              <div><dt>Реквизиты для выплат</dt><dd>{partner.payoutLast4 ? `•• ${partner.payoutLast4} · подключён` : "Добавить позже"}</dd></div>
            </dl>
            <div className={styles.profileActions}>
              {partner.profileComplete && (
                <PayoutAction partner={partner} onUpdate={onUpdate} variant="outline" className="min-h-11" disabled={pending}>
                  Реквизиты для выплат
                </PayoutAction>
              )}
              <Button variant="outline" className="min-h-11" render={<CabinetLink href={routes.partnerDocuments} />}>
                Документы и политики
              </Button>
              <Button variant="ghost" className="min-h-11" disabled={pending} onClick={() => void logout()}>
                Выйти из кабинета
              </Button>
            </div>
          </section>
        </div>
    </div>
  );
}
