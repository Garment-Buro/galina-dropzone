import {
  ArrowLeftRight, BadgeCheck, CalendarDays, CreditCard, FileText, LifeBuoy, LogOut, PencilLine, Scale, ShieldCheck, UserRound,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ActionRowContent, EditableProfileIdentity, ProfileDetailRow, ProfileIdentity, ProfileSection, RowIcon } from "@/components/ui/profile-ui";
import styles from "@/components/ui/profile.module.css";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { routes, taxStatuses, type PartnerProfile, type VerificationMethod } from "@/lib/contracts";
import { formatPartnerAge } from "@/lib/partner-account";
import { formatDocumentDate } from "@/lib/partner-documents";
import { partnerEmailHref } from "@/lib/partner-email-route";
import type { ProfileAppearanceUpdate } from "@/lib/profile-appearance";
import { invalidateStorefrontProfile } from "@/lib/storefront-profile-cache";
import { CabinetLink } from "./cabinet-link";
import { cabinetSupportEmail, getPayoutSetupAction, PayoutDetailsAction } from "./payout-account";
import partnerStyles from "./partner.module.css";

const verificationNames: Record<VerificationMethod, string> = {
  bank: "Банк", gosuslugi: "Госуслуги", support: "Поддержка",
};
const profileRegistration = `${routes.register}?from=profile`;

function ProfileLayout({ identity, fields, actions, loading = false }: {
  identity: ReactNode;
  fields: ReactNode;
  actions: ReactNode;
  loading?: boolean;
}) {
  return (
    <div className={styles.layout} aria-hidden={loading || undefined} data-profile-skeleton={loading || undefined}>
      {identity}
      <div className={styles.sections}>
        <ProfileSection title="Данные партнёра">{fields}</ProfileSection>
        <ProfileSection title="Управление аккаунтом">{actions}</ProfileSection>
      </div>
    </div>
  );
}

export function ProfileSkeleton() {
  const icon = <Skeleton className={`${styles.rowIcon} ${styles.skeletonIcon}`} />;

  return (
    <ProfileLayout loading
      identity={(
        <ProfileIdentity avatar={<Skeleton className={`${styles.avatar} ${styles.skeletonAvatar}`} />}>
          <Skeleton className={styles.skeletonName} />
          <Skeleton className={styles.skeletonEmail} />
        </ProfileIdentity>
      )}
      fields={(
        <>
          <dl className={styles.details}>
            {[0, 1, 2].map((row) => (
              <ProfileDetailRow key={row} icon={icon} label={<Skeleton className={styles.skeletonLabel} />}>
                <Skeleton className={styles.skeletonValue} />
              </ProfileDetailRow>
            ))}
          </dl>
          <div className={styles.editActionArea}>
            <div className={`${styles.actionRow} ${styles.editAction}`}>
              {icon}
              <div className={styles.actionCopy}>
                <Skeleton className={styles.skeletonActionTitle} />
                <Skeleton className={styles.skeletonActionDetail} />
              </div>
            </div>
          </div>
        </>
      )}
      actions={(
        <div className={styles.actions}>
          {[0, 1, 2, 3, 4].map((row) => (
            <div className={styles.actionRow} key={row}>
              {icon}
              <div className={styles.actionCopy}>
                <Skeleton className={styles.skeletonActionTitle} />
                {(row === 0 || row === 2) && <Skeleton className={styles.skeletonActionDetail} />}
              </div>
            </div>
          ))}
        </div>
      )}
    />
  );
}

