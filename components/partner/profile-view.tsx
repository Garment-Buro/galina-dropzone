import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { routes, taxStatuses, type PartnerProfile, type VerificationMethod } from "@/lib/contracts";
import { formatPartnerAge } from "@/lib/partner-account";
import { formatDocumentDate } from "@/lib/partner-documents";
import { PartnerHeader, PartnerSheet, PrimaryAction } from "./partner-ui";
import styles from "./partner.module.css";

const verificationNames: Record<VerificationMethod, string> = {
  bank: "Банк", gosuslugi: "Госуслуги", support: "Поддержка",
};

export function PartnerProfileView({ partner, loadError, onUpdate }: {
  partner: PartnerProfile;
  loadError: string;
  onUpdate: (profile: PartnerProfile) => void;
}) {
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [pending, setPending] = useState<"payout" | "logout" | null>(null);
  const [error, setError] = useState("");

  function closePayout() {
    if (pending) return;
    setPayoutOpen(false);
    setError("");
  }

  async function connectPayout() {
    if (pending) return;
    setPending("payout");
    setError("");
    try {
      const { partner: updated } = await api.connectPayout();
      onUpdate(updated);
      setPayoutOpen(false);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setPending(null);
    }
  }

  async function logout() {
    if (pending) return;
    setPending("logout");
    setError("");
    try {
      await api.logout();
      window.location.replace(routes.partner);
    } catch (reason) {
      setError((reason as Error).message);
      setPending(null);
    }
  }

  const pageError = loadError || (!payoutOpen && error);

  return (
    <div className={styles.dashboard}>
      <PartnerHeader backToCabinet />
      <main className={`dz-page ${styles.dashboardMain}`}>
        <h1 className={`${styles.title} ${styles.workspaceTitle}`}>Профиль</h1>
        {pageError && <p className={styles.error} role="alert">{pageError}</p>}
        <div className={styles.profileLayout}>
          <section className={styles.profilePanel} aria-labelledby="personal-details">
            <h2 className={styles.sectionTitle} id="personal-details">Данные профиля</h2>
            <dl className={styles.accountDetails}>
              <div><dt>Имя и фамилия</dt><dd>{partner.name}</dd></div>
              {partner.email && <div><dt>Email</dt><dd>{partner.email}</dd></div>}
              {partner.birthDate ? (
                <div><dt>Дата рождения</dt><dd><time dateTime={partner.birthDate}>{formatDocumentDate(partner.birthDate)}</time></dd></div>
              ) : <div><dt>Возраст</dt><dd>{formatPartnerAge(partner.age)}</dd></div>}
              <div><dt>Налоговый статус</dt><dd>{taxStatuses[partner.taxStatus]}</dd></div>
              <div><dt>Способ подтверждения</dt><dd>{verificationNames[partner.verificationMethod]} · демо</dd></div>
              {partner.parentConsent && <div><dt>Согласие родителя</dt><dd>Получено в демо</dd></div>}
            </dl>
          </section>
          <section className={styles.profilePanel} aria-labelledby="account-management">
            <h2 className={styles.sectionTitle} id="account-management">Управление аккаунтом</h2>
            <dl className={styles.accountDetails}>
              <div><dt>Реквизиты для выплат</dt><dd>{partner.payoutLast4 ? `•• ${partner.payoutLast4} · подключён` : "Добавить позже"}</dd></div>
            </dl>
            <div className={styles.profileActions}>
              <Button variant="outline" className="min-h-11" disabled={pending !== null} onClick={() => { setError(""); setPayoutOpen(true); }}>
                Реквизиты для выплат
              </Button>
              <Button variant="outline" className="min-h-11" render={<Link href={routes.partnerDocuments} />}>
                Документы и политики
              </Button>
              <Button variant="ghost" className="min-h-11" disabled={pending !== null} onClick={() => void logout()}>
                Выйти из кабинета
              </Button>
            </div>
          </section>
        </div>
      </main>
      <PartnerSheet title={payoutOpen ? "Реквизиты для выплат" : null} onClose={closePayout}>
        <p>В демо подключается вымышленный банковский счёт партнёра.</p>
        <div className={styles.taxDescription}><b>Тестовый счёт •• 0024</b></div>
        <PrimaryAction disabled={pending !== null} onClick={() => void connectPayout()}>
          {partner.payoutLast4 ? "Сохранить счёт" : "Подключить тестовый счёт"}
        </PrimaryAction>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </PartnerSheet>
    </div>
  );
}
