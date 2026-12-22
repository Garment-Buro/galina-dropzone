import { expect, test } from "@playwright/test";
import { createTransport } from "nodemailer";
import { orderEmail, signInEmail } from "@/lib/server/email-templates";

test("В письме для входа один цельный код, включая начальные нули", async ({ page }) => {
  const mail = signInEmail("001234");
  expect(mail.subject).toBe("Код для входа в Ателье Коллаба");
  expect(mail.text).toBe("Ваш код для входа: 001234\n\nЕсли вы не запрашивали код, просто проигнорируйте письмо.");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.setContent(mail.html);
  const code = page.getByText("001234", { exact: true });
  await expect(code).toBeVisible();
  expect(await code.evaluate(node => node.childNodes.length)).toBe(1);
  const content = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  expect(content).toContain("Ваш код для входа: 001234");
  expect(content.match(/\d+/g)).toEqual(["001234"]);
  await expect(page.locator("a, [href]")).toHaveCount(0);
  await code.dblclick();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("001234");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  // Serialize with the actual mailer without opening an SMTP connection.
  const transport = createTransport({ streamTransport: true, buffer: true });
  const { message } = await transport.sendMail({ from: "from@example.test", to: "to@example.test", ...mail });
  expect(message.toString()).toMatch(/multipart\/alternative[\s\S]*text\/plain; charset=utf-8[\s\S]*text\/html; charset=utf-8/i);
  expect(message.toString()).toContain("Content-ID: <mail-wave@atelier-collaba>");
  expect(mail.attachments?.map(file => file.filename)).toEqual(["mail-wave.png"]);
  expect(message.toString()).toContain("Content-Disposition: inline");
});

test("Статус и трек перевозчика отображаются как текст, ссылки ведут в кабинет", async ({ page }) => {
  const origin = new URL("https://shop.example.test");
  const carrier = 'В пути <b>СДЭК</b> & "Склад"';
  const tracking = "A".repeat(60);
  const mail = orderEmail(origin, "ab123456-7890", {
    id: 1, at: "2026-12-15T12:00:00Z", kind: "carrier", stage: "shipped", carrier, tracking,
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.setContent(mail.html);
  await expect(page.getByRole("heading")).toHaveText(carrier);
  await expect(page.getByText("Трек СДЭК " + tracking)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const links = await page.getByRole("link").evaluateAll(nodes => nodes.map(node => node.getAttribute("href")));
  expect(links).toEqual(["https://shop.example.test/account/orders/ab123456-7890", "https://shop.example.test/account/notifications"]);
  for (const link of links) expect(mail.text).toContain(link);
});
