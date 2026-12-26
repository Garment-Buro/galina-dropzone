"use client";

import { ArrowRight, ChevronRight, CreditCard, UserRound, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { CheckoutItems } from "@/components/commerce/checkout-items";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { StorefrontWave } from "@/components/storefront/storefront-wave";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Drawer, DrawerClose, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import skeletonStyles from "@/components/ui/skeleton.module.css";
import { DeliveryFields, useDelivery } from "./delivery";
import { takeProductCartHandoff } from "./product-cart-handoff";
import { api, ApiRequestError } from "@/lib/api";
import { cartChanged, cartRemovalDelay, getCart, saveCart, type CartEntry } from "@/lib/cart";
import { checkoutPolicies, formatCheckoutPhone, isCheckoutPhone, isRecipientName, paymentMethodIds, paymentMethods, type CheckoutInput, type PaymentMethod } from "@/lib/checkout";
import { orderQuantityLimit, routes, type CartItem, type CustomerSettings } from "@/lib/contracts";
import { onExternalStorefrontSessionChange } from "@/lib/storefront-profile-cache";
import { formatMoney } from "@/lib/utils";
import styles from "./checkout.module.css";

function useCart(focusAfterRemoval: RefObject<boolean>) {
  const [items, setItems] = useState<CartEntry[] | null>(null);
  useEffect(() => {
    const sync = () => {
      const current = getCart();
      const focusedUndo = (document.activeElement as HTMLElement | null)?.dataset.cartUndo;
      if (focusedUndo && !current.some((item) => item.id === focusedUndo && item.removeAt)) {
        focusAfterRemoval.current = true;
      }
      setItems(current);
    };
    sync();
    window.addEventListener(cartChanged, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(cartChanged, sync);
      window.removeEventListener("storage", sync);
    };
  }, [focusAfterRemoval]);
  return items;
}

const attemptStorageKey = "galina-dropzone-checkout-attempt";
type CheckoutAttempt = { signature: string; id: string; quoteId: string };

function findAttempt(signature: string, quoteId: string, previous: CheckoutAttempt | null): CheckoutAttempt {
  if (previous?.signature === signature) return previous;
  try {
    const stored = JSON.parse(sessionStorage.getItem(attemptStorageKey) ?? "null") as Partial<CheckoutAttempt> | null;
    if (stored?.signature === signature && typeof stored.id === "string" && stored.quoteId) return { signature, id: stored.id, quoteId: stored.quoteId };
  } catch {
    // Keep retries within this panel available when browser storage is blocked.
  }
  const attempt = { signature, quoteId, id: crypto.randomUUID() };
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

function CheckoutSetting({ icon, title, hint, detailsRef, children }: {
  icon: ReactNode; title: string; hint?: string; detailsRef?: RefObject<HTMLDetailsElement | null>; children: ReactNode;
}) {
  return (
    <details className={styles.setting} ref={detailsRef}>
      <summary className={styles.settingSummary}>
        <span className={styles.settingIcon} aria-hidden>{icon}</span>
        <span className={styles.settingCopy}><b>{title}</b>{hint && <small>{hint}</small>}</span>
        <ChevronRight className={styles.settingChevron} size={15} aria-hidden />
      </summary>
      <div className={styles.fields}>{children}</div>
    </details>
  );
}

function CheckoutCostRow({ label, value, total = false }: { label: string; value: string; total?: boolean }) {
  return (
    <div className={total ? styles.grandTotal : undefined}>
      <dt>{label}</dt>
      <dd aria-live={total ? "polite" : undefined}>{value}</dd>
    </div>
  );
}

function CheckoutConsent({ checkbox, name, checked, visible, onChange, onToggle, prefix, link }: {
  checkbox: RefObject<HTMLElement | null>;
  name: string;
  checked: boolean;
  visible: boolean;
  onChange: (checked: boolean) => void;
  onToggle: () => void;
  prefix: string;
  link: string;
}) {
  const id = useId();
  return (
    <div>
      <Checkbox ref={checkbox} id={id} aria-label={name} className={styles.checkbox} checked={checked} onCheckedChange={onChange} />
      <span>
        <label htmlFor={id}>{prefix}</label>{" "}
        <button type="button" aria-expanded={visible} onClick={onToggle}>{link}</button>
      </span>
    </div>
  );
}

function CheckoutSettingSkeleton({ hint = true }: { hint?: boolean }) {
  return (
    <div className={styles.setting}>
      <div className={styles.settingSummary}>
        <Skeleton className={styles.settingIcon} />
        <div className={styles.settingCopy}>
          <Skeleton className="h-[1em] w-2/5" />
          {hint && <Skeleton className="h-[.85em] w-3/5" />}
        </div>
        <Skeleton className={`${styles.settingChevron} aspect-square`} />
      </div>
    </div>
  );
}

function CartSkeleton() {
  return (
    <>
      <p className="sr-only" role="status">Загружаем корзину</p>
      <div className={`${styles.sections} ${styles.skeletonSections} ${skeletonStyles.delayed}`} aria-busy="true" aria-hidden="true">
        <div className={`${styles.section} ${styles.itemsSection}`}>
          <Skeleton className={`${styles.skeletonHeading} w-1/4`} />
          <div className={styles.item}>
            <Skeleton className={styles.thumbnail} />
            <div className={styles.itemInfo}>
              <Skeleton className="mb-1 h-[1.15em] w-4/5" />
              <Skeleton className="mb-1 h-[.9em] w-3/5" />
              <Skeleton className="h-[.9em] w-2/5" />
            </div>
            <div className={styles.itemSide}>
              <Skeleton className="h-[1em] w-12" />
              <Skeleton className={styles.skeletonQuantity} />
            </div>
          </div>
        </div>
        <div className={`${styles.section} ${styles.delivery}`}>
          <Skeleton className={`${styles.skeletonHeading} w-1/5`} />
          <div className={styles.deliveryChoices}>
            <Skeleton className={styles.skeletonChoice} />
            <Skeleton className={styles.skeletonChoice} />
          </div>
          <CheckoutSettingSkeleton />
        </div>
        <div className={`${styles.section} ${styles.recipient}`}>
          <Skeleton className={`${styles.skeletonHeading} w-1/4`} />
          <CheckoutSettingSkeleton />
        </div>
        <div className={`${styles.section} ${styles.payment}`}>
          <Skeleton className={`${styles.skeletonHeading} w-1/3`} />
          <CheckoutSettingSkeleton hint={false} />
        </div>
        <div className={styles.totals}>
          <div className={styles.skeletonTotals}>
            <div><Skeleton className="w-16" /><Skeleton className="w-12" /></div>
            <div><Skeleton className="w-20" /><Skeleton className="w-14" /></div>
            <div className={styles.grandTotal}><Skeleton className="w-12" /><Skeleton className="w-16" /></div>
          </div>
          <div className={styles.consents}>
            <div><Skeleton className="size-[1.15em]" /><Skeleton className="h-[1.15em] w-3/4" /></div>
            <div><Skeleton className="size-[1.15em]" /><Skeleton className="h-[1.15em] w-4/5" /></div>
          </div>
        </div>
      </div>
    </>
  );
}

type CartProps = { overlay?: "history" | "catalog" };

export function CartCheckout(props: CartProps) {
  const [session, setSession] = useState({ revision: 0, expired: false });
  useEffect(() => onExternalStorefrontSessionChange(() =>
    setSession(previous => ({ revision: previous.revision + 1, expired: false }))), []);
  // Recreate private delivery, consent and recipient state only at an account
  // boundary. A guest signing in here keeps what they have already typed.
  return <CheckoutForm {...props} key={session.revision} expired={session.expired}
    onExpired={() => setSession(previous => ({ revision: previous.revision + 1, expired: true }))} />;
}

function CheckoutForm({ overlay, expired, onExpired }: CartProps & { expired: boolean; onExpired: () => void }) {
  const router = useRouter();
  const focusAfterRemoval = useRef(false);
  const items = useCart(focusAfterRemoval);
  const formId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const emptyActionRef = useRef<HTMLAnchorElement>(null);
  const payRef = useRef<HTMLButtonElement>(null);
  const [noPatronymic, setNoPatronymic] = useState(false);
  const [recipient, setRecipient] = useState({ name: "", phone: "" });
  const [buyer, setBuyer] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("card");
  const [offerAccepted, setOfferAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [policy, setPolicy] = useState<keyof typeof checkoutPolicies | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState(false);
  const [hasCustomer, setHasCustomer] = useState<boolean>();
  const [loginOpen, setLoginOpen] = useState(false);
  const [entryHeight, setEntryHeight] = useState<number>();
  const entryHandoff = useRef<ReturnType<typeof takeProductCartHandoff>>(undefined);
  const entryLayout = useRef(0);
  const [savedAddresses, setSavedAddresses] = useState<CustomerSettings["addresses"]>([]);
  const paymentChosen = useRef(false);
  const creating = useRef(false);
  const previousAttempt = useRef<CheckoutAttempt>(null);
  const deliveryDetails = useRef<HTMLDetailsElement>(null);
  const recipientDetails = useRef<HTMLDetailsElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const phoneInput = useRef<HTMLInputElement>(null);
  const consentOffer = useRef<HTMLElement>(null);
  const consentPrivacy = useRef<HTMLElement>(null);
  const activeItems = items?.filter((item) => !item.removeAt) ?? [];
  const productsTotal = activeItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const delivery = useDelivery(activeItems, hasCustomer);
  const { quote } = delivery;
  const deliveryPrice = quote?.price;
  const total = quote ? quote.subtotal + quote.price : undefined;
  const [acceptedQuote, acceptQuote] = useState("");
  const priceChanged = Boolean(quote && quote.subtotal !== productsTotal && acceptedQuote !== quote.id);
  const mixedSample = activeItems.some(item => item.selection.kind === "product" && item.selection.sample &&
    (activeItems.length !== 1 || item.quantity !== 1));
  const hasActiveItems = activeItems.length > 0;
  // Entries stay in the cart during the five-second undo window. Only active
  // entries count toward the quote and can be submitted.
  const hasEntries = Boolean(items?.length);

  useLayoutEffect(() => {
    const layout = ++entryLayout.current;
    if (overlay !== "history") {
      if (entryHandoff.current) {
        entryHandoff.current.finish();
        entryHandoff.current = undefined;
        setEntryHeight(undefined);
      }
      return;
    }
    if (!entryHandoff.current) {
      const handoff = takeProductCartHandoff();
      if (handoff && window.matchMedia("(width < 768px) and (prefers-reduced-motion: no-preference)").matches) {
        entryHandoff.current = handoff;
        setEntryHeight(handoff.height);
      } else {
        handoff?.finish();
      }
    }
    const handoff = entryHandoff.current;
    if (!handoff) return;
    return () => {
      queueMicrotask(() => {
        if (entryLayout.current !== layout || entryHandoff.current !== handoff) return;
        entryHandoff.current = undefined;
        handoff.finish();
      });
    };
  }, [overlay]);

  // Set the regular cart-to-sheet origin before the drawer is inserted.
  const [origin, setOrigin] = useState<number>();
  useLayoutEffect(() => {
    if (overlay !== "history" || !matchMedia("(width < 768px)").matches) return;
    if (entryHeight !== undefined) return;
    const bar = document.querySelector<HTMLElement>("[data-purchase-bar]");
    if (!bar?.getClientRects().length) return;
    const offset = window.innerHeight - bar.getBoundingClientRect().top;
    if (offset > 0) setOrigin(offset);
  }, [overlay, entryHeight]);

  function applyCustomerSettings(settings: CustomerSettings) {
    setSavedAddresses(settings.addresses);
    if (settings.contact) {
      const contact = settings.contact;
      setRecipient(old => ({ name: old.name || contact.name, phone: old.phone || formatCheckoutPhone(contact.phone) }));
    }
    if (!paymentChosen.current) setPayment(settings.preferredPayment ?? "card");
  }

  useEffect(() => {
    if (!hasEntries) return;
    const operation = new AbortController();
    const { signal } = operation;
    void api.getCustomer(signal).then(async ({ customer }) => {
      if (signal.aborted) return;
      setHasCustomer(Boolean(customer));
      setBuyer(customer?.email ?? "");
      if (!customer && expired) setLoginOpen(true);
      if (customer) {
        const { settings } = await api.customerSettings(signal);
        if (!signal.aborted) applyCustomerSettings(settings);
      }
    }).catch(() => {
      if (!signal.aborted) setHasCustomer((current) => current ?? false);
    });
    return () => operation.abort();
  }, [hasEntries, expired]);

  useLayoutEffect(() => {
    if (!focusAfterRemoval.current) return;
    focusAfterRemoval.current = false;
    if (document.activeElement === document.body) {
      (emptyActionRef.current ?? titleRef.current)?.focus({ preventScroll: true });
    }
  }, [items]);

  function updateCartItem(id: string, update: (item: CartEntry) => CartEntry) {
    if (creating.current) return;
    try {
      saveCart(getCart().map((item) => item.id === id ? update(item) : item));
      setError("");
    } catch {
      setError("Не удалось обновить корзину. Проверьте настройки браузера.");
    }
  }

  function changeQuantity(id: string, delta: number) {
    updateCartItem(id, (item) => {
      if (item.removeAt || (delta > 0 && item.selection.kind === "product" && item.selection.sample)) return item;
      const quantity = item.quantity + delta;
      return quantity < 1
        ? { ...item, removeAt: Date.now() + cartRemovalDelay }
        : { ...item, quantity: Math.min(orderQuantityLimit, quantity) };
    });
  }

  function restoreQuantity(id: string) {
    updateCartItem(id, (item) => {
      const restored = { ...item };
      delete restored.removeAt;
      return restored;
    });
  }

  function updateRecipient(field: "name" | "phone", value: string) {
    setRecipient((current) => ({ ...current, [field]: value }));
    setError("");
  }

  async function createOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = getCart().filter((item) => !item.removeAt);
    if (creating.current || !current.length) return;

    if (!hasCustomer) { setLoginOpen(true); return; }
    if (mixedSample) { setError("Образец оформляется отдельно, в одном экземпляре."); return; }
    const name = recipient.name.trim().replace(/\s+/g, " ");
    const validName = isRecipientName(name, noPatronymic);
    const phone = recipient.phone.replace(/\s/g, "");
    if (!quote || quote.expiresAt <= Date.now()) {
      if (deliveryDetails.current) {
        deliveryDetails.current.open = true;
        deliveryDetails.current.querySelector<HTMLInputElement>("input")?.focus();
      }
      setError(delivery.error || (delivery.pending ? "Дождитесь расчёта доставки." : "Выберите город и способ получения."));
      return;
    }
    if (priceChanged) { setError("Подтвердите обновлённую сумму заказа."); return; }
    if (!validName || !isCheckoutPhone(phone)) {
      if (recipientDetails.current) recipientDetails.current.open = true;
      (!validName ? nameInput.current : phoneInput.current)?.focus();
      setError(!validName ? (noPatronymic ? "Укажите фамилию и имя полностью." : "Укажите фамилию, имя и отчество полностью.") : "Проверьте номер телефона получателя.");
      return;
    }
    if (!offerAccepted || !privacyAccepted) {
      (!offerAccepted ? consentOffer.current : consentPrivacy.current)?.focus();
      setError("Подтвердите согласие с условиями оферты и политикой конфиденциальности.");
      return;
    }

    const checkout: CheckoutInput = {
      delivery: delivery.delivery,
      recipient: { name, phone, ...(noPatronymic && { noPatronymic }) },
      payment, offerAccepted, privacyAccepted,
    };
    creating.current = true;
    setBusy(true);
    setError("");

    try {
      const encoded = new TextEncoder().encode(JSON.stringify([
        current.map(({ id, selection, quantity }) => [id, selection, quantity]), checkout, buyer, quote.price, quote.address, quote.subtotal,
      ]));
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoded));
      const signature = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const attempt = findAttempt(signature, quote.id, previousAttempt.current);
      previousAttempt.current = attempt;
      const selections = current.map(({ selection, quantity }) => ({ selection, quantity }));
      const { order } = await api.createOrder({ requestId: attempt.id, expectedEmail: buyer, items: selections, checkout: { ...checkout, quoteId: attempt.quoteId } });
      try {
        removeOrderedItems(current);
        sessionStorage.removeItem(attemptStorageKey);
      } catch {
        // A confirmed order can still be opened when browser storage is blocked.
      }
      router.replace(routes.order(order.id));
    } catch (failure) {
      if (failure instanceof ApiRequestError && failure.status === 401) {
        onExpired();
        return;
      }
      if (failure instanceof ApiRequestError && failure.status === 409) {
        previousAttempt.current = null;
        try { sessionStorage.removeItem(attemptStorageKey); } catch { /* Memory-only retry */ }
        delivery.recalculate();
      }
      setError(failure instanceof Error ? failure.message : "Не удалось создать заказ.");
      creating.current = false;
      setBusy(false);
    }
  }

  function finishCheckoutDismissal(open: boolean) {
    if (open || !closing) return;
    if (overlay === "history") router.back();
    else router.replace(routes.catalog);
  }

  function keepTabInCheckout(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || event.defaultPrevented || loginOpen) return;
    if (busy) {
      event.preventDefault();
      return;
    }
    const close = closeRef.current;
    const emptyAction = emptyActionRef.current;
    const first = close?.getClientRects().length
      ? close
      : emptyAction ?? event.currentTarget.querySelector<HTMLButtonElement>('[data-slot="drawer-panel"] button:not(:disabled)');
    if (!first) return;

    const pay = payRef.current;
    const last = pay && !pay.disabled ? pay : emptyAction
      ?? event.currentTarget.querySelector<HTMLButtonElement>(`.${styles.consents} > div:last-of-type button`) ?? first;

    // Wrap at the controls immediately, including when Tab repeats in one frame.
    if (event.target === titleRef.current) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && event.target === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    } else if (!event.shiftKey && event.target === close && emptyAction) {
      event.preventDefault();
      emptyAction.focus();
    }
  }

  const isEmpty = items?.length === 0 && !busy;
  const sampleItem = items?.[0]?.sampleItemId;
  const titleText = isEmpty ? "Корзина" : sampleItem ? "Заказ образца" : "Оформление заказа";
  const titleClass = isEmpty ? `${styles.title} sr-only` : styles.title;
  const illustration = isEmpty && <StorefrontWave graphic="cart" className={styles.emptyWave} playing={!closing} />;
  const closeIcon = <X className={styles.closeIcon} size={17} strokeWidth={1.75} aria-hidden />;
  const title = overlay ? (
    <DrawerHeader className={styles.header} data-empty={isEmpty || undefined}>
      <DrawerTitle ref={titleRef} tabIndex={-1} className={titleClass}>{titleText}</DrawerTitle>
      <DrawerClose ref={closeRef} render={<Button className={styles.close} variant="secondary" size="icon" aria-label="Закрыть" disabled={busy} />}>{closeIcon}</DrawerClose>
    </DrawerHeader>
  ) : (
    <header className={styles.header} data-empty={isEmpty || undefined}>
      {sampleItem && <Link className={styles.sampleBack} href={routes.partnerItem(sampleItem)}>Бизнес-профиль · К карточке вещи</Link>}
      <h1 ref={titleRef} tabIndex={-1} className={titleClass}>{titleText}</h1>
      <Button className={styles.close} variant="secondary" size="icon" render={<Link href={sampleItem ? routes.partnerItem(sampleItem) : routes.catalog} aria-label={sampleItem ? "К карточке вещи" : "В каталог"} />}>{closeIcon}</Button>
    </header>
  );

  const content = items === null ? (
    <CartSkeleton />
  ) : items.length === 0 ? (
    busy ? <p role="status" className={styles.empty}>Открываем оплату…</p> : (
      <div className={styles.emptyCart}>
        <div className={styles.emptyCopy}>
          <h2>Пока пусто</h2>
          <p>Выбери вещь из каталога, с надписью или без.</p>
        </div>
        <Button className={styles.emptyAction} render={<Link href={routes.home} ref={emptyActionRef} />}>
          Перейти в каталог <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    )
  ) : (
    <form id={formId} className={styles.form} noValidate onSubmit={createOrder}>
      <fieldset disabled={busy} className={styles.sections}>
        <CheckoutItems items={items} onQuantityChange={changeQuantity} onRestore={restoreQuantity} />
        {mixedSample && <p className={styles.error}>Образец оформляется отдельно, в одном экземпляре.</p>}
        <DeliveryFields data={delivery} details={deliveryDetails} saved={savedAddresses} onChange={() => setError("")} />
        <section className={`${styles.section} ${styles.recipient}`} aria-labelledby="cart-recipient-heading">
          <h2 id="cart-recipient-heading">Получатель</h2>
          <CheckoutSetting detailsRef={recipientDetails} icon={<UserRound size={16} />} title={recipient.name.trim() || "Укажите получателя"}
            hint={recipient.phone.trim() || "ФИО и телефон"}>
            <label>ФИО получателя<Input ref={nameInput} placeholder={noPatronymic ? "Фамилия Имя" : "Фамилия Имя Отчество"} value={recipient.name} maxLength={100} autoComplete="name"
              onChange={(event) => updateRecipient("name", event.target.value)} /></label>
            <label className={styles.noPatronymic}><Checkbox checked={noPatronymic}
              onCheckedChange={checked => { setNoPatronymic(checked); setError(""); }} />Нет отчества</label>
            <label>Телефон<Input ref={phoneInput} inputMode="tel" value={recipient.phone} type="tel" maxLength={32} autoComplete="tel"
              placeholder="+7 900 000 00 00" onChange={event => {
                const input = event.currentTarget;
                const end = input.selectionStart ?? input.value.length;
                const formatted = formatCheckoutPhone(input.value);
                const remaining = input.value.slice(end).replace(/\D/g, "").length;
                updateRecipient("phone", formatted);
                if (remaining) {
                  let caret = formatted.length;
                  for (let count = 0; caret && count < remaining;) {
                    if (/\d/.test(formatted[--caret])) count++;
                  }
                  requestAnimationFrame(() => {
                    if (input.value === formatted && document.activeElement === input) input.setSelectionRange(caret, caret);
                  });
                }
              }} /></label>
          </CheckoutSetting>
        </section>
        <section className={`${styles.section} ${styles.payment}`} aria-labelledby="cart-payment-heading">
          <h2 id="cart-payment-heading">Способ оплаты</h2>
          <CheckoutSetting icon={<CreditCard size={16} />} title={paymentMethods[payment]}>
            <div className={styles.deliveryChoices} role="group" aria-label="Варианты оплаты">
              {paymentMethodIds.map((id) => <Choice key={id} name="payment" value={id} checked={payment === id}
                onChange={() => { paymentChosen.current = true; setPayment(id); }} title={paymentMethods[id]} />)}
            </div>
            {delivery.mode === "live" && payment === "sbp" && <p className={styles.hint}>При оплате через СБП деньги спишутся сразу.</p>}
            {delivery.mode !== "live" && <p className={styles.hint}>Тестовая оплата без списания денег.</p>}
          </CheckoutSetting>
        </section>
        <section className={styles.totals} aria-label="Стоимость заказа">
          <dl>
            <CheckoutCostRow label="Изделия" value={formatMoney(quote?.subtotal ?? productsTotal)} />
            <CheckoutCostRow label="Доставка" value={!hasActiveItems ? "—" : deliveryPrice == null ? "Уточняется" : deliveryPrice ? formatMoney(deliveryPrice) : "Бесплатно"} />
            <CheckoutCostRow label="Итого" value={total == null ? "—" : formatMoney(total)} total />
          </dl>
          <div className={styles.consents}>
            {priceChanged && quote && <label className={styles.remember}>
              <Checkbox className={styles.checkbox} onCheckedChange={() => { acceptQuote(quote.id); setError(""); }} />
              Цена вещей изменилась с {formatMoney(productsTotal)} до {formatMoney(quote.subtotal)}. Подтверждаю новую сумму
            </label>}
            <CheckoutConsent checkbox={consentOffer} name="Согласие с публичной офертой" checked={offerAccepted} visible={policy === "offer"}
              onChange={(checked) => { setOfferAccepted(checked); setError(""); }} onToggle={() => setPolicy(policy === "offer" ? null : "offer")}
              prefix="Я соглашаюсь с условиями" link="оферты на индивидуальный пошив" />
            <CheckoutConsent checkbox={consentPrivacy} name="Согласие с политикой конфиденциальности" checked={privacyAccepted} visible={policy === "privacy"}
              onChange={(checked) => { setPrivacyAccepted(checked); setError(""); }} onToggle={() => setPolicy(policy === "privacy" ? null : "privacy")}
              prefix="Я принимаю" link="политику конфиденциальности" />
          </div>
          <div className="mt-3 grid gap-2 text-sm underline">
            <a href="/legal/personal-data" target="_blank" rel="noopener">Согласие на обработку персональных данных</a>
            <a href="/legal/cookies" target="_blank" rel="noopener">Согласие на обработку данных с помощью cookie</a>
          </div>
          {policy && <div className={styles.policy}><h3>{checkoutPolicies[policy].title}</h3><p className="whitespace-pre-line break-words">{checkoutPolicies[policy].text}</p></div>}
        </section>
      </fieldset>
    </form>
  );

  const accountSignIn = (
    <CustomerSignIn open={loginOpen} onOpenChange={setLoginOpen} trigger={payRef} fallbackFocus={titleRef} backToCart onAuthenticated={async () => {
      setHasCustomer(undefined);
      setError("");
      setLoginOpen(false);
      const account = await api.getCustomer().catch(() => undefined);
      if (!account?.customer) {
        setHasCustomer(false);
        setError("Не удалось проверить вход. Попробуйте ещё раз.");
        return;
      }
      setBuyer(account.customer.email);
      setHasCustomer(true);
      const response = await api.customerSettings().catch(() => undefined);
      if (response) applyCustomerSettings(response.settings);
    }} />
  );

  const footer = items === null ? (
    <div className={`${styles.footer} ${skeletonStyles.delayed}`} aria-hidden="true"><Skeleton className={styles.pay} /></div>
  ) : hasEntries && (
    <footer className={styles.footer}>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {hasCustomer && hasActiveItems && total != null && (
        <p className={styles.hint}>
          {delivery.mode !== "live" ? "Тестовая оплата. Деньги не спишутся."
            : payment === "sbp" ? "Через СБП деньги спишутся сразу, без резервирования."
            : "Банк зарезервирует сумму на карте. Спишем её после подтверждения заказа производством. Если заказ не примем, отменим резерв."}
        </p>
      )}
      <Button ref={payRef} className={styles.pay} type="submit" form={formId} loading={busy}
        aria-haspopup={hasCustomer === false ? "dialog" : undefined} disabled={!hasActiveItems || hasCustomer === undefined || mixedSample || (hasCustomer && delivery.pending)}>
        <Image src="/storefront/product/buy.svg" className={styles.payIcon} alt="" width={20} height={20} />
        {!hasCustomer ? "Войти по почте" : !hasActiveItems ? "Оплатить" : total == null ? "Выбрать доставку" : "Оплатить · " + formatMoney(total)}
      </Button>
    </footer>
  );

  if (overlay) {
    return (
      <Drawer
        open={items !== null && !closing}
        onOpenChange={(nextOpen, details) => {
          if (nextOpen) return;
          if (creating.current) details.cancel();
          else setClosing(true);
        }}
        onOpenChangeComplete={finishCheckoutDismissal}
      >
        <DrawerPopup
          data-product-cart-entry={entryHeight !== undefined ? "" : undefined}
          data-cart-from-product={origin ? "" : undefined}
          style={entryHeight !== undefined
            ? { "--product-cart-entry-height": `${entryHeight}px` } as CSSProperties
            : origin ? { "--checkout-origin": origin + "px" } as CSSProperties : undefined}
          className={`${styles.shell} ${styles.sheet}`}
          variant="responsive"
          bottomSurface="var(--checkout-surface)"
          initialFocus={titleRef}
          finalFocus={() => document.querySelector<HTMLElement>("[data-cart-entry]") ?? true}
          onKeyDown={keepTabInCheckout}
        >
          {title}
          {illustration}
          <DrawerPanel className={styles.body} scrollFade={false}>{content}</DrawerPanel>
          {footer}
          {accountSignIn}
        </DrawerPopup>
      </Drawer>
    );
  }

  return (
    <main className={styles.page} data-page-surface="commerce">
      <article className={styles.shell}>
        {title}
        {illustration}
        <div className={styles.body}>{content}</div>
        {footer}
        {accountSignIn}
      </article>
    </main>
  );
}
