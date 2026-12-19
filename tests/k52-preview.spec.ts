import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.use({
    baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3001",
    channel: process.env.K52_TEST_BROWSER_CHANNEL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
});

test("К52 показывает актуальную раскладку и отдаёт соответствующий экспериментальный DXF", async ({ page, request }) => {
    await page.goto("/constructor?productId=6&preview=k52");
    const sizes = page.getByRole("region", { name: "Размеры К52" });
    const length = sizes.getByRole("slider", { name: "Длина корпуса" });
    const board = sizes.getByRole("img", { name: "Раскладка лекал К52" });
    const downloadButton = sizes.getByRole("button", { name: "Скачать DXF" });
    const back = board.locator('[data-piece="back"] path').first();
    await expect(downloadButton).toBeEnabled();
    const baseline = await back.getAttribute("d");

    const response = await request.get("/api/k52/pattern?lengthMm=-35");
    expect(response.ok()).toBe(true);
    const payload = await response.json();
    const expected = payload.pieces.find(({ id }: { id: string }) => id === "back").cut;
    expect(expected).not.toBe(baseline);
    const obsolete = await request.get("/api/k52/pattern?lengthMm=25");
    const obsoletePayload = await obsolete.json();
    const olderStarted = Promise.withResolvers<void>();
    const releaseOlder = Promise.withResolvers<void>();
    await page.route("**/api/k52/pattern?lengthMm=25", async (route) => {
        olderStarted.resolve();
        await releaseOlder.promise;
        await route.fulfill({ json: obsoletePayload }).catch(() => undefined);
    });
    try {
        await length.fill("25");
        await olderStarted.promise;
        await length.fill("-35");
        await expect(length).toHaveAttribute("aria-valuetext", /-3,5 см/);
        await expect(back).toHaveAttribute("d", expected);
    } finally {
        releaseOlder.resolve();
    }
    await page.unrouteAll({ behavior: "wait" });
    await expect(back).toHaveAttribute("d", expected);
    await expect(downloadButton).toBeEnabled();

    await sizes.getByRole("button", { name: "Все детали" }).click();
    await expect(board.locator("[data-piece]")).toHaveCount(11);
    const downloaded = page.waitForEvent("download");
    await downloadButton.click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe("K52-TEST-length-35mm.dxf");
    const content = await readFile(await file.path(), "utf-8");
    expect(content).toContain("K52 EXPERIMENTAL / RELEASE=false / DO NOT CUT");
    expect(content).toContain("back_seam");
    expect((await request.get("/api/k52/pattern?lengthMm=55")).status()).toBe(400);
    const previous = await request.get(`/api/k52/pattern?lengthMm=25&format=dxf&calculationId=${payload.calculationId}`);
    expect(previous.status()).toBe(409);

    await page.getByRole("button", { name: "Принты", exact: true }).click();
    await expect(sizes).toBeHidden();
    await expect(page.getByRole("button", { name: "Добавить принт", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Размеры", exact: true }).click();
    await expect(length).toHaveValue("-35");
    await sizes.getByRole("button", { name: "Сбросить" }).click();
    await expect(back).toHaveAttribute("d", baseline!);
});
