import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { changedFieldStyles } from "../components/storefront/product-wardrobe";
import type { ConstructorDecoration, ConstructorDraftState } from "../lib/gb-constructor/types";
import { defaultLettering } from "../lib/lettering-options";
import { createOrder, getOrder, quoteOrderLines } from "../lib/server/commerce";
import { saveCustomerConfiguration } from "../lib/server/customer";
import { database } from "../lib/server/db";
import { freezeOrderImages, prepareRender, resolveRender } from "../lib/server/design-previews";
import { textForLayer, unpackFields, validateFields } from "../lib/server/design-render";
import { getPublicProduct } from "../lib/server/products";
import { purchaseSchema } from "../lib/server/validation";

const dbPath = process.env.DROPZONE_DB_PATH;
test.beforeEach(({}, info) => {
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  process.env.DROPZONE_DB_PATH = info.outputPath("fields.sqlite");
});

test.afterEach(() => {
  globalThis.galinaDropzoneDatabase?.close();
  globalThis.galinaDropzoneDatabase = undefined;
  if (dbPath === undefined) delete process.env.DROPZONE_DB_PATH;
  else process.env.DROPZONE_DB_PATH = dbPath;
});

function account() {
  const identity = randomUUID();
  database().prepare(`INSERT INTO partners(identity_id, verification_method, tax_status, offer_accepted_at,
    data_accepted_at, parent_consent, self_employed_verified, verified_email, display_name)
    VALUES(?, '', '', '', '', 0, 0, ?, 'Тестовый пользователь')`).run(identity, identity + "@example.test");
  return identity;
}

const field: ConstructorDecoration = {
  uid: "name", variantId: "custom_name", name: "Имя", categoryId: "prints", view: "back",
  price: 80, image: "", originalWidth: 120, originalHeight: 72,
  widthCm: 12, heightCm: 7.2, x: 400, y: 430, scale: 1, rotation: 5,
  text: { content: "Анна", maxLength: 12, editable: true, fontId: "mono", fontSize: 40, color: "#ffffff" },
};
const logo: ConstructorDecoration = {
  ...field, uid: "brand", variantId: "custom_brand", y: 340, rotation: 0,
  text: { ...field.text!, content: "ATELIER", editable: false },
};
const draft: ConstructorDraftState = {
  activeView: "back", canvasPixelSize: { width: 800, height: 800 },
  modelBounds: { x: 40, y: 10, width: 720, height: 780 },
  customization: {
    kind: "constructor", selectedSize: "M", selectedColor: "Черный", totalPrice: 4060,
    modelImages: { front: "/gb-constructor/models/oversize-front.jpeg", back: "/gb-constructor/models/oversize-back.jpeg" },
    canvas: { widthCm: 80, heightCm: 80 }, garment: { widthCm: 72, heightCm: 78 }, decorations: [field, logo],
  },
};
const fields = { name: "Ольга" };
const fieldStyles = { name: { fontId: "serif", color: "#ff9762" } } as const;

test("Только открытые поля принимают текст, цвет и шрифт, положение остаётся у автора", () => {
  const old = validateFields(draft, fields);
  expect(unpackFields(old)).toEqual({ fields });
  expect(textForLayer(field, old)).toMatchObject({ content: "Ольга", fontId: "mono", color: "#ffffff" });
  expect(textForLayer(logo, { brand: "замена" })).toEqual(logo.text);
  expect(() => validateFields(draft, {}, false, fieldStyles)).toThrow("Введите надпись");
  expect(() => validateFields(draft, { ...fields, extra: "Ещё" })).toThrow("закрыто");
  expect(() => validateFields(draft, fields, false, { brand: fieldStyles.name })).toThrow("закрыто");
  expect(() => validateFields(draft, { name: "Слишком длинная надпись" })).toThrow("до 12");
  const selection = { kind: "product", size: "M", slug: "hoodie" };
  for (const style of [{ color: "red" }, { fontId: "unexpected" }, { rotation: 30 }, { content: "добавить" }]) {
    const customization = { color: "black", lettering: [], fields, fieldStyles: { name: { ...fieldStyles.name, ...style } } };
    expect(purchaseSchema.safeParse({ ...selection, customization }).success).toBe(false);
  }
});

