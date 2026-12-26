import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

test.use({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

const signed = {
  offerAcceptedAt: "2026-12-10T21:15:00Z",
  dataAcceptedAt: "2026-12-12T10:00:00Z",
  parentConsent: true,
};

async function openDocuments(page: Page, path: string, accepted = true) {
  const partner = {
    identityId: "reader", displayName: "Автор", avatarId: "hoodie", email: "reader@example.test",
    verifiedEmail: true, profileComplete: accepted, age: null, ...(accepted ? signed : {}),
  };
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner } }));
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: { partner, items: [] } }));
  await page.goto(path);
}

test("Из профиля открывается список по категориям, затем отдельный документ с возвратом в список", async ({ page }, testInfo) => {
  await openDocuments(page, "/partner/profile");
  await page.getByRole("link", { name: "Документы и политики" }).click();
  const directory = page.getByRole("navigation", { name: "Список документов" });
  const reader = page.getByRole("article");
  const accepted = directory.getByRole("region", { name: "Принятые документы" });
  const policies = directory.getByRole("region", { name: "Политики" });
  await expect(accepted.getByRole("link")).toHaveCount(4);
  await expect(policies.getByRole("link")).toHaveCount(2);
  await expect(accepted.locator("time")).toHaveText(["11 декабря 2026 г.", "11 декабря 2026 г.", "12 декабря 2026 г.", "12 декабря 2026 г."]);
  await expect(policies.locator("time")).toHaveText(["20 декабря 2026 г.", "24 декабря 2026 г."]);
  await expect(reader).toHaveCount(0);
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("directory.png") });

  await accepted.getByRole("link", { name: "Лицензионная оферта для авторов" }).click();
  await expect(page).toHaveURL("/partner/documents?document=offer");
  await expect(directory).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Лицензионная оферта для авторов", level: 1 })).toBeVisible();
  await expect(reader).toContainText("ПУБЛИЧНАЯ ОФЕРТА ДЛЯ АВТОРОВ");
  await expect(reader).toContainText("Размер авторского лицензионного вознаграждения");
  await expect(reader).toContainText("16.4.");
  await expect(reader.getByRole("link", { name: "Скачать PDF" })).toHaveAttribute("href", "/api/partner/documents/offer");
  await expect(page.getByRole("navigation", { name: "Разделы кабинета" })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("reader.png") });
  await page.goBack();
  await expect(directory).toBeVisible();
  await page.goForward();
  await expect(reader).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Назад к списку документов" }).click();
  await expect(page).toHaveURL("/partner/documents");
  await expect(directory).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Назад в профиль" }).click();
  await expect(page).toHaveURL("/partner/profile");
});

test("Прямая ссылка показывает доступный документ, а для недоступного остаётся список политик", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openDocuments(page, "/partner/documents?document=parentalConsent", false);
  await expect(page.getByRole("region", { name: "Принятые документы" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("directory-desktop.png") });
  await page.getByRole("link", { name: "Политика конфиденциальности" }).click();
  await page.reload();
  await expect(page.getByRole("article")).toContainText("БИК и полный номер счёта храним в зашифрованном виде");
  await expect(page.getByRole("link", { name: "Скачать PDF" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Список документов" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("policy-desktop.png") });
});

test("Кнопка «Наверх» остаётся над нижней панелью и скрывается в начале документа", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 420 });
  await openDocuments(page, "/partner/documents?document=privacy");
  await page.locator("html").evaluate(el => el.style.setProperty("--page-max-bottom-inset", "34px"));
  const button = page.getByRole("button", { name: "Наверх" });
  const navigation = page.getByRole("navigation", { name: "Разделы кабинета" });
  await expect(page.getByRole("article")).toBeVisible();
  await expect(button).toBeHidden();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.evaluate(() => window.scrollTo(0, 100));
  await expect(button).toBeInViewport({ ratio: 1 });
  const position = await button.boundingBox();
  const bar = await navigation.boundingBox();
  expect(position!.x).toBeGreaterThan(240);
  expect(position!.y + position!.height).toBeLessThan(bar!.y);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  expect((await button.boundingBox())!.y).toBeCloseTo(position!.y, 0);
  await page.screenshot({ path: testInfo.outputPath("scrolled.png") });
  await button.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(button).toBeHidden();
  await expect(page.getByRole("banner")).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();

  await page.getByRole("link", { name: "Назад к списку документов" }).click();
  const last = page.getByRole("link", { name: "Согласие на обработку данных с помощью файлов cookie" });
  await expect(last).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(button).toBeVisible();
  const row = await last.boundingBox();
  expect(row!.y + row!.height).toBeLessThan((await button.boundingBox())!.y);
  await last.click();
  await expect(page.getByRole("article")).toBeVisible();
  await expect(button).toBeHidden();
  await expect(page.getByRole("banner")).toBeInViewport();
});

test("Из открытого документа скачивается PDF подписанного экземпляра", async ({ page }) => {
  test.skip(!isolated, "Для проверки PDF нужна отдельная DROPZONE_TEST_DATABASE.");
  const db = openTestDb();
  const account = await fixture(db, page.context());
  try {
    db.prepare("UPDATE partners SET offer_accepted_at = CURRENT_TIMESTAMP WHERE identity_id = ?").run(account.identity);
    await page.goto("/partner/documents?document=offer");
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Скачать PDF" }).click();
    const download = await pending;
    expect(download.suggestedFilename().normalize("NFC")).toBe("Лицензионная оферта для авторов.pdf");
    expect((await readFile(await download.path())).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await page.request.get("/api/partner/documents/data")).status()).toBe(404);
  } finally {
    account.dispose();
  }
});
