import { constructorCatalog } from "@/lib/gb-constructor/catalog";

/** The pilot binds one stock record to each immutable public base. */
export function isPilotModel(id: number | null | undefined) {
  return constructorCatalog.some(model => model.id === id);
}
