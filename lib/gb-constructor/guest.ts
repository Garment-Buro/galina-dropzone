import { constructorSaveSchema, maxDesignBytes, type ConstructorSave } from "./snapshot";

const key = "dropzone:garment-buro-draft";

export function readGuestConstructor() {
    try {
        const raw = sessionStorage.getItem(key);
        return raw ? constructorSaveSchema.safeParse(JSON.parse(raw)).data : undefined;
    } catch {
        return undefined;
    }
}

export function stageGuestConstructor(input: ConstructorSave) {
    const serialized = JSON.stringify(input);
    if (new Blob([serialized]).size > maxDesignBytes) throw new Error("Макет слишком большой для сохранения. Уменьшите изображения.");
    sessionStorage.setItem(key, serialized);
}

export function discardGuestConstructor(requestId: string) {
    if (readGuestConstructor()?.requestId === requestId) sessionStorage.removeItem(key);
}
