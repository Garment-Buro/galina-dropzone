"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ChevronLeft, ChevronRight, House, List, Map as MapIcon, MapPin, Package, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkoutRequest } from "@/lib/api";
import type { CartEntry } from "@/lib/cart";
import { formatDeliveryTime, type CheckoutMode, type City, type DeliveryMethod, type DeliveryQuote, type DeliveryTarget, type PickupPoint } from "@/lib/checkout";
import type { CustomerAddress } from "@/lib/contracts";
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

function searchKey(value: string) {
  return value.toLowerCase().replaceAll("ё", "е").replace(/[^а-яa-z0-9]+/g, " ").trim();
}

function PickupPicker({ city, current, onChoose }: {
  city: City; current?: string; onChoose: (point: PickupPoint) => void;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<boolean | PickupPoint>(false);
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<PickupPoint>();
  const [limit, setLimit] = useState(40);
  const points = useDirectory<{ points: PickupPoint[] }>(open ? "delivery/points?city=" + city.code : "");
  const filtered = useMemo(() => {
    const terms = searchKey(query).split(" ");
    return points.value?.points.filter(item => {
      const key = searchKey(item.address + " " + item.code);
      return terms.every(term => key.includes(term));
    }) ?? [];
  }, [points.value, query]);
  const shown = typeof list === "object"
    ? filtered.filter(item => item.lat === list.lat && item.lng === list.lng)
    : filtered;
  const selected = shown.find(item => item.code === (choice?.code ?? current));
  return <Dialog.Root open={open} onOpenChange={visible => {
    setOpen(visible);
    if (visible) { setChoice(undefined); setQuery(""); setLimit(40); setList(false); }
  }}>
    <Dialog.Trigger type="button" className={pickup.trigger}>
      <MapIcon size={16} aria-hidden /> {current ? "Изменить пункт выдачи" : "Выбрать пункт выдачи"}
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Backdrop data-overlay="viewer" className={pickup.backdrop} />
      <Dialog.Popup data-cart-pickup="" className={pickup.popup} initialFocus={false}>
        <header>
          <Dialog.Title>СДЭК · {city.city}{points.value && <span aria-live="polite">Пунктов выдачи · {shown.length}</span>}</Dialog.Title>
          <Dialog.Close aria-label="Закрыть выбор пункта"><X size={20} /></Dialog.Close>
        </header>
        <div className={pickup.search}>
          <Input aria-label="Поиск по адресу или коду" placeholder="Улица или код пункта" value={query} type="search" maxLength={120}
            onChange={event => { setQuery(event.target.value); setLimit(40); if (list) setList(true); }} />
          <button type="button" onClick={() => {
            if (!list && selected) setLimit(Math.max(limit, filtered.indexOf(selected) + 1));
            setList(!list);
          }}>
            {list ? <MapIcon size={17} /> : <List size={17} />} {list ? "Карта" : "Список"}
          </button>
        </div>
        {points.failure ? <div className={pickup.center} role="alert">{points.failure}
          <Button type="button" onClick={points.retry}>Повторить</Button>
        </div> : !points.value || !shown.length ? <div className={pickup.center} role="status">
          {!points.value ? "Ищем пункты выдачи…" : query.trim() ? "По этому запросу ничего не найдено" : "В этом городе нет доступных пунктов. Попробуйте доставку курьером."}
        </div> : list ? (
          <div key={query} className={pickup.options} role="group" aria-label="Пункты выдачи">
            {shown.slice(0, limit).map(item => <button key={item.code} type="button" aria-pressed={selected === item}
              onClick={() => setChoice(item)}>{item.address}<small>{[item.code, item.hours].filter(Boolean).join(" · ")}</small></button>)}
            {limit < shown.length && <Button type="button" variant="outline" onClick={() => setLimit(limit + 40)}>Показать ещё</Button>}
            {typeof list === "object" && <Button type="button" variant="outline" onClick={() => setList(true)}>Все пункты</Button>}
          </div>
        ) : <PickupMap points={filtered} onSelect={setChoice} onLocation={setList} selected={selected} />}
        <footer>
          {selected ? <><div><b>{selected.address}</b><small>{[selected.code, selected.hours].filter(Boolean).join(" · ")}</small></div>
            <Button type="button" className="w-full" onClick={() => { onChoose(selected); setOpen(false); }}>Получить здесь</Button>
          </> : shown.length > 0 && <p>{list ? "Выберите пункт выдачи из списка" : "Нажмите на точку, чтобы узнать часы работы"}</p>}
        </footer>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}

type Form = { method: DeliveryMethod; query: string; city?: City; address: string; point?: { code: string; address: string } };
const initial: Form = { method: "pickup", query: "", address: "" };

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
  return new Date(Date.now() + days * 86_400_000).toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "Europe/Moscow" });
}

