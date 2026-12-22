import { SIZE_FIT_RANGES } from "@/lib/gb-constructor/constants";
import { lengthScale, matchesLength, nearestLength, type FitGuide } from "@/lib/gb-constructor/fit-guide";
import type { PurchaseFit } from "@/lib/contracts";
import type { ModelDetail } from "@/lib/production/referenceDirectory";
import { initAssortment, list, record } from "./production/assortment-store";
import { isPilotModel } from "@/lib/production/pilotModels";
import { RequestError } from "./errors";

// Project only display measurements, never a production record or a price.
export function publicFitGuide(model: ModelDetail): FitGuide {
    const scales: FitGuide["scales"] = {};
    let photo: FitGuide["photo"];
    for (const row of model.sizes) {
        if (row.is_active === false || !Object.hasOwn(SIZE_FIT_RANGES, row.code)) continue;
        const { code } = row;
        const base = Number(row.base_length_cm);
        const width = Number(row.base_width_cm);
        const min = Number(row.min_length_cm), max = Number(row.max_length_cm);
        const minHeight = Number(row.min_height_cm), maxHeight = Number(row.max_height_cm);
        if (min > 0 && min < max && min <= base && base <= max && max <= 1000 &&
            minHeight > 0 && minHeight < maxHeight && maxHeight <= 1000) {
            scales[code] = { min, max, defaultValue: nearestLength({ min, max }, base), minHeight, maxHeight };
        } else if (base > 0 && isPilotModel(model.id)) {
            scales[code] = lengthScale(code, undefined, base);
        }
        if (code === model.base_size_code && base && width) {
            photo = { size: code, length: base, width,
                name: model.fit_model_name?.trim() || undefined, height: Number(model.fit_model_height_cm) || undefined };
        }
    }
    return { scales, photo };
}

export function guideForModel(modelId: string): FitGuide | undefined {
    initAssortment();
    const id = Number(/^garment-buro-(\d+)$/.exec(modelId)?.[1]);
    const model = isPilotModel(id) ? record("models", id) :
        list("models").find(row => row.code.toLowerCase() === modelId && row.is_active);
    return model && publicFitGuide(model);
}

export function checkFitLength(size: string, fit?: PurchaseFit, guide?: FitGuide) {
    if (fit?.garmentLengthCm !== undefined && !matchesLength(lengthScale(size, guide), fit))
        throw new RequestError("Проверьте длину и рост. Откройте настройку посадки заново.", 422);
}
