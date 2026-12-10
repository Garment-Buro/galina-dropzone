import type { PartnerProfile } from "@/lib/contracts";

export const documents = {
  offer: {
    title: "Партнёрская оферта",
    text: "Партнёр оказывает услуги по созданию дизайнов и продвижению товаров. Ателье выступает продавцом и отвечает за производство, оплату, доставку и возвраты. Вознаграждение начисляется по правилам завершённых продаж.",
  },
  signing: {
    title: "Условия электронного подписания",
    text: "В рабочей версии подтверждённая личность будет связана с принятием конкретной версии оферты и способом электронной подписи.",
  },
  data: {
    title: "Согласие на обработку данных",
    text: "Имя, дата рождения и email используются для создания профиля партнёра и привязки согласий к этому профилю. Email также используется для входа в кабинет.",
  },
  privacy: {
    title: "Политика конфиденциальности",
    text: "В локальной базе пилота сохраняются имя, дата рождения, email, хеш пароля, согласия, созданные вещи, переходы по ссылкам и тестовые заказы. Если партнёр вводит тестовые банковские реквизиты, в базе остаются только последние четыре цифры номера счёта. Сеанс браузера используется для входа и привязки заказа к покупателю. Подтверждение личности, оплата и выплаты моделируются в приложении.",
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
export type ProfileDocument = { id: DocumentId; acceptedAt?: string };

export function getDocumentText(id: DocumentId, legacy = false) {
  if (legacy && id === "data") {
    return "Данные обрабатываются для идентификации, заключения договора, налогового учёта и выплат. В пилоте используются вымышленные профили.";
  }
  return documents[id].text;
}

export function getProfileDocuments(partner: PartnerProfile): ProfileDocument[] {
  const accepted: ProfileDocument[] = [];
  if (partner.offerAcceptedAt) {
    accepted.push({ id: "offer", acceptedAt: partner.offerAcceptedAt }, { id: "signing", acceptedAt: partner.offerAcceptedAt });
  }
  if (partner.dataAcceptedAt) {
    accepted.push({ id: "data", acceptedAt: partner.dataAcceptedAt });
    if (partner.parentConsent) accepted.push({ id: "parentalConsent", acceptedAt: partner.dataAcceptedAt });
  }
  return [...accepted, { id: "privacy" }, { id: "cookies" }];
}

const documentDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "Europe/Minsk" });

export function formatDocumentDate(acceptedAt: string) {
  return documentDate.format(new Date(acceptedAt));
}

export function partnerDocumentPdfPath(id: DocumentId) {
  return `/api/partner/documents/${id}`;
}