export function PartnerProfileView({ partner, loadError, onProfileSaved }: {
  partner: PartnerProfile;
  loadError: string;
  onProfileSaved: (partner: PartnerProfile) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const logoutRequest = useRef<AbortController | null>(null);
  const payoutStatusId = useId();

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

  async function saveAppearance(changes: ProfileAppearanceUpdate) {
    const { partner: updated } = await api.updateProfileAppearance(changes);
    onProfileSaved(updated);
  }

  const pageError = loadError || error;
  const confirmEmail = partner.email && !partner.verifiedEmail;
  const canEdit = partner.profileComplete && partner.verifiedEmail && partner.email && partner.offerAcceptedAt;
  const hasDetails = partner.name || partner.birthDate || partner.age !== null || partner.taxStatus || partner.verificationMethod || partner.parentConsent;
  const payoutSetup = getPayoutSetupAction(partner, "profile");

  return (
    <>
      {pageError && <p className={`${partnerStyles.error} ${styles.error}`} role="alert">{pageError}</p>}
      <ProfileLayout
        identity={<EditableProfileIdentity key={partner.identityId} profile={partner} onSave={saveAppearance} />}
        fields={(
          <>
            {hasDetails ? (
              <dl className={styles.details}>
                {partner.name && (
                  <ProfileDetailRow icon={<RowIcon icon={UserRound} />} label="ФИО">{partner.name}</ProfileDetailRow>
                )}
                {partner.birthDate ? (
                  <ProfileDetailRow icon={<RowIcon icon={CalendarDays} />} label="Дата рождения">
                    <time dateTime={partner.birthDate}>{formatDocumentDate(partner.birthDate)}</time>
                  </ProfileDetailRow>
                ) : partner.age !== null && (
                  <ProfileDetailRow icon={<RowIcon icon={CalendarDays} />} label="Возраст">{formatPartnerAge(partner.age)}</ProfileDetailRow>
                )}
                {partner.taxStatus && (
                  <ProfileDetailRow icon={<RowIcon icon={Scale} />} label="Налоговый статус">{taxStatuses[partner.taxStatus]}</ProfileDetailRow>
                )}
                {partner.verificationMethod && (
                  <ProfileDetailRow icon={<RowIcon icon={BadgeCheck} />} label="Способ подтверждения">
                    {verificationNames[partner.verificationMethod]}
                  </ProfileDetailRow>
                )}
                {partner.parentConsent && (
                  <ProfileDetailRow icon={<RowIcon icon={ShieldCheck} />} label="Согласие родителя">Отмечено</ProfileDetailRow>
                )}
              </dl>
            ) : <p className={styles.empty}>Данные партнёра пока не заполнены.</p>}
            {(confirmEmail || !partner.profileComplete) && (
              <div className={styles.detailsActions}>
                {confirmEmail && (
                  <Button variant="outline" render={<Link href={partnerEmailHref("profile")} />}>Подтвердить почту</Button>
                )}
                {!partner.profileComplete && (
                  <Button render={<Link href={profileRegistration} />}>Заполнить данные партнёра</Button>
                )}
              </div>
            )}
            {canEdit && (
              <div className={styles.editActionArea}>
                <Button variant="ghost" className={`${styles.actionRow} ${styles.editAction}`}
                  render={<Link href={profileRegistration + "&edit=1"} />}
                >
                  <ActionRowContent icon={PencilLine} label="Изменить данные" detail="Статус и повторное подписание" chevron />
                </Button>
              </div>
            )}
          </>
        )}
        actions={(
          <div className={styles.actions}>
            {partner.payoutLast4 ? (
              <PayoutDetailsAction last4={partner.payoutLast4} variant="ghost" className={styles.actionRow}
                disabled={pending} descriptionId={payoutStatusId}
              >
                <ActionRowContent icon={CreditCard} label="Реквизиты для выплат"
                  detail={`Счёт •• ${partner.payoutLast4}`} detailId={payoutStatusId} chevron
                />
              </PayoutDetailsAction>
            ) : (
              <Button variant="ghost" className={styles.actionRow} render={<Link href={payoutSetup.href} />}>
                <ActionRowContent icon={CreditCard} label={payoutSetup.label} detail="Реквизиты для выплат не добавлены" chevron />
              </Button>
            )}
            <Button variant="ghost" className={styles.actionRow} render={<CabinetLink href={routes.partnerDocuments} />}>
              <ActionRowContent icon={FileText} label="Документы и политики" chevron />
            </Button>
            <Button variant="ghost" className={styles.actionRow} render={<a href={`mailto:${cabinetSupportEmail}`} />}>
              <ActionRowContent icon={LifeBuoy} label="Поддержка" detail={cabinetSupportEmail} chevron />
            </Button>
            <Button variant="ghost" className={styles.actionRow} render={<Link href={routes.customer} />}>
              <ActionRowContent icon={ArrowLeftRight} label="Перейти в личный профиль" chevron />
            </Button>
            <Button variant="ghost" className={`${styles.actionRow} ${styles.logout}`}
              disabled={pending} aria-busy={pending || undefined} onClick={() => void logout()}
            >
              <ActionRowContent icon={LogOut} label={pending ? "Выходим…" : "Выйти из кабинета"} />
            </Button>
          </div>
        )}
      />
    </>
  );
}
