"use client";

import { ArrowLeft, ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, FileText, ShieldCheck, UserRound, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { signingPhone } from "@/lib/signing-phone";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { preload } from "react-dom";
import { SettingsPanel, SettingsPopup } from "@/components/customer/settings-popup";
import settings from "@/components/customer/settings-drawer.module.css";
import storefront from "@/components/storefront/storefront.module.css";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { api, ApiRequestError } from "@/lib/api";
import {
  partnerVatOptions, partnerVatLabels, type PartnerVat, routes, type PartnerAgreement, type PartnerPayoutDetails, type PartnerProfile,
  type PartnerTaxIdentity, type RegistrationTaxStatus,
} from "@/lib/contracts";
import { partnerAge, payoutAccountIssue, payoutDetailsSchema, taxIdentitySchema } from "@/lib/partner-account";
import { documents } from "@/lib/partner-documents";
import { ConsentField, PlainAction, PrimaryAction } from "./partner-ui";
import {
  birthDateToIso, PartnerStatusChoices, RegistrationBirthDate, RegistrationCard, RegistrationDetailRow,
  RegistrationField, RegistrationFooter, RegistrationHelp, RegistrationProgress, RegistrationStep, SigningCodeField, partnerStatusOptions,
} from "./registration-ui";
import styles from "./registration.module.css";

const stages = ["status", "details", "payout", "terms", "complete"] as const;
type Stage = typeof stages[number];
type EditingProfile = Pick<PartnerProfile, "name" | "birthDate" | "taxStatus" | "payoutLast4">
  & { offerAcceptedAt: string; inn?: string; ogrnip?: string | null; vat?: PartnerVat };
type Verified = { identity: PartnerTaxIdentity; proof: string; npd: boolean };
const sheetTitles = {
  status: "Как стать партнёром?",
  check: "Проверка данных",
  verified: "Статус подтверждён",
  failed: "Статус не подтверждён",
  review: "Данные партнёра",
  minor: "Нужна проверка документов",
  issue: "Проблема с проверкой",
  calculation: "Как считается доход?",
  offer: documents.offer.title,
  signing: documents.signing.title,
  data: documents.data.title,
  privacy: "Политика обработки данных",
  code: "Подпись договора",
  help: "Помощь с регистрацией",
};
type Sheet = keyof typeof sheetTitles;
const emptyAccount: PartnerPayoutDetails = { bankBik: "", accountNumber: "" };

function shortName(name: string) {
  const [family, ...rest] = name.trim().split(/\s+/);
  return [family, ...rest.slice(0, 2).map(part => part[0].toUpperCase() + ".")].join(" ");
}

// Preview uses the real form, but never creates a session or submits an agreement.
export function RegistrationPreview() {
  const [profile, setProfile] = useState<EditingProfile>();
  return <RegistrationForm key={profile?.offerAcceptedAt ?? "new"} backHref="/" email=""
    editProfile={profile} previewEdit={setProfile} />;
}

type RegistrationProps = {
  backHref: string;
  email: string;
  editProfile?: EditingProfile;
};

export function PartnerRegistration(props: RegistrationProps) {
  return <RegistrationForm {...props} />;
}

function RegistrationForm({ backHref, email, editProfile, previewEdit }: RegistrationProps & {
  previewEdit?: (profile: EditingProfile) => void;
}) {
  preload("/ui-kit/InterVariable.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });

  const preview = Boolean(previewEdit);
  const profile = editProfile;
  const [stage, setStage] = useState<Stage>("status");
  // Keep the content mounted until the drawer finishes sliding out.
  const [sheet, setSheet] = useState<Sheet>("status");
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetHeading = useRef<HTMLHeadingElement>(null);
  const [taxStatus, setTaxStatus] = useState<RegistrationTaxStatus | null>(
    profile?.taxStatus === "person" ? null : profile?.taxStatus ?? null,
  );
  const [name, setName] = useState(profile?.name ?? "");
  const [birth, setBirth] = useState(profile?.birthDate?.split("-").reverse().join(".") ?? "");
  const [inn, setInn] = useState(editProfile?.inn ?? "");
  const [ogrnip, setOgrnip] = useState(editProfile?.ogrnip ?? "");
  const [candidate, setCandidate] = useState<PartnerTaxIdentity | null>(null);
  const [verified, setVerified] = useState<Verified | null>(null);
  const [vat, setVat] = useState<PartnerVat | "">("");
  const needsVat = verified?.identity.taxStatus === "ip" && !verified.npd;
  const [account, setAccount] = useState(emptyAccount);
  const [offer, setOffer] = useState(false);
  const [signing, setSigning] = useState(false);
  const [data, setData] = useState(false);
  const [challenge, setChallenge] = useState<{ challengeId: string; resendAt: string } | null>(null);
  const [phone, setPhone] = useState("");
  const normalizedPhone = signingPhone(phone);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (!challenge) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((Date.parse(challenge.resendAt) - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [challenge]);
  const [code, setCode] = useState("");
  const [partner, setPartner] = useState<Pick<PartnerProfile, "payoutLast4"> | null>(null);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStage = useRef(stage);
  const completionHref = profile ? backHref : routes.partner;
  const statusLabel = taxStatus === "ip" && verified?.npd ? "ИП на НПД" : taxStatus && partnerStatusOptions[taxStatus].title;
  const last4 = account.accountNumber.slice(-4) || editProfile?.payoutLast4;
  const accountLabel = last4 ? "Счёт •• " + last4 : "Счёт пока не добавлен";
  const accepted = [offer, signing, data].filter(Boolean).length;
  const progress = {
    status: taxStatus ? 1 : .15,
    details: verified ? 1 : .1 + .8 * [name.trim(), inn.length === 12, birth.length === 10,
      ...(taxStatus === "ip" ? [ogrnip.length === 15] : [])].filter(Boolean).length / (taxStatus === "ip" ? 4 : 3),
    payout: .1 + .45 * (account.bankBik.length / 9 + account.accountNumber.length / 20),
    terms: .15 + .25 * accepted,
    complete: 1,
  }[stage];

  useEffect(() => {
    if (previousStage.current === stage) return;
    previousStage.current = stage;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [stage]);

  useEffect(() => {
    if (sheetOpen) sheetHeading.current?.focus({ preventScroll: true });
  }, [sheetOpen, sheet]);

  function open(next: Sheet | null) {
    if (busy.current) return;
    setError("");
    setFieldError(null);
    if (next) setSheet(next);
    setSheetOpen(next !== null);
  }

  function go(next: Stage) {
    open(null);
    setStage(next);
  }

  function invalidate(identity = false) {
    if (identity) {
      setAccount(emptyAccount);
      setVat("");
      setCandidate(null);
      setVerified(null);
    }
    setFieldError(null);
    setError("");
    setOffer(false);
    setSigning(false);
    setData(false);
    setChallenge(null);
    setCode("");
  }

  function showError(form: HTMLFormElement, field: string, message: string) {
    setFieldError({ field, message });
    const input = form.elements.namedItem(field);
    if (input instanceof HTMLElement) input.focus();
  }

  function fieldMessage(field: string) {
    return fieldError?.field === field ? fieldError.message : undefined;
  }

  function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (verified) return go("payout");
    const result = taxIdentitySchema.safeParse({
      name, birthDate: birthDateToIso(birth) ?? "", taxStatus, inn, ...(taxStatus === "ip" ? { ogrnip } : {}),
    });
    const dateIssue = result.error?.issues.find(issue => issue.path[0] === "birthDate");
    if (dateIssue) return showError(event.currentTarget, "birthDate", dateIssue.message);
    const age = partnerAge(birthDateToIso(birth)!);
    if (age < 14) return showError(event.currentTarget, "birthDate", taxStatus === "ip"
      ? "Участники младше 14 лет не могут подключить ИП."
      : "Самозанятость доступна с 14 лет. Пока продолжить регистрацию нельзя.");
    if (!result.success) {
      const issue = result.error.issues[0];
      return showError(event.currentTarget, String(issue.path[0]), issue.message);
    }
    if (age < 18) return open("minor");
    setCandidate(result.data);
    open("check");
  }

  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      if (sheetOpen && sheet === "check") {
        setSheet("failed");
      } else if (reason instanceof ApiRequestError && reason.status === 409) {
        setVerified(null);
        setChallenge(null);
        setSheetOpen(false);
        setStage("details");
      }
      setError((reason as Error).message);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function check() {
    if (!candidate) return;
    void run(async () => {
      const result = preview
        ? { proof: "", npd: candidate.taxStatus === "self" }
        : await api.verifyPartnerTax(candidate);
      setVerified({ identity: candidate, ...result });
      setVat(candidate.taxStatus === "ip" && !result.npd && candidate.inn === editProfile?.inn &&
        candidate.ogrnip === editProfile.ogrnip ? editProfile.vat ?? "" : "");
      setName(candidate.name);
      setSheet("verified");
    });
  }

  function finish(saved: Pick<PartnerProfile, "payoutLast4">) {
    setPartner(saved);
    setAccount(emptyAccount);
    setChallenge(null);
    setCode("");
    setSheetOpen(false);
    setStage("complete");
  }

  function savePayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = payoutDetailsSchema.safeParse(account);
    if (!result.success) {
      const issue = result.error.issues[0];
      return showError(event.currentTarget, String(issue.path[0]), issue.message);
    }
    const issue = payoutAccountIssue(taxStatus, result.data.accountNumber);
    if (issue) return showError(event.currentTarget, "accountNumber", issue);
    go("terms");
  }

  function updateAccount(field: keyof PartnerPayoutDetails, value: string) {
    invalidate();
    setAccount({ ...account, [field]: value.replace(/\s/g, "").slice(0, 21) });
  }

  function agreement(): PartnerAgreement | null {
    if (!normalizedPhone || !verified || accepted !== 3 || (needsVat && !vat)) return null;
    return {
      ...(needsVat && vat ? { vat } : {}),
      ...verified.identity, email, signingPhone: normalizedPhone, proof: verified.proof,
      offerConsent: offer, signingConsent: signing, dataConsent: data,
      ...(account.accountNumber ? { payoutDetails: account } : {}),
      ...(editProfile ? { expectedOfferAcceptedAt: editProfile.offerAcceptedAt } : {}),
    };
  }

  function requestCode() {
    const input = agreement();
    if (!input) return;
    open("code");
    setCode("");
    if (preview) {
      setChallenge({ challengeId: "", resendAt: new Date().toISOString() });
      return;
    }
    void run(async () => setChallenge(await api.requestSigningCode(input)));
  }

  function sign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = agreement();
    if (!input || !challenge) return;
    if (code.length !== 6) return showError(event.currentTarget, "signingCode", "Введи код из шести цифр.");
    if (preview) return finish({ payoutLast4: last4 ?? null });
    void run(async () => {
      const signed = { ...input, challengeId: challenge.challengeId, signingCode: code };
      const saved = editProfile
        ? await api.updatePartnerDetails({ ...signed, expectedOfferAcceptedAt: editProfile.offerAcceptedAt })
        : await api.activate(signed);
      finish(saved.partner);
    });
  }

  const alert = error && <p className={styles.error} role="alert">{error}</p>;
  const support = <Button className={storefront.aboutAuthSubmit} render={<a href={routes.partnerRegistrationSupport} />}>
    Связаться с поддержкой
  </Button>;
  const descriptions: Partial<Record<Sheet, ReactNode>> = {
    status: "Для партнёрства нужен статус самозанятого или ИП.",
    check: taxStatus === "self" && !pending ? "По ИНН проверим, зарегистрирован ли ты как самозанятый." : undefined,
    verified: "Теперь укажи счёт на своё имя для получения выплат.",
    minor: "В возрасте от 14 до 17 лет для заключения договора нужна отдельная проверка документов.",
    review: name,
    code: challenge ? preview ? "Введи любые шесть цифр. СМС не отправляется."
      : <>Введи код из СМС. Он действует 10 минут.<strong>{normalizedPhone}</strong></> : undefined,
  };

  function sheetContent(): ReactNode {
    switch (sheet) {
      case "status": return <>
        <div className={styles.sheetInfo}>
          <strong>Самозанятость</strong>
          <p>Оформи статус в приложении «Мой налог», затем выбери «Самозанятый».</p>
        </div>
        <div className={styles.sheetInfo}>
          <strong>ИП на НПД</strong>
          <p>Если ты предприниматель и платишь налог на профессиональный доход, выбери «ИП».</p>
        </div>
        <Button className={storefront.aboutAuthSubmit} onClick={() => open(null)}>Выбрать статус</Button>
        <div className={storefront.aboutAuthActions}>
          <Button variant="link" onClick={() => open("help")}>Помощь</Button>
        </div>
      </>;
      case "check": return pending ? (
        <div className={styles.taxCheck} role="status">
          <p>Проверяем данные в ФНС…</p>
          <div className={styles.checkTrack} role="progressbar" aria-label="Проверка данных в ФНС" />
        </div>
      ) : <>
        <div className={styles.sheetInfo}>
          <strong>Согласие на проверку</strong>
          <p>Разрешаю Ателье передать ИНН в ФНС для проверки статуса{taxStatus === "ip" && " и сверить ФИО и ОГРНИП с реестром"}.</p>
        </div>
        <Button className={storefront.aboutAuthSubmit} onClick={check}>Разрешить и проверить</Button>
        <div className={storefront.aboutAuthActions}>
          <Button variant="link" onClick={() => open(null)}>Исправить данные</Button>
        </div>
      </>;
      case "failed": return <>
        <p role="alert" className={storefront.aboutAuthError}>{error}</p>
        <Button className={storefront.aboutAuthSubmit} onClick={() => open(null)}>Исправить данные</Button>
        <div className={storefront.aboutAuthActions}>
          <Button variant="link" onClick={() => open("check")}>Повторить проверку</Button>
        </div>
      </>;
      case "verified": return <>
        <div className={styles.confirmed} role="status">
          <CheckCircle2 aria-hidden />
          <div><strong>{statusLabel}</strong><p>ИНН {inn}</p></div>
        </div>
        <Button className={storefront.aboutAuthSubmit} onClick={() => go("payout")}>К выплатам</Button>
      </>;
      case "minor": return <>
        <div className={styles.sheetInfo}>
          <strong>Что можно подтвердить</strong>
          <p>Согласие законного представителя или полную дееспособность. В поддержке подскажут, как передать документы.</p>
        </div>
        {support}
      </>;
      case "help": return <RegistrationHelp onPrivacy={() => open("privacy")} onIssue={() => open("issue")} />;
      case "issue": return <>
        <p>Сверь ФИО и ИНН с документами. Если ты ИП, проверь, что выбрал статус «ИП» и указал действующий ОГРНИП.</p>
        <p>Если ФНС не отвечает, повтори проверку позже.</p>
        {support}
      </>;
      case "review": return <>
        <dl className={styles.summary}>
          <div><dt>Статус</dt><dd>{statusLabel}</dd></div>
          <div><dt>Дата рождения</dt><dd>{birth}</dd></div>
          <div><dt>ИНН</dt><dd>{inn}</dd></div>
          {taxStatus === "ip" && <div><dt>ОГРНИП</dt><dd>{ogrnip}</dd></div>}
          {account.bankBik && <div><dt>БИК</dt><dd>{account.bankBik}</dd></div>}
          <div><dt>Счёт</dt><dd>{account.accountNumber || "•• " + last4}</dd></div>
        </dl>
        <Button className={storefront.aboutAuthSubmit} onClick={() => go("details")}>Изменить данные</Button>
        <div className={storefront.aboutAuthActions}>
          <Button variant="link" onClick={() => go("payout")}>К реквизитам</Button>
        </div>
      </>;
      case "calculation": return <>
        <p>Ты назначаешь цену. Из неё вычитаем себестоимость вещи. Разница — твой доход до налогов. Доставка в расчёт не входит.</p>
        <p>Раз в 7 дней по понедельникам формируем выплаты за оплаченные и доставленные заказы. При возврате сверяем сумму отдельно.</p>
      </>;
      case "offer":
      case "signing":
      case "data":
      case "privacy": return <p className="whitespace-pre-line break-words">{documents[sheet].text}</p>;
      case "code": return (
        <form className={styles.signingForm} noValidate onSubmit={sign}>
          {challenge ? <>
            <SigningCodeField code={code} disabled={pending} error={fieldMessage("signingCode") || error}
              onChange={value => { setCode(value); setFieldError(null); setError(""); }} />
            <Button className={storefront.aboutAuthSubmit} type="submit" loading={pending}>
              {editProfile ? "Подписать и сохранить" : "Подписать договор"}
            </Button>
          </> : pending ? <p role="status">Отправляем СМС на {normalizedPhone}…</p> : alert}
          <div className={storefront.aboutAuthActions}>
            {challenge && remaining > 0 ? <p role="timer">Повторить через {remaining} с</p> :
              <Button type="button" disabled={pending} variant="link" onClick={requestCode}>Отправить код ещё раз</Button>}
          </div>
        </form>
      );
    }
  }

  const title = {
    status: "Как ты работаешь?",
    details: editProfile ? "Измени данные партнёра" : "Проверь данные",
    payout: "Куда переводить заработок?",
    terms: "Договор партнёрства",
    complete: editProfile ? "Данные обновлены" : "Ты в команде!",
  }[stage];
  const navigation = { status: "", details: "Данные партнёра", payout: "Выплаты", terms: "Партнёрство", complete: "" }[stage];
  const step = stages.indexOf(stage);

  return (
    <div className={styles.registration} data-page-surface="registration">
      <div className={styles.container}>
        <main className={styles.surface}>
          <header className={styles.top}>
            {navigation && (
              <Button variant="ghost" size="icon-lg" className={styles.back} onClick={() => go(stages[step - 1])} aria-label="Назад">
                <ChevronLeft aria-hidden />
              </Button>
            )}
            {navigation && <span>{navigation}</span>}
            <Button variant="secondary" size="icon-lg" className={styles.close}
              aria-label={editProfile ? "Закрыть изменение данных" : "Закрыть регистрацию"}
              render={<Link href={stage === "complete" ? completionHref : backHref} />}>
              <X aria-hidden />
            </Button>
          </header>
          {stage === "complete" ? (
            <div className={styles.completion}>
              <div className={styles.ending}>
                <Image src="/partner/registration-complete.svg" width={246} height={235} alt="" unoptimized />
                <h1 ref={heading} tabIndex={-1}>{title}</h1>
                <p>{preview ? "Просмотр завершён. Данные не сохранены."
                  : profile ? "Изменения сохранены в профиле." : "Договор доступен в кабинете партнёра."}</p>
              </div>
              <RegistrationFooter>
                {previewEdit && verified ? (
                  <PrimaryAction className={styles.primary} onClick={() => previewEdit({
                    ...verified.identity, vat: vat || undefined, payoutLast4: partner?.payoutLast4 ?? null, offerAcceptedAt: new Date().toISOString(),
                  })}>Изменить данные партнёра</PrimaryAction>
                ) : (
                  <>
                    <Link href={routes.partnerDocuments}>Мои документы</Link>
                    <Button className={styles.primary} render={<Link href={completionHref} />}>
                      {profile ? completionHref === routes.partnerFinance ? "Вернуться в финансы" : "Вернуться в профиль" : "Открыть кабинет"}
                      <ArrowRight aria-hidden />
                    </Button>
                  </>
                )}
              </RegistrationFooter>
            </div>
          ) : (
            <div className={styles.layout} data-stage={stage} key={stage}>
              <Image className={styles.art} src={"/partner/registration-" + stage + ".svg"} alt="" width={323} height={205} unoptimized />
              <div className={styles.panel}>
                <RegistrationProgress step={step} fraction={progress} />
                <div className={styles.intro}>
                  <h1 ref={heading} tabIndex={-1}>{title}</h1>
                  {stage === "status" && <p>{editProfile
                    ? "Проверь статус. Чтобы сохранить изменения, подпиши документы заново."
                    : "Выбери свой статус для договора и выплат."}</p>}
                </div>
                {!sheetOpen && alert}
                {stage === "status" && (
                  <RegistrationStep footer={<RegistrationFooter>
                    <PrimaryAction className={styles.primary} onClick={() => {
                      if (taxStatus) go("details");
                      else setError("Сначала выбери статус партнёра.");
                    }}>Продолжить</PrimaryAction>
                  </RegistrationFooter>}>
                    <PartnerStatusChoices value={taxStatus} onChange={value => {
                      invalidate(true);
                      setTaxStatus(value);
                    }} />
                    <div className={styles.center}><PlainAction onClick={() => open("status")}>У меня пока нет статуса</PlainAction></div>
                  </RegistrationStep>
                )}
                {stage === "details" && (
                  <RegistrationStep onSubmit={submitDetails} footer={
                    <RegistrationFooter caption={<PlainAction onClick={() => open("help")}>Помощь</PlainAction>}>
                      <PrimaryAction className={styles.primary} type="submit">
                        {verified ? "К выплатам" : taxStatus === "ip" ? "Проверить данные ИП" : "Проверить самозанятость"}
                      </PrimaryAction>
                    </RegistrationFooter>
                  }>
                    <RegistrationCard className={styles.identityCard}>
                      <RegistrationField label="Фамилия, имя и отчество, если есть" name="name" layout="name" editOnBlur
                        autoComplete="name" maxLength={100} placeholder="Введи ФИО" required error={fieldMessage("name")}
                        value={name} onChange={event => { invalidate(true); setName(event.target.value); }} />
                      <RegistrationField label="ИНН" name="inn" layout="number" editOnBlur inputMode="numeric"
                        placeholder="12 цифр" autoComplete="off" required maxLength={12} error={fieldMessage("inn")}
                        value={inn} onChange={event => { invalidate(true); setInn(event.target.value.replace(/\D/g, "")); }} />
                      {taxStatus === "ip" && (
                        <RegistrationField label="ОГРНИП" name="ogrnip" layout="number" editOnBlur inputMode="numeric" autoComplete="off"
                          placeholder="15 цифр" required maxLength={15} error={fieldMessage("ogrnip")}
                          value={ogrnip} onChange={event => { invalidate(true); setOgrnip(event.target.value.replace(/\D/g, "")); }} />
                      )}
                      <RegistrationBirthDate value={birth} error={fieldMessage("birthDate")} onChange={value => { invalidate(true); setBirth(value); }} />
                    </RegistrationCard>
                  </RegistrationStep>
                )}
                {stage === "payout" && (
                  <RegistrationStep onSubmit={savePayout} footer={<RegistrationFooter caption={
                    <PlainAction onClick={() => open("help")}>Помощь</PlainAction>
                  }>
                    <PrimaryAction className={styles.primary} type="submit" disabled={pending}>
                      К условиям договора
                    </PrimaryAction>
                    {editProfile?.payoutLast4 && editProfile.taxStatus === taxStatus && editProfile.name === name && editProfile.inn === inn && <PlainAction onClick={() => {
                      if (account.bankBik || account.accountNumber) invalidate();
                      setAccount(emptyAccount);
                      go("terms");
                    }}>Оставить счёт •• {editProfile.payoutLast4}</PlainAction>}
                  </RegistrationFooter>}>
                    <RegistrationCard className={styles.accountCard}>
                      <div className={styles.recipient}>Получатель <strong>{shortName(name)}</strong></div>
                      <RegistrationField label="БИК банка" name="bankBik" layout="credential" inputMode="numeric" autoComplete="off" required
                        placeholder="9 цифр" value={account.bankBik} error={fieldMessage("bankBik")} disabled={pending}
                        onChange={event => updateAccount("bankBik", event.target.value)} />
                      <RegistrationField label="Номер счёта · 20 цифр" name="accountNumber" layout="credential" inputMode="numeric" autoComplete="off" required
                        placeholder="Не номер карты" value={account.accountNumber} error={fieldMessage("accountNumber")} disabled={pending}
                        onChange={event => updateAccount("accountNumber", event.target.value)} />
                    </RegistrationCard>
                  </RegistrationStep>
                )}
                {stage === "terms" && (
                  <RegistrationStep footer={<RegistrationFooter>
                    <PrimaryAction className={styles.primary} disabled={!normalizedPhone || accepted !== 3 || pending || (needsVat && !vat)}
                      onClick={() => challenge ? open("code") : requestCode()}>
                      {accepted === 3 ? (challenge ? "Ввести код из СМС" : "Получить код по СМС") : accepted === 2 ? "Подтверди ещё один пункт" : "Подтверди условия"}
                    </PrimaryAction>
                  </RegistrationFooter>}>
                    <RegistrationCard appearance="highlight" className={styles.rewardCard}>
                      <div className={styles.rewardTop}>
                        <p>Твоё вознаграждение</p>
                        <PlainAction onClick={() => open("calculation")}>Как рассчитано?</PlainAction>
                      </div>
                      <div className={styles.metric}><strong>Цена − себестоимость</strong></div>
                      <p>Пример за одну вещь. Заказ на 4 000 ₽ при себестоимости 3 600 ₽ принесёт тебе 400 ₽ до налогов. Выплаты раз в 7 дней.</p>
                    </RegistrationCard>
                    <div className={styles.documents}>
                      <button className={styles.row} onClick={() => open("review")}>
                        <RegistrationDetailRow icon={UserRound} title={shortName(name) + " · " + statusLabel} caption={accountLabel} />
                        <ChevronRight aria-hidden />
                      </button>
                      <button className={styles.row} onClick={() => open("offer")}>
                        <RegistrationDetailRow icon={FileText} title={documents.offer.title} /><ChevronRight aria-hidden />
                      </button>
                      <button className={styles.row} onClick={() => open("signing")}>
                        <RegistrationDetailRow icon={ShieldCheck} title={documents.signing.title} /><ChevronRight aria-hidden />
                      </button>
                    </div>
                    {needsVat && (
                      <div className={styles.inlineField}>
                        <label htmlFor="partner-vat">НДС в твоём вознаграждении</label>
                        <select className={styles.vatSelect} id="partner-vat" name="vat" value={vat}
                          aria-describedby="vat-help" disabled={pending} required
                          onChange={event => {
                            invalidate();
                            setVat(event.target.value as PartnerVat | "");
                          }}>
                          <option value="" disabled>Выбери по своим документам</option>
                          {partnerVatOptions.map(value => <option key={value} value={value}>{partnerVatLabels[value]}</option>)}
                        </select>
                        <p id="vat-help" className={styles.vatHint}>
                          {vat === "review" ? "Выплату проверит ателье. Платёжка не будет создана автоматически."
                            : "Если НДС входит в сумму, выбери ставку. Если он начисляется сверху, выбери другой вариант."}
                        </p>
                      </div>
                    )}
                    <RegistrationField label="Телефон для подписи" type="tel" className={styles.phoneInput} name="signingPhone" autoComplete="tel"
                      placeholder="+7 (___) ___-__-__" maxLength={32} required disabled={pending} value={phone}
                      hint={preview ? "СМС не отправляется." : "Пришлём код по СМС. Номер для доставки останется прежним."}
                      error={phone && !normalizedPhone ? "Введи номер с кодом страны" : undefined}
                      onChange={event => {
                        setPhone(event.target.value);
                        setChallenge(null);
                        setCode("");
                        setError("");
                      }} />
                    <div className={styles.consents}>
                      <ConsentField label="Принимаю условия лицензионной оферты для авторов" checked={offer} onChange={setOffer} />
                      <ConsentField label="Принимаю правила электронной подписи" checked={signing} onChange={setSigning} />
                      <ConsentField label="Согласен на" ariaLabel="Согласен на обработку персональных данных" checked={data} onChange={setData}>
                        {" "}<PlainAction onClick={() => open("data")}>обработку персональных данных</PlainAction>
                      </ConsentField>
                    </div>
                  </RegistrationStep>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
      <Drawer open={sheetOpen} onOpenChange={(next, details) => {
        if (busy.current) details.cancel();
        else if (!next) open(null);
      }}>
        <SettingsPopup initialFocus={sheetHeading}>
          <SettingsPanel key={sheet} heading={sheetHeading} title={sheetTitles[sheet]} description={descriptions[sheet]}
            back={(sheet === "privacy" || sheet === "issue") && (
              <Button size="icon" variant="secondary" className={settings.back} aria-label="К помощи" onClick={() => open("help")}>
                <ArrowLeft aria-hidden />
              </Button>
            )}>
            <div className={storefront.aboutAuthForm + " " + styles.sheetBody}>
              {sheetContent()}
            </div>
          </SettingsPanel>
        </SettingsPopup>
      </Drawer>
    </div>
  );
}
