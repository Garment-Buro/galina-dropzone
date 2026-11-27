"use client";

import { ChevronRight, CreditCard, MapPin, ShoppingBag, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CheckoutItems } from "@/components/commerce/checkout-items";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Drawer, DrawerClose, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { cartChanged, getCart, saveCart } from "@/lib/cart";
import { courierPrice, isCheckoutPhone, paymentMethodIds, paymentMethods, pickupPoint, type CheckoutInput, type DeliveryMethod, type PaymentMethod } from "@/lib/checkout";
import { orderQuantityLimit, routes, type CartItem } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import styles from "./checkout.module.css";

const checkoutPolicies = {
  offer: {
    title: "Публичная оферта",
    text: "Заказ в Galina DropZone демонстрирует покупку с выбранными параметрами изделия и доставки. Оплата подтверждается в тестовом режиме. Деньги не списываются, отправление не создаётся.",
  },
  privacy: {
    title: "Политика конфиденциальности",
    text: "Состав корзины хранится в браузере. В демозаказе сохраняются имя и телефон получателя, параметры доставки и покупки. Эти сведения видны покупателю в его браузере. Для проверки можно указать тестовые данные.",
  },
} as const;

function useCart() {
  const [items, setItems] = useState<CartItem[] | null>(null);
  useEffect(() => {
    const sync = () => setItems(getCart());
    sync();
    window.addEventListener(cartChanged, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(cartChanged, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return items;
}

const attemptStorageKey = "galina-dropzone-checkout-attempt";
type CheckoutAttempt = { signature: string; id: string };

function findAttempt(signature: string, previous: CheckoutAttempt | null): CheckoutAttempt {
  if (previous?.signature === signature) return previous;
  try {
    const stored = JSON.parse(sessionStorage.getItem(attemptStorageKey) ?? "null") as Partial<CheckoutAttempt> | null;
    if (stored?.signature === signature && typeof stored.id === "string") return { signature, id: stored.id };
  } catch {
    // Keep retries within this panel available when browser storage is blocked.
  }
  const attempt = { signature, id: crypto.randomUUID() };
  try {
    sessionStorage.setItem(attemptStorageKey, JSON.stringify(attempt));
  } catch {
    // The in-memory attempt is sufficient while the panel stays open.
  }
  return attempt;
}

function removeOrderedItems(orderedItems: CartItem[]) {
  const ordered = new Map(orderedItems.map((item) => [item.id, item.quantity]));
  saveCart(getCart()
    .map((item) => ({ ...item, quantity: item.quantity - (ordered.get(item.id) ?? 0) }))
    .filter((item) => item.quantity > 0));
}

function Choice({ name, value, checked, onChange, title, hint }: {
  name: string; value: string; checked: boolean; onChange: () => void; title: string; hint?: string;
}) {
  return (
    <label className={styles.choice}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} />
      <span><b>{title}</b>{hint && <small>{hint}</small>}</span>
    </label>
  );
}

function SettingSummary({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <summary className={styles.settingSummary}>
      <span className={styles.settingIcon} aria-hidden>{icon}</span>
      <span className={styles.settingCopy}><b>{title}</b>{hint && <small>{hint}</small>}</span>
      <ChevronRight size={15} aria-hidden />
    </summary>
  );
}

export function CartCheckout({ overlay = false }: { overlay?: boolean }) {
  const router = useRouter();
  const items = useCart();
  const formId = useId();
  const offerId = useId();
  const privacyId = useId();
  const [delivery, setDelivery] = useState<DeliveryMethod>("pickup");
  const [address, setAddress] = useState("");
  const [recipient, setRecipient] = useState({ name: "", phone: "" });
  const [payment, setPayment] = useState<PaymentMethod>("card");
  const [offerAccepted, setOfferAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [policy, setPolicy] = useState<keyof typeof checkoutPolicies | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const creating = useRef(false);
  const previousAttempt = useRef<CheckoutAttempt>(null);
  const deliveryDetails = useRef<HTMLDetailsElement>(null);
  const recipientDetails = useRef<HTMLDetailsElement>(null);
  const addressInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const phoneInput = useRef<HTMLInputElement>(null);
  const consentOffer = useRef<HTMLElement>(null);
  const consentPrivacy = useRef<HTMLElement>(null);
  const productsTotal = items?.reduce((sum, item) => sum + item.price * item.quantity, 0) ?? 0;
  const deliveryPrice = delivery === "courier" ? courierPrice : 0;

  function changeQuantity(id: string, delta: number | null) {
    if (creating.current) return;
    const current = getCart();
    try {
      saveCart(delta === null
        ? current.filter((item) => item.id !== id)
        : current.map((item) => item.id === id
          ? { ...item, quantity: Math.max(1, Math.min(orderQuantityLimit, item.quantity + delta)) }
          : item));
      setError("");
    } catch {
      setError("Не удалось обновить корзину. Проверьте настройки браузера.");
    }
  }

  function selectDelivery(value: DeliveryMethod) {
    setDelivery(value);
    setError("");
    if (deliveryDetails.current) deliveryDetails.current.open = value === "courier";
  }

  function updateRecipient(field: "name" | "phone", value: string) {
    setRecipient((current) => ({ ...current, [field]: value }));
    setError("");
  }

  async function createOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = getCart();
    if (creating.current || !current.length) return;

    const cleanAddress = address.trim();
    const name = recipient.name.trim();
    const phone = recipient.phone.trim();
    if (delivery === "courier" && cleanAddress.length < 5) {
      if (deliveryDetails.current) deliveryDetails.current.open = true;
      addressInput.current?.focus();
      setError("Укажите адрес доставки.");
      return;
    }
    if (name.length < 2 || !isCheckoutPhone(phone)) {
      if (recipientDetails.current) recipientDetails.current.open = true;
      (name.length < 2 ? nameInput.current : phoneInput.current)?.focus();
      setError(name.length < 2 ? "Укажите имя получателя." : "Проверьте номер телефона получателя.");
      return;
    }
    if (!offerAccepted || !privacyAccepted) {
      (!offerAccepted ? consentOffer.current : consentPrivacy.current)?.focus();
      setError("Подтвердите согласие с условиями оферты и политикой конфиденциальности.");
      return;
    }

    const checkout: CheckoutInput = {
      delivery: delivery === "courier" ? { method: delivery, address: cleanAddress } : { method: delivery },
      recipient: { name, phone },
      payment, offerAccepted, privacyAccepted,
    };
    creating.current = true;
    setBusy(true);
    setError("");

    try {
      const encoded = new TextEncoder().encode(JSON.stringify([
        current.map(({ id, selection, quantity }) => [id, selection, quantity]), checkout,
      ]));
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoded));
      const signature = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const attempt = findAttempt(signature, previousAttempt.current);
      previousAttempt.current = attempt;
      const selections = current.map(({ selection, quantity }) => ({ selection, quantity }));
      const { order } = await api.createOrder({ requestId: attempt.id, items: selections, checkout });
      try {
        removeOrderedItems(current);
        sessionStorage.removeItem(attemptStorageKey);
      } catch {
        // A confirmed order can still be opened when browser storage is blocked.
      }
      router.replace(routes.order(order.id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось создать заказ.");
      creating.current = false;
      setBusy(false);
    }
  }

  const closeIcon = <X size={17} strokeWidth={1.75} aria-hidden />;
  const title = overlay ? (
    <DrawerHeader className={styles.header}>
      <DrawerTitle className={styles.title}>Оформление заказа</DrawerTitle>
      <DrawerClose render={<Button className={styles.close} variant="secondary" size="icon" aria-label="Закрыть" disabled={busy} />}>{closeIcon}</DrawerClose>
    </DrawerHeader>
  ) : (
    <header className={styles.header}>
      <h1 className={styles.title}>Оформление заказа</h1>
      <Button className={styles.close} variant="secondary" size="icon" render={<Link href={routes.catalog} aria-label="В каталог" />}>{closeIcon}</Button>
    </header>
  );

  const content = items === null ? (
    <p role="status" className={styles.empty}>Загружаем корзину…</p>
  ) : items.length === 0 ? (
    busy ? <p role="status" className={styles.empty}>Открываем тестовую оплату…</p> : (
      <div className={styles.empty}>
        <ShoppingBag size={25} strokeWidth={1.5} aria-hidden />
        <p>Корзина пока пуста.</p>
        <Button render={<Link href={routes.catalog} />}>Перейти в каталог</Button>
      </div>
    )
  ) : (
    <form id={formId} className={styles.form} noValidate onSubmit={createOrder}>
      <fieldset disabled={busy} className={styles.sections}>
        <CheckoutItems items={items} onQuantityChange={changeQuantity} />
        <section className={styles.section} aria-labelledby="cart-delivery-heading">
          <h2 id="cart-delivery-heading">Доставка</h2>
          <div className={styles.deliveryChoices} role="group" aria-label="Способ доставки">
            <Choice name="delivery" value="pickup" checked={delivery === "pickup"} onChange={() => selectDelivery("pickup")} title="Пункт выдачи" hint="Бесплатно, 2–4 дня" />
            <Choice name="delivery" value="courier" checked={delivery === "courier"} onChange={() => selectDelivery("courier")} title="Курьер" hint={`${formatMoney(courierPrice)}, 1–3 дня`} />
          </div>
          <details className={styles.setting} ref={deliveryDetails}>
            <SettingSummary icon={<MapPin size={16} />} title={delivery === "pickup" ? pickupPoint.name : "Адрес доставки"}
              hint={delivery === "pickup" ? pickupPoint.address : address.trim() || "Укажите улицу и дом"} />
            <div className={styles.fields}>
              {delivery === "pickup" ? <p className={styles.hint}>Пункт выдачи для тестового заказа.</p> : (
                <label>Адрес курьерской доставки
                  <Input ref={addressInput} value={address} maxLength={200} autoComplete="street-address"
                    placeholder="Город, улица, дом, квартира" onChange={(event) => { setAddress(event.target.value); setError(""); }} />
                </label>
              )}
            </div>
          </details>
        </section>
        <section className={styles.section} aria-labelledby="cart-recipient-heading">
          <h2 id="cart-recipient-heading">Получатель</h2>
          <details className={styles.setting} ref={recipientDetails}>
            <SettingSummary icon={<UserRound size={16} />} title={recipient.name.trim() || "Укажите получателя"}
              hint={recipient.phone.trim() || "Имя и телефон"} />
            <div className={styles.fields}>
              <label>Имя получателя<Input ref={nameInput} value={recipient.name} maxLength={100} autoComplete="name"
                onChange={(event) => updateRecipient("name", event.target.value)} /></label>
              <label>Телефон<Input ref={phoneInput} value={recipient.phone} type="tel" maxLength={32} autoComplete="tel"
                placeholder="+7 900 000-00-00" onChange={(event) => updateRecipient("phone", event.target.value)} /></label>
              <p className={styles.hint}>Для демозаказа можно указать тестовые данные.</p>
            </div>
          </details>
        </section>
        <section className={`${styles.section} ${styles.payment}`} aria-labelledby="cart-payment-heading">
          <h2 id="cart-payment-heading">Способ оплаты</h2>
          <details className={styles.setting}>
            <SettingSummary icon={<CreditCard size={16} />} title={paymentMethods[payment]} />
            <div className={styles.fields}>
              <div className={styles.deliveryChoices} role="group" aria-label="Варианты оплаты">
                {paymentMethodIds.map((id) => <Choice key={id} name="payment" value={id} checked={payment === id}
                  onChange={() => setPayment(id)} title={paymentMethods[id]} />)}
              </div>
              <p className={styles.hint}>Тестовая оплата без списания денег.</p>
            </div>
          </details>
        </section>
        <section className={styles.totals} aria-label="Стоимость заказа">
          <dl>
            <div><dt>Товар</dt><dd>{formatMoney(productsTotal)}</dd></div>
            <div><dt>Доставка</dt><dd>{deliveryPrice ? formatMoney(deliveryPrice) : "Бесплатно"}</dd></div>
            <div className={styles.grandTotal}><dt>Итого</dt><dd aria-live="polite">{formatMoney(productsTotal + deliveryPrice)}</dd></div>
          </dl>
          <div className={styles.consents}>
            <div><Checkbox ref={consentOffer} id={offerId} aria-label="Согласие с публичной офертой" className={styles.checkbox}
              checked={offerAccepted} onCheckedChange={(checked) => { setOfferAccepted(checked); setError(""); }} />
              <span><label htmlFor={offerId}>Я соглашаюсь с условиями</label>{" "}
                <button type="button" aria-expanded={policy === "offer"} onClick={() => setPolicy(policy === "offer" ? null : "offer")}>публичной оферты</button>
              </span>
            </div>
            <div><Checkbox ref={consentPrivacy} id={privacyId} aria-label="Согласие с политикой конфиденциальности" className={styles.checkbox}
              checked={privacyAccepted} onCheckedChange={(checked) => { setPrivacyAccepted(checked); setError(""); }} />
              <span><label htmlFor={privacyId}>Я принимаю</label>{" "}
                <button type="button" aria-expanded={policy === "privacy"} onClick={() => setPolicy(policy === "privacy" ? null : "privacy")}>политику конфиденциальности</button>
              </span>
            </div>
          </div>
          {policy && <div className={styles.policy}><h3>{checkoutPolicies[policy].title}</h3><p>{checkoutPolicies[policy].text}</p></div>}
        </section>
      </fieldset>
    </form>
  );

  const footer = (Boolean(items?.length) || error) && (
    <footer className={styles.footer}>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {!!items?.length && <Button className={styles.pay} type="submit" form={formId} loading={busy}>
        <img alt="" src="/storefront/product/buy.svg" width={20} height={20} /> Оплатить {formatMoney(productsTotal + deliveryPrice)}
      </Button>}
    </footer>
  );

  if (overlay) {
    return (
      <Drawer open onOpenChange={(next) => { if (!next && !creating.current) router.back(); }}>
        <DrawerPopup className={`${styles.shell} ${styles.sheet}`}>
          {title}
          <DrawerPanel className={styles.body} scrollFade={false}>{content}</DrawerPanel>
          {footer}
        </DrawerPopup>
      </Drawer>
    );
  }

  return <main className={styles.page}><article className={styles.shell}>{title}<div className={styles.body}>{content}</div>{footer}</article></main>;
}
