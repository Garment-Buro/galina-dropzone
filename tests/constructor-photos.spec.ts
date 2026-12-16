import { test, expect, type APIRequestContext } from "@playwright/test";
import { createHash } from "node:crypto";
import { Client } from "minio";
import { buffer } from "node:stream/consumers";
import sharp from "sharp";
import { photoMaxBytes, photoPartBytes, photoPath, type Photo } from "../lib/gb-constructor/photos";
import { receivePhoto } from "../lib/server/photo-upload";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

test.skip(!isolated, "Для загрузки файлов нужна изолированная локальная база");
test.use({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.setTimeout(90_000);
test.beforeEach(() => { openTestDb().close(); });

async function png(index: number) {
  return sharp({ create: { width: 1440, height: 360, channels: 4, background: { r: index * 10, g: 150, b: 200, alpha: 0.8 } } }).png().toBuffer();
}
async function gallery(api: APIRequestContext): Promise<Photo[]> {
  const response = await api.post("/api/design/session");
  expect(response.status()).toBe(200);
  return (await response.json()).photos;
}
async function upload(api: APIRequestContext, data: Buffer): Promise<Photo> {
  const response = await api.post("/api/design/original", { data, headers: { "Content-Type": "image/png" } });
  expect(response.status(), (await response.text()).slice(0, 200)).toBe(201);
  return response.json();
}
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("Ограничение памяти при сборке фото освобождается и при сбое хранилища", async () => {
  const gate = Promise.withResolvers<Photo>();
  const send = () => receivePhoto(new Request("http://localhost", { method: "POST", body: "abc" }), "guest", undefined, () => gate.promise);
  const pending = Promise.allSettled([send(), send()]);
  await expect(send()).rejects.toMatchObject({ status: 429 });
  gate.reject(new Error("MinIO unavailable"));
  expect((await pending).map(result => result.status)).toEqual(["rejected", "rejected"]);
  const photo = { originalId: "photo", width: 10, height: 10 };
  await expect(receivePhoto(new Request("http://localhost", { method: "POST", body: "ok" }), "guest", undefined, async () => photo)).resolves.toEqual(photo);
});

test("Браузер передаёт 15 МБ частями меньше лимита прокси, оригинал совпадает побайтно", async ({ page }) => {
  const bytes = Buffer.concat([await png(1)], photoMaxBytes);
  for (let i = photoPartBytes; i < bytes.length; i += photoPartBytes) bytes[i] = i / photoPartBytes;
  const lengths: number[] = [];
  await page.route("**/api/design/original", async route => {
    const length = route.request().postDataBuffer()?.length ?? 0;
    lengths.push(length);
    if (length > 1024 * 1024) return route.fulfill({ status: 413 });
    await route.continue();
  });
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  await page.locator("[data-gb-constructor] input[type=file]").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: bytes });
  await expect(page.locator('[data-decoration-scroller] img[src^="/api/design/photos/"]')).toHaveCount(1, { timeout: 30000 });
  expect(lengths).toHaveLength(Math.ceil(photoMaxBytes / photoPartBytes));
  const [photo] = await gallery(page.request);
  expect(sha(await (await page.request.get(photoPath(photo.originalId))).body())).toBe(sha(bytes));
});

test("Чужая сессия и повтор последней части не могут завершить загрузку", async ({ request, page }) => {
  await gallery(request);
  await gallery(page.request);
  const bytes = Buffer.concat([await png(2)], photoPartBytes + 1);
  const first = await request.post("/api/design/original", {
    headers: { "Content-Range": `bytes 0-${photoPartBytes - 1}/${bytes.length}` }, data: bytes.subarray(0, photoPartBytes),
  });
  expect(first.status()).toBe(202);
  const { uploadId } = await first.json();
  const finish = (api: APIRequestContext) => api.post("/api/design/original", {
    headers: { "X-Upload-Id": uploadId, "Content-Range": `bytes ${photoPartBytes}-${photoPartBytes}/${bytes.length}` },
    data: bytes.subarray(photoPartBytes),
  });
  expect((await finish(page.request)).status()).toBe(409);
  expect(await gallery(request)).toEqual([]);
  expect((await Promise.all([finish(request), finish(request)])).map(r => r.status()).sort()).toEqual([201, 409]);
  expect(await gallery(request)).toHaveLength(1);
  expect(await gallery(page.request)).toEqual([]);
});

