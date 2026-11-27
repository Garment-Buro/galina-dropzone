"use client";

import { Check, ChevronRight, Landmark, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  routes, type PartnerDetails, type TaxStatus, type VerificationMethod,
} from "@/lib/contracts";
import {
  formatPartnerAge, partnerAge, partnerDetailsSchema, partnerPasswordMaxLength,
  partnerPasswordMinLength, partnerToday,
} from "@/lib/partner-account";
import { documents, type DocumentId } from "@/lib/partner-documents";
import {
  AccountField, ConsentField, DemoDocument, PartnerHeader, PartnerSheet, PlainAction, PrimaryAction,
  SelfEmployment, SelfEmploymentApply, TaxCalculation, TaxOptions,
} from "./partner-ui";
import styles from "./partner.module.css";

type Sheet = Exclude<DocumentId, "parentalConsent" | "cookies"> | "calculation"
  | "parent" | "minorIp" | "self" | "selfApply";
const sheetTitles: Record<Exclude<Sheet, DocumentId>, string> = {
  calculation: "Как рассчитан доход?",
  parent: "Согласие родителя",
  minorIp: "ИП до 18 лет",
  self: "Самозанятость",
  selfApply: "Оформление самозанятости",
};
const verificationNames: Record<VerificationMethod, string> = {
  bank: "банк",
  gosuslugi: "Госуслуги",
  support: "поддержку",
};
const benefits = ["Вход по электронной почте", "Короткая анкета", "С налогами поможем"];
const steps = {
  welcome: { label: "Способ подтверждения", number: "01", progress: "33.33%" },
  details: { label: "Данные партнёра", number: "02", progress: "66.67%" },
  activation: { label: "Активация аккаунта", number: "03", progress: "100%" },
};
type Step = keyof typeof steps;
const stepOrder: Step[] = ["welcome", "details", "activation"];

