import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  courierPrice, pickupPoint, type CheckoutDetails, type CheckoutInput, type City, type DeliveryQuote,
  type DeliveryTarget, type PickupPoint,
} from "@/lib/checkout";
import { parcels } from "./cdek-parcels";
import { cdekMode, checkoutInt, checkoutMode, checkoutSetting, checkoutStore, parseProvider, providerRequest, providerUrl } from "./checkout-store";
import { RequestError } from "./errors";

let token: { value: string; until: number; host: string } | undefined;
let pendingToken: Promise<string> | undefined;
async function authorize(host: string) {
  if (token && token.host === host && token.until > Date.now()) return token.value;
  pendingToken ??= (async () => {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: checkoutSetting("CDEK_CLIENT_ID"),
      client_secret: checkoutSetting("CDEK_CLIENT_SECRET"),
    });
    const data = parseProvider(await providerRequest(host + "/oauth/token", { method: "POST", body }));
    const auth = z.object({ access_token: z.string().min(1), expires_in: z.int().positive() }).safeParse(data);
    if (!auth.success) throw new RequestError("Не удалось подключиться к СДЭК.", 503);
    token = { value: auth.data.access_token, until: Date.now() + (auth.data.expires_in - 15) * 1000, host };
    return token.value;
  })().finally(() => { pendingToken = undefined; });
  return pendingToken;
}

export async function cdekRequest(path: string, data?: object, pdf = false) {
  if (checkoutMode() === "demo" && !(path === "/calculator/tariff" && data ||
    !data && (path.startsWith("/location/suggest/cities?") || path.startsWith("/deliverypoints?")))) {
    throw new RequestError("В тестовом магазине доступны только справочники и расчёт доставки.", 409);
  }
  const host = providerUrl("CDEK");
  const bearer = await authorize(host);
  return providerRequest(host + path, {
    method: data ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + bearer,
      Accept: pdf ? "application/pdf" : "application/json",
      ...(data && { "Content-Type": "application/json" }),
    },
    body: data ? JSON.stringify(data) : undefined,
  }, 16 * 1024 * 1024);
}

export async function cdekJson(path: string, data?: object) {
  const response = parseProvider(await cdekRequest(path, data));
  const result = z.object({
    errors: z.array(z.unknown()).optional(),
    requests: z.array(z.object({ errors: z.array(z.unknown()).optional(), state: z.string().optional() })).optional(),
  }).safeParse(response);
  if (result.success && (result.data.errors?.length || result.data.requests?.some(item => item.errors?.length || item.state === "INVALID"))) {
    throw new RequestError("СДЭК не подтвердил запрос. Проверьте адрес и условия отправления.", 409);
  }
  return response;
}

const demoCities = [{ city: "Москва", code: 44 }, { city: "Санкт-Петербург", code: 137 }];
const demoPoints: PickupPoint[] = [
  { code: "DEMO-MSK-01", cityCode: 44, address: pickupPoint.address, lat: 55.7847, lng: 37.5548, hours: "Ежедневно, 10–20" },
  { code: "DEMO-MSK-02", cityCode: 44, address: "Москва, ул. Тверская, 18", lat: 55.7665, lng: 37.6059, hours: "Ежедневно, 10–21" },
  { code: "DEMO-MSK-03", cityCode: 44, address: "Москва, ул. Арбат, 38", lat: 55.7486, lng: 37.5891, hours: "Ежедневно, 9–20" },
  { code: "DEMO-SPB-01", cityCode: 137, address: "Санкт-Петербург, Невский проспект, 23", lat: 59.9359, lng: 30.3254, hours: "Ежедневно, 9–20" },
  { code: "DEMO-SPB-02", cityCode: 137, address: "Санкт-Петербург, ул. Большая Морская, 44", lat: 59.9327, lng: 30.3111, hours: "Ежедневно, 10–21" },
];

const suggestion = z.object({
  code: z.int().positive(), country_code: z.literal("RU"), full_name: z.string().trim().min(1).max(512),
});
const cityQueries = new Map<string, { until: number; cities: City[] }>();

export async function cities(query: string): Promise<City[]> {
  const mode = cdekMode();
  if (mode === "demo") {
    return demoCities.filter(({ city }) => city.toLowerCase().includes(query.toLowerCase()));
  }
  // /location/cities matches a complete name. The suggest endpoint accepts prefixes.
  const key = mode + ":" + query.toLowerCase();
  const cached = cityQueries.get(key);
  if (cached && cached.until > Date.now()) return cached.cities;
  const raw = await cdekJson("/location/suggest/cities?" + new URLSearchParams({ country_code: "RU", name: query }));
  if (!Array.isArray(raw)) throw new RequestError("Справочник городов СДЭК недоступен.", 503);
  const items: City[] = [];
  for (const entry of raw) {
    const row = suggestion.safeParse(entry).data;
    if (!row || items.some(city => city.code === row.code)) continue;
    const [city, ...parts] = row.full_name.split(/,\s*/);
    if (parts.at(-1) === "Россия") parts.pop();
    if (city) items.push({ code: row.code, city, region: parts.join(", ") || undefined });
  }
  const put = checkoutStore().prepare("INSERT OR REPLACE INTO checkout_cities(mode,code,details) VALUES(?,?,?)");
  for (const item of items) put.run(mode, item.code, JSON.stringify(item));
  if (cityQueries.size >= 500) cityQueries.delete(cityQueries.keys().next().value!);
  cityQueries.set(key, { until: Date.now() + 3600_000, cities: items });
  return items;
}

