"use client";

import {
  ArrowRight, BriefcaseBusiness, CheckCircle2, ChevronLeft, Clock3, ExternalLink, Eye, EyeOff, FileText,
  LockKeyhole, ReceiptText, RotateCcw, ShieldCheck, UserRound, X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { preload } from "react-dom";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  demoCommissionRate, routes, type PartnerDetails, type PartnerPayoutDetails, type PartnerProfile, type TaxStatus,
  type VerificationMethod,
} from "@/lib/contracts";
import { saveGuestPartnerDraft } from "@/lib/guest-partner-draft";
import {
  formatPartnerAge, partnerAge, partnerDetailsSchema, partnerPasswordMaxLength,
  partnerPasswordMinLength, payoutDetailsSchema,
} from "@/lib/partner-account";
import { documents, type DocumentId } from "@/lib/partner-documents";
import { cn } from "@/lib/utils";
import {
  ConsentField, DemoDocument, PartnerSheet, PlainAction, PrimaryAction,
  SelfEmployment, SelfEmploymentApply, TaxCalculation,
} from "./partner-ui";
import {
  birthDateToIso, PartnerStatusChoices, RegistrationBirthDate, RegistrationCard, RegistrationDetailRow,
  RegistrationField, RegistrationFooter, RegistrationNote, RegistrationProgress, RegistrationStep,
  VerificationChoices, partnerStatusOptions,
} from "./registration-ui";
import styles from "./registration.module.css";

type Stage = "status" | "verification" | "details" | "account" | "payout" | "terms" | "complete";
type DemoTaxDetails = { inn: string; ogrnip: string };
type FieldName = keyof PartnerDetails | keyof PartnerPayoutDetails | "demo-inn" | "demo-ogrnip" | "signingCode";
type FieldError = { field: FieldName; message: string };
type Sheet = Exclude<DocumentId, "parentalConsent" | "cookies"> | "calculation"
  | "parent" | "minorIp" | "self" | "selfApply" | "receipts" | "method" | "signingCode";
const sheetTitles: Record<Exclude<Sheet, DocumentId>, string> = {
  calculation: "Как рассчитан доход?",
  parent: "Согласие родителя",
  minorIp: "ИП до 18 лет",
  self: "Самозанятость",
  selfApply: "Оформление самозанятости",
  receipts: "Автоматические чеки",
  method: "Способ подтверждения",
  signingCode: "Подтверди кодом",
};
const demoSigningCode = "246810";
const demoTaxDefaults: DemoTaxDetails = { inn: "770123456703", ogrnip: "326774600012345" };
const emptyPayoutDetails: PartnerPayoutDetails = { bankBik: "", accountNumber: "" };
const personalDetailsSchema = partnerDetailsSchema.pick({ name: true, birthDate: true });
const verificationActions: Record<VerificationMethod, string> = {
  bank: "Продолжить через банк",
  gosuslugi: "Продолжить через Госуслуги",
  support: "Продолжить через поддержку",
};
const examplePrice = 4000;
const rubles = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 0 });

function fieldProgress(value: string, fullLength: number) {
  return Math.min(1, value.trim().length / fullLength);
}

