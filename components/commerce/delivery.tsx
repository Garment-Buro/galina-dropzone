"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ChevronRight, List, Map as MapIcon, MapPin, X } from "lucide-react";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkoutRequest } from "@/lib/api";
import type { CartEntry } from "@/lib/cart";
import { formatDeliveryTime, type CheckoutMode, type City, type DeliveryMethod, type DeliveryQuote, type DeliveryTarget, type PickupPoint } from "@/lib/checkout";
import type { CustomerAddress } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import { PickupMap } from "./pickup-map";
import styles from "./checkout.module.css";
import pickup from "./pickup.module.css";

function useDirectory<T>(path: string, delay = 0) {
  const [data, setData] = useState<{ path: string; value?: T; failure?: string }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void checkoutRequest<T>(path, undefined, "GET", controller.signal)
        .then(value => { if (!controller.signal.aborted) setData({ path, value }); })
        .catch(error => { if (!controller.signal.aborted) setData({ path, failure: error.message }); });
    }, delay);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, delay, attempt]);
  return { ...(path && data?.path === path ? data : {}), retry: () => { setData(undefined); retry(n => n + 1); } };
}

function PickupPicker({ city, current, onChoose }: {
  city: City; current?: string; onChoose: (point: PickupPoint) => void;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(false);
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<PickupPoint>();
  const [limit, setLimit] = useState(40);
  const points = useDirectory<{ points: PickupPoint[] }>(open ? "delivery/points?city=" + city.code : "");
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("ru");
    return points.value?.points.filter(item => !term || (item.address + " " + item.code).toLocaleLowerCase("ru").includes(term)) ?? [];
  }, [points.value, query]);
  const selected = filtered.find(item => item.code === (choice?.code ?? current));
  return <Dialog.Root open={open} onOpenChange={visible => {
    setOpen(visible);
    if (visible) { setChoice(undefined); setQuery(""); setLimit(40); }
  }}>
    <Dialog.Trigger type="button" className={pickup.trigger}>
      <MapIcon size={16} aria-hidden /> {current ? "Изменить пункт выдачи" : "Выбрать пункт выдачи"}
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Backdrop className={pickup.backdrop} />
      <Dialog.Popup className={pickup.popup}>
        <header>
          <Dialog.Title>СДЭК · {city.city}</Dialog.Title>
          <Dialog.Close aria-label="Закрыть выбор пункта"><X size={20} /></Dialog.Close>
        </header>
        <div className={pickup.search}>
          <Input aria-label="Поиск по адресу или коду" placeholder="Улица или код пункта" value={query} type="search"
            onChange={event => { setQuery(event.target.value); setLimit(40); }} />
          <button type="button" onClick={() => setList(!list)}>
            {list ? <MapIcon size={17} /> : <List size={17} />} {list ? "Карта" : "Список"}
          </button>
        </div>
        {points.failure ? <div className={pickup.center} role="alert">{points.failure}
          <Button type="button" onClick={points.retry}>Повторить</Button>
        </div> : !points.value || !filtered.length ? <div className={pickup.center} role="status">
          {!points.value ? "Ищем пункты выдачи…" : "Пункты не найдены"}
        </div> : list ? (
          <div className={pickup.options} role="group" aria-label="Пункты выдачи">
            {filtered.slice(0, limit).map(item => <button key={item.code} type="button" aria-pressed={selected === item}
              onClick={() => setChoice(item)}>{item.address}<small>{[item.code, item.hours].filter(Boolean).join(" · ")}</small></button>)}
            {limit < filtered.length && <Button type="button" variant="outline" onClick={() => setLimit(limit + 40)}>Показать ещё</Button>}
          </div>
        ) : <PickupMap points={filtered} onSelect={setChoice} selected={selected} />}
        <footer>
          {selected ? <><div><b>{selected.address}</b><small>{[selected.code, selected.hours].filter(Boolean).join(" · ")}</small></div>
            <Button type="button" className="w-full" onClick={() => { onChoose(selected); setOpen(false); }}>Получить здесь</Button>
          </> : <p>{list ? "Выберите пункт выдачи из списка" : "Нажмите на точку, чтобы узнать часы работы"}</p>}
        </footer>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}

type Form = { method: DeliveryMethod; query: string; city?: City; address: string; point?: { code: string; address: string } };
const initial: Form = { method: "pickup", query: "", address: "" };

function savedAddressForm(entry: CustomerAddress): Form {
  const destination = entry.destination;
  const pointCode = destination?.pointCode;
  return {
    method: pointCode ? "pickup" : "courier",
    city: destination?.city,
    query: destination?.city.city ?? "",
    address: pointCode ? "" : destination?.street || entry.address,
    point: pointCode ? { code: pointCode, address: entry.address } : undefined,
  };
}