function knownCity(code: number): City {
  const row = checkoutStore().prepare("SELECT details FROM checkout_cities WHERE mode=? AND code=?").get(cdekMode(), code);
  const city = cdekMode() === "demo" ? demoCities.find(item => item.code === code) :
    row?.details && JSON.parse(String(row.details));
  if (!city) throw new RequestError("Выберите город из списка СДЭК.");
  return city;
}

const office = z.object({
  code: z.string().min(1).max(64), work_time: z.string().nullish(),
  weight_max: z.number().nullish(), is_handout: z.boolean().optional(), is_obsolete: z.boolean().optional(), type: z.string().optional(),
  location: z.object({
    city_code: z.int(), city: z.string(), latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180), address: z.string(), address_full: z.string().nullish(),
  }),
});
const refreshing = new Map<number, Promise<PickupPoint[]>>();
async function refreshPoints(cityCode: number) {
  const raw = await cdekJson("/deliverypoints?" + new URLSearchParams({ type: "PVZ", country_code: "RU", city_code: String(cityCode) }));
  if (!Array.isArray(raw)) throw new RequestError("Список пунктов выдачи временно недоступен.", 503);
  const points = raw.flatMap(entry => {
    const data = office.safeParse(entry).data;
    if (!data || data.is_handout === false || data.is_obsolete || data.location.city_code !== cityCode || (data.type && data.type !== "PVZ")) return [];
    const { city, latitude, longitude, address, address_full } = data.location;
    return [{ code: data.code, cityCode, address: (address ? city + ", " + address : address_full || city).slice(0, 512),
      lat: latitude, lng: longitude, hours: data.work_time?.slice(0, 250), maxWeightKg: data.weight_max || undefined }];
  });
  if (raw.length && !points.length) throw new RequestError("СДЭК не вернул доступных пунктов выдачи.", 503);
  checkoutStore().prepare("INSERT OR REPLACE INTO checkout_directories(mode,city_code,points,updated_at) VALUES(?,?,?,?)")
    .run(cdekMode(), cityCode, JSON.stringify(points), Date.now());
  return points;
}

export async function pointsForCity(cityCode: number): Promise<PickupPoint[]> {
  knownCity(cityCode);
  if (cdekMode() === "demo") return demoPoints.filter(item => item.cityCode === cityCode);
  const row = checkoutStore().prepare("SELECT points,updated_at FROM checkout_directories WHERE mode=? AND city_code=?")
    .get(cdekMode(), cityCode);
  if (row && Date.now() - Number(row.updated_at) < 12 * 3600_000) return JSON.parse(String(row.points));
  let request = refreshing.get(cityCode);
  if (!request) {
    request = refreshPoints(cityCode).finally(() => refreshing.delete(cityCode));
    refreshing.set(cityCode, request);
  }
  return request;
}

type Line = { quantity: number; modelId: string; price: number };
function quoteDigest(delivery: DeliveryTarget, lines: Line[]) {
  return createHash("sha256").update(JSON.stringify([
    checkoutMode(), cdekMode(), delivery.method, delivery.cityCode, delivery.method === "pickup" ? delivery.pointCode : delivery.address,
    lines.map(({ modelId, quantity, price }) => [modelId, quantity, price]), parcels(lines),
  ])).digest("hex");
}

const productionDays = 3;

type Snapshot = Pick<CheckoutDetails, "deliveryPrice" | "deliveryAddress" | "packages" | "mode" | "senderCityCode" | "tariff" | "city" | "periodMin" | "periodMax" | "productionDays">;

function demoSnapshot(delivery: DeliveryTarget, lines: Line[]): Snapshot {
  const city = knownCity(delivery.cityCode ?? 44);
  const point = delivery.method === "pickup" ? demoPoints.find(p => p.cityCode === city.code && p.code === (delivery.pointCode ?? demoPoints[0].code)) : null;
  if (delivery.method === "pickup" && !point) throw new RequestError("Выберите пункт выдачи.");
  return {
    mode: "demo", city, packages: parcels(lines), productionDays,
    deliveryPrice: point ? 0 : courierPrice, periodMin: point ? 2 : 1, periodMax: point ? 4 : 3,
    deliveryAddress: delivery.method === "courier" ? city.city + ", " + delivery.address : point!.address,
  };
}

