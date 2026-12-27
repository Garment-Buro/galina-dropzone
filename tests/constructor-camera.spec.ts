import { expect, test, type Locator, type Page } from "@playwright/test";
import { fitCamera, moveCamera, project, type Point } from "../lib/gb-constructor/utils/camera";

test.use({
    baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
});

test("Камера удерживает точку под пальцами и ограничивает перемещение при любом масштабе", () => {
    const bounds = { x: 45, y: 30, width: 710, height: 740 };
    const screen = { x: 190, y: 255 };
    const fit = fitCamera(bounds, screen);
    const anchor = { x: 525, y: 255 };
    const current = project(fit, screen, anchor);
    const to = { x: current.x - 35, y: current.y + 15 };
    const zoom = moveCamera(fit, screen, bounds, current, to, 2.5);
    expect(project(zoom, screen, anchor).x).toBeCloseTo(to.x, 5);
    expect(project(zoom, screen, anchor).y).toBeCloseTo(to.y, 5);
    const pan = moveCamera(zoom, screen, bounds, current, { x: -2000, y: 1000 });
    expect(pan.center).toEqual({ x: 755, y: 30 });
    expect(moveCamera(pan, screen, bounds, to, to, .2)).toEqual(fit);
});

async function open(page: Page) {
    await page.goto("/constructor?mode=partner&productId=6");
    await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
    const scene = page.locator("[data-camera]");
    await expect(scene.locator(":scope > img")).toBeVisible();
    return scene;
}

