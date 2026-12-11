import { api } from "@/lib/api";
import { maxDesignBytes, type ConstructorSave } from "./snapshot";

export function saveConstructor(input: ConstructorSave) {
    if (new Blob([JSON.stringify(input)]).size > maxDesignBytes) {
        throw new Error("Макет слишком большой. Уменьшите размер загруженных изображений.");
    }
    return api.savePartnerConstructor(input);
}

export function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : "Не удалось сохранить вещь.";
}
