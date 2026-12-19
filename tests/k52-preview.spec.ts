import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import sharp from "sharp";

test.use({
    baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3001",
    channel: process.env.K52_TEST_BROWSER_CHANNEL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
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

async function centerSilhouette(frame: Buffer) {
    const { data, info } = await sharp(frame).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const left = Math.floor(width * .45);
    const right = Math.ceil(width * .55);
    let top = height;
    let bottom = 0;
    for (let y = 0; y < height * .96; y++) {
        let fabric = 0;
        for (let x = left; x < right; x++) {
            const i = (y * width + x) * channels;
            if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) fabric++;
        }
        if (fabric <= width * .03) continue;
        top = Math.min(top, y);
        bottom = y;
    }
    return { top: top / height, bottom: bottom / height };
}

test("К52 меняет видимый низ худи до серверного расчёта лекал", async ({ page }) => {
    await page.goto("/constructor?productId=6&preview=k52");
    const length = page.getByRole("slider", { name: "Длина корпуса" });
    const canvas = page.locator("#k52-model-preview canvas");
    await expect(page.getByRole("button", { name: "Сбросить ракурс 3D" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Скачать DXF" })).toBeEnabled();

    const renderSilhouette = async () => {
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        return centerSilhouette(await canvas.screenshot());
    };
    const base = await renderSilhouette();
    const blocked = Promise.withResolvers<void>();
    await page.route(/\/api\/k52\/pattern\?lengthMm=-?50$/, async (route) => {
        await blocked.promise;
        await route.abort().catch(() => undefined);
    });
    try {
        await length.fill("-50");
        const shorter = await renderSilhouette();
        await length.fill("50");
        const longer = await renderSilhouette();
        await expect(page.getByRole("button", { name: "Скачать DXF" })).toBeDisabled();
        expect(shorter.bottom).toBeLessThan(base.bottom - .02);
        expect(longer.bottom).toBeGreaterThan(base.bottom + .02);
        expect(Math.abs(longer.top - shorter.top)).toBeLessThan(.02);
    } finally {
        blocked.resolve();
        await page.unrouteAll({ behavior: "wait" });
    }
});
