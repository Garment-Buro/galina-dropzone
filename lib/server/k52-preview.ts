import { k52FileName, k52PatternQuery, type K52Selection } from "@/lib/gb-constructor/k52-dimensions";
import { checkoutMode } from "./checkout-store";
import { RequestError } from "./errors";
import { freezeQaBicep2d } from "./k52-qa-bicep-2d";

export function k52PreviewPort() {
    const port = process.env.K52_PREVIEW_PORT ?? "";
    return /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535 ? Number(port) : undefined;
}

export function k52TestOrdersAvailable() {
    return Boolean(k52PreviewPort()) && checkoutMode() === "demo";
}

export function fetchK52Preview(query: URLSearchParams, signal?: AbortSignal) {
    const port = k52PreviewPort();
    if (!port) throw new RequestError("Расчёт К52 выключен.", 503);
    const upstream = new URL(`http://127.0.0.1:${port}/pattern`);
    upstream.search = query.toString();
    const timeout = AbortSignal.timeout(6000);
    return fetch(upstream, {
        cache: "no-store", redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
}

export async function prepareK52Pattern(selection: K52Selection) {
    if (!k52TestOrdersAvailable()) throw new RequestError("Тестовый заказ К52 доступен в демонстрационном режиме.", 409);
    const query = k52PatternQuery(selection.dimensions);
    query.set("format", "dxf");
    query.set("calculationId", selection.calculationId);
    let response: Response;
    try { response = await fetchK52Preview(query); }
    catch { throw new RequestError("Сервис расчёта недоступен. Повторите сохранение.", 503); }
    if (response.status === 409) {
        throw new RequestError("Расчёт изменился. Обновите лекала в конструкторе и сохраните снова.", 409);
    }
    if (!response.ok || response.headers.get("content-type") !== "application/dxf") {
        throw new RequestError("Не удалось подтвердить лекала К52.", 422);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 1_000_000 || !bytes.includes("K52 EXPERIMENTAL / RELEASE=false / DO NOT CUT")) {
        throw new RequestError("Неверный формат проверочного DXF.", 422);
    }
    let qa2d;
    if (selection.dimensions.bicepMm || selection.dimensions.hemMm) {
        const response=await fetchK52Preview(k52PatternQuery(selection.dimensions)).catch(()=>null);
        if (!response?.ok) throw new RequestError("Не удалось получить подтверждённую 2D-схему.",409);
        const raw=await response.text();
        if(raw.length>1_000_000) throw new RequestError("2D-схема превышает предел учебного файла.",422);
        qa2d=freezeQaBicep2d(JSON.parse(raw),selection,bytes);
    }
    return { filename: k52FileName(selection.dimensions), bytes, calculationId: selection.calculationId,qa2d };
}