const amount = z.union([z.string().regex(/^\d+(?:\.\d{1,2})?$/), z.number()]).transform(Number).pipe(z.number().min(0).max(1_000_000));
const tariffData = z.object({
  delivery_sum: amount, total_sum: amount.optional(), currency: z.literal("RUB").optional(),
  period_min: z.int().min(0).max(3650).nullish(), period_max: z.int().min(0).max(3650).nullish(),
});
async function carrierSnapshot(delivery: DeliveryTarget, lines: Line[]): Promise<Snapshot> {
  const city = knownCity(delivery.cityCode ?? 0);
  const packages = parcels(lines);
  const pickup = delivery.method === "pickup";
  let address: string;
  if (pickup) {
    const point = (await pointsForCity(city.code)).find(p => p.code === delivery.pointCode);
    if (!point) throw new RequestError("Пункт выдачи недоступен. Выберите другой.");
    if (point.maxWeightKg && packages.some(p => p.weight > point.maxWeightKg! * 1000)) throw new RequestError("Превышено ограничение по весу для этого пункта.");
    address = point.address;
  } else address = city.city + ", " + delivery.address;
  const tariff = checkoutInt(pickup ? "CDEK_PICKUP_TARIFF" : "CDEK_COURIER_TARIFF", pickup ? 136 : 137);
  const senderCityCode = checkoutInt("CDEK_SENDER_CITY_CODE");
  const raw = await cdekJson("/calculator/tariff", {
    type: 1, currency: 1, tariff_code: tariff, from_location: { code: senderCityCode },
    to_location: { code: city.code }, packages,
  });
  const result = tariffData.safeParse(raw).data;
  if (!result || (result.period_min != null && result.period_max != null && result.period_min > result.period_max)) {
    throw new RequestError("СДЭК не подтвердил тариф. Повторите расчёт.", 502);
  }
  return {
    mode: checkoutMode(), city, packages, senderCityCode, tariff, deliveryAddress: address,
    // Catalog and orders use whole rubles, including the displayed carrier fee.
    deliveryPrice: Math.ceil(result.total_sum ?? result.delivery_sum), periodMin: result.period_min ?? undefined,
    periodMax: result.period_max ?? undefined, productionDays,
  };
}

export async function calculateDelivery(delivery: DeliveryTarget, lines: Line[]): Promise<DeliveryQuote> {
  const digest = quoteDigest(delivery, lines);
  const detail = cdekMode() === "demo" ? demoSnapshot(delivery, lines) : await carrierSnapshot(delivery, lines);
  const id = randomUUID();
  const expiresAt = Date.now() + 15 * 60_000;
  const db = checkoutStore();
  db.prepare("DELETE FROM checkout_quotes WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO checkout_quotes(id,digest,details,expires_at) VALUES (?,?,?,?)")
    .run(id, digest, JSON.stringify(detail), expiresAt);
  return {
    id, expiresAt, price: detail.deliveryPrice, address: detail.deliveryAddress, mode: cdekMode(),
    subtotal: lines.reduce((sum, line) => sum + line.quantity * line.price, 0),
    periodMin: detail.periodMin, periodMax: detail.periodMax, productionDays: detail.productionDays!,
  };
}

export function confirmDelivery(input: CheckoutInput, lines: Line[]): CheckoutDetails {
  if (!input.quoteId && cdekMode() === "demo") return { ...input, ...demoSnapshot(input.delivery, lines) };
  const row = checkoutStore().prepare("SELECT * FROM checkout_quotes WHERE id=? AND expires_at > ?")
    .get(input.quoteId ?? "", Date.now());
  if (!row || row.digest !== quoteDigest(input.delivery, lines)) {
    throw new RequestError("Состав заказа или тариф изменился. Обновите стоимость доставки.", 409);
  }
  const details: Snapshot = JSON.parse(String(row.details));
  if (details.mode !== checkoutMode()) throw new RequestError("Обновите условия доставки.", 409);
  return { ...input, ...details };
}

// Reprice outside the order transaction. An order replay has already frozen
// the amount and must work even when the carrier is currently unavailable.
export async function recheckDelivery(input: CheckoutInput, lines: Line[]) {
  const saved = confirmDelivery(input, lines);
  if (cdekMode() === "demo") return;
  if (checkoutMode() !== "demo") checkoutSetting("CDEK_SENDER_NAME");
  const latest = await carrierSnapshot(input.delivery, lines);
  if (latest.deliveryPrice !== saved.deliveryPrice || latest.deliveryAddress !== saved.deliveryAddress ||
    latest.senderCityCode !== saved.senderCityCode || latest.tariff !== saved.tariff ||
    latest.periodMin !== saved.periodMin || latest.periodMax !== saved.periodMax ||
    JSON.stringify(latest.packages) !== JSON.stringify(saved.packages) || latest.productionDays !== saved.productionDays) {
    checkoutStore().prepare("DELETE FROM checkout_quotes WHERE id=?").run(input.quoteId!);
    throw new RequestError("Изменились условия доставки. Проверьте обновлённый тариф и подтвердите заказ.", 409);
  }
}