test("Гость загружает оригинал до 15 МБ. Шестой файл заменяет первый, чужим сессиям фото недоступны", async ({ page, request }) => {
  const api = page.request;
  expect(await gallery(api)).toEqual([]);
  const bytes = Buffer.concat([await png(1)], photoMaxBytes);
  const first = await upload(api, bytes);
  expect(first).toMatchObject({ width: 1440, height: 360 });
  expect(sha(await (await api.get(photoPath(first.originalId))).body())).toBe(sha(bytes));
  expect((await request.get(photoPath(first.originalId))).status()).toBe(403);
  const tooLarge = await api.post("/api/design/original", { data: Buffer.alloc(photoMaxBytes + 1) });
  expect(tooLarge.status()).toBe(413);
  expect((await tooLarge.json()).error).toContain("15 МБ");
  const photos = [first];
  for (let i = 2; i <= 5; i++) photos.push(await upload(api, await png(i)));
  expect((await api.post("/api/design/original", { data: "broken image" })).status()).toBe(400);
  expect(await gallery(api)).toEqual(photos);
  photos.push(await upload(api, await png(6)));
  expect(await gallery(api)).toEqual(photos.slice(1));
  expect((await api.get(photoPath(first.originalId))).status()).toBe(403);

  const endpoint = process.env.DROPZONE_MINIO_ENDPOINT;
  if (endpoint) {
    const url = new URL(endpoint);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    const client = new Client({
      endPoint: url.hostname, port: Number(url.port), useSSL: url.protocol === "https:",
      accessKey: process.env.DROPZONE_MINIO_ACCESS_KEY, secretKey: process.env.DROPZONE_MINIO_SECRET_KEY,
    });
    const bucket = process.env.DROPZONE_MINIO_BUCKET ?? "dropzone-artwork";
    const db = openTestDb();
    const row = db.prepare("SELECT object_key, length(bytes) AS n FROM design_originals WHERE id=?").get(photos[5].originalId)!;
    db.close();
    expect(row.n).toBe(0);
    expect(sha(await buffer(await client.getObject(bucket, String(row.object_key))))).toBe(sha(await png(6)));
    await expect(client.statObject(bucket, "originals/" + first.originalId)).rejects.toMatchObject({ code: "NotFound" });
  }
});

test("Пять фото доступны после перезагрузки. Вытеснение убирает слои с обеих сторон, сохранённый макет остаётся целым", async ({ page, request }) => {
  await page.request.get("/api/customer");
  const db = openTestDb();
  const { identity } = await fixture(db, page.context());
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  const rail = page.locator('[data-decoration-scroller] img[src^="/api/design/photos/"]');
  const canvas = page.locator('[data-constructor-canvas] img[src^="/api/design/photos/"]');
  const input = page.locator("[data-gb-constructor] input[type=file]");
  const file = async (id: number) => ({ name: id + ".png", mimeType: "image/png", buffer: await png(id) });
  await input.setInputFiles(await Promise.all([1, 2, 3, 4, 5].map(file)));
  await expect(rail).toHaveCount(5);
  const first = (await gallery(page.request))[0];
  const src = photoPath(first.originalId);
  await expect.poll(() => rail.first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(180);
  await rail.first().click();
  await expect(canvas).toHaveAttribute("src", src);
  await expect.poll(() => canvas.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1440, 360]);
  const rotate = page.getByRole("button", { name: "Повернуть изделие вправо" });
  await rotate.click();
  await rail.first().click();
  await expect(canvas).toHaveAttribute("src", src);
  const saved = page.waitForResponse(response => response.url().endsWith("/api/partner/constructor"));
  await page.getByRole("button", { name: /^Сохранить$/i }).click();
  const result = await saved;
  expect(result.status(), await result.text()).toBe(200);
  const { item } = await result.json();
  const row = db.prepare("SELECT document FROM partner_constructor_designs WHERE item_id=?").get(item.id)!;
  expect(String(row.document)).not.toContain("data:image/");
  expect(JSON.parse(String(row.document)).customization.decorations).toHaveLength(2);
  expect(db.prepare("SELECT owner FROM design_originals WHERE id=?").get(first.originalId)?.owner).toBe(identity);
  db.close();
  await input.setInputFiles(await file(6));
  await expect(canvas).toHaveCount(0);
  await rotate.click();
  await expect(canvas).toHaveCount(0);
  await expect(rail).toHaveCount(5);
  expect((await gallery(page.request)).map(photo => photo.originalId)).not.toContain(first.originalId);
  expect((await request.get(src)).status()).toBe(403);
  await page.goto("/constructor?mode=partner&item=" + item.id);
  await expect(canvas).toHaveAttribute("src", src);
  await rotate.click();
  await expect(canvas).toHaveAttribute("src", src);
  expect(sha(await (await page.request.get(src)).body())).toBe(sha(await png(1)));
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  await expect(rail).toHaveCount(5);
  await expect(rail.first()).not.toHaveAttribute("src", src + "?thumbnail");
});

test("Ошибка одного файла в пачке не вытесняет корректные фото, в другой вкладке учитывается свежая галерея", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  const rail = page.locator('[data-decoration-scroller] img[src^="/api/design/photos/"]');
  const input = page.locator("[data-gb-constructor] input[type=file]");
  const file = async (id: number) => ({ name: id + ".png", mimeType: "image/png", buffer: await png(id) });
  const invalid = { name: "invalid.png", mimeType: "image/png", buffer: Buffer.alloc(0) };
  await input.setInputFiles([...await Promise.all([1, 2, 3, 4, 5].map(file)), invalid]);
  await expect(rail).toHaveCount(5);
  await expect(page.locator("[data-gb-constructor] [role=status]")).toContainText("Выберите JPEG");
  const other = await upload(page.request, await png(6));
  await input.setInputFiles([invalid, await file(7)]);
  await expect(rail.nth(3)).toHaveAttribute("src", photoPath(other.originalId) + "?thumbnail");
  await expect(page.locator("[data-gb-constructor] [role=status]")).toContainText("Выберите JPEG");
  const recent = await gallery(page.request);
  expect(await rail.evaluateAll(images => images.map(image => image.getAttribute("src"))))
    .toEqual(recent.map(photo => photoPath(photo.originalId) + "?thumbnail"));
});
