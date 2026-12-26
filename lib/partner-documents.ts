import type { PartnerProfile } from "@/lib/contracts";

export const documents = {
  offer: {
    title: "Партнёрская оферта",
    text: "Партнёр оказывает услуги по созданию дизайнов и продвижению товаров. Ателье выступает продавцом и отвечает за производство, оплату, доставку и возвраты. Партнёр устанавливает цену продажи. Его вознаграждение за каждую проданную вещь до налогов равно разнице между ценой продажи и себестоимостью при оформлении заказа. Доставка в расчёт не входит. Выплаты по оплаченным и доставленным заказам формируются раз в 7 дней по понедельникам на основной счёт партнёра. Отменённые заказы исключаются, возвраты требуют сверки.",
  },
  signing: {
    title: "Условия электронного подписания",
    text: "Для подтверждения договора введи одноразовый код из СМС на указанный номер телефона. Код связан с указанными данными и реквизитами. Не сообщай его другим людям.",
  },
  data: {
    title: "Согласие на обработку данных",
    text: "ФИО, дата рождения, ИНН, ОГРНИП для ИП, номер телефона и email используются для оформления партнёрства и привязки согласий к профилю. Email используется для входа в кабинет, телефон — для отправки кодов подтверждения. Для перечисления вознаграждения сохраняются БИК и полный номер счёта. Реквизиты, ФИО и ИНН получателя передаются банку для выплаты.",
  },
  privacy: {
    title: "Политика конфиденциальности",
    text: "Для проверки налогового статуса передаём ИНН в ФНС. В профиле сохраняем ФИО, дату рождения, email, ИНН, ОГРНИП для ИП, результат проверки и согласия. Вместе с подтверждением договора сохраняем номер телефона для подписи. БИК и полный номер счёта храним в зашифрованном виде для выплат через Точка Банк. В кабинете показываем только последние четыре цифры счёта. Сеанс браузера используется для входа и привязки заказа к покупателю.",
  },
  cookies: {
    title: "Политика использования cookie",
    text: "Сеансовый cookie поддерживает вход в кабинет и удаляется при выходе. Cookie покупателя связывает браузер с переходами по партнёрским ссылкам и тестовыми заказами. Корзина хранится в локальном хранилище браузера.",
  },
  parentalConsent: {
    title: "Согласие родителя",
    text: "В тестовом сценарии родитель подтверждает согласие на участие несовершеннолетнего партнёра. В кабинете отражается результат демонстрационного подтверждения.",
  },
} as const;

export type DocumentId = keyof typeof documents;
export type ProfileDocument = { id: DocumentId; createdAt: string; acceptedAt?: string };

// Dates of the current demo policy revisions, independent of the partner's account.
const policies: ProfileDocument[] = [
  { id: "privacy", createdAt: "2026-12-20" },
  { id: "cookies", createdAt: "2026-12-10" },
];

function signedCopy(id: DocumentId, acceptedAt: string): ProfileDocument {
  // Signing (including re-signing) creates the partner's current copy.
  return { id, createdAt: acceptedAt, acceptedAt };
}

export function getDocumentText(id: DocumentId, legacy = false) {
  if (legacy && id === "data") {
    return "Данные обрабатываются для идентификации, заключения договора, налогового учёта и выплат. В пилоте используются вымышленные профили.";
  }
  return documents[id].text;
}

export function getProfileDocuments(partner: PartnerProfile): ProfileDocument[] {
  const accepted: ProfileDocument[] = [];
  if (partner.offerAcceptedAt) {
    accepted.push(signedCopy("offer", partner.offerAcceptedAt), signedCopy("signing", partner.offerAcceptedAt));
  }
  if (partner.dataAcceptedAt) {
    accepted.push(signedCopy("data", partner.dataAcceptedAt));
    if (partner.parentConsent) accepted.push(signedCopy("parentalConsent", partner.dataAcceptedAt));
  }
  return [...accepted, ...policies];
}

const documentDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "Europe/Minsk" });

export function formatDocumentDate(date: string) {
  return documentDate.format(new Date(date));
}

export function partnerDocumentPdfPath(id: DocumentId) {
  return `/api/partner/documents/${id}`;
}