async function center(locator: Locator) {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const [width, height] of [[320, 640], [390, 844], [844, 390], [1280, 850]]) {
    test(`Сетка и размер выделения не сдвигают изделие при ${width} × ${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const scene = await open(page);
        const image = scene.locator(":scope > img");
        const toggle = page.getByRole("button", { name: "Сетка", exact: true });
        const grid = page.locator("[data-canvas-grid]");
        const size = page.getByRole("status", { name: "Размер выбранного элемента" });
        const before = await image.boundingBox();
        await toggle.click();
        await expect(grid).toBeVisible();
        await expect(page.getByText("Сетка в сантиметрах от центра", { exact: true })).toHaveCount(0);
        await expect(size).toHaveCount(0);
        await expect(grid.locator("svg:first-child path").last()).toHaveAttribute("d", /M/);
        const spacing = await grid.locator("svg:first-child path").evaluateAll(paths => {
            const lines = paths.map(p => p.getAttribute("d")).join(" ");
            return [/M([.0-9]+) 0v/g, /M0 ([.0-9]+)h/g].map(axis => {
                const offsets = Array.from(lines.matchAll(axis), m => Number(m[1])).sort((a, b) => a - b);
                return offsets.length < 2 ? 0 : Math.min(...offsets.slice(1).map((value, i) => value - offsets[i]));
            });
        });
        expect(Math.min(...spacing)).toBeGreaterThanOrEqual(11.99);
        expect(await image.boundingBox()).toEqual(before);
        await page.getByRole("button", { name: /Принт 01/ }).click();
        await expect(size).toContainText(/см × .*см/);
        const selected = await image.boundingBox();
        await toggle.click();
        await expect(size).toHaveCount(0);
        await expect(grid).toHaveCount(0);
        expect(await image.boundingBox()).toEqual(selected);
        await toggle.click();
        await expect(size).toBeVisible();
        expect(await image.boundingBox()).toEqual(selected);
    });
}

test("Сантиметровая сетка следует за камерой, модель и украшение остаются в координатах макета", async ({ page }) => {
    const scene = await open(page);
    const image = scene.locator(":scope > img");
    const dots = () => page.locator("[data-constructor-dots]").evaluate(pattern => {
        const { a, e, f } = new DOMMatrix(getComputedStyle(pattern).transform);
        return { x: e, y: f, scale: a };
    });
    const toggle = page.getByRole("button", { name: "Сетка", exact: true });
    const grid = page.locator("[data-canvas-grid]");
    await expect(page.locator("[data-work-frame]")).toHaveCount(0);
    await expect(page.getByText("Выберите размер", { exact: true })).toHaveCount(0);
    expect(await dots()).toEqual({ x: 0, y: 0, scale: 1 });
    await page.getByRole("button", { name: /Принт 01/ }).click();
    const print = scene.locator("[data-hardware-uid]");
    const layout = () => Promise.all([image.getAttribute("style"), print.getAttribute("style")]);
    await toggle.click();
    await expect(grid).toBeVisible();
    await expect(grid).toContainText("см");
    await expect(page.getByRole("status", { name: "Размер выбранного элемента" })).toContainText(/см × .*см/);
    await page.mouse.click(74, 205);
    await expect(page.getByRole("button", { name: "Удалить украшение" })).toHaveCount(0);
    await expect(page.getByRole("status", { name: "Размер выбранного элемента" })).toHaveCount(0);
    const initial = await layout();
    const initialWidth = (await scene.boundingBox())!.width;

    async function checkGrid() {
        const { x, y } = await center(image);
        const box = (await grid.boundingBox())!;
        const pixelsPerCm = (await scene.boundingBox())!.width / 80;
        // The labels themselves must line up with the model centre and scale.
        const labels = await grid.locator("text").evaluateAll(nodes => nodes.map(node => ({
            cm: Number(node.textContent), x: Number(node.getAttribute("x")), y: Number(node.getAttribute("y")),
        })));
        const horizontal = labels.find(label => label.cm === 10 && label.x > 36);
        const vertical = labels.find(label => label.cm === -10 && label.x === 14);
        expect(horizontal?.x).toBeCloseTo(x - box.x + pixelsPerCm * 10, 1);
        expect(vertical?.y).toBeCloseTo(y - box.y - pixelsPerCm * 10, 1);
    }
    await checkGrid();
    await page.mouse.wheel(0, -180);
    await expect.poll(async () => (await scene.boundingBox())!.width).toBeCloseTo(initialWidth * 1.1, 1);
    const zoomed = await dots();
    expect(zoomed.scale).toBeCloseTo(1.1);
    expect(zoomed.x).toBeCloseTo(74 * (1 - zoomed.scale), 1);
    expect(zoomed.y).toBeCloseTo(205 * (1 - zoomed.scale), 1);
    const before = await center(image);
    await page.mouse.down();
    await page.mouse.move(110, 229, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await center(image)).x).toBeCloseTo(before.x + 36, 1);
    expect((await center(image)).y).toBeCloseTo(before.y + 24, 1);
    const panned = await dots();
    // The repeating tile wraps twice horizontally and once vertically.
    const step = 24 * zoomed.scale;
    expect(panned.x + 2 * step).toBeCloseTo(zoomed.x + 36, 1);
    expect(panned.y + step).toBeCloseTo(zoomed.y + 24, 1);
    expect(panned.scale).toEqual(zoomed.scale);
    await checkGrid();
    expect(await layout()).toEqual(initial);
    await print.dblclick();
    await expect(page.getByRole("button", { name: "Удалить украшение" })).toBeVisible();
    expect((await scene.boundingBox())!.width).toBeCloseTo(initialWidth * 1.1, 1);
    await page.mouse.dblclick(80, 204);
    await expect.poll(async () => (await scene.boundingBox())!.width).toBeCloseTo(initialWidth, 1);
    expect(await dots()).toEqual({ x: 0, y: 0, scale: 1 });
    await toggle.click();
    await expect(grid).toHaveCount(0);
});

test("Перетаскивание за свободную область сдвигает выбранный принт и оставляет камеру на месте", async ({ page }) => {
    const scene = await open(page);
    await page.getByRole("button", { name: /Принт 01/ }).click();
    const item = scene.locator("[data-hardware-uid]");
    const before = await center(item);
    const camera = await scene.boundingBox();
    await page.mouse.move(74, 205);
    await page.mouse.down();
    await page.mouse.move(104, 225, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await center(item)).x).toBeCloseTo(before.x + 30, 0);
    expect((await center(item)).y).toBeCloseTo(before.y + 20, 0);
    expect(await scene.boundingBox()).toEqual(camera);
});

test("Масштабирование на принте не выделяет его и меняет только камеру до отдельного касания", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Для настоящего жеста двумя пальцами нужен CDP");
    const scene = await open(page);
    await page.getByRole("button", { name: /Принт 01/ }).click();
    const item = scene.locator("[data-hardware-uid]");
    const remove = page.getByRole("button", { name: "Удалить украшение" });
    await page.touchscreen.tap(80, 204);
    await expect(remove).toHaveCount(0);
    const cdp = await page.context().newCDPSession(page);
    const send = async (type: "touchStart" | "touchMove" | "touchEnd", points: Point[]) => {
        await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((point, id) => ({ ...point, id })) });
    };
    const pinch = async (overPrintFirst: boolean) => {
        const p = await center(item);
        const q = { x: p.x + 80, y: p.y };
        const end = { x: p.x + 103, y: p.y + 18 };
        await send("touchStart", [overPrintFirst ? p : q]);
        await send("touchStart", overPrintFirst ? [p, q] : [q, p]);
        await send("touchMove", overPrintFirst ? [p, end] : [end, p]);
        await send("touchEnd", []);
    };
    const width = async () => (await scene.boundingBox())!.width;
    const transform = () => item.evaluate(node => (node as HTMLElement).style.transform);
    const initial = await transform();
    for (const overPrintFirst of [true, false]) {
        const before = await width();
        await pinch(overPrintFirst);
        await expect.poll(width).toBeGreaterThan(before * 1.2);
        expect(await transform()).toEqual(initial);
        await expect(remove).toHaveCount(0);
    }
    await item.tap();
    await expect(remove).toBeVisible();
    const beforeSelection = await width();
    await pinch(true);
    await expect.poll(transform).not.toContain("scale(1)");
    expect(await transform()).not.toContain("rotate(0deg)");
    expect(await width()).toBeCloseTo(beforeSelection, 1);
    await remove.tap();
    await expect(item).toHaveCount(0);
});