function SavedAddresses({ saved, form, onSelect }: {
  saved: CustomerAddress[]; form: Form; onSelect: (entry: CustomerAddress) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  function updateEdges() {
    const list = rail.current;
    if (!list) return;
    const start = list.scrollLeft <= 1;
    const end = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1;
    setEdges(old => old.start === start && old.end === end ? old : { start, end });
  }
  useEffect(() => {
    const list = rail.current;
    if (!list) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(list);
    return () => observer.disconnect();
  }, [saved]);

  function scroll(direction: number) {
    const list = rail.current;
    if (!list || list.children.length < 2) return;
    const distance = list.children[1].getBoundingClientRect().left - list.children[0].getBoundingClientRect().left;
    list.scrollBy({ left: direction * distance });
  }

  return (
    <div className={styles.addressPicker}>
      {saved.length > 2 && <button type="button" className={styles.addressStep} aria-label="Предыдущий адрес"
        disabled={edges.start} onClick={() => scroll(-1)}><ChevronLeft size={16} aria-hidden /></button>}
      <div className={styles.savedAddresses} role="group" aria-label="Сохранённые адреса" ref={rail} onScroll={updateEdges}>
        {saved.map(item => {
          const { destination, address } = item;
          const code = destination?.pointCode;
          const cityPrefix = destination ? destination.city.city + ", " : "";
          const Icon = code ? Package : House;
          const active = destination?.city.code === form.city?.code && (code
            ? form.method === "pickup" && code === form.point?.code
            : form.method === "courier" && form.address.trim() === (destination?.street || address));
          return (
            <button type="button" key={item.id} className={styles.savedAddress} aria-pressed={active}
              onClick={() => onSelect(item)} title={address}>
              <span className={styles.settingIcon}><Icon size={16} aria-hidden /></span>
              <span className={styles.settingCopy}>
                <b>{item.label}</b>
                <small>{cityPrefix && address.startsWith(cityPrefix) ? address.slice(cityPrefix.length) : address}</small>
              </span>
            </button>
          );
        })}
      </div>
      {saved.length > 2 && <button type="button" className={styles.addressStep} aria-label="Следующий адрес"
        disabled={edges.end} onClick={() => scroll(1)}><ChevronRight size={16} aria-hidden /></button>}
    </div>
  );
}

export function DeliveryFields({ data, details, saved, onChange }: {
  data: ReturnType<typeof useDelivery>; details: RefObject<HTMLDetailsElement | null>; saved: CustomerAddress[]; onChange: () => void;
}) {
  const { form, quote, error, pending } = data;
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
  function selectAddress(entry: CustomerAddress) {
    const destination = entry.destination;
    const pointCode = destination?.pointCode;
    choose({ method: pointCode ? "pickup" : "courier", city: destination?.city,
      query: destination?.city.city ?? "", address: pointCode ? "" : destination?.street || entry.address,
      point: pointCode ? { code: pointCode, address: entry.address } : undefined });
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
        {saved.length > 0 && <SavedAddresses saved={saved} form={form} onSelect={selectAddress} />}
        <label>Город
          <Input value={query} type="search" autoComplete="off" maxLength={100} placeholder="Начните вводить город"
            onChange={event => choose({ query: event.target.value, city: undefined, point: undefined })} />
        </label>
        {matches.failure ? <p className={styles.hint} role="alert">{matches.failure}
          <button type="button" className="ml-1 underline" onClick={matches.retry}>Повторить</button></p> :
          matches.value ? <div className={styles.cityOptions}>
            {!matches.value.cities.length && <p className={styles.hint}>Город не найден</p>}
            {matches.value.cities.map(item => <button key={item.code} type="button"
              onClick={() => choose({ city: item, query: item.city, point: undefined })}>
              {item.city}{item.region ? " · " + item.region : ""}
            </button>)}
          </div> : !city && query.trim().length >= 2 && <p className={styles.hint}>Ищем город…</p>}
        {method === "pickup" ? city && <PickupPicker key={city.code} city={city} current={point?.code} onChoose={item => choose({ point: item })} />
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
    </div>}
  </section>;
}

