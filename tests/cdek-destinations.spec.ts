import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { DeliveryTarget } from "@/lib/checkout";
import { getCustomerSettings, rememberCheckout, saveCustomerAddress } from "@/lib/server/customer";
import { transaction } from "@/lib/server/db";
import { signInVerifiedPartner } from "@/lib/server/partners";

const city = { city: "Москва", code: 44 };
const street = "дер. Ближние Прудищи, 2/1";
const address = city.city + ", " + street;

test("Один адрес сохраняет разные коды ПВЗ и отдельную доставку курьером без дублей", async ({}, info) => {
  const previous = process.env.DROPZONE_DB_PATH;
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  process.env.DROPZONE_DB_PATH = info.outputPath("destinations.sqlite");
  try {
    const owner = transaction(db => signInVerifiedPartner(db, "owner@example.test")).partner.identityId;
    saveCustomerAddress(owner, { label: "Дом", address });
    function remember(delivery: DeliveryTarget) {
      transaction(db => rememberCheckout(db, owner, {
        delivery, city, deliveryPrice: 300, deliveryAddress: address,
        payment: "card", recipient: { name: "Покупатель", phone: "+79990000001" },
        offerAccepted: true, privacyAccepted: true,
      }));
    }
    for (let i = 0; i < 2; i++) {
      for (const pointCode of ["MSK335", "MSK2582"]) remember({ method: "pickup", cityCode: city.code, pointCode });
      remember({ method: "courier", cityCode: city.code, address: street });
    }
    const { addresses } = getCustomerSettings(owner);
    expect(addresses).toHaveLength(3);
    expect(addresses[0]).toMatchObject({ label: "Дом", destination: { city, street } });
    expect(addresses.map(item => item.destination?.pointCode)).toEqual([undefined, "MSK335", "MSK2582"]);
    expect(new Set(addresses.map(item => item.label)).size).toBe(3);
  } finally {
    globalThis.galinaDropzoneDatabase?.close();
    globalThis.galinaDropzoneDatabase = undefined;
    if (previous === undefined) delete process.env.DROPZONE_DB_PATH;
    else process.env.DROPZONE_DB_PATH = previous;
  }
});

test.use({ baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000" });
test("Карта даёт выбрать любой ПВЗ с одинаковыми координатами", async ({ page }) => {
  const points = ["MSK335", "MSK2582"].map(code => ({
    code, cityCode: city.code, address, lat: 55.574925, lng: 37.697576,
  }));
  await page.route("https://tile.openstreetmap.org/**", route => route.fulfill({
    contentType: "image/svg+xml", body: '<svg width="256" height="256" xmlns="http://www.w3.org/2000/svg"/>',
  }));
  await page.route("**/api/delivery/cities?*", route => route.fulfill({ json: { cities: [city] } }));
  await page.route("**/api/delivery/points?*", route => route.fulfill({ json: { points } }));
  await page.route("**/api/delivery/quote", route => route.fulfill({ json: { quote: {
    id: randomUUID(), subtotal: 16750, price: 390, expiresAt: Date.now() + 60000, productionDays: 5,
  } } }));
  await page.addInitScript(product => localStorage.setItem("galina-dropzone-cart", JSON.stringify([product])), {
    id: randomUUID(), quantity: 1, image: "/storefront/product/atelier-source.png", color: "black", price: 16750,
    name: "Худи", selection: { kind: "custom", design: { modelId: "atelier-collaba", size: "M", color: "black" } },
  });
  await page.goto("/cart");
  await page.getByText("Выберите город", { exact: true }).click();
  await page.getByRole("searchbox", { name: "Город" }).fill("Мос");
  await page.getByRole("button", { name: "Москва", exact: true }).click();
  for (const { code } of points) {
    await page.getByRole("button", { name: /^(Выбрать|Изменить) пункт выдачи$/ }).click();
    await page.getByTitle("Выбрать пункт в этом месте · 2").click();
    const options = page.getByRole("group", { name: "Пункты выдачи" });
    await options.getByRole("button", { name: new RegExp(code) }).click();
    const request = page.waitForRequest("**/api/delivery/quote");
    await page.getByRole("button", { name: "Получить здесь" }).click();
    expect((await request).postDataJSON().delivery.pointCode).toBe(code);
  }
});