export function PartnerRegistration({ backHref, withDraft }: { backHref: string; withDraft: boolean }) {
  const router = useRouter();
  preload("/ui-kit/InterVariable.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });

  const [stage, setStage] = useState<Stage>("status");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [taxStatus, setTaxStatus] = useState<TaxStatus | null>(null);
  const [method, setMethod] = useState<VerificationMethod>("bank");
  const [methodDraft, setMethodDraft] = useState<VerificationMethod>("bank");
  const [draft, setDraft] = useState<PartnerDetails>({ name: "", email: "", birthDate: "", password: "" });
  const [birthDateText, setBirthDateText] = useState("");
  const [demoTaxDetails, setDemoTaxDetails] = useState(demoTaxDefaults);
  const [identity, setIdentity] = useState<PartnerDetails | null>(null);
  const [offerConsent, setOfferConsent] = useState(false);
  const [dataConsent, setDataConsent] = useState(false);
  const [parentConsent, setParentConsent] = useState(false);
  const [selfEmployedVerified, setSelfEmployedVerified] = useState(false);
  const [payoutDetails, setPayoutDetails] = useState(emptyPayoutDetails);
  const [demoReceipts, setDemoReceipts] = useState(false);
  const [code, setCode] = useState("");
  const [partner, setPartner] = useState<PartnerProfile | null>(null);
  const [draftResult, setDraftResult] = useState<"saved" | "retry">();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [methodConfirmed, setMethodConfirmed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const payoutAction = useRef<HTMLButtonElement>(null);
  const previousStage = useRef<Stage>(stage);
  const activationInFlight = useRef(false);
  const cabinetHref = draftResult === "retry" ? routes.partnerSaveDraft : routes.partner;
  const age = identity ? partnerAge(identity.birthDate) : null;
  const currentStatus = taxStatus === null ? null : partnerStatusOptions[taxStatus];
  const isSigning = sheet === "signingCode";
  const needsDemoReceipts = taxStatus === "self" && !demoReceipts;
  const payoutEntered = Boolean(payoutDetails.bankBik || payoutDetails.accountNumber);
  const canSign = Boolean(identity && currentStatus && age !== null && offerConsent && dataConsent
    && (age >= 18 || parentConsent) && (taxStatus !== "self" || selfEmployedVerified));
  const dataProgress = {
    status: 0,
    verification: .12 + .08 * Number(methodConfirmed),
    details: .22 + .13 * (fieldProgress(draft.name, 12) + fieldProgress(birthDateText.replace(/\D/g, ""), 8)),
    account: .5 + .12 * (fieldProgress(draft.email, 15) + fieldProgress(draft.password, partnerPasswordMinLength)),
    payout: .76 + .08 * (fieldProgress(payoutDetails.bankBik, 9) + fieldProgress(payoutDetails.accountNumber, 20))
      + .04 * Number(demoReceipts),
    terms: 1,
    complete: 1,
  }[stage];
  const requiredConsents = age !== null && age < 18
    ? [offerConsent, dataConsent, parentConsent]
    : [offerConsent, dataConsent];
  const progressStep = isSigning ? 2 : stage === "terms" ? 1 : 0;
  const progressFraction = isSigning ? .15 + .75 * fieldProgress(code, 6)
    : stage === "terms" ? .15 + .8 * requiredConsents.filter(Boolean).length / requiredConsents.length
    : dataProgress;

  useEffect(() => {
    if (!withDraft) return;
    let active = true;
    void api.session().then(({ partner }) => {
      if (active && partner && !activationInFlight.current) router.replace(routes.partnerSaveDraft);
    }).catch(() => {});
    return () => { active = false; };
  }, [router, withDraft]);

  useEffect(() => {
    if (previousStage.current === stage) return;
    previousStage.current = stage;
    heading.current?.focus({ preventScroll: true });
  }, [stage]);

  function goTo(next: Stage) {
    setError("");
    setFieldError(null);
    setShowPassword(false);
    setStage(next);
  }

  function goBack() {
    if (stage === "verification") goTo("status");
    if (stage === "details") goTo(taxStatus === "ip" ? "verification" : "status");
    if (stage === "account") goTo("details");
    if (stage === "payout") goTo("account");
    if (stage === "terms") goTo("payout");
  }

  function openSheet(next: Sheet) {
    setError("");
    if (next === "signingCode") setFieldError(null);
    if (next === "method") setMethodDraft(method);
    setSheet(next);
  }

  function closeSheet() {
    if (activationInFlight.current) return;
    setSheet(null);
    setError("");
    if (fieldError?.field === "signingCode") setFieldError(null);
  }

  function chooseStatus(status: TaxStatus) {
    if (status === taxStatus) return;
    setTaxStatus(status);
    setOfferConsent(false);
    setSelfEmployedVerified(false);
    setPayoutDetails(emptyPayoutDetails);
    setDemoReceipts(false);
    setMethodConfirmed(false);
    setCode("");
  }

  function updateField(field: keyof PartnerDetails, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }));
    if (fieldError?.field === field) setFieldError(null);
  }

  function updateDemoTaxField(field: keyof DemoTaxDetails, value: string) {
    setDemoTaxDetails((previous) => ({ ...previous, [field]: value.replace(/[^0-9]/g, "") }));
    setOfferConsent(false);
    setPayoutDetails(emptyPayoutDetails);
    if (taxStatus === "self") {
      setSelfEmployedVerified(false);
      setDemoReceipts(false);
    }
    setCode("");
    setError("");
    if (fieldError?.field === `demo-${field}`) setFieldError(null);
  }

  function showFieldError(form: HTMLFormElement, field: FieldName, message: string) {
    setFieldError({ field, message });
    const input = form.elements.namedItem(field);
    if (input instanceof HTMLElement) input.focus();
  }

  function fieldMessage(field: FieldName) {
    return fieldError?.field === field ? fieldError.message : undefined;
  }

  function savePersonalDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const birthDate = birthDateToIso(birthDateText);
    const result = personalDetailsSchema.safeParse({
      name: form.get("name"),
      birthDate: birthDate ?? "",
    });
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue.path[0] === "birthDate" ? "birthDate" : "name";
      const message = field === "birthDate" && birthDate === null
        ? "Введи дату рождения в формате ДД.ММ.ГГГГ."
        : issue.message;
      showFieldError(event.currentTarget, field, message);
      return;
    }

    if (taxStatus !== "person" && demoTaxDetails.inn.length !== 12) {
      showFieldError(event.currentTarget, "demo-inn", "Введи ИНН из 12 цифр.");
      return;
    }

    if (taxStatus === "ip" && demoTaxDetails.ogrnip.length !== 15) {
      showFieldError(event.currentTarget, "demo-ogrnip", "Введи ОГРНИП из 15 цифр.");
      return;
    }

    if (taxStatus === "ip" && partnerAge(result.data.birthDate) < 18) {
      openSheet("minorIp");
      return;
    }

    setDraft((previous) => ({ ...previous, ...result.data }));
    goTo("account");
  }

  function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = partnerDetailsSchema.safeParse({
      name: draft.name,
      birthDate: draft.birthDate,
      email: form.get("email"),
      password: form.get("password"),
    });
    if (!result.success) {
      const issue = result.error.issues[0];
      showFieldError(event.currentTarget, issue.path[0] === "password" ? "password" : "email", issue.message);
      return;
    }

    const next = result.data;
    const changedIdentity = identity !== null
      && (next.name !== identity.name || next.birthDate !== identity.birthDate || next.email !== identity.email);
    if (changedIdentity) {
      setOfferConsent(false);
      setDataConsent(false);
      setParentConsent(false);
      setPayoutDetails(emptyPayoutDetails);
      if (taxStatus === "self") {
        setSelfEmployedVerified(false);
        setDemoReceipts(false);
      }
      setCode("");
    }
    setDraft(next);
    setIdentity(next);

    setShowPassword(false);
    if (taxStatus === "self" && (!selfEmployedVerified || changedIdentity)) {
      openSheet("self");
    } else {
      setMethodConfirmed(true);
      goTo("payout");
    }
  }

  function confirmSelfEmployment() {
    setSelfEmployedVerified(true);
    closeSheet();
    if (stage === "account") {
      setMethodConfirmed(true);
      goTo("payout");
    }
  }

  function updatePayoutField(field: keyof PartnerPayoutDetails, value: string) {
    setPayoutDetails((previous) => ({ ...previous, [field]: value.replace(/\s/g, "").slice(0, 21) }));
    if (fieldError?.field === field) setFieldError(null);
  }

  function savePayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (payoutEntered) {
      const result = payoutDetailsSchema.safeParse(payoutDetails);
      if (!result.success) {
        const issue = result.error.issues[0];
        showFieldError(event.currentTarget, issue.path[0] === "accountNumber" ? "accountNumber" : "bankBik", issue.message);
        return;
      }
    }
    if (needsDemoReceipts) openSheet("receipts");
    else goTo("terms");
  }

  async function sign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stage !== "terms" || sheet !== "signingCode" || !taxStatus || !identity || !canSign || activationInFlight.current) return;
    if (code !== demoSigningCode) {
      showFieldError(event.currentTarget, "signingCode", code.length < 6
        ? "Введи код из шести цифр."
        : "Проверь код. В демо используется 246810.");
      return;
    }
    activationInFlight.current = true;
    setPending(true);
    setError("");
    try {
      const { partner } = await api.activate({
        ...identity, verificationMethod: method, taxStatus,
        offerConsent, dataConsent, parentConsent, selfEmployedVerified,
        ...(payoutEntered ? { payoutDetails } : {}),
      });
      if (withDraft) {
        await saveGuestPartnerDraft().then((item) => {
          if (item) setDraftResult("saved");
        }).catch(() => setDraftResult("retry"));
      }
      setPartner(partner);
      setSheet(null);
      setCode("");
      setDraft((previous) => ({ ...previous, password: "" }));
      setPayoutDetails(emptyPayoutDetails);
      setIdentity(null);
      goTo("complete");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      activationInFlight.current = false;
      setPending(false);
    }
  }

  function sheetContent(): ReactNode {
    switch (sheet) {
      case "calculation": return <TaxCalculation />;
      case "offer":
      case "signing":
      case "data":
      case "privacy": return <DemoDocument document={sheet} />;
      case "parent": return (
        <>
          <p>В рабочем сервисе родитель получит отдельную ссылку, подтвердит личность и подпишет согласие.</p>
          <PrimaryAction onClick={() => { setParentConsent(true); closeSheet(); }}>Смоделировать согласие родителя</PrimaryAction>
        </>
      );
      case "minorIp": return (
        <>
          <p>Для ИП до 18 лет нужна отдельная проверка документов. В пилоте доступны физическое лицо и самозанятость.</p>
          <PrimaryAction onClick={() => { closeSheet(); goTo("status"); }}>Выбрать другой статус</PrimaryAction>
        </>
      );
      case "self": return (
        <SelfEmployment openNew={() => openSheet("selfApply")} confirm={confirmSelfEmployment} />
      );
      case "selfApply": return (
        <SelfEmploymentApply
          confirm={confirmSelfEmployment}
          cancel={() => { chooseStatus("person"); closeSheet(); goTo("details"); }}
        />
      );
      case "receipts": return (
        <>
          <p>После выплаты самозанятый формирует чек. Здесь можно проверить сценарий подключения.</p>
          <ol className={styles.receiptSteps}>
            <li>Открыть «Мой налог».</li>
            <li>Разрешить сервису формировать чеки.</li>
            <li>Вернуться в Garment Buro.</li>
          </ol>
          <PrimaryAction onClick={() => { setDemoReceipts(true); closeSheet(); }}>Подтвердить в демо</PrimaryAction>
        </>
      );
      case "method": return <VerificationChoices value={methodDraft} onChange={setMethodDraft} />;
      case "signingCode": return (
        <form className={styles.signingForm} noValidate onSubmit={sign}>
          <p>Введи тестовый код. Для этой подписи используем код <strong>{demoSigningCode}</strong>.</p>
          <RegistrationField
            label="Код из шести цифр" name="signingCode" inputMode="numeric" autoComplete="one-time-code"
            className={styles.codeInput} placeholder="••••••" maxLength={6} required
            value={code} disabled={pending} error={fieldMessage("signingCode")}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, ""));
              setFieldError(null);
              setError("");
            }}
          />
          {error && <p className={styles.error} role="alert">{error}</p>}
          <PrimaryAction className={styles.primary} type="submit" disabled={pending}>
            {pending ? "Подписываем…" : "Подписать договор"}
          </PrimaryAction>
        </form>
      );
      default: return null;
    }
  }

  const title = sheet === null ? null : sheet in documents
    ? documents[sheet as DocumentId].title
    : sheetTitles[sheet as Exclude<Sheet, DocumentId>];
  const stageCopy = {
    status: { title: "Стать партнёром", description: "Оформи партнёрство и получай вознаграждение за свои вещи." },
    verification: { title: "Подтверди своё ИП", description: "Выбери способ подтверждения. Заполнишь данные на следующем шаге.", navigation: "Данные ИП" },
    details: {
      title: currentStatus?.detailsTitle, description: currentStatus?.detailsDescription,
      navigation: taxStatus === "ip" ? "Данные ИП" : taxStatus === "self" ? "Данные самозанятого" : "Данные партнёра",
    },
    account: {
      title: "Настрой вход в кабинет",
      description: "Укажи почту и придумай пароль. Они понадобятся при следующем входе.",
      navigation: "Данные для входа",
    },
    payout: {
      title: taxStatus === "self" ? "Счёт и чеки" : "Счёт для выплат",
      description: "Используй вымышленные реквизиты. Если счёт добавишь позже, оставь оба поля пустыми.",
    },
    terms: { title: "Условия партнёрства", description: "Главное перед подписанием.", navigation: "Условия партнёрства" },
    complete: {
      title: <>Всё готово<br />к продажам</>,
      description: <>Партнёрство оформлено.<br />Товары, продажи и вознаграждение — в твоём кабинете.</>,
    },
  }[stage];

  return (
    <div className={styles.registration} data-page-surface="registration">
      <div className={styles.container}>
        <main className={styles.surface}>
          <header className={styles.top}>
            {stage !== "status" && stage !== "complete" && (
              <Button variant="ghost" size="icon-lg" className={styles.back} onClick={goBack} aria-label="Назад">
                <ChevronLeft aria-hidden="true" />
              </Button>
            )}
            {stageCopy.navigation && <span>{isSigning ? "Подписание договора" : stageCopy.navigation}</span>}
            <Button
              variant="secondary" size="icon-lg" className={styles.close} aria-label="Закрыть регистрацию"
              render={<Link href={stage === "complete" ? cabinetHref : backHref} />}
            ><X aria-hidden="true" /></Button>
          </header>
          {stage !== "status" && stage !== "complete" && (
            <RegistrationProgress step={progressStep} fraction={progressFraction} />
          )}
          <div className={styles.layout} data-stage={stage} data-tax-status={taxStatus ?? undefined}>
            <div className={styles.intro}>
              {stage === "complete" && (
                <div className={styles.completeGraphicFrame} aria-hidden="true">
                  <div className={styles.completeGraphic}>
                    <Image src="/partner/registration-tag.svg" alt="" width={80} height={82} unoptimized />
                    <Image src="/partner/registration-tag-rays.svg" alt="" width={40} height={33} unoptimized />
                  </div>
                </div>
              )}
              <h1 ref={heading} tabIndex={-1}>{stageCopy.title}</h1>
              <p>{stageCopy.description}</p>
            </div>
            {stage === "status" && (
              <RegistrationStep footer={
                <RegistrationFooter caption={<>Договор подпишешь перед открытием продаж · <Link href={withDraft ? routes.partnerDraftLogin : routes.partnerLogin}>Уже есть кабинет</Link></>}>
                  <PrimaryAction className={styles.primary} disabled={!taxStatus} onClick={() => goTo(taxStatus === "ip" ? "verification" : "details")}>Продолжить</PrimaryAction>
                </RegistrationFooter>
              }>
                <PartnerStatusChoices value={taxStatus} onChange={chooseStatus} />
                <div className={styles.statusNote}>
                  <RegistrationNote icon={ShieldCheck}>Подтверди данные один раз.<br />При возврате данные сохранятся.</RegistrationNote>
                </div>
              </RegistrationStep>
            )}
            {stage === "verification" && (
              <RegistrationStep footer={
                <RegistrationFooter caption={<PlainAction onClick={() => openSheet("method")}>Другой способ подтверждения</PlainAction>}>
                  <PrimaryAction className={styles.primary} onClick={() => { setMethodConfirmed(true); goTo("details"); }}>
                    {verificationActions[method]}
                  </PrimaryAction>
                </RegistrationFooter>
              }>
                <span className={styles.statusChip}><BriefcaseBusiness aria-hidden="true" /> Твой статус — ИП</span>
                <RegistrationCard className={styles.detailCard}>
                  <RegistrationDetailRow
                    icon={UserRound} title="Профиль и ИП — за один вход"
                    caption="Для договора проверим данные и создадим профиль в демо."
                  />
                  <RegistrationDetailRow
                    icon={FileText} title="Данные можно проверить и изменить"
                    caption="ФИО, ИНН и ОГРНИП будут в одной карточке."
                  />
                </RegistrationCard>
                <div className={styles.verificationNote}>
                  <RegistrationNote icon={LockKeyhole}>В демо подтверждение проходит здесь. Используй тестовые данные.</RegistrationNote>
                </div>
              </RegistrationStep>
            )}
            {stage === "details" && currentStatus && (
              <RegistrationStep onSubmit={savePersonalDetails} footer={
                <RegistrationFooter>
                  <PrimaryAction className={styles.primary} type="submit">К данным для входа</PrimaryAction>
                </RegistrationFooter>
              }>
                <RegistrationCard className={styles.identityCard}>
                  {taxStatus === "ip" && <h2>Твоё ИП</h2>}
                  <RegistrationField
                    label="Фамилия, имя и отчество" name="name" layout="name" editOnBlur
                    autoComplete="name" maxLength={100} placeholder="Введи ФИО" required
                    error={fieldMessage("name")}
                    value={draft.name} onChange={(event) => updateField("name", event.target.value)}
                  />
                  {taxStatus !== "person" && (
                    <RegistrationField
                      label="Тестовый ИНН" name="demo-inn" layout="number"
                      editOnBlur inputMode="numeric" autoComplete="off"
                      required maxLength={12} error={fieldMessage("demo-inn")}
                      value={demoTaxDetails.inn} onChange={(event) => updateDemoTaxField("inn", event.target.value)}
                    />
                  )}
                  {taxStatus === "ip" && (
                    <RegistrationField
                      label="Тестовый ОГРНИП" name="demo-ogrnip" layout="number" editOnBlur inputMode="numeric" autoComplete="off"
                      required maxLength={15} error={fieldMessage("demo-ogrnip")}
                      value={demoTaxDetails.ogrnip} onChange={(event) => updateDemoTaxField("ogrnip", event.target.value)}
                    />
                  )}
                  <RegistrationBirthDate
                    value={birthDateText} error={fieldMessage("birthDate")} onChange={(value) => {
                      setBirthDateText(value);
                      if (fieldError?.field === "birthDate") setFieldError(null);
                    }}
                  />
                </RegistrationCard>
                {taxStatus !== "ip" && (
                  <RegistrationCard className={styles.detailCard}>
                    {taxStatus === "self" && (
                      <RegistrationDetailRow
                        icon={selfEmployedVerified ? CheckCircle2 : ShieldCheck}
                        title={selfEmployedVerified ? "Самозанятость подтверждена" : "Подтверди самозанятость"}
                        caption={selfEmployedVerified ? "Статус проверен в демо по тестовому ИНН." : "Проверим статус по тестовому ИНН."}
                        success={selfEmployedVerified}
                      >
                        {!selfEmployedVerified && <PlainAction onClick={() => openSheet("self")}>Подтвердить статус</PlainAction>}
                      </RegistrationDetailRow>
                    )}
                    <RegistrationDetailRow
                      icon={methodConfirmed ? CheckCircle2 : ShieldCheck}
                      title={methodConfirmed ? "Способ подтверждения выбран" : "Подтверди личность"}
                      caption={methodConfirmed ? verificationActions[method] + " · демо" : "Нужно для договора и выплат."}
                      success={methodConfirmed}
                    >
                      <Button type="button" variant="secondary" className={styles.detailAction} onClick={() => openSheet("method")}>
                        {methodConfirmed ? "Изменить способ" : "Способ подтверждения"}
                      </Button>
                    </RegistrationDetailRow>
                  </RegistrationCard>
                )}
              </RegistrationStep>
            )}
            {stage === "account" && (
              <RegistrationStep onSubmit={saveAccount} footer={
                <RegistrationFooter>
                  <PrimaryAction className={styles.primary} type="submit">
                    {taxStatus === "self" ? "К счёту и чекам" : "К реквизитам для выплат"}
                  </PrimaryAction>
                </RegistrationFooter>
              }>
                <RegistrationCard className={styles.accountCard}>
                  <RegistrationField
                    label="Электронная почта" name="email" type="email" layout="credential" autoComplete="username"
                    autoCapitalize="none" spellCheck={false} maxLength={254} placeholder="name@example.com" required
                    error={fieldMessage("email")}
                    value={draft.email} onChange={(event) => updateField("email", event.target.value)}
                  />
                  <RegistrationField
                    label="Пароль" name="password" type={showPassword ? "text" : "password"} layout="credential"
                    autoComplete="new-password" autoCapitalize="none" spellCheck={false} required
                    minLength={partnerPasswordMinLength} maxLength={partnerPasswordMaxLength}
                    hint={`Минимум ${partnerPasswordMinLength} символов`}
                    error={fieldMessage("password")}
                    value={draft.password} onChange={(event) => updateField("password", event.target.value)}
                    suffix={
                      <button
                        type="button" className={styles.fieldSuffix}
                        aria-label="Показать пароль" aria-pressed={showPassword}
                        onClick={() => setShowPassword((visible) => !visible)}
                      >
                        {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                      </button>
                    }
                  />
                </RegistrationCard>
                <RegistrationNote icon={LockKeyhole}>Для демо используй тестовые данные.</RegistrationNote>
              </RegistrationStep>
            )}
            {stage === "payout" && identity && (
              <RegistrationStep onSubmit={savePayout} footer={
                <RegistrationFooter>
                  <PrimaryAction ref={payoutAction} className={styles.primary} type="submit">
                    {needsDemoReceipts ? "Подключить чеки" : "К условиям партнёрства"}
                  </PrimaryAction>
                </RegistrationFooter>
              }>
                <RegistrationCard className={styles.accountCard}>
                  <RegistrationField
                    label="БИК банка" name="bankBik" layout="credential" inputMode="numeric" autoComplete="off"
                    placeholder="9 цифр" value={payoutDetails.bankBik} error={fieldMessage("bankBik")}
                    onChange={(event) => updatePayoutField("bankBik", event.target.value)}
                  />
                  <RegistrationField
                    label="Номер счёта" name="accountNumber" layout="credential" inputMode="numeric" autoComplete="off"
                    placeholder="20 цифр" value={payoutDetails.accountNumber} error={fieldMessage("accountNumber")}
                    onChange={(event) => updatePayoutField("accountNumber", event.target.value)}
                  />
                </RegistrationCard>
                {taxStatus === "self" && (
                  <RegistrationCard className={styles.receiptsCard}>
                    <RegistrationDetailRow
                      title="Автоматические чеки" icon={demoReceipts ? CheckCircle2 : ReceiptText} success={demoReceipts}
                      caption={demoReceipts ? "Подключение чеков проверено в демо." : "В демо проверим подключение через «Мой налог»."}
                    />
                    {demoReceipts && (
                      <PlainAction onClick={() => { setDemoReceipts(false); payoutAction.current?.focus(); }}>
                        Сбросить демо-подключение
                      </PlainAction>
                    )}
                  </RegistrationCard>
                )}
              </RegistrationStep>
            )}
            {stage === "terms" && identity && age !== null && currentStatus && (
              <RegistrationStep footer={
                <RegistrationFooter>
                  <div className={styles.consents}>
                    <ConsentField label="Принимаю" ariaLabel="Принимаю партнёрскую оферту и условия электронного подписания" checked={offerConsent} onChange={setOfferConsent}>
                      {" "}<PlainAction onClick={() => openSheet("offer")}>партнёрскую оферту</PlainAction>
                      {" и "}<PlainAction onClick={() => openSheet("signing")}>условия электронного подписания</PlainAction>.
                    </ConsentField>
                    <ConsentField label="Согласен на" ariaLabel="Согласен на обработку персональных данных" checked={dataConsent} onChange={setDataConsent}>
                      {" "}<PlainAction onClick={() => openSheet("data")}>обработку персональных данных</PlainAction>.
                      {" "}<PlainAction onClick={() => openSheet("privacy")}>Политика конфиденциальности</PlainAction>.
                    </ConsentField>
                  </div>
                  <PrimaryAction className={styles.primary} disabled={!canSign || pending} onClick={() => openSheet("signingCode")}>
                    Получить код для подписи
                  </PrimaryAction>
                </RegistrationFooter>
              }>
                {taxStatus === "self" && (
                  <RegistrationCard className={styles.termsSelfSummary}>
                    <strong>{identity.name}</strong>
                    <p>Тестовый ИНН {demoTaxDetails.inn}{payoutEntered && ` · счёт •• ${payoutDetails.accountNumber.slice(-4)}`}</p>
                    <RegistrationNote icon={CheckCircle2} success>
                      {demoReceipts ? "Самозанятость и чеки проверены в демо" : "Самозанятость проверена в демо"}
                    </RegistrationNote>
                  </RegistrationCard>
                )}
                {taxStatus === "person" && (
                  <RegistrationCard className={styles.summary}>
                    <h2>{currentStatus.title}</h2>
                    <IdentitySummary identity={identity} age={age} />
                  </RegistrationCard>
                )}
                {age < 18 && (
                  <RegistrationCard>
                    <h2>Согласие родителя</h2>
                    {parentConsent
                      ? <RegistrationNote icon={CheckCircle2} success>Согласие получено в демо</RegistrationNote>
                      : <><p>До 18 лет нужно согласие законного представителя.</p><PlainAction onClick={() => openSheet("parent")}>Пригласить родителя</PlainAction></>}
                  </RegistrationCard>
                )}
                <RegistrationCard appearance="highlight" className={styles.rewardCard}>
                  <div className={styles.rewardTop}>
                    <p>Твоё вознаграждение</p>
                    {taxStatus === "self" && <PlainAction onClick={() => openSheet("calculation")}>Как рассчитано?</PlainAction>}
                  </div>
                  <div className={styles.metric}><strong>{demoCommissionRate * 100}%</strong> от цены вещи</div>
                  <p>Вещь {rubles.format(examplePrice)} → тебе {rubles.format(examplePrice * demoCommissionRate)} до налогов</p>
                </RegistrationCard>
                <RegistrationCard appearance="muted" className={styles.termsNotes}>
                  <RegistrationDetailRow icon={Clock3} title="После оплаты заказа" caption="Вознаграждение начисляется в демо." />
                  <RegistrationDetailRow icon={RotateCcw} title="При возврате заказа" caption="Правила указаны в партнёрской оферте." />
                  {taxStatus !== "self" && <PlainAction onClick={() => openSheet("calculation")}>Как рассчитывается сумма после налогов?</PlainAction>}
                </RegistrationCard>
                <Button variant="outline" className={styles.documentButton} onClick={() => openSheet("offer")}>
                  <FileText aria-hidden="true" /> Договор партнёрства <ExternalLink aria-hidden="true" />
                </Button>
              </RegistrationStep>
            )}
            {stage === "complete" && partner && (
              <RegistrationStep footer={
                <RegistrationFooter caption={<Link href={routes.partnerDocuments}>Мои документы</Link>}>
                  <Button className={styles.primary} render={<Link href={cabinetHref} />}>
                    Открыть кабинет <ArrowRight aria-hidden="true" />
                  </Button>
                </RegistrationFooter>
              }>
                <ul className={styles.completedItems}>
                  <li><RegistrationNote icon={CheckCircle2} success>Аккаунт партнёра активирован</RegistrationNote></li>
                  <li><RegistrationNote icon={CheckCircle2} success>Договор подписан в демо и сохранён</RegistrationNote></li>
                  {draftResult === "saved" && <li><RegistrationNote icon={CheckCircle2} success>Вещь сохранена в черновиках</RegistrationNote></li>}
                  {draftResult === "retry" && <li><p role="status">Черновик можно досохранить в кабинете.</p></li>}
                  {partner.selfEmployedVerified && <li><RegistrationNote icon={CheckCircle2} success>Самозанятость подтверждена в демо</RegistrationNote></li>}
                  {demoReceipts && <li><RegistrationNote icon={CheckCircle2} success>Подключение чеков проверено в демо</RegistrationNote></li>}
                  {partner.payoutLast4 && (
                    <li><RegistrationNote icon={CheckCircle2} success>Тестовый счёт •• {partner.payoutLast4} подключён</RegistrationNote></li>
                  )}
                </ul>
              </RegistrationStep>
            )}
          </div>
        </main>
      </div>
      <PartnerSheet
        title={title} onClose={closeSheet} desktopCentered
        className={cn(styles.sheet, isSigning && styles.signingSheet)}
        showBar={isSigning || sheet === "method"} eyebrow={isSigning ? "3. Подпись договора" : undefined}
        footer={sheet === "method" && (
          <PrimaryAction
            className={styles.primary}
            onClick={() => { setMethod(methodDraft); setMethodConfirmed(true); closeSheet(); }}
          >
            Подтвердить в демо
          </PrimaryAction>
        )}
      >
        {sheetContent()}
      </PartnerSheet>
    </div>
  );
}

function IdentitySummary({ identity, age }: { identity: PartnerDetails; age: number | null }) {
  return (
    <div className={styles.identity}>
      <strong>{identity.name}</strong>
      <span>{age !== null && formatPartnerAge(age) + " · "}{identity.email}</span>
    </div>
  );
}