export function useDelivery(items: CartEntry[], signedIn?: boolean) {
  const [form, set] = useState<Form>(initial);
  const [retry, refresh] = useState(0);
  const [state, update] = useState<{ request: string; quote?: DeliveryQuote; error?: string }>();
  const config = useDirectory<{ mode: CheckoutMode }>("delivery/config");
  const mode = config.value?.mode;
  // Changing a city invalidates the previously selected point and quote.
  const delivery: DeliveryTarget = form.method === "pickup"
    ? { method: form.method, cityCode: form.city?.code, pointCode: form.point?.code }
    : { method: form.method, cityCode: form.city?.code, address: form.address.trim() };
  const ready = form.city && (form.method === "pickup" ? form.point : form.address.trim().length >= 5);
  const request = ready && items.length ? JSON.stringify({
    items: items.map(({ selection, quantity }) => ({ selection, quantity })), delivery,
  }) : "";
  const result = request && state?.request === request ? state : undefined;
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void checkoutRequest<{ quote: DeliveryQuote }>("delivery/quote", JSON.parse(request), "POST", controller.signal)
        .then(({ quote }) => { if (!controller.signal.aborted) update({ quote, request }); })
        .catch(error => { if (!controller.signal.aborted) update({ request, error: error.message }); });
    }, form.method === "courier" ? 550 : 50);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [request, retry, signedIn, form.method]);
  const quote = result?.quote;
  const [expired, setExpired] = useState<string>();
  useEffect(() => {
    if (!quote) return;
    const timer = setTimeout(() => setExpired(quote.id), Math.max(0, quote.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [quote]);
  return {
    form, set, delivery, mode, quote: quote && quote.id !== expired ? quote : undefined,
    pending: Boolean(request && !result),
    error: quote && expired === quote.id ? "Срок тарифа истёк. Проверьте стоимость заново." : result?.error,
    recalculate: () => { update(undefined); refresh(n => n + 1); },
  };
}

function date(days: number) {
  return new Date(Date.now() + days * 86_400_000).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

export function DeliveryFields({ data, details, saved, onChange }: {
  data: ReturnType<typeof useDelivery>; details: RefObject<HTMLDetailsElement | null>; saved: CustomerAddress[]; onChange: () => void;
}) {
  const { form, mode, quote, error, pending } = data;
  const { method, query, city, point, address } = form;
  const matches = useDirectory<{ cities: City[] }>(!city && query.trim().length >= 2
    ? "delivery/cities?q=" + encodeURIComponent(query.trim()) : "", 300);
  function choose(update: Partial<Form>) {
    onChange();
    data.set({ ...form, ...update });
  }
  function changeMethod(method: DeliveryMethod) {
    choose({ method });
    if (details.current) details.current.open = true;
  }
  const short = method === "pickup" ? point?.address : address.trim();
  return <section className={styles.section + " " + styles.delivery} aria-labelledby="cart-delivery-heading">
    <h2 id="cart-delivery-heading">Доставка · СДЭК</h2>
    <div className={styles.deliveryChoices} role="group" aria-label="Способ доставки">
      {(["pickup", "courier"] as const).map(id => <label key={id} className={styles.choice}>
        <input type="radio" name="delivery" value={id} checked={method === id} onChange={() => changeMethod(id)}
          onClick={() => { if (details.current) details.current.open = true; }} />
        <span><b>{id === "pickup" ? "Пункт выдачи" : "Курьер"}</b></span>
      </label>)}
    </div>
    <details className={styles.setting} ref={details}>
      <summary className={styles.settingSummary}>
        <span className={styles.settingIcon}><MapPin size={16} aria-hidden /></span>
        <span className={styles.settingCopy}><b>{city?.city ?? "Выберите город"}</b>
          <small>{short || (method === "pickup" ? "Пункты на карте и в списке" : "Укажите адрес")}</small></span>
        <ChevronRight className={styles.settingChevron} size={15} aria-hidden />
      </summary>
      <div className={styles.fields}>
        {saved.length > 0 && <div className={styles.savedAddresses} role="group" aria-label="Сохранённые адреса">
          {saved.map(item => {
            const selection = savedAddressForm(item);
            const selected = method === selection.method && city?.code === selection.city?.code &&
              (method === "pickup" ? point?.code === selection.point?.code : address.trim() === selection.address.trim());
            return (
              <button key={item.id} type="button" className={styles.savedAddress}
                aria-pressed={selected} title={item.address} onClick={() => choose(selection)}>
                <span className={styles.settingIcon}><MapPin size={16} aria-hidden /></span>
                <span className={styles.settingCopy}><b>{item.label}</b><small>{item.address}</small></span>
              </button>
            );
          })}
        </div>}
        <label>Город
          <Input value={query} type="search" autoComplete="off" maxLength={100} placeholder="Начните вводить город"
            onChange={event => choose({ query: event.target.value, city: undefined, point: undefined })} />
        </label>
        {mode === "demo" && <p className={styles.hint}>Демо · Москва и Санкт-Петербург, пункты и тарифы условные</p>}
        {matches.failure ? <p className={styles.hint} role="alert">{matches.failure}
          <button type="button" className="ml-1 underline" onClick={matches.retry}>Повторить</button></p> :
          matches.value ? <div className={styles.cityOptions}>
            {!matches.value.cities.length && <p className={styles.hint}>Город не найден</p>}
            {matches.value.cities.map(item => <button key={item.code} type="button"
              onClick={() => choose({ city: item, query: item.city, point: undefined })}>
              {item.city}{item.region ? " · " + item.region : ""}
            </button>)}
          </div> : !city && query.trim().length >= 2 && <p className={styles.hint}>Ищем город…</p>}
        {method === "pickup" ? city && <PickupPicker city={city} current={point?.code} onChoose={item => choose({ point: item })} />
          : <label>Адрес курьерской доставки
            <Input value={address} maxLength={200} autoComplete="street-address"
              placeholder="Улица, дом, квартира" onChange={event => choose({ address: event.target.value })} />
          </label>}
      </div>
    </details>
    {pending && <p className={styles.hint} role="status">Уточняем тариф…</p>}
    {error && <p className={styles.hint} role="alert">{error}
      <button type="button" className="ml-1 underline" onClick={data.recalculate}>Обновить расчёт</button></p>}
    {quote && <div className={styles.timing} role="status">
      <p>Плановая готовность <b>{date(quote.productionDays)}</b></p>
      <p>Доставка после отправки <b>{formatDeliveryTime(quote)}</b></p>
      <p>Тариф до {new Date(quote.expiresAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
        <b>{quote.price ? formatMoney(quote.price) : "Бесплатно"}</b></p>
    </div>}
  </section>;
}

