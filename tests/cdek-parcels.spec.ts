import { test, expect } from "@playwright/test";
import { parcels } from "@/lib/server/cdek-parcels";
import { cdekRequest } from "@/lib/server/cdek";
import { cdekMode, checkoutMode, providerUrl } from "@/lib/server/checkout-store";
import { list } from "@/lib/server/production/assortment-store";
import { saveRecord } from "@/lib/server/production/assortment-write";

test("Пробная коробка СДЭК учитывает правки склада, реальная отправка заблокирована", async ({}, info) => {
  const values = {
    DROPZONE_DB_PATH: info.outputPath("boxes.sqlite"),
    DROPZONE_CHECKOUT_MODE: "demo", DROPZONE_CDEK_LIVE_QUOTES: "1",
    DROPZONE_CDEK_DEFAULT_BOX_CODE: "", DROPZONE_CDEK_PILOT_BOX: "1", DROPZONE_CDEK_PARCELS: "",
  };
  const old = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  Object.assign(process.env, values);
  try {
    expect(checkoutMode()).toBe("demo");
    expect(cdekMode()).toBe("live");
    expect(() => providerUrl("YOOKASSA")).toThrow();
    await expect(cdekRequest("/orders", {})).rejects.toThrow(/только справочники/);
    const lines = [{ modelId: "garment-buro-6", quantity: 2 }, { modelId: "atelier-collaba", quantity: 1 }];
    const sizes = { length: 40, width: 30, height: 12, weight: 1000 };
    expect(parcels(lines)).toEqual([sizes, sizes, sizes]);
    expect(list("packaging-rules")).toHaveLength(3);
    const [box] = list("boxes");
    const input = { ...box, expected_version: box.version, unit_cost: 0 };
    expect(() => saveRecord("boxes", box.id, { ...input, cdek_parcel: { ...sizes, height: 1 } }, 1)).toThrow(/Наружные/);
    saveRecord("boxes", box.id, { ...input, cdek_parcel: { ...sizes, weight: 1250 } }, 1);
    expect(parcels(lines).map(parcel => parcel.weight)).toEqual([1250, 1250, 1250]);
    expect(list("boxes")).toHaveLength(1);
    process.env.DROPZONE_CHECKOUT_MODE = "live";
    expect(() => parcels(lines)).toThrow(/упаковки/);
    process.env.DROPZONE_CDEK_DEFAULT_BOX_CODE = "CDEK-PILOT";
    expect(parcels(lines)).toEqual(Array(3).fill({ ...sizes, weight: 1250 }));
  } finally {
    globalThis.galinaDropzoneDatabase?.close();
    globalThis.galinaDropzoneDatabase = undefined;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