test("Настройки надписи проходят через превью, шкаф, заказ и векторный файл печати", async () => {
  const db = database();
  const buyer = account(), owner = account(), revision = randomUUID();
  const slug = "item-" + revision;
  db.prepare(`INSERT INTO partner_items (id, partner_id, slug, name, model_id, color, size, inscription, status)
      VALUES (?,?,?,'Худи','garment-buro-6','black','M','','published')`).run(revision, owner, slug);
  db.prepare(`INSERT INTO partner_constructor_designs(id, item_id, product_id, document, price, size, color, status, current, front, back)
      VALUES (?,?,6,?,4060,'M','black','published',1,?,?)`).run(revision, revision, JSON.stringify(draft), Buffer.alloc(0), Buffer.alloc(0));
  const product = getPublicProduct(slug)!;
  expect(product.textFields).toHaveLength(1);
  expect(product.textFields![0]).toMatchObject({ id: "name", color: "#ffffff", fontId: "mono", box: { x: 50, rotation: 5 } });
  expect(changedFieldStyles(product, fieldStyles)).toEqual(fieldStyles);
  expect(changedFieldStyles(product, { name: { fontId: "mono", color: "#FFFFFF" } })).toEqual({});
  const before = prepareRender(product, "M", fields);
  const after = prepareRender(product, "M", fields, false, false, undefined, fieldStyles);
  expect(after.boxes).toEqual(before.boxes);
  expect(Object.keys(after.boxes)).toEqual(["name"]);
  expect(after.boxes.name.y).toBeCloseTo(50 + 30 / 7.2);
  expect(after.id).not.toBe(before.id);
  const initial = await resolveRender(before.id, "back", false);
  const image = await resolveRender(after.id, "back", false);
  expect(initial.equals(image)).toBe(false);

  const customization = { color: "black", lettering: [], fields, fieldStyles };
  const selection = purchaseSchema.parse({ kind: "product", size: "M", slug, constructorDesignId: revision, customization });
  const configuration = saveCustomerConfiguration(buyer, selection);
  expect(configuration.selection).toMatchObject({ customization });
  expect(configuration.image).toBe(after.back);
  const { order } = createOrder({ requestId: randomUUID(), items: [{ selection, quantity: 1 }] }, undefined, buyer);
  await freezeOrderImages(order.items, buyer);
  expect(getOrder(order.id, undefined, buyer).items[0]).toMatchObject({
    inscription: "Ольга", image: after.back, selection: { customization },
  });
  const job = db.prepare("SELECT specification, back FROM order_artwork WHERE line_id=?").get(order.items[0].id)!;
  const layers = JSON.parse(String(job.specification)).layers;
  expect(layers[0].text).toMatchObject({ content: "Ольга", ...fieldStyles.name, fontSize: 40 });
  expect(layers[1].text).toMatchObject(logo.text!);
  expect(Buffer.from(job.back as Uint8Array).toString()).toContain('fill="#ff9762"');
});

test("Старую надпись из шкафа может заказать только её владелец, без изменения слоёв", () => {
  const buyer = account(), stranger = account();
  const customization = {
    color: "graphite", lettering: [{ text: "Анна", font: "grotesk", color: "#ffffff", x: 50, y: 40, scale: 1 }],
  };
  const selection = purchaseSchema.parse({ kind: "product", slug: "atelier-collaba", size: "M", customization });
  const lines = [{ selection, quantity: 1 }];
  expect(() => quoteOrderLines(lines, undefined, buyer)).toThrow("открыл автор");
  expect(() => saveCustomerConfiguration(buyer, selection)).toThrow("открыл автор");
  database().prepare(`INSERT INTO customer_configurations (id,owner_id,selection,name,image,price,color,inscription)
    VALUES (?,?,?,'Худи','',16750,'graphite','Анна')`).run(randomUUID(), buyer, JSON.stringify(selection));
  expect(quoteOrderLines(lines, undefined, buyer)[0].inscription).toBe("Анна");
  expect(() => quoteOrderLines(lines, undefined, stranger)).toThrow("открыл автор");
  customization.lettering[0].text = "Ольга";
  expect(() => saveCustomerConfiguration(buyer, purchaseSchema.parse({ ...selection, customization }))).toThrow("открыл автор");
});

test("Старый конструктор сохраняет совместимость, при открытии из шкафа нельзя менять его надпись", () => {
  const buyer = account(), stranger = account();
  const design = { modelId: "atelier-collaba", size: "M", color: "sand", inscription: "Анна" } as const;
  const original = saveCustomerConfiguration(buyer, { kind: "custom", design });
  const layer = defaultLettering(design.modelId, design.inscription, design.color);
  const selection = {
    kind: "product" as const, size: "L" as const, slug: design.modelId,
    customization: { color: "black" as const, lettering: [layer] },
  };
  const lines = [{ selection, quantity: 1 }];
  expect(quoteOrderLines(lines, undefined, buyer)[0].inscription).toBe(design.inscription);
  expect(() => quoteOrderLines(lines, undefined, stranger)).toThrow("открыл автор");
  expect(() => saveCustomerConfiguration(buyer, { ...selection, slug: "cropped-zip-hoodie" })).toThrow("открыл автор");
  expect(() => saveCustomerConfiguration(buyer, {
    ...selection, customization: { ...selection.customization, lettering: [{ ...layer, x: layer.x + 1 }] },
  }, original.id)).toThrow("открыл автор");
  expect(saveCustomerConfiguration(buyer, selection, original.id).selection).toEqual(selection);
});