export function PartnerRegistration() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("welcome");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [method, setMethod] = useState<VerificationMethod | null>(null);
  const [draft, setDraft] = useState<PartnerDetails>({ name: "", email: "", birthDate: "", password: "" });
  const [identity, setIdentity] = useState<PartnerDetails | null>(null);
  const [taxStatus, setTaxStatus] = useState<TaxStatus>("person");
  const [offerConsent, setOfferConsent] = useState(false);
  const [dataConsent, setDataConsent] = useState(false);
  const [parentConsent, setParentConsent] = useState(false);
  const [selfEmployedVerified, setSelfEmployedVerified] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef<Step>(step);
  const age = identity ? partnerAge(identity.birthDate) : null;
  const available: Record<Step, boolean> = {
    welcome: true,
    details: method !== null,
    activation: identity !== null && draft === identity,
  };

  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);

  function goTo(next: Step) {
    setError("");
    setStep(next);
  }

  function openSheet(next: Sheet) {
    setError("");
    setSheet(next);
  }

  function closeSheet() {
    if (pending) return;
    setSheet(null);
    setError("");
  }

  function chooseMethod(next: VerificationMethod) {
    setMethod(next);
    goTo("details");
  }

  function updateField(field: keyof PartnerDetails, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }));
    setError("");
  }

  function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = partnerDetailsSchema.safeParse({
      name: form.get("name"), birthDate: form.get("birthDate"), email: form.get("email"), password: form.get("password"),
    });
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }
    const next = result.data;
    if (!identity || next.name !== identity.name || next.birthDate !== identity.birthDate || next.email !== identity.email) {
      setTaxStatus("person");
      setOfferConsent(false);
      setDataConsent(false);
      setParentConsent(false);
      setSelfEmployedVerified(false);
    }
    setDraft(next);
    setIdentity(next);
    goTo("activation");
  }

  function chooseTax(status: TaxStatus) {
    setTaxStatus(status);
    setOfferConsent(false);
    setError("");
  }

  function confirmSelf() {
    setSelfEmployedVerified(true);
    closeSheet();
  }

  const canActivate = Boolean(identity && age !== null && offerConsent && dataConsent
    && (age >= 18 || parentConsent)
    && (taxStatus !== "self" || selfEmployedVerified));

  async function activate() {
    if (step !== "activation" || !method || !identity || !canActivate || pending) return;
    setPending(true);
    setError("");
    try {
      await api.activate({
        ...identity, verificationMethod: method, taxStatus,
        offerConsent, dataConsent, parentConsent, selfEmployedVerified,
      });
      router.replace(routes.partner);
    } catch (reason) {
      setError((reason as Error).message);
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
      case "minorIp": return <p>Для ИП до 18 лет нужна отдельная проверка дееспособности и документов. В демо доступны физлицо и самозанятость.</p>;
      case "self": return <SelfEmployment openNew={() => openSheet("selfApply")} confirm={confirmSelf} />;
      case "selfApply": return <SelfEmploymentApply confirm={confirmSelf} cancel={() => { chooseTax("person"); closeSheet(); }} />;
      default: return null;
    }
  }

  const title = sheet === null ? null : sheet in documents
    ? documents[sheet as DocumentId].title
    : sheetTitles[sheet as Exclude<Sheet, DocumentId>];

  return (
    <div className={styles.registration}>
      <PartnerHeader
        cabinetLink
        onBack={step === "welcome" ? undefined : () => {
          if (!pending) goTo(step === "activation" ? "details" : "welcome");
        }}
      />
      <div className={styles.progress} aria-hidden><div style={{ width: steps[step].progress }} /></div>
      <main className={`${styles.workspaceLayout} ${styles.registrationWorkspace}`}>
        <nav className={styles.workspaceNav} aria-label="Этапы регистрации">
          <div className={styles.workspaceNavGroup}>
            <h2>Этапы регистрации</h2>
            <ol>
              {stepOrder.map((entry) => {
                const current = entry === step;
                const canVisit = available[entry] && !pending;
                const label = (
                  <span className={styles.stepLabel}>
                    <span className={styles.stepNumber} aria-hidden="true">{steps[entry].number}</span>
                    {steps[entry].label}
                  </span>
                );
                return (
                  <li key={entry}>
                    {current ? <span className={styles.stepLink} aria-current="step">{label}</span> : (
                      <button className={styles.stepLink} type="button" disabled={!canVisit} onClick={() => goTo(entry)}>
                        {label}
                        {canVisit && <ChevronRight size={15} aria-hidden />}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </nav>
        <div className={step === "welcome" ? `${styles.screen} ${styles.welcomeScreen}` : styles.screen}>
          <p className={`dz-label ${styles.step}`}>
            <span>{steps[step].label}</span>
            <span>{steps[step].number} / 03</span>
          </p>
          {step === "details" && method ? (
            <>
              <div className={`${styles.stageIntro} ${styles.detailsIntro}`}>
                <h1 className={styles.title} ref={heading} tabIndex={-1}>Данные партнёра</h1>
                <p className={styles.intro}>Подтверждение через {verificationNames[method]} проходит в демо. Email и пароль понадобятся для входа в кабинет.</p>
              </div>
              <form className={styles.stagePanel} onSubmit={saveDetails}>
                <div className={`${styles.stageContent} ${styles.accountForm} ${styles.detailsFields}`}>
                  <AccountField
                    label="Имя и фамилия" name="name" autoComplete="name" maxLength={100} required
                    value={draft.name} onChange={(event) => updateField("name", event.target.value)}
                  />
                  <AccountField
                    label="Дата рождения" name="birthDate" type="date" autoComplete="bday" min="1900-01-01" max={partnerToday()} required
                    value={draft.birthDate} onChange={(event) => updateField("birthDate", event.target.value)}
                  />
                  <AccountField
                    label="Email" name="email" type="email" autoComplete="username" maxLength={254} required
                    value={draft.email} onChange={(event) => updateField("email", event.target.value)}
                  />
                  <AccountField
                    label="Пароль" name="password" type="password" autoComplete="new-password" required
                    minLength={partnerPasswordMinLength} maxLength={partnerPasswordMaxLength} hint={`Минимум ${partnerPasswordMinLength} символов`}
                    value={draft.password} onChange={(event) => updateField("password", event.target.value)}
                  />
                </div>
                <div className={styles.footer}>
                  {error && <p className={styles.error} role="alert">{error}</p>}
                  <PrimaryAction type="submit">Продолжить</PrimaryAction>
                </div>
              </form>
            </>
          ) : step === "activation" && identity && age !== null ? (
            <>
              <div className={styles.stageIntro}>
                <h1 className={styles.title} ref={heading} tabIndex={-1}>Как получать<br className={styles.mobileBreak} /> деньги?</h1>
                <div className={styles.profile}>
                  <span className={styles.avatar} aria-hidden><UserRound size={18} /></span>
                  <div><b>{identity.name}</b><small>{formatPartnerAge(age)} · {identity.email}</small></div>
                </div>
              </div>
              <div className={styles.stagePanel}>
                <div className={styles.stageContent}>
                  <TaxOptions
                    age={age} selected={taxStatus} onChange={chooseTax}
                    onMinorIp={() => openSheet("minorIp")} onCalculation={() => openSheet("calculation")}
                    selfEmployedVerified={selfEmployedVerified} onVerifySelf={() => openSheet("self")}
                  />
                  {age < 18 && (
                    <div className={styles.minor}>
                      <b>Согласие родителя</b>
                      {parentConsent
                        ? <p>✓ Согласие получено в демо</p>
                        : <><p>До 18 лет нужно согласие законного представителя.</p><PlainAction onClick={() => openSheet("parent")}>Пригласить родителя →</PlainAction></>}
                    </div>
                  )}
                  <ConsentField label="Принимаю" ariaLabel="Принимаю партнёрскую оферту и условия электронного подписания" checked={offerConsent} onChange={setOfferConsent}>
                    {" "}<PlainAction onClick={() => openSheet("offer")}>партнёрскую оферту</PlainAction>
                    {" и "}<PlainAction onClick={() => openSheet("signing")}>условия электронного подписания</PlainAction>.
                  </ConsentField>
                  <ConsentField label="Согласен на" ariaLabel="Согласен на обработку персональных данных" checked={dataConsent} onChange={setDataConsent}>
                    {" "}<PlainAction onClick={() => openSheet("data")}>обработку персональных данных</PlainAction>.
                    {" "}<PlainAction onClick={() => openSheet("privacy")}>Политика конфиденциальности</PlainAction>
                  </ConsentField>
                </div>
                <div className={styles.footer}>
                  {!sheet && error && <p className={styles.error} role="alert">{error}</p>}
                  <PrimaryAction disabled={!canActivate || pending} onClick={() => void activate()}>
                    {pending ? "Активируем профиль…" : "Стать партнёром"}
                  </PrimaryAction>
                  <p className={styles.finePrint}>Реквизиты добавишь перед первой выплатой. Суммы выше приведены для примера.</p>
                </div>
              </div>
            </>
          ) : (
            <div className={styles.welcomeLayout}>
              <div className={styles.hero} aria-hidden><span><Landmark size={53} strokeWidth={1.4} /></span></div>
              <div className={styles.welcomeIntro}>
                <h1 className={styles.title} ref={heading} tabIndex={-1}>Начни зарабатывать<br className={styles.mobileBreak} /> на одежде.</h1>
                <p className={styles.intro}>Создавай вещи, делись ссылкой и получай деньги за продажи. ИП открывать необязательно.</p>
              </div>
              <ul className={styles.benefits}>
                {benefits.map((benefit) => <li key={benefit}>{benefit}<Check className="size-4 text-accent" aria-hidden /></li>)}
              </ul>
              <div className={`${styles.footer} ${styles.welcomeActions}`}>
                <PrimaryAction onClick={() => chooseMethod("bank")}>Продолжить через банк</PrimaryAction>
                <div className={styles.otherMethods}>
                  <Button variant="outline" onClick={() => chooseMethod("gosuslugi")}>
                    Госуслуги <ChevronRight aria-hidden />
                  </Button>
                  <Button variant="outline" onClick={() => chooseMethod("support")}>
                    Через поддержку <ChevronRight aria-hidden />
                  </Button>
                </div>
                <p className={styles.finePrint}>Проверка через банк, Госуслуги и поддержку проходит в демо.</p>
              </div>
            </div>
          )}
        </div>
      </main>
      <PartnerSheet title={title} onClose={closeSheet} desktopCentered>
        {sheetContent()}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </PartnerSheet>
    </div>
  );
}
