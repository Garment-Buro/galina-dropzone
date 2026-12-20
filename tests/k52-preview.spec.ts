import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import sharp from "sharp";

test("K52 QA groups preserve signed measurements and conflict recovery at phone widths", async ({ page }, info) => {
    test.skip(process.env.DROPZONE_K52_CUT_QA!=="1" || process.env.K52_QA_BICEP!=="1" || process.env.K52_QA_HEM!=="1",
        "Dedicated five-axis demo fixture only.");
    test.setTimeout(60_000);
    for(const viewport of [{width:360,height:800},{width:390,height:844}]){
        await page.setViewportSize(viewport);
        await page.goto("/constructor?productId=6&preview=k52-qa");
        const sizes=page.getByRole("region",{name:"Размеры К52"});
        const groups=sizes.getByRole("group",{name:"Область мерок"});
        await expect(groups).toBeVisible();
        const axes=sizes.getByRole("group",{name:"Что изменить"});
        const summary=sizes.getByRole("group",{name:"Мерки к сохранению"});
        const back=sizes.getByRole("button",{name:"Скачать DXF"});
        await expect(back).toBeEnabled();
        await expect(groups.getByRole("button")).toHaveCount(2);
        await expect(sizes.getByRole("button",{name:/капюшон/i})).toHaveCount(0);
        await sizes.getByRole("slider",{name:"Длина корпуса"}).fill("20");
        await axes.getByRole("button",{name:"Ширина",exact:true}).click();
        const width=sizes.getByRole("slider",{name:"Ширина корпуса"});
        await width.press("ArrowRight");
        await expect(width).toHaveAttribute("aria-valuetext","+0,5 см к базовому размеру");
        await expect(width).toHaveAccessibleDescription("В разложенном виде, на 5 см ниже проймы.");
        await axes.getByRole("button",{name:"Низ QA",exact:true}).click();
        await sizes.getByRole("slider",{name:"Ширина по низу"}).fill("20");
        await groups.getByRole("button",{name:"Рукава",exact:true}).press("Enter");
        await expect(axes.getByRole("button")).toHaveCount(2);
        await sizes.getByRole("slider",{name:"Длина рукавов"}).fill("-30");
        await axes.getByRole("button",{name:"Ширина QA",exact:true}).click();
        const bicep=sizes.getByRole("slider",{name:"Ширина рукава в пробной точке"});
        await bicep.fill("15");
        await expect(bicep).toHaveAccessibleDescription(/50 мм к манжете/);
        await expect(back).toBeEnabled();
        const expected={lengthMm:"Длина +2",widthMm:"Ширина +0,5",hemMm:"Низ +2",sleeveMm:"Длина -3",bicepMm:"Ширина +1,5"};
        const readSummary=async()=> {
            await expect(summary.getByText("Проверено · прибавка к базе, см",{exact:false})).toBeVisible();
            for(const [axis,value] of Object.entries(expected)) await expect(summary.locator(`[data-summary-axis="${axis}"]`)).toHaveText(value);
        };
        await readSummary();
        await page.getByRole("button",{name:"Украшения",exact:true}).click();
        await expect(sizes).toBeHidden();
        await page.getByRole("button",{name:"Лекала",exact:true}).click();
        await readSummary();
        await groups.getByRole("button",{name:"Корпус",exact:true}).click();
        await expect(sizes.getByRole("slider",{name:"Ширина по низу"})).toHaveValue("20");
        await axes.getByRole("button",{name:"Ширина",exact:true}).click();
        await page.route(url=>url.pathname==="/api/k52/pattern" && url.searchParams.get("widthMm")==="40",route=>route.fulfill({
            status:422,json:{issue:{code:"seam"},error:"[TEST FIXTURE: internal string must not appear]"},
        }),{times:1});
        await width.fill("40");
        await expect(summary.getByText("Не подтверждено · прибавка к базе, см",{exact:false})).toBeVisible();
        await expect(summary.locator('[data-summary-axis="widthMm"]')).toHaveText("Ширина +4");
        await expect(back).toBeDisabled();
        await expect(sizes.getByRole("button",{name:"Сохранить тестовый образец K52"})).toBeDisabled();
        await groups.getByRole("button",{name:"Рукава",exact:true}).click();
        await expect(bicep).toHaveValue("15");
        await sizes.getByRole("button",{name:"Вернуться к проверенным размерам"}).click();
        await readSummary();
        await expect(back).toBeEnabled();
        expect(await sizes.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
        await summary.scrollIntoViewIfNeeded();
        await sizes.screenshot({path:info.outputPath(`k52-qa-grouped-${viewport.width}.png`)});
        const save=sizes.getByRole("button",{name:"Сохранить тестовый образец K52"});
        await save.scrollIntoViewIfNeeded();
        await expect(save).toBeInViewport();
        await sizes.screenshot({path:info.outputPath(`k52-qa-save-${viewport.width}.png`)});
    }
});

test("K52 QA starter compares, applies explicitly and undoes exact measurements", async ({page},info)=>{
    test.skip(process.env.DROPZONE_K52_CUT_QA!=="1" || process.env.K52_QA_BICEP!=="1" || process.env.K52_QA_HEM!=="1");
    test.setTimeout(60_000);
    for(const viewport of [{width:360,height:800},{width:390,height:844},{width:1200,height:840}]){
        await page.setViewportSize(viewport);
        await page.goto("/constructor?productId=6&preview=k52-qa");
        const sizes=page.getByRole("region",{name:"Размеры К52"});
        const download=sizes.getByRole("button",{name:"Скачать DXF"});
        await expect(download).toBeEnabled();
        await sizes.getByRole("slider",{name:"Длина корпуса"}).fill("5");
        await expect(download).toBeEnabled();
        await sizes.getByRole("group",{name:"Область мерок"}).getByRole("button",{name:"Рукава",exact:true}).click();
        const sleeve=sizes.getByRole("slider",{name:"Длина рукавов"});
        await expect(sleeve).toHaveValue("0");
        await sizes.getByText("С чего начать",{exact:true}).click();
        const starter=sizes.getByRole("group",{name:"Стартовые мерки"});
        await starter.getByRole("combobox").selectOption("changed");
        await expect(starter.locator('[data-starter-axis="lengthMm"] dd')).toHaveText("+0,5 → +2 см");
        await expect(starter.locator('[data-starter-axis="sleeveMm"] dd')).toHaveText("0 → -3 см");
        await expect(sleeve).toHaveValue("0");
        await expect(starter.getByText(/только в 2D/)).toBeVisible();
        if(viewport.width===360) await starter.screenshot({path:info.outputPath("k52-qa-starter-360.png")});
        const oldPath=await sizes.locator('[data-piece="sleeve1"] path').first().getAttribute("d");
        await page.route(url=>url.pathname==="/api/k52/pattern"&&url.searchParams.get("lengthMm")==="20", route=>route.fulfill({
            status:422,json:{issue:{code:"seam"},error:"synthetic fixture only"},
        }),{times:1});
        const apply=starter.getByRole("button",{name:"Применить мерки"});
        await apply.click();
        await expect(sizes.getByText(/Сопряжение швов не прошло/)).toBeVisible();
        await expect(download).toBeDisabled();
        await expect(sizes.locator('[data-piece="sleeve1"] path').first()).toHaveAttribute("d",oldPath!);
        await expect(sleeve).toHaveValue("-30");
        await expect(apply).toBeDisabled();
        const undo=starter.getByRole("button",{name:"Отменить применение"});
        await undo.click();
        await expect(download).toBeEnabled();
        await expect(sleeve).toHaveValue("0");
        await expect(starter.locator('[data-starter-axis="lengthMm"] dd')).toHaveText("+0,5 → +2 см");
        const confirmed=page.waitForResponse(r=>r.url().includes("lengthMm=20") && r.status()===200);
        await apply.click();
        const chosen=await (await confirmed).json();
        expect(chosen.dimensions).toEqual({lengthMm:20,widthMm:25,sleeveMm:-30,bicepMm:15,hemMm:20});
        await expect(download).toBeEnabled();
        await expect(sleeve).toHaveValue("-30");
        for (const [axis,text] of Object.entries({lengthMm:"Длина +2",widthMm:"Ширина +2,5",sleeveMm:"Длина -3",hemMm:"Низ +2",bicepMm:"Ширина +1,5"})){
            await expect(sizes.locator(`[data-summary-axis="${axis}"]`)).toHaveText(text);
        }
        await undo.click();
        await expect(sleeve).toHaveValue("0");
        await expect(starter.locator('[data-starter-axis="lengthMm"] dd')).toHaveText("+0,5 → +2 см");
        expect(await sizes.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
    }
});

test("K52 same-tab reload offers only unsaved QA numeric fit and active group", async ({page,context})=>{
    test.skip(process.env.DROPZONE_K52_CUT_QA!=="1");
    const path="/constructor?productId=6&preview=k52-qa";
    await page.goto(path);
    const sizes=page.getByRole("region",{name:"Размеры К52"});
    const groups=sizes.getByRole("group",{name:"Область мерок"});
    const download=sizes.getByRole("button",{name:"Скачать DXF",exact:true});
    const save=sizes.getByRole("button",{name:"Сохранить тестовый образец K52"});
    const offer=sizes.getByRole("button",{name:"Восстановить мерки после перезагрузки"});
    await expect(download).toBeEnabled();
    await sizes.getByRole("slider",{name:"Длина корпуса"}).fill("15");
    await groups.getByRole("button",{name:"Рукава",exact:true}).click();
    await sizes.getByRole("slider",{name:"Длина рукавов"}).fill("-20");
    await expect(download).toBeEnabled();
    const st=await page.evaluate(()=>{
        const keys=Object.keys(sessionStorage).filter(key=>key.startsWith("dropzone:k52-scratch:v1:"));
        return keys.map(k=>JSON.parse(sessionStorage.getItem(k)!));
    });
    expect(st).toEqual([{axis:"sleeveMm",dimensions:{lengthMm:15,widthMm:0,sleeveMm:-20}}]);
    const another=await context.newPage();
    await another.goto(path);
    await expect(another.getByRole("region",{name:"Размеры К52"}).getByRole("button",{name:"Скачать DXF",exact:true})).toBeEnabled();
    await expect(another.getByRole("button",{name:"Восстановить мерки после перезагрузки"})).toHaveCount(0);
    await another.close();
    await page.reload();
    await expect(offer).toBeEnabled();
    await expect(sizes.getByRole("slider",{name:"Длина корпуса"})).toHaveValue("0");
    let release!:()=>void;
    const pending=new Promise<void>(resolve=>{release=resolve;});
    await page.route(url=>url.pathname==="/api/k52/pattern"&&url.searchParams.get("lengthMm")==="15",async route=>{
        await pending;
        await route.continue();
    },{times:1});
    const lookup=page.waitForRequest(r=>r.url().includes("lengthMm=15")&&r.url().includes("/api/k52/pattern"));
    await offer.click();
    try {
        expect((await lookup).url()).not.toContain("calculationId");
        await expect(download).toBeDisabled();
        await expect(save).toBeDisabled();
        await expect(groups.getByRole("button",{name:"Рукава",exact:true})).toHaveAttribute("aria-pressed","true");
        await expect(sizes.getByRole("slider",{name:"Длина рукавов"})).toHaveValue("-20");
    } finally {release();}
    await expect(download).toBeEnabled();
    await expect(sizes.locator('[data-summary-axis="lengthMm"]')).toHaveText("Длина +1,5");
    await sizes.getByRole("button",{name:"Очистить несохранённые мерки"}).click();
    await expect(download).toBeEnabled();
    await expect(sizes.getByRole("slider",{name:"Длина корпуса"})).toHaveValue("0");
    await page.reload();
    await expect(download).toBeEnabled();
    await expect(offer).toHaveCount(0);
});

test("K52 mobile targets, readable width context and keyboard reset", async ({ page }) => {
    for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
        await page.setViewportSize(viewport);
        await page.goto("/constructor?productId=6&preview=k52-qa");
        const sizes = page.getByRole("region", { name: "Размеры К52" });
        const widthTab = sizes.getByRole("button", { name: "Ширина", exact: true });
        if (process.env.DROPZONE_K52_CUT_QA!=="1") {
            await expect(sizes.getByText("С чего начать",{exact:true})).toHaveCount(0);
            await expect(sizes.getByRole("group",{name:"Несохранённые мерки"})).toHaveCount(0);
            await expect(sizes.getByRole("group",{name:"Область мерок"})).toHaveCount(0);
            await expect(sizes.getByRole("group",{name:"Мерки к сохранению"})).toHaveCount(0);
            await expect(sizes.getByRole("group",{name:"Что изменить"}).getByRole("button")).toHaveCount(3);
        }
        await widthTab.tap();
        const slider = sizes.getByRole("slider", { name: "Ширина корпуса" });
        const reset = sizes.getByRole("button", { name: "Сбросить" });
        const dxf = sizes.getByRole("button", { name: "Скачать DXF" });
        await expect(slider).toHaveAccessibleDescription("В разложенном виде, на 5 см ниже проймы.");
        await expect(dxf).toBeEnabled({ timeout: 15_000 });
        for (const target of [widthTab, slider, reset, dxf]) {
            const box = await target.boundingBox();
            expect(box?.height).toBeGreaterThanOrEqual(44);
        }
        expect((await dxf.boundingBox())?.width).toBeGreaterThan(100);
        expect(await sizes.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        await sizes.getByRole("group", { name: "Что изменить" }).getByRole("button").last().focus();
        await page.keyboard.press("Tab");
        await expect(slider).toBeFocused();
        await page.keyboard.press("ArrowRight");
        await expect(slider).toHaveValue("5");
        await page.keyboard.press("Tab");
        await expect(reset).toBeFocused();
        await page.keyboard.press("Space");
        await expect(slider).toHaveValue("0");
        await expect(dxf).toBeEnabled();
    }
});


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
    await page.goto("/constructor?productId=6&preview=k52-qa");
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
    await expect(page.getByRole("button", { name: "Загрузить принт", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Посадка", exact: true }).click();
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
    await page.goto("/constructor?productId=6&preview=k52-qa");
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

test("К52 сохраняет три изменения в одной конфигурации и в одном DXF", async ({ page, request }) => {
    await page.goto("/constructor?productId=6&preview=k52-qa");
    const sizes = page.getByRole("region", { name: "Размеры К52" });
    const axes = sizes.getByRole("group", { name: "Что изменить" });
    const board = sizes.getByRole("img", { name: "Раскладка лекал К52" });
    const downloadButton = sizes.getByRole("button", { name: "Скачать DXF" });
    await expect(downloadButton).toBeEnabled();
    await sizes.getByRole("slider", { name: "Длина корпуса" }).fill("20");
    await axes.getByRole("button", { name: "Ширина", exact: true }).click();
    await sizes.getByRole("slider", { name: "Ширина корпуса" }).fill("25");
    await sizes.getByRole("button", { name: "Рукава", exact: true }).click();
    await sizes.getByRole("slider", { name: "Длина рукавов" }).fill("-30");

    const result = await request.get("/api/k52/pattern?lengthMm=20&widthMm=25&sleeveMm=-30");
    expect(result.ok()).toBe(true);
    const combination = await result.json();
    expect(combination.dimensions).toEqual({ lengthMm: 20, widthMm: 25, sleeveMm: -30 });
    const expected = combination.pieces.find(({ id }: { id: string }) => id === "sleeve1").cut;
    await expect(board.locator('[data-piece="sleeve1"] path').first()).toHaveAttribute("d", expected);
    await expect(downloadButton).toBeEnabled();

    const downloaded = page.waitForEvent("download");
    await downloadButton.click();
    expect((await downloaded).suggestedFilename()).toBe("K52-TEST-length+20mm-width+25mm-sleeve-30mm.dxf");
    await sizes.getByRole("button", { name: "Корпус", exact: true }).click();
    if(await sizes.getByRole("group",{name:"Область мерок"}).count()) await axes.getByRole("button",{name:"Длина",exact:true}).click();
    await expect(sizes.getByRole("slider", { name: "Длина корпуса" })).toHaveValue("20");
    expect((await request.get("/api/k52/pattern?lengthMm=20&widthMm=50&sleeveMm=0")).status()).toBe(400);
});

test("K52 carries the UI selection into demo checkout and the staff DXF", async ({ page, browser }) => {
    const dbPath = process.env.DROPZONE_K52_QA_DB;
    test.skip(!dbPath, "Requires an isolated K52 test database.");
    test.setTimeout(120000);
    const baseURL = process.env.DROPZONE_TEST_URL!;
    expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(dbPath).toMatch(/[/\\]dot-k52-[^/\\]+[/\\]isolated\.sqlite$/);
    expect(await (await page.request.get("/api/delivery/config")).json()).toEqual({ mode: "demo" });
    await page.request.get("/api/customer");
    await page.request.get("/api/production/me", { headers: { Cookie: "dz_workshop=unassigned" } });
    const { DatabaseSync } = await import("node:sqlite");
    const { createHash, randomBytes, randomUUID } = await import("node:crypto");
    const { employeeStations } = await import("../lib/production/adminTypes");
    const db = new DatabaseSync(dbPath!);
    db.exec("PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON");
    const staff = await browser.newContext({ baseURL });
    const token = () => randomBytes(32).toString("base64url");
    const hash = (value: string) => createHash("sha256").update(value).digest("hex");
    try {
        const partner = randomUUID(), customerToken = token(), staffToken = token();
        db.prepare(`INSERT INTO partners(identity_id,verification_method,tax_status,offer_accepted_at,data_accepted_at,parent_consent,
            self_employed_verified,verified_email,display_name) VALUES(?,'support','person',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0,0,?,'QA')`).run(partner, partner + "@example.test");
        db.prepare("INSERT INTO partner_credentials VALUES(?,?,'QA User','1995-02-02','unused')").run(partner, partner + "@example.test");
        db.prepare("INSERT INTO partner_sessions VALUES(?,?,?)").run(hash(customerToken), partner, Date.now()+300000);
        const account = db.prepare("INSERT INTO staff(profile,root) VALUES(?,1)").run(JSON.stringify({
            first_name: "QA", last_name: "K52", status: "active", availability: "available", primary_station: "tech", stations: employeeStations,
        })).lastInsertRowid;
        db.prepare("INSERT INTO staff_session VALUES(?,?,?)").run(hash(staffToken), account, Date.now()+300000);
        await page.context().addCookies([{ url: baseURL, name: "dropzone_partner", value: customerToken }]);
        await staff.addCookies([{ url: baseURL, name: "dz_workshop", value: staffToken }]);
        await page.goto("/constructor?mode=partner&productId=6&preview=k52-qa");
        const save = page.getByRole("button", { name: "Сохранить тестовый образец K52" });
        await expect(save).toBeEnabled();
        await page.getByRole("slider", { name: "Длина корпуса" }).fill("20");
        await expect(save).toBeEnabled();
        const printQaEnabled=process.env.DROPZONE_K52_CUT_QA==="1";
        const bicepQaEnabled=printQaEnabled && process.env.K52_QA_BICEP==="1";
        if (bicepQaEnabled) {
            await page.getByRole("group",{name:"Область мерок"}).getByRole("button",{name:"Рукава",exact:true}).click();
            await page.getByRole("button",{name:"Ширина QA",exact:true}).click();
            await page.getByRole("slider",{name:"Ширина рукава в пробной точке"}).fill("15");
            await expect(page.getByText("3D без изменения ширины рукава QA")).toBeVisible();
            await expect(page.getByText("50 мм к манжете", {exact:false})).toBeVisible();
            await expect(save).toBeEnabled();
        } else {
            expect((await page.request.get("/api/k52/pattern?bicepMm=15")).status()).toBe(400);
            await expect(page.getByRole("button",{name:"Ширина QA",exact:true})).toHaveCount(0);
        }
        const hemQaEnabled=printQaEnabled && process.env.K52_QA_HEM==="1";
        if (hemQaEnabled) {
            await page.getByRole("group",{name:"Область мерок"}).getByRole("button",{name:"Корпус",exact:true}).click();
            await page.getByRole("button",{name:"Низ QA",exact:true}).click();
            await page.getByRole("slider",{name:"Ширина по низу"}).fill("20");
            await expect(page.getByText("натяжение пояса не проверено",{exact:false})).toBeVisible();
            await expect(save).toBeEnabled();
        } else {
            expect((await page.request.get("/api/k52/pattern?hemMm=20")).status()).toBe(400);
            await expect(page.getByRole("button",{name:"Низ QA",exact:true})).toHaveCount(0);
        }
        const qaPrintChoice=page.getByRole("checkbox", { name: /Пробный принт QA на спинке/ });
        if (printQaEnabled) await qaPrintChoice.check();
        else await expect(qaPrintChoice).toHaveCount(0);
        const response = page.waitForResponse(r => r.url().endsWith("/api/partner/constructor") && r.request().method() === "POST");
        await save.click();
        const saved = await response;
        expect(saved.ok(), await saved.text()).toBe(true);
        const selection = saved.request().postDataJSON().draft.customization.k52;
        expect(selection.dimensions).toEqual({ lengthMm: 20, widthMm: 0, sleeveMm: 0, ...(bicepQaEnabled ? {bicepMm:15} : {}),...(hemQaEnabled ? {hemMm:20} : {}) });
        if(bicepQaEnabled) {
            const audit=await (await page.request.get("/api/k52/pattern?lengthMm=20&bicepMm=15"+(hemQaEnabled ? "&hemMm=20" : ""))).json();
            expect(audit.calculationId).toBe(selection.calculationId);
            expect(audit.bicepAudit).toMatchObject({mode:"qa-2d-only",stationMm:50});
            expect(audit.bicepAudit.sleeves).toHaveLength(2);
            for(const sleeve of audit.bicepAudit.sleeves)
                expect(sleeve.actual_width_mm-sleeve.baseline_width_mm).toBeCloseTo(15,4);
        }
        if(hemQaEnabled){
            const result=await (await page.request.get("/api/k52/pattern?lengthMm=20&hemMm=20"+(bicepQaEnabled ? "&bicepMm=15" : ""))).json();
            expect(result.calculationId).toBe(selection.calculationId);
            expect(result.hemAudit.dxf_hem_change_mm).toBeCloseTo(20,3);
            expect(result.hemAudit.chest_control_drift_mm).toBeCloseTo(0,5);
            expect(result.hemAudit.inherited_belt_ratio).toBe(.75);
            for(const pair of Object.values(result.hemAudit.side_pair_residuals_mm) as number[]) expect(Math.abs(pair)).toBeLessThan(.02);
        }
        if (printQaEnabled) expect(selection.fixturePrint).toBe("k52-qa-back-80x50-v1");
        const { item, revision } = await saved.json();
        const originalSave = saved.request().postDataJSON();
        if (!printQaEnabled) {
            const disallowed = await page.request.post("/api/partner/constructor", {data:{
                ...originalSave,requestId:randomUUID(),draft:{...originalSave.draft,customization:{
                    ...originalSave.draft.customization,k52:{...selection,fixturePrint:"k52-qa-back-80x50-v1"},
                }},
            }});
            expect(disallowed.status()).toBe(409);
            expect(await disallowed.text()).toContain("учебном стенде");
        }
        const withStaleDimensions = (requestId: string) => ({
            ...originalSave, requestId, draft: { ...originalSave.draft, customization: {
                ...originalSave.draft.customization,
                k52: { ...selection, dimensions: { ...selection.dimensions, lengthMm: 25 } },
            } },
        });
        expect((await page.request.post("/api/partner/constructor", { data: withStaleDimensions(randomUUID()) })).status()).toBe(409);
        const replay = await page.request.post("/api/partner/constructor", { data: originalSave });
        expect(replay.ok()).toBe(true);
        expect((await replay.json()).revision).toBe(revision);
        expect((await page.request.post("/api/partner/constructor", { data: withStaleDimensions(originalSave.requestId) })).status()).toBe(409);
        const restored = await page.context().newPage();
        await restored.goto("/constructor?mode=partner&item=" + item.id + "&preview=k52-qa");
        await expect(restored.getByRole("slider", { name: "Длина корпуса" })).toHaveValue("20");
        if(bicepQaEnabled){
            await restored.getByRole("group",{name:"Область мерок"}).getByRole("button",{name:"Рукава",exact:true}).click();
            await restored.getByRole("button",{name:"Ширина QA",exact:true}).click();
            await expect(restored.getByRole("slider",{name:"Ширина рукава в пробной точке"})).toHaveValue("15");
        }
        if(hemQaEnabled){
            await restored.getByRole("group",{name:"Область мерок"}).getByRole("button",{name:"Корпус",exact:true}).click();
            await restored.getByRole("button",{name:"Низ QA",exact:true}).click();
            await expect(restored.getByRole("slider",{name:"Ширина по низу"})).toHaveValue("20");
        }
        await expect(restored.getByRole("button", { name: "Скачать DXF", exact: true })).toBeEnabled();
        await restored.close();
        const publish = await page.request.post("/api/partner/items/" + item.id, { data: { action: "publish", revision } });
        expect(publish.status()).toBe(409);
        expect(await publish.text()).toContain("K52");
        const { sampleSelection } = await (await page.request.get("/api/partner/items/" + item.id)).json();
        const checkout = { delivery: { method: "pickup" }, recipient: { name: "QA User", phone: "+79000000000" },
            payment: "card", offerAccepted: true, privacyAccepted: true };
        const purchase = await page.request.post("/api/orders", { data: { requestId: randomUUID(), items: [{ selection: sampleSelection, quantity: 1 }], checkout } });
        expect(purchase.ok(), await purchase.text()).toBe(true);
        const { order } = await purchase.json();
        const paid = await page.request.post("/api/orders/" + order.id + "/pay", { data: {} });
        expect(paid.ok(), await paid.text()).toBe(true);
        const num = db.prepare("SELECT rowid AS num FROM orders WHERE id=?").get(order.id)?.num;
        const project = await staff.request.get("/api/production/projects/" + num);
        expect(project.ok(), await project.text()).toBe(true);
        const record = await project.json();
        expect(record.is_demo).toBe(true);
        expect(record.units[0].blockers).toContain("К52: тестовые лекала, не для раскроя. Выпуск в цех запрещён.");
        const release = await staff.request.post("/api/production/projects/" + num + "/commands?station=tech", {
            headers: { "Idempotency-Key": randomUUID() }, data: { action: "release", expected_version: record.version },
        });
        expect(release.status()).toBe(409);
        expect(await release.text()).toContain("Образец K52");
        const waybill = await staff.request.post("/api/production/projects/" + num + "/cdek-waybill?station=packing", { data: {} });
        expect(waybill.status()).toBe(409);
        expect(await waybill.text()).toContain("Образец K52");
        const shipment = await staff.request.post("/api/production/admin/orders/" + num + "/operations", { data: { action: "shipment" } });
        expect(shipment.status()).toBe(409);
        expect(await shipment.text()).toContain("Образец K52");
        expect(record.units[0].source.customization.k52).toEqual(selection);
        const file = "/api/production/units/" + record.units[0].id + "/k52-dxf";
        expect((await page.request.get(file)).status()).toBe(401);
        const download = await staff.request.get(file);
        expect(download.ok(), await download.text()).toBe(true);
        expect(await download.text()).toContain("K52 EXPERIMENTAL / RELEASE=false / DO NOT CUT");
        const expected = await page.request.get("/api/k52/pattern?lengthMm=20"+(bicepQaEnabled ? "&bicepMm=15" : "")+(hemQaEnabled ? "&hemMm=20" : "")+"&format=dxf&calculationId=" + selection.calculationId);
        expect(expected.ok()).toBe(true);
        const archived = db.prepare("SELECT bytes FROM constructor_k52_patterns WHERE revision=? AND calculation_id=?").get(revision, selection.calculationId)?.bytes;
        expect((await download.body()).equals(Buffer.from(archived as Uint8Array))).toBe(true);
        // ezdxf attaches creation metadata on every export; compare the actual DXF entities, not the file GUID.
        const entities = (dxf: string) => dxf.match(/\nENTITIES\n([\s\S]*?)\nENDSEC\n/)?.[1];
        expect(entities(await download.text())).toBeTruthy();
        expect(entities(await download.text())).toBe(entities(await expected.text()));
        const terminal = await staff.newPage();
        await terminal.goto("/production");
        await terminal.getByRole("button", { name: "Все заказы", exact: true }).click();
        await terminal.getByRole("button", { name: "№" + num, exact: true }).click();
        const link = terminal.getByRole("link", { name: "Скачать тестовый DXF K52" });
        await expect(link).toHaveAttribute("href", file);
        await expect(terminal.getByText("Не для раскроя", { exact: false })).toBeVisible();
        const downloaded = terminal.waitForEvent("download");
        await link.click();
        expect((await downloaded).suggestedFilename()).toBe("K52-TEST-length+20mm"+(bicepQaEnabled ? "-bicep+15mm" : "")+(hemQaEnabled ? "-hem+20mm" : "")+".dxf");

        const qaEndpoint = "/api/production/projects/" + num + "/qa-cut/" + record.units[0].id + "?station=cut";
        if (process.env.DROPZONE_K52_CUT_QA === "1") {
            expect((await page.request.get(qaEndpoint)).status()).toBe(401);
            expect((await staff.request.get(qaEndpoint.replace("station=cut", "station=tech"))).status()).toBe(403);
            const cutter = await browser.newContext({baseURL});
            const cutterToken = token();
            const cutterId=db.prepare("INSERT INTO staff(profile,root) VALUES(?,0)").run(JSON.stringify({
                first_name:"QA",last_name:"Cut only",status:"active",availability:"available",primary_station:"cut",stations:["cut"],
            })).lastInsertRowid;
            db.prepare("INSERT INTO staff_session VALUES(?,?,?)").run(hash(cutterToken),cutterId,Date.now()+300000);
            await cutter.addCookies([{url:baseURL,name:"dz_workshop",value:cutterToken}]);
            const machine = await cutter.newPage();
            await machine.goto("/production/floor?project=" + num);
            const training = machine.getByRole("region", { name: "Учебный пакет раскроя" });
            await training.getByRole("button", { name: "Открыть учебный пакет" }).click();
            const ack = training.getByRole("button", { name: "Учебный старт", exact: true });
            await expect(ack).toBeDisabled();
            await expect(training.getByText("QA-BAG-" + num, { exact: true })).toBeVisible();
            const drawingLink=qaEndpoint + "&artifact=pattern-2d";
            let drawingBytes:Buffer|undefined;
            if(bicepQaEnabled || hemQaEnabled) {
                const drawing=training.getByRole("link",{name:"Скачать архивную 2D-схему K52"});
                const drawingDownload=machine.waitForEvent("download");
                await drawing.click();
                expect((await drawingDownload).suggestedFilename()).toBe("K52-QA-FROZEN-2D-DO-NOT-CUT.svg");
                expect((await page.request.get(drawingLink)).status()).toBe(401);
                const response=await cutter.request.get(drawingLink);
                expect(response.ok()).toBe(true);
                drawingBytes=await response.body();
                expect(drawingBytes.toString()).toContain("QA 2D ONLY / RELEASE=false / DO NOT CUT");
            }
            const graphic=training.getByRole("link",{name:"Скачать учебный принт спинки 80×50 мм"});
            const graphicDownload=machine.waitForEvent("download");
            await graphic.click();
            expect((await graphicDownload).suggestedFilename()).toBe("K52-QA-BACK-80x50-DO-NOT-CUT.svg");
            const printLink=qaEndpoint + "&artifact=print";
            expect((await page.request.get(printLink)).status()).toBe(401);
            const firstSvg=await cutter.request.get(printLink);
            expect(firstSvg.ok()).toBe(true);
            expect(await firstSvg.text()).toContain('width="80mm" height="50mm"');
            expect(await firstSvg.text()).toContain("RELEASE=false / DO NOT CUT");
            const svgBytes=await firstSvg.body();
            const initial=await (await cutter.request.get(qaEndpoint)).json();
            expect(initial.review).toBeNull();
            const reviewEndpoint=qaEndpoint.replace("/qa-cut/","/qa-k52-review/").replace("station=cut","station=tech");
            const binding={packageHash:initial.manifest.packageHash,bagId:initial.manifest.bagId,expectedVersion:initial.manifest.version};
            const reviewKey=randomUUID(), approval={...binding,decision:"approve",checked:true};
            const withKey=(data:unknown,key=randomUUID())=>({data,headers:{"Idempotency-Key":key}});
            const startWithoutReview={...binding,checksConfirmed:true,reviewId:randomUUID()};
            expect((await cutter.request.post(qaEndpoint,withKey(startWithoutReview))).status()).toBe(409);
            expect((await cutter.request.post(reviewEndpoint,withKey(approval))).status()).toBe(403);
            expect((await page.request.get(reviewEndpoint)).status()).toBe(401);
            for(const change of [{packageHash:"0".repeat(64)},{expectedVersion:record.version+1}]){
                expect((await staff.request.post(reviewEndpoint,withKey({...approval,...change}))).status()).toBe(409);
            }
            expect((await staff.request.post(reviewEndpoint,withKey({...approval,decision:"unknown"}))).status()).toBe(422);
            const approved=await staff.request.post(reviewEndpoint,withKey(approval,reviewKey));
            expect(approved.ok(),await approved.text()).toBe(true);
            const review=(await approved.json()).review;
            expect(review).toMatchObject({id:reviewKey,decision:"approve",packageHash:binding.packageHash,revision,release:false});
            const reviewReplay=await staff.request.post(reviewEndpoint,withKey(approval,reviewKey));
            expect((await reviewReplay.json()).review).toEqual(review);
            expect((await staff.request.post(reviewEndpoint,withKey({...binding,decision:"return",reason:"Другой результат"},reviewKey))).status()).toBe(409);
            expect((await staff.request.post(reviewEndpoint,withKey(approval))).status()).toBe(409);
            expect((await staff.request.post(qaEndpoint,withKey({...startWithoutReview,reviewId:reviewKey}))).status()).toBe(409);
            expect((await cutter.request.post(qaEndpoint,withKey(startWithoutReview))).status()).toBe(409);
            expect((await staff.request.post("/api/production/projects/" + num + "/commands?station=tech", {
                headers: { "Idempotency-Key": randomUUID() }, data: { action: "release", expected_version: record.version },
            })).status()).toBe(409);
            await training.getByRole("button",{name:"Обновить учебный пакет"}).click();
            await expect(training.getByText("Технолог подтвердил именно этот учебный пакет.")).toBeVisible();
            await training.getByRole("checkbox", { name: /Проверки прочитаны/ }).check();
            const acknowledged = machine.waitForResponse(r => r.url().endsWith(qaEndpoint) && r.request().method()==="POST");
            await ack.click();
            const accepted = await acknowledged;
            expect(accepted.ok(),await accepted.text()).toBe(true);
            const confirmed = await accepted.json();
            expect(confirmed.event).toMatchObject({ kind: "cut_start_training", packageHash: confirmed.manifest.packageHash,
                bagId: "QA-BAG-" + num, unitId: record.units[0].id, version: record.version, release: false, reviewId:reviewKey });
            await expect(training.getByText("Учебный старт подтверждён.", {exact:false})).toBeVisible();
            const ackBody = accepted.request().postDataJSON();
            const key = accepted.request().headers()["idempotency-key"];
            expect((await cutter.request.post(qaEndpoint, { data: {...ackBody,checksConfirmed:false},
                headers: { "Idempotency-Key": randomUUID() } })).status()).toBe(422);
            expect((await staff.request.post(qaEndpoint, { data: ackBody, headers: { "Idempotency-Key": key } })).status()).toBe(409);
            const retry = await cutter.request.post(qaEndpoint, { data: ackBody, headers: { "Idempotency-Key": key } });
            expect(retry.ok()).toBe(true);
            expect((await retry.json()).event).toEqual(confirmed.event);
            for (const change of [{ packageHash: "0".repeat(64) }, { bagId: "QA-BAG-wrong" }, { expectedVersion: record.version+1 }]) {
                expect((await staff.request.post(qaEndpoint, { data: {...ackBody,...change},
                    headers: { "Idempotency-Key": randomUUID() } })).status()).toBe(409);
            }
            expect((await staff.request.post(qaEndpoint, { data: ackBody,
                headers: { "Idempotency-Key": randomUUID() } })).status()).toBe(409);
            expect(db.prepare("SELECT count(*) n FROM qa_cut_ack").get()?.n).toBe(1);
            expect(confirmed.manifest.print).toMatchObject({ fixtureId:"k52-qa-back-80x50-v1",widthMm:80,heightMm:50,panel:"back",
                revision,calculationId:selection.calculationId,release:false,dxfSha256:confirmed.manifest.artifact.sha256 });
            expect(confirmed.manifest.print.minClearanceMm).toBeGreaterThanOrEqual(8);
            expect(createHash("sha256").update(svgBytes).digest("hex")).toBe(confirmed.manifest.print.svgSha256);
            const edits=await page.context().newPage();
            await edits.goto("/constructor?mode=partner&item=" + item.id + "&preview=k52-qa");
            await expect(edits.getByRole("checkbox", { name:/Пробный принт QA на спинке/ })).toBeChecked();
            await edits.getByRole("slider", { name:"Длина корпуса" }).fill("30");
            await edits.getByRole("button", { name:"Ширина",exact:true }).click();
            await edits.getByRole("slider", { name:"Ширина корпуса" }).fill("25");
            await edits.getByRole("button", { name:"Рукава",exact:true }).click();
            await edits.getByRole("slider", { name:"Длина рукавов" }).fill("-30");
            if(bicepQaEnabled) {
                await edits.getByRole("group",{name:"Область мерок"}).getByRole("button",{name:"Рукава",exact:true}).click();
            await edits.getByRole("button",{name:"Ширина QA",exact:true}).click();
                await expect(edits.getByRole("slider",{name:"Ширина рукава в пробной точке"})).toHaveValue("15");
                await edits.getByRole("slider",{name:"Ширина рукава в пробной точке"}).fill("10");
            }
            if(hemQaEnabled){
                await edits.getByRole("group",{name:"Область мерок"}).getByRole("button",{name:"Корпус",exact:true}).click();
            await edits.getByRole("button",{name:"Низ QA",exact:true}).click();
                await expect(edits.getByRole("slider",{name:"Ширина по низу"})).toHaveValue("20");
                await edits.getByRole("slider",{name:"Ширина по низу"}).fill("-10");
            }
            const saveAgain=edits.getByRole("button",{name:"Сохранить тестовый образец K52"});
            await expect(saveAgain).toBeEnabled();
            const nextSave=edits.waitForResponse(r=>r.url().endsWith("/api/partner/constructor") && r.request().method()==="POST");
            await saveAgain.click();
            const nextResponse=await nextSave;
            expect(nextResponse.ok(),await nextResponse.text()).toBe(true);
            const {revision:nextRevision,item:nextItem}=await nextResponse.json();
            expect(nextRevision).not.toBe(revision);
            expect(nextResponse.request().postDataJSON().draft.customization.k52.dimensions).toEqual({lengthMm:30,widthMm:25,sleeveMm:-30,...(bicepQaEnabled ? {bicepMm:10} : {}),...(hemQaEnabled ? {hemMm:-10} : {})});
            const later = db.prepare("SELECT calculation_id,meta FROM qa_k52_back_print WHERE revision=?").get(nextRevision);
            expect(later?.calculation_id).not.toBe(selection.calculationId);
            const laterMeta=JSON.parse(String(later?.meta));
            expect(laterMeta.artworkSha256).toBe(confirmed.manifest.print.artworkSha256);
            expect(laterMeta.dxfSha256).not.toBe(confirmed.manifest.print.dxfSha256);
            expect(laterMeta.widthMm).toBe(80);
            expect(laterMeta.heightMm).toBe(50);
            await edits.close();
            const nextSelection=(await (await page.request.get("/api/partner/items/"+nextItem.id)).json()).sampleSelection;
            const nextPurchase=await page.request.post("/api/orders",{data:{requestId:randomUUID(),
                items:[{selection:nextSelection,quantity:1}],checkout}});
            expect(nextPurchase.ok(),await nextPurchase.text()).toBe(true);
            const nextOrder=(await nextPurchase.json()).order;
            expect((await page.request.post("/api/orders/"+nextOrder.id+"/pay",{data:{}})).ok()).toBe(true);
            const nextNum=db.prepare("SELECT rowid AS num FROM orders WHERE id=?").get(nextOrder.id)?.num;
            const nextProject=(await (await cutter.request.get("/api/production/projects/"+nextNum+"?station=cut")).json());
            const nextQa="/api/production/projects/"+nextNum+"/qa-cut/"+nextProject.units[0].id+"?station=cut";
            const nextReview=nextQa.replace("/qa-cut/","/qa-k52-review/").replace("station=cut","station=tech");
            const nextPublic=await (await cutter.request.get(nextQa)).json();
            expect(nextPublic.manifest.revision).toBe(nextRevision);
            expect(nextPublic.manifest.packageHash).not.toBe(binding.packageHash);
            expect(nextPublic.review).toBeNull();
            const nextBinding={packageHash:nextPublic.manifest.packageHash,bagId:nextPublic.manifest.bagId,expectedVersion:nextPublic.manifest.version};
            expect((await staff.request.post(nextReview,withKey(approval,reviewKey))).status()).toBe(409);
            expect((await cutter.request.post(nextQa,withKey({...nextBinding,reviewId:reviewKey,checksConfirmed:true}))).status()).toBe(409);
            const reason="Проверить новую ширину низа";
            expect((await staff.request.post(nextReview,withKey({...nextBinding,decision:"return",reason:"   "}))).status()).toBe(422);
            const returnKey=randomUUID();
            const returned=await staff.request.post(nextReview,withKey({...nextBinding,decision:"return",reason},returnKey));
            expect(returned.ok(),await returned.text()).toBe(true);
            const returnedReview=(await returned.json()).review;
            expect(returnedReview).toMatchObject({id:returnKey,decision:"return",reason,revision:nextRevision,release:false});
            expect((await (await staff.request.post(nextReview,withKey({...nextBinding,decision:"return",reason},returnKey))).json()).review).toEqual(returnedReview);
            expect((await staff.request.post(nextReview,withKey({...nextBinding,decision:"approve",checked:true}))).status()).toBe(409);
            expect((await cutter.request.post(nextQa,withKey({...nextBinding,reviewId:returnKey,checksConfirmed:true}))).status()).toBe(409);
            expect(db.prepare("SELECT count(*) n FROM qa_k52_review").get()?.n).toBe(2);
            expect(db.prepare("SELECT count(*) n FROM qa_cut_ack").get()?.n).toBe(1);
            const frozenSvg=await cutter.request.get(printLink);
            expect(frozenSvg.ok()).toBe(true);
            expect((await frozenSvg.body()).equals(svgBytes)).toBe(true);
            const reopened = await (await staff.request.get(qaEndpoint)).json();
            expect(reopened.manifest.packageHash).toBe(confirmed.manifest.packageHash);
            expect(reopened.manifest.print.revision).toBe(revision);
            expect(reopened.manifest.dimensions).toEqual(selection.dimensions);
            if(drawingBytes){
                expect(reopened.manifest.pattern2d).toMatchObject({ sha256:createHash("sha256").update(drawingBytes).digest("hex"),
                    dxfSha256:reopened.manifest.artifact.sha256 });
                const oldDrawing=await cutter.request.get(drawingLink);
                expect((await oldDrawing.body()).equals(drawingBytes)).toBe(true);
            }
            const frozenDxf=await cutter.request.get(file+"?station=cut");
            expect(frozenDxf.ok()).toBe(true);
            expect((await frozenDxf.body()).equals(await download.body())).toBe(true);
            expect(reopened.event).toEqual(confirmed.event);
            const unchanged = await (await staff.request.get("/api/production/projects/" + num + "?station=cut")).json();
            expect(unchanged.version).toBe(record.version);
            expect(unchanged.state).toBe("inbox");
            expect(unchanged.units[0].lane).toBe("inbox");
            expect(unchanged.stage_counts.cut ?? 0).toBe(0);
            await cutter.close();
        } else {
            expect((await staff.request.get(qaEndpoint)).status()).toBe(404);
            expect((await staff.request.get(qaEndpoint.replace("/qa-cut/","/qa-k52-review/").replace("station=cut","station=tech"))).status()).toBe(404);
        }
    } finally { db.close(); await staff.close(); }
});

async function silhouetteArea(frame: Buffer, band: [number, number, number, number]) {
    const { data, info } = await sharp(frame).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const [x0, x1, y0, y1] = band;
    let cloth = 0;
    for (let y = Math.floor(info.height * y0); y < info.height * y1; y++) {
        for (let x = Math.floor(info.width * x0); x < info.width * x1; x++) {
            const i = (y * info.width + x) * info.channels;
            if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) cloth++;
        }
    }
    return cloth;
}

test("K52 uploads both optional fabric normals when late", async ({ page }, info) => {
    await page.emulateMedia({reducedMotion:"no-preference"});
    const fabricRequested=Promise.withResolvers<void>();
    const releaseFabric=Promise.withResolvers<void>();
    await page.addInitScript(()=>{
        const state={uploaded:[] as string[],draws:0};
        (window as unknown as { k52Relief:typeof state }).k52Relief=state;
        const proto=WebGL2RenderingContext.prototype;
        const allocate=proto.texStorage2D;
        proto.texStorage2D=function(...args:Parameters<typeof allocate>){
            if (this.canvas instanceof HTMLCanvasElement && this.canvas.closest("#k52-model-preview"))
                state.uploaded.push(args[3]+"x"+args[4]);
            Reflect.apply(allocate,this,args);
        };
        const draw=proto.drawElements;
        proto.drawElements=function(...args:Parameters<typeof draw>){
            const result=Reflect.apply(draw,this,args);
            if(args[1]>10000 && this.canvas instanceof HTMLCanvasElement && this.canvas.closest("#k52-model-preview")) state.draws++;
            return result;
        };
    });
    const trace=()=>page.evaluate(()=>(window as unknown as {k52Relief:{uploaded:string[];draws:number}}).k52Relief);
    await page.route("**/gb-constructor/k52-preview/cloth-normal-0.jpg", async route=>{
        fabricRequested.resolve();
        await releaseFabric.promise;
        await route.continue().catch(()=>undefined);
    });
    try {
        await page.goto("/constructor?productId=6&preview=k52-qa");
        await fabricRequested.promise;
        expect((await trace()).draws).toBeGreaterThan(0);
        expect((await trace()).uploaded).not.toContain("1024x1024");
        const canvas=page.locator("#k52-model-preview canvas");
        const cloth=()=>canvas.screenshot().then(frame=>silhouetteArea(frame,[.28,.72,.55,.82]));
        await expect.poll(cloth).toBeGreaterThan(100);
        await info.attach("K52 neutral early frame",{body:await canvas.screenshot(),contentType:"image/png"});
        releaseFabric.resolve();
        await page.unrouteAll({behavior:"wait"});
        await expect.poll(async()=> (await trace()).uploaded).toEqual(expect.arrayContaining(["1024x1024","930x746"]));
        await expect.poll(cloth).toBeGreaterThan(100);
        await page.waitForTimeout(200);
        await info.attach("K52 canonical relief",{body:await canvas.screenshot(),contentType:"image/png"});
    } finally { releaseFabric.resolve(); }
});

test("K52 draws and adjusts geometry while an optional fabric normal is missing", async ({ page }) => {
    const fabricRequested=Promise.withResolvers<void>();
    const failFabric=Promise.withResolvers<void>();
    await page.route("**/gb-constructor/k52-preview/cloth-normal-0.jpg", async route=>{
        fabricRequested.resolve();
        await failFabric.promise;
        await route.fulfill({status:404}).catch(()=>undefined);
    });
    try {
        await page.goto("/constructor?productId=6&preview=k52-qa");
        const sizes=page.getByRole("region",{name:"Размеры К52"});
        const canvas=page.locator("#k52-model-preview canvas");
        const download=sizes.getByRole("button",{name:"Скачать DXF"});
        await fabricRequested.promise;
        const cloth=()=>canvas.screenshot().then(frame=>silhouetteArea(frame,[.28,.72,.55,.82]));
        await expect.poll(cloth).toBeGreaterThan(100);
        await sizes.getByRole("button",{name:"Ширина",exact:true}).click();
        const width=sizes.getByRole("slider",{name:"Ширина корпуса"});
        await width.fill("-40");
        await expect(download).toBeEnabled();
        await page.waitForTimeout(650);
        const narrow=await cloth();
        await width.fill("40");
        await expect(download).toBeEnabled();
        await expect.poll(cloth).toBeGreaterThan(narrow+60);
        failFabric.resolve();
        await page.unrouteAll({behavior:"wait"});
        await sizes.getByRole("button",{name:"Рукава",exact:true}).click();
        const sleeve=sizes.getByRole("slider",{name:"Длина рукавов"});
        await sleeve.fill("-20");
        await expect(download).toBeEnabled();
        await expect.poll(()=>canvas.screenshot().then(frame=>silhouetteArea(frame,[0,1,.34,.96]))).toBeGreaterThan(500);
        await page.getByRole("button",{name:"Принты",exact:true}).click();
        await expect(page.locator("#k52-model-preview canvas")).toBeVisible();
    } finally { failFabric.resolve(); }
});

test("K52 width changes the torso and sleeve length changes the cuff in the 3D canvas", async ({ page }, info) => {
    await page.goto("/constructor?productId=6&preview=k52-qa");
    const sizes = page.getByRole("region", { name: "Размеры К52" });
    const canvas = page.locator("#k52-model-preview canvas");
    const download = sizes.getByRole("button", { name: "Скачать DXF" });
    const frame = async (label: string, value: string) => {
        await sizes.getByRole("slider", { name: label }).fill(value);
        await expect(download).toBeEnabled();
        // Wait for the focused camera to settle before comparing rendered geometry.
        await page.waitForTimeout(650);
        const screenshot = await canvas.screenshot();
        await info.attach(label + " " + value, { body: screenshot, contentType: "image/png" });
        return screenshot;
    };
    await sizes.getByRole("button", { name: "Ширина", exact: true }).click();
    const narrow = await frame("Ширина корпуса", "-40");
    const wide = await frame("Ширина корпуса", "40");
    const torso: [number, number, number, number] = [.28, .72, .55, .82];
    const narrowTorso = await silhouetteArea(narrow, torso);
    const wideTorso = await silhouetteArea(wide, torso);
    expect(wideTorso).toBeGreaterThan(narrowTorso + 60);

    await frame("Ширина корпуса", "0");
    await sizes.getByRole("button", { name: "Рукава", exact: true }).click();
    const short = await frame("Длина рукавов", "-40");
    const long = await frame("Длина рукавов", "40");
    const sleeve: [number, number, number, number] = [0, 1, .34, .96];
    const shortFabric = await silhouetteArea(short, sleeve);
    const longFabric = await silhouetteArea(long, sleeve);
    expect(longFabric).toBeGreaterThan(shortFabric + 60);
});

test("K52 keeps print placement in panel millimeters when the three sliders change", async ({ page }) => {
    await page.addInitScript(() => {
        const trace = { placement: [] as number[], transforms: [] as number[] };
        (window as unknown as { k52Trace: typeof trace }).k52Trace = trace;
        for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
            if (!gl) continue;
            const proto = gl.prototype;
            const locations = new WeakMap<WebGLUniformLocation, string>();
            const get = proto.getUniformLocation;
            const send = proto.uniform4fv;
            proto.getUniformLocation = function (program, name) {
                const location = get.call(this, program, name);
                if (location) locations.set(location, name);
                return location;
            };
            proto.uniform4fv = function (...args: Parameters<typeof send>) {
                const name = args[0] ? locations.get(args[0]) : undefined;
                if (name?.startsWith("printPlacement")) trace.placement = Array.from(args[1]).slice(0, 4);
                if (name?.startsWith("printTransform")) trace.transforms = Array.from(args[1]).slice(0, 4);
                Reflect.apply(send, this, args);
            };
        }
    });
    await page.goto("/constructor?productId=6&preview=k52-qa");
    const sizes = page.getByRole("region", { name: "Размеры К52" });
    const canvas = page.locator("#k52-model-preview canvas");
    const download = sizes.getByRole("button", { name: "Скачать DXF" });
    await expect(download).toBeEnabled();
    await page.getByRole("button", { name: "Принты", exact: true }).click();
    const red = await sharp({ create: { width: 120, height: 100, channels: 4, background: "#ff0000" } }).png().toBuffer();
    await page.locator('input[type="file"][accept="image/png,image/jpeg,image/webp"]').setInputFiles({
        name: "K52-QA-red.png", mimeType: "image/png", buffer: red,
    });
    const uniforms = () => page.evaluate(() => (window as unknown as {
        k52Trace: { placement: number[]; transforms: number[] };
    }).k52Trace);
    await expect.poll(async () => (await uniforms()).placement[2] ?? 0).toBeGreaterThan(0);
    const before = await uniforms();
    const visibleInk = async () => {
        const { data } = await sharp(await canvas.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        let count = 0;
        for (let i = 0; i < data.length; i += 3) if (data[i] > 110 && data[i] > data[i + 1] + 45 && data[i] > data[i + 2] + 45) count++;
        return count;
    };
    await expect.poll(visibleInk).toBeGreaterThan(30);
    await page.getByRole("button", { name: "Посадка", exact: true }).click();
    expect(await sizes.getByRole("button", { name: "Сохранить тестовый образец K52" }).isEnabled()).toBe(false);
    await expect(sizes.getByText("Принт доступен только в предпросмотре.", { exact: false })).toBeVisible();
    await sizes.getByRole("slider", { name: "Длина корпуса" }).fill("-15");
    await sizes.getByRole("slider", { name: "Длина корпуса" }).fill("30");
    await sizes.getByRole("button", { name: "Ширина", exact: true }).click();
    await sizes.getByRole("slider", { name: "Ширина корпуса" }).fill("35");
    await sizes.getByRole("button", { name: "Рукава", exact: true }).click();
    await sizes.getByRole("slider", { name: "Длина рукавов" }).fill("-30");
    await expect(download).toBeEnabled();
    const actual = page.waitForEvent("download");
    await download.click();
    expect((await actual).suggestedFilename()).toBe("K52-TEST-length+30mm-width+35mm-sleeve-30mm.dxf");
    await page.getByRole("button", { name: "Принты", exact: true }).click();
    await expect.poll(visibleInk).toBeGreaterThan(30);
    expect(await uniforms()).toEqual(before);
});

test("K52 pattern diagnostics identify real range and stale DXF without leaking details", async ({ page }) => {
    const qa = process.env.DROPZONE_K52_CUT_QA === "1";
    const view = await (await page.request.get("/api/k52/pattern?lengthMm=0")).json();
    expect(Object.keys(view.limits)).toEqual(qa ? ["lengthMm","widthMm","sleeveMm","bicepMm","hemMm"] : ["lengthMm","widthMm","sleeveMm"]);
    expect(Object.keys(view.dimensions)).toEqual(["lengthMm","widthMm","sleeveMm"]);
    expect(view.release).toBe(false);
    if (!qa) {
        expect(view.bicepAudit).toBeUndefined();
        expect(view.hemAudit).toBeUndefined();
    }
    const field = qa ? "bicepMm" : "lengthMm";
    const rejected = await page.request.get(`/api/k52/pattern?${field}=99`);
    expect(rejected.status()).toBe(400);
    expect(await rejected.json()).toMatchObject({ issue: { code: "range", axis: field }, error: expect.stringContaining(qa ? "Ширина рукава" : "Длина вещи") });
    if (!qa) {
        const denied = await page.request.get("/api/k52/pattern?bicepMm=15");
        expect(denied.status()).toBe(400);
        expect(await denied.json()).toMatchObject({ issue: { code: "unsupported", axis: "bicepMm" } });
    }
    const invalid = await page.request.get("/api/k52/pattern?lengthMm=0&lengthMm=5");
    expect(await invalid.json()).toMatchObject({ issue: { code: "invalid" } });
    await page.goto("/constructor?productId=6&preview=k52-qa");
    const sizes = page.getByRole("region", { name: "Размеры К52" });
    const download = sizes.getByRole("button", { name: "Скачать DXF", exact: true });
    const outline = sizes.locator('[data-piece="back"] path').first();
    await expect(download).toBeEnabled();
    const previousPath = await outline.getAttribute("d");
    await page.route(url=>url.pathname==="/api/k52/pattern" && url.searchParams.get("format")==="dxf", route=>route.fulfill({
        status:409,json:{issue:{code:"stale"},error:"[TEST FIXTURE: internal string must not appear]"},
    }),{times:1});
    await download.click();
    await expect(sizes.getByText("Расчёт устарел. Повторите расчёт для выбранных мерок.")).toBeVisible();
    await expect(download).toBeDisabled();
    await expect(outline).toHaveAttribute("d", previousPath!);
    await expect(sizes.getByText("internal string", { exact:false })).toHaveCount(0);
    await sizes.getByRole("button", { name:"Повторить", exact:true }).click();
    await expect(download).toBeEnabled();
    const stale = await page.request.get("/api/k52/pattern?format=dxf");
    expect(stale.status()).toBe(409);
    expect(await stale.json()).toMatchObject({ issue:{code:"stale"} });
});

test("K52 keeps the last confirmed combination when the joint solver rejects a candidate", async ({ page }) => {
    await page.goto("/constructor?productId=6&preview=k52-qa");
    const sizes = page.getByRole("region", { name: "Размеры К52" });
    const slider = sizes.getByRole("slider", { name: "Длина корпуса" });
    const download = sizes.getByRole("button", { name: "Скачать DXF", exact: true });
    const save = sizes.getByRole("button", { name: "Сохранить тестовый образец K52" });
    const back = sizes.locator('[data-piece="back"] path').first();
    await expect(download).toBeEnabled();
    const previousPath = await back.getAttribute("d");
    expect(previousPath).toBeTruthy();
    await page.route(/\/api\/k52\/pattern\?lengthMm=20$/, route => route.fulfill({
        status: 422, json: { issue: { code: "seam" }, error: "[TEST FIXTURE: internal string must not appear]" },
    }), { times: 1 });
    await slider.fill("20");
    await expect(sizes.getByText("Это сочетание размеров не прошло проверку лекал.", { exact: false })).toBeVisible();
    await expect(sizes.getByText("Сопряжение швов не прошло цифровую проверку.", { exact: false })).toBeVisible();
    await expect(sizes.getByText("internal string", { exact: false })).toHaveCount(0);
    await expect(slider).toHaveValue("20");
    await expect(back).toHaveAttribute("d", previousPath!);
    await expect(download).toBeDisabled();
    await expect(save).toBeDisabled();
    await expect(sizes.getByRole("button", { name: "Повторить", exact: true })).toHaveCount(0);
    await sizes.getByRole("button", { name: "Вернуться к проверенным размерам" }).click();
    await expect(slider).toHaveValue("0");
    await expect(back).toHaveAttribute("d", previousPath!);
    await expect(download).toBeEnabled();
    await page.route(/\/api\/k52\/pattern\?lengthMm=25$/, route => route.fulfill({
        status: 503, json: { error: "Учебная недоступность сервера." },
    }), { times: 1 });
    await slider.fill("25");
    await expect(sizes.getByText("Сервис лекал временно недоступен. Повторите расчёт.")).toBeVisible();
    await expect(back).toHaveAttribute("d", previousPath!);
    await expect(download).toBeDisabled();
    await sizes.getByRole("button", { name: "Повторить", exact: true }).click();
    await expect(download).toBeEnabled();
    await expect(slider).toHaveValue("25");
    await expect(back).not.toHaveAttribute("d", previousPath!);
});
