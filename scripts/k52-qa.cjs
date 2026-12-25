/* Local human-review launcher. All data and app build output are isolated. */
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline/promises");
const { setTimeout: delay } = require("node:timers/promises");

const source = path.resolve(__dirname, "..");
const host = "127.0.0.1";
const qaDb = /[/\\]dot-k52-cutter-[\w-]+[/\\]isolated\.sqlite$/i;

function args() {
    const argv = process.argv.slice(2);
    const out = { appPort:33352, patternPort:38752, check:false, checkDock:false, technical:false, ownedPng:false, printPanel:"back" };
    while (argv.length) {
        const name = argv.shift();
        if (name === "--check") { out.check=true; continue; }
        if (name === "--check-dock") { out.checkDock=true; continue; }
        if (name === "--technical") { out.technical=true; continue; }
        if (name === "--check-owned-png" || name === "--owned-png") {
            out.ownedPng=true;
            if(name==="--check-owned-png")out.check=true;
            continue;
        }
        if (name === "--print-panel") {
            out.printPanel = argv.shift();
            if (!["back", "front_right", "front_left", "sleeve1", "sleeve2"].includes(out.printPanel)) throw Error("Unknown print panel.");
            continue;
        }
        if (name !== "--app-port" && name !== "--pattern-port") throw Error("Unknown argument: " + name);
        const value = Number(argv.shift());
        if (!Number.isInteger(value) || value < 1024 || value > 65535 || value === 3001)
            throw Error("QA must use a separate unprivileged port, never :3001.");
        out[name==="--app-port" ? "appPort" : "patternPort"] = value;
    }
    if (out.appPort===out.patternPort) throw Error("QA needs two distinct ports.");
    if (out.printPanel!=="back" && !(out.check && out.ownedPng)) throw Error("Use --print-panel with --check-owned-png.");
    return out;
}

async function assertFree(port) {
    await new Promise((resolve,reject)=>{
        const socket=net.createServer();
        socket.once("error",()=>reject(Error("QA port unavailable: "+port+"; nothing was stopped.")));
        socket.listen({host,port,exclusive:true},()=>socket.close(resolve));
    });
}

function copyInputs(dest) {
    fs.mkdirSync(dest);
    for(const dir of ["app","assets","components","hooks","lib","public","store","tests"])
        fs.cpSync(path.join(source,dir),path.join(dest,dir),{recursive:true,filter:(p)=>{
            if (/^(?:\.env|\.git|\.next|\.data|node_modules)/i.test(path.basename(p))) return false;
            if (fs.lstatSync(p).isSymbolicLink()) throw Error("Unexpected link in QA source: " + path.basename(p));
            return true;
        }});
    for(const file of ["package.json","next.config.ts","postcss.config.mjs","tsconfig.json","instrumentation.ts"])
        fs.copyFileSync(path.join(source,file),path.join(dest,file));
    fs.symlinkSync(path.join(source,"node_modules"),path.join(dest,"node_modules"),"junction");
}

async function serve() {
    const file=process.env.DROPZONE_DB_PATH ?? "";
    if (!qaDb.test(file) || !path.isAbsolute(file) || process.env.DROPZONE_CHECKOUT_MODE!=="demo" ||
        process.env.DROPZONE_K52_CUT_QA!=="1" || process.env.K52_QA_BICEP!=="1" || process.env.K52_QA_HEM!=="1" ||
        path.dirname(file)!==path.dirname(process.cwd()) || !fs.existsSync(file))
        throw Error("Refusing to serve without a new isolated K52 QA database.");
    const port=Number(process.env.K52_QA_APP_PORT);
    const origin="http://"+host+":"+port;
    const next=require("next")({dir:process.cwd(),dev:true,hostname:host,port,webpack:true});
    await next.prepare();
    const handler=next.getRequestHandler();
    const server=http.createServer((req,res)=>{
        if (req.headers.host!==host+":"+port || (req.headers.origin && req.headers.origin!==origin) ||
            req.headers["sec-fetch-site"]==="cross-site") {
            res.writeHead(403).end(); return;
        }
        void handler(req,res);
    });
    server.on("error",error=>{console.error(error.message);process.exit(1);});
    server.listen(port,host);
}

function childEnv(extra) {
    const osKeys = /^(?:PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMFILES(?:\(X86\))?|SYSTEMDRIVE|HOMEDRIVE|HOMEPATH)$/i;
    return { ...Object.fromEntries(Object.entries(process.env).filter(([key])=>osKeys.test(key))), ...extra };
}

function launchChild(command, argv, options, log) {
    const fd=fs.openSync(log,"wx");
    try {
        const child=spawn(command,argv,{...options,stdio:["ignore",fd,fd],windowsHide:true});
        child.on("error",error=>console.error("QA process could not start: " + error.message));
        return child;
    } finally { fs.closeSync(fd); }
}

async function stopChild(child){
    if (!child || !child.pid || child.exitCode!==null || child.signalCode!==null) return;
    const done=new Promise(resolve=>child.once("exit",resolve));
    child.kill();
    await Promise.race([done,delay(2500)]);
    if (child.exitCode===null && child.signalCode===null) child.kill("SIGKILL");
    await Promise.race([done,delay(2500)]);
}

async function awaitApp(base, children, stopped) {
    let lastStatus="no response";
    for(let i=0;i<80;i++) {
        if(stopped()) throw Error("Stopped.");
        if(children.some(c=>!c.pid || c.exitCode!==null || c.signalCode!==null)) throw Error("QA server stopped. See the run logs.");
        try {
            const r=await fetch(base+"/api/k52/pattern?lengthMm=0&bicepMm=15&hemMm=20",{signal:AbortSignal.timeout(6000)});
            lastStatus=`HTTP ${r.status}`;
            if (r.ok) {
                const data=await r.json();
                if (data.bicepAudit && data.hemAudit) return;
                lastStatus="the pattern endpoint did not return both QA controls";
            }
        } catch(error) {
            lastStatus=error.cause?.code ?? error.name;
            if(lastStatus==="EACCES") throw Error("QA needs access to its local loopback ports.");
        }
        await delay(700);
    }
    throw Error("QA server did not become ready ("+lastStatus+"). See the run logs.");
}

const digest = value=>createHash("sha256").update(value).digest("hex");
async function seedSessions(base,file,buyer,cutter,tech) {
    const { DatabaseSync } = require("node:sqlite");
    // Initialize only the fresh app DB, in the same way as existing integration tests.
    const demo=await buyer.request.get("/api/delivery/config");
    assert.deepEqual(await demo.json(), {mode:"demo"});
    await buyer.request.get("/api/customer");
    await buyer.request.get("/api/production/me",{headers:{Cookie:"dz_workshop=unassigned"}});
    const db=new DatabaseSync(file);
    try {
        db.exec("PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON");
        const customer=randomUUID(), customerToken=randomBytes(32).toString("base64url");
        const email=customer+"@example.test";
        db.prepare(`INSERT INTO partners(identity_id,verification_method,tax_status,offer_accepted_at,data_accepted_at,parent_consent,
            self_employed_verified,verified_email,display_name) VALUES(?,'support','person',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0,0,?,'QA')`).run(customer,email);
        db.prepare("INSERT INTO partner_credentials VALUES(?,?,'QA User','1995-02-02','unused')").run(customer,email);
        const expires=Date.now()+3*60*60*1000;
        db.prepare("INSERT INTO partner_sessions VALUES(?,?,?)").run(digest(customerToken),customer,expires);
        // Browser-private isolated QA sessions; separate actors for technician and cutter.
        await buyer.addCookies([{url:base,name:"dropzone_partner",value:customerToken,httpOnly:true,sameSite:"Strict"}]);
        for(const [ctx,station] of [[cutter,"cut"],[tech,"tech"]]){
            const token=randomBytes(32).toString("base64url");
            const staff=db.prepare("INSERT INTO staff(profile,root) VALUES(?,0)").run(JSON.stringify({
                first_name:"QA",last_name:"K52 "+station,status:"active",availability:"available",primary_station:station,stations:[station],
            })).lastInsertRowid;
            db.prepare("INSERT INTO staff_session VALUES(?,?,?)").run(digest(token),staff,expires);
            await ctx.addCookies([{url:base,name:"dz_workshop",value:token,httpOnly:true,sameSite:"Strict"}]);
        }
        return customer;
    } finally { db.close(); }
}

async function secondSyntheticBuyer(base,file,context) {
    const {DatabaseSync}=require("node:sqlite");
    const db=new DatabaseSync(file);
    const id=randomUUID(),token=randomBytes(32).toString("base64url"),email=id+"@example.test";
    try{
        db.prepare(`INSERT INTO partners(identity_id,verification_method,tax_status,offer_accepted_at,data_accepted_at,parent_consent,
            self_employed_verified,verified_email,display_name) VALUES(?,'support','person',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0,0,?,'QA second')`).run(id,email);
        db.prepare("INSERT INTO partner_credentials VALUES(?,?,'QA second','1995-02-02','unused')").run(id,email);
        db.prepare("INSERT INTO partner_sessions VALUES(?,?,?)").run(digest(token),id,Date.now()+600000);
    }finally{db.close();}
    await context.addCookies([{url:base,name:"dropzone_partner",value:token,httpOnly:true,sameSite:"Strict"}]);
    return id;
}

function orderRequest(requestId,items) {
    return {requestId,items,checkout:{delivery:{method:"pickup"},recipient:{name:"QA User",phone:"+79000000000"},
        payment:"card",offerAccepted:true,privacyAccepted:true}};
}

async function sampleSelectionFor(item,buyer) {
    const response=await buyer.request.get("/api/partner/items/"+encodeURIComponent(item));
    assert(response.ok(),"Save a QA sample first.");
    const {sampleSelection}=await response.json();
    assert(sampleSelection,"No demo order selection for this sample.");
    return sampleSelection;
}

async function assertMultipartRejected(buyer,file,first,second) {
    assert.notEqual(first.constructorDesignId,second.constructorDesignId);
    for(const lines of [[{selection:first,quantity:2}], [{selection:first,quantity:1},{selection:second,quantity:1}]]) {
        const key=randomUUID();
        for(let i=0;i<2;i++){
            const result=await buyer.request.post("/api/orders",{data:orderRequest(key,lines)});
            assert.equal(result.status(),422);
            assert.match((await result.json()).error,/ровно один образец К52/);
        }
        const db=new (require("node:sqlite").DatabaseSync)(file,{readOnly:true});
        try {assert.equal(db.prepare("SELECT COUNT(*) n FROM orders WHERE request_id=?").get(key).n,0);}
        finally {db.close();}
    }
}
async function withTemporaryQaQuantity(file,id,check) {
    assert(qaDb.test(file) && path.isAbsolute(file));
    const db=new (require("node:sqlite").DatabaseSync)(file);
    try {
        const update=db.prepare("UPDATE order_items SET quantity=? WHERE order_id=? AND sample=1");
        assert.equal(update.run(2,id).changes,1);
        try {await check();}
        finally {assert.equal(update.run(1,id).changes,1);}
    } finally {db.close();}
}

async function createDemoOrder({item,requestId},buyer) {
    const sampleSelection=await sampleSelectionFor(item,buyer);
    const purchase=await buyer.request.post("/api/orders",{data:orderRequest(requestId,[{selection:sampleSelection,quantity:1}])});
    assert(purchase.ok(),"Demo order rejected: HTTP "+purchase.status());
    const {order}=await purchase.json();
    return order;
}

function readOrderRow(file,id){
    const {DatabaseSync}=require("node:sqlite");
    const db=new DatabaseSync(file,{readOnly:true});
    try {
        return db.prepare(`SELECT o.rowid AS num,o.status,
          EXISTS(SELECT 1 FROM work_projects p WHERE p.order_id=o.id) AS work
          FROM orders o WHERE o.id=?`).get(id);
    } finally { db.close(); }
}

async function openFloor(order,base,file,cutter,terminal) {
    const rowState=readOrderRow(file,order.id);
    assert(rowState?.status==="paid" && rowState.work===1,"Complete the allowed demo payment first.");
    const num=rowState.num;
    assert(Number.isSafeInteger(num),"Demo order could not be located.");
    const project=await cutter.request.get("/api/production/projects/"+num+"?station=cut");
    assert(project.ok(),"Cutter cannot see the test project.");
    const row=await project.json();
    assert(row.is_demo && row.units?.[0]?.source?.customization?.k52,"Not an isolated K52 demo order.");
    console.log("QA-BAG-"+num+" | "+base+"/production/floor?project="+num);
    await terminal.goto(base+"/production/floor?project="+num);
    return {num, unit:row.units[0].id};
}

async function touchDrag(page, x, y, dx, dy, { cancel = false, duringDrag } = {}) {
    const touch = await page.context().newCDPSession(page);
    try {
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{x, y}] });
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{x: x + dx, y: y + dy}] });
        await duringDrag?.();
        await touch.send("Input.dispatchTouchEvent", { type: cancel ? "touchCancel" : "touchEnd", touchPoints: [] });
    } finally { await touch.detach(); }
}

async function blueInkPosition(canvas) {
    const pixels = await require("sharp")(await canvas.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let columns = 0;
    let rows = 0;
    let matches = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pixels.data.length; i += 3) {
        const [red, green, blue] = pixels.data.subarray(i, i + 3);
        if (blue > 72 && blue > red * 1.5 && blue > green * 1.5) {
            const index = i / 3;
            const x = index % pixels.info.width;
            const y = Math.floor(index / pixels.info.width);
            columns += x;
            rows += y;
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            matches++;
        }
    }
    // On the 320px overview the visible ink can be just 13 × 7 px before the grips.
    const minimum = pixels.info.height < 210 && pixels.info.width < 300 ? 36 : 80;
    return matches > minimum ? { x: columns / matches, y: rows / matches, minX, minY, maxX, maxY, matches, ...pixels.info } : undefined;
}

async function blueInkCenter(canvas) {
    return (await blueInkPosition(canvas))?.x ?? -1;
}

async function openPrints(page) {
    await page.getByRole("group", { name: "Режим работы с лекалами" }).getByRole("button", { name: "Принты", exact: true }).click();
}

// Sample the rendered silhouette in the same frame, with the studio and contact shadow hidden.
async function silhouette(canvas) {
    const selector = "section:has(> canvas[aria-label^='3D-'])";
    const image = await canvas.screenshot({ style: [
        selector + "{background:white!important}",
        selector + "::before," + selector + "::after{display:none!important}",
        selector + " canvas{filter:none!important}",
    ].join("\n") });
    const { data, info } = await require("sharp")(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height } = info;
    let top = height, bottom = 0;
    const spans = [];
    for (let y = 5; y < height - 5; ++y) {
        let left = width, right = 0, count = 0;
        for (let x = Math.floor(width * .17); x < width * .83; ++x) {
            const i = (y * width + x) * 3;
            if (data[i] < 60 && data[i + 1] < 60 && data[i + 2] < 60) {
                ++count;
                left = Math.min(left, x);
                right = x;
            }
        }
        if (count > width * .072) { top = Math.min(top, y); bottom = y; }
        if (y > height * .55 && y < height * .76 && count > width * .1) spans.push(right - left);
    }
    assert(spans.length && bottom > top, "The dark garment must be visible.");
    return { top, bottom, width: spans.reduce((sum, n) => sum + n, 0) / spans.length };
}

async function spreadOnBoard(page, bounds) {
    const touch = await page.context().newCDPSession(page);
    const points = distance => [-1, 1].map((sign, id) => ({
        id, x: bounds.x + bounds.width * (.42 + sign * distance), y: bounds.y + bounds.height * .42,
    }));
    try {
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(.12) });
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(.19) });
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await touch.detach(); }
}

async function checkFinishing(editor, expect, home) {
    const button = name => editor.getByRole("button", { name, exact: true });
    const slider = name => editor.getByRole("slider", { name, exact: true });
    const board = editor.getByLabel(/^Раскладка лекал\./);
    const shot = async name => {
        await frame();
        await editor.screenshot({path: path.join(home, "k52-dock-" + name + ".png"), animations: "disabled"});
    };
    const model = editor.getByRole("region", { name: "Примерка К52" });
    const frame = async () => {
        await editor.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return model.screenshot({ animations: "disabled" });
    };
    await editor.emulateMedia({ reducedMotion: "reduce" });
    await expect(button("Показать спинку")).toBeVisible({timeout:30000});
    await button("Посадка").tap();
    const preset = editor.waitForResponse(r => r.ok() && r.url().includes("/api/k52/pattern?") &&
        new URL(r.url()).searchParams.get("widthMm") === "-20");
    await button("S").tap();
    await expect(button("Выбрать размер. Сейчас S")).toBeVisible();
    await expect(slider("Длина")).toHaveAttribute("aria-valuetext", "74,5 см");
    assert.equal((await (await preset).json()).dimensions.lengthMm, -20);
    await button("M").tap();
    await expect(slider("Ширина")).toHaveValue("0");
    await button("Дизайн").tap();
    await button("Молнии").tap();
    await expect(editor.getByRole("button", { name: /карт[ау] декора/i })).toHaveCount(0);
    await expect(button("Тесьма · Молочная")).toBeVisible();
    const black = await frame();
    await button("Тесьма · Молочная").tap();
    await button("Зубья · Золото").tap();
    await button("Латунь").tap();
    assert(!(await frame()).equals(black), "Zipper must update the 3D preview");
    await shot("zipper");
    await button("Пуллеры").tap();
    await expect(editor.getByRole("button", { name: /карт[ау] декора/i })).toHaveCount(0);
    const bar = await frame();
    await button("Кольцо").tap();
    assert(!(await frame()).equals(bar), "Shape change must affect the puller");
    await shot("pull");
    await button("Заклёпки").tap();
    await expect(editor.locator("[data-design-view]")).toHaveAttribute("data-design-view","catalog");
    await expect(button("Расставить")).toBeVisible();
    await button("Расставить").tap();
    const areas = editor.getByRole("group", { name: "Участок для заклёпок" });
    const area = name => areas.getByRole("button", { name, exact: true });
    await expect(board).toBeVisible();
    await expect(area("Перед")).toHaveAttribute("aria-pressed", "true");
    await expect(button("Все лекала")).toBeVisible();
    await shot("rivet-front");
    const front = await board.screenshot();
    const viewport = await board.boundingBox();
    await button("Перемещать поле").tap();
    await touchDrag(editor, viewport.x + viewport.width * .39, viewport.y + viewport.height * .35, 18, -36);
    await expect(button("Перемещать поле")).toHaveAttribute("aria-pressed", "true");
    await button("Перемещать поле").click();
    assert(!(await board.screenshot()).equals(front), "Hand tool must pan from fabric");
    await area("Перед").click();
    await expect.poll(async () => (await board.screenshot()).equals(front)).toBe(true);
    const touch = await editor.context().newCDPSession(editor);
    const fingers = dy => [.36, .64].map((fraction, id) => ({ id, x: viewport.x + viewport.width * fraction,
        y: viewport.y + viewport.height * .42 + dy }));
    try {
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(0) });
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(-30) });
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await touch.detach(); }
    assert(!(await board.screenshot()).equals(front), "Two fingers pan without stamping");
    await area("Спинка").click();
    await expect(model.getByText("Спинка", { exact: true })).toBeVisible();
    await shot("rivet-back");
    await area("Правый рукав").click();
    await expect(model.getByText("Правый рукав", { exact: true })).toBeVisible();
    await area("Левый рукав").click();
    await expect(model.getByText("Левый рукав", { exact: true })).toBeVisible();
    await button("Все лекала").click();
    await expect(areas.locator('[aria-pressed=true]')).toHaveCount(0);
    await board.tap({position:{x:viewport.width * .5, y:viewport.height * .79}});
    await expect(area("Спинка")).toHaveAttribute("aria-pressed", "true");
    await expect(model.getByText("Спинка", { exact: true })).toBeVisible();
    await area("Перед").click();
    await button("Настроить заклёпки").click();
    await button("Металл · Золото").tap();
    await slider("Диаметр").fill("12");
    await slider("Шаг").fill("30");
    await shot("studs");
    await button("К расположению").click();
    const rect = await board.boundingBox();
    const x = rect.x + rect.width * .40, y = rect.y + rect.height * .32;
    const before = await frame();
    await touchDrag(editor, x, y, 0, rect.height * .25);
    assert(!(await frame()).equals(before), "Studs must appear on the mesh");
    await board.tap({position:{x:rect.width * .30, y:rect.height * .34}});
    await button("Готово").tap();
    await button("Параметры декора").click();
    await slider("Диаметр").fill("9");
    await editor.keyboard.press("Escape");
    await shot("row");
    await button("Каталог").tap();
    await button("Дистресс").tap();
    await button("Грубая").tap();
    await expect(slider("Сила")).toHaveValue("90");
    await shot("brush");
    await button("Рисовать").tap();
    await button("Увеличить деталь").click();
    const bounds = await board.boundingBox();
    await touchDrag(editor, bounds.x + bounds.width * .46, bounds.y + bounds.height * .40, bounds.width * .12, -9);
    await button("Готово").click();
    await expect(button("Параметры декора")).toBeVisible();
    await frame();
    await shot("distress");
    await button("Отменить действие").click();
    await expect(button("Повторить действие")).toBeEnabled();
    await button("Повторить действие").click();
    await button("Слои и инструменты").click();
    await expect(button("Проверить шов")).toHaveCount(0);
    await expect(editor.getByRole("button", { name: /карт[ау] декора/i })).toHaveCount(0);
    await editor.keyboard.press("Escape");
    await button("Посадка").click();
    await button("Больше параметров").click();
    await button("Проверка лекал и DXF").click();
    const [download] = await Promise.all([editor.waitForEvent("download"), button("Скачать карту декора (JSON)").click()]);
    const file = path.join(home, "K52-decor-preview.json");
    await download.saveAs(file);
    const map = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(map.release, false);
    assert.equal(map.zipper.pull, "ring");
    assert.equal(map.zipper.openingMm, 625);
    assert.equal(map.marks.length, 3);
    const [row, single, brush] = map.marks;
    assert.equal(row.panel, "Front_R");
    assert.equal(single.panel, "Front_R");
    assert.equal(row.tool.diameter, 12);
    assert.equal(row.tool.step, 30);
    assert(row.centers.length > 3);
    assert(Math.abs(row.centers[1].y - row.centers[0].y - 30) < .1);
    assert.equal(single.centers.length, 1);
    assert.equal(single.tool.diameter, 9);
    assert(brush.path.length > 1 && brush.seed === 52 && brush.tool.intensity === 90);
    console.log("PASS | " + editor.viewportSize().width + "px | sizes, zipper, pull, studs, stroke, edit, undo, export");
}

async function checkPatternDock(editor, expect, home) {
    const sharp = require("sharp");
    const nav = editor.getByRole("navigation", { name: "Разделы конструктора К52" });
    const design = nav.getByRole("button", { name: "Дизайн", exact: true });
    const fit = nav.getByRole("button", { name: "Посадка", exact: true });
    const fabric = nav.getByRole("button", { name: "Ткань", exact: true });
    const model = editor.getByRole("region", { name: "Примерка К52" });
    const canvas = model.getByLabel(/^3D-модель худи К52\./);
    const pane = editor.getByRole("region", { name: "Редактор лекал" });
    const board = pane.getByLabel(/^Раскладка лекал\./);
    await expect(model.getByRole("button", { name: "Показать спинку" })).toBeVisible({ timeout: 25_000 });
    const button = name => editor.getByRole("button", { name, exact: true });
    const shot = async name => {
        await editor.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await editor.screenshot({path: path.join(home, "k52-dock-" + name + ".png"), animations: "disabled"});
    };
    const { width, height } = editor.viewportSize();
    const checkScreen = async () => {
        const bar = await nav.boundingBox(), view = await model.boundingBox();
        assert(bar && view && Math.abs(bar.y + bar.height - height) < 2 && view.y + view.height <= bar.y + 1,
            "The 3D viewport and the three main actions must remain visible.");
        assert(await editor.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Horizontal overflow");
    };
    await checkScreen();
    await editor.getByRole("button", { name: /^Выбрать размер/ }).tap();
    await button("M").tap();
    await expect(button("Выбрать размер. Сейчас M")).toBeVisible();
    await expect(nav.getByRole("button")).toHaveCount(3);
    await expect(design).toHaveAttribute("aria-pressed", "true");
    const catalog = editor.getByRole("region", { name: "Каталог дизайна" });
    const first = catalog.getByRole("button", { name: /Принт 01/ });
    const second = catalog.getByRole("button", { name: /Принт 02/ });
    await first.tap();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await second.tap();
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await shot("catalog");
    const graphic = await sharp({ create: { width: 240, height: 160, channels: 4, background: "#203ddb" } }).png().toBuffer();
    const [chooser] = await Promise.all([
        editor.waitForEvent("filechooser"), catalog.getByRole("button", { name: "Загрузить свое украшение" }).tap(),
    ]);
    await chooser.setFiles({ name: "синий принт.png", mimeType: "image/png", buffer: graphic });
    await expect(catalog.getByRole("button", { name: /синий принт/ })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => blueInkCenter(canvas)).toBeGreaterThan(0);
    await shot("upload");

    await editor.getByRole("button", { name: "Расположение", exact: true }).tap();
    await expect(board).toBeVisible();
    await expect(catalog).toBeHidden();
    await expect(pane.getByRole("button", { name: /Загрузить/ })).toHaveCount(0);
    await expect.poll(() => blueInkCenter(board)).toBeGreaterThan(0);
    const coordinates = async () => {
        const [ink, bounds] = await Promise.all([blueInkPosition(board), board.boundingBox()]);
        assert(ink && bounds, "the selected print must be visible and reachable");
        return { ink, x: x => bounds.x + x * bounds.width / ink.width, y: y => bounds.y + y * bounds.height / ink.height };
    };
    await checkScreen();
    await shot("placement");
    const before = (await coordinates()).ink;
    const rect = await board.boundingBox();
    // The full layout is stationary. After pinching, empty fabric pans the zoomed board.
    await touchDrag(editor, rect.x + rect.width * .5, rect.y + rect.height * .79, 17, -8);
    await expect(button("Все лекала")).toHaveCount(0);
    await expect.poll(async () => Math.abs(await blueInkCenter(board) - before.x)).toBeLessThan(2);
    await spreadOnBoard(editor, rect);
    await expect.poll(async () => (await blueInkPosition(board))?.matches ?? 0).toBeGreaterThan(before.matches * 1.5);
    const zoomedX = await blueInkCenter(board);
    await touchDrag(editor, rect.x + rect.width * .52, rect.y + rect.height * .87, 17, -8);
    await expect.poll(() => blueInkCenter(board)).toBeGreaterThan(zoomedX + 12);
    await button("Все лекала").click();
    await expect.poll(async () => Math.abs(await blueInkCenter(board) - before.x)).toBeLessThan(2);
    await spreadOnBoard(editor, rect);
    let position = await coordinates();
    const priorY = position.ink.y;
    await touchDrag(editor, position.x(position.ink.x), position.y(position.ink.y), 0, 15);
    await expect.poll(async () => (await blueInkPosition(board))?.y ?? 0).toBeGreaterThan(priorY + 8);
    position = await coordinates();
    const baseArea = position.ink.matches;
    await touchDrag(editor, position.x(position.ink.maxX), position.y(position.ink.maxY), 12, 9);
    await expect.poll(async () => (await blueInkPosition(board))?.matches ?? 0).toBeGreaterThan(baseArea * 1.18);
    position = await coordinates();
    await touchDrag(editor, position.x(position.ink.x), position.y(position.ink.minY) - 22, 21, 12);
    await board.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const settings = pane.getByRole("button", { name: "Параметры принта" });
    await settings.click();
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    const angle = editor.getByLabel("Угол, °", { exact: true });
    const rotation = Number((await angle.inputValue()).replace(",", "."));
    assert(Math.abs(rotation) > 10, "the rotation grip must turn the selected print");
    await editor.keyboard.press("Escape");
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(pane.getByRole("status")).toContainText(/Карман|Шов|Молния/);
    await shot("rotate");
    await button("Все лекала").click();
    await button("Отключить автоповорот").click();

    position = await coordinates();
    await touchDrag(editor, position.x(position.ink.x), position.y(position.ink.y),
        position.x(position.ink.width * .5) - position.x(position.ink.x),
        position.y(position.ink.height * .78) - position.y(position.ink.y));
    await expect(model.getByText("Перед", { exact: true })).toBeVisible();
    await expect.poll(() => blueInkCenter(canvas)).toBeLessThan(0);
    await button("Включить автоповорот").click();
    await board.tap({ position: { x: rect.width * .5, y: rect.height * .78 } });
    await expect(model.getByText("Спинка", { exact: true })).toBeVisible();
    await expect.poll(() => blueInkCenter(canvas)).toBeGreaterThan(0);
    const paintedBoard = await board.elementHandle();
    const layers = editor.getByRole("group", { name: "Слои", exact: true });
    const checkLayers = async piece => {
        await button("Слои и инструменты").click();
        await expect(layers.getByRole("button")).toHaveCount(3);
        await expect(layers.getByRole("button", { name: new RegExp("синий принт.*" + piece) })).toHaveAttribute("aria-pressed", "true");
        await editor.keyboard.press("Escape");
        await expect(layers).toBeHidden();
    };
    await checkLayers("Спинка");
    await shot("back");
    position = await coordinates();
    await touchDrag(editor, position.x(position.ink.x), position.y(position.ink.y),
        position.x(position.ink.width * .80) - position.x(position.ink.x),
        position.y(position.ink.height * .42) - position.y(position.ink.y));
    await expect(model.getByText("Левый рукав", { exact: true })).toBeVisible();
    await checkLayers("Левый рукав");
    await expect.poll(() => blueInkCenter(canvas)).toBeGreaterThan(0);
    await shot("sleeve");
    await button("Отменить действие").click();
    await checkLayers("Спинка");
    await button("Повторить действие").click();
    await checkLayers("Левый рукав");
    await button("Отменить действие").click();
    await checkLayers("Спинка");

    await editor.emulateMedia({ reducedMotion: "reduce" });
    await fit.click();
    await expect(model.getByText("Перед", { exact: true })).toBeVisible();
    await expect(board).toBeHidden();
    assert(await paintedBoard.evaluate(element => element.isConnected), "Retain the board while fitting.");
    const sizes = editor.getByRole("region", { name: "Посадка К52" });
    await expect(sizes.getByRole("slider")).toHaveCount(2);
    await expect(sizes.getByRole("group", {name: "Готовые размеры"}).getByRole("button")).toHaveCount(5);
    await expect(sizes).toContainText("Рекомендуемый рост для M");
    await expect(sizes).toContainText("76,5 см");
    await expect(sizes).toContainText("71,2 см");
    const length = sizes.getByRole("slider", { name: "Длина", exact: true });
    const bodyWidth = sizes.getByRole("slider", { name: "Ширина", exact: true });
    await expect(length).toHaveValue("0");
    await expect(bodyWidth).toHaveValue("0");
    await checkScreen();
    const beforeFit = await silhouette(canvas);
    const change = async (slider, name, value) => {
        const response = editor.waitForResponse(r => r.ok() && r.url().includes("/api/k52/pattern?") &&
            new URL(r.url()).searchParams.get(name) === value);
        await slider.fill(value);
        return (await response).json();
    };
    const longer = await change(length, "lengthMm", "50");
    await expect.poll(async () => (await silhouette(canvas)).bottom).toBeGreaterThan(beforeFit.bottom + 2);
    const afterLength = await silhouette(canvas);
    assert(Math.abs(beforeFit.top - afterLength.top) <= 1, "Length must not shift the hood");
    const calculation = await change(bodyWidth, "widthMm", "45");
    await expect.poll(async () => (await silhouette(canvas)).width).toBeGreaterThan(afterLength.width + 2);
    const afterWidth = await silhouette(canvas);
    assert(Math.abs(afterLength.top - afterWidth.top) <= 1 && Math.abs(afterLength.bottom - afterWidth.bottom) <= 2,
        "Width must not shift the hem or hood");
    assert.equal(calculation.dimensions.lengthMm, 50);
    assert.equal(calculation.dimensions.widthMm, 45);
    assert.notEqual(longer.calculationId, calculation.calculationId);
    console.log("Fit", width, JSON.stringify({ beforeFit, afterLength, afterWidth }));
    await shot("fit");
    await button("Больше параметров").click();
    await expect(sizes.getByRole("slider", { name: "Длина рукава", exact: true })).toHaveCount(1);
    const growth = sizes.getByRole("slider", { name: "Рост", exact: true });
    const breadth = sizes.getByRole("slider", { name: "Ширина по размеру", exact: true });
    const heightCm = Number(await growth.inputValue()) + 1, widthCm = Number(await breadth.inputValue()) + 1;
    await growth.fill(String(heightCm));
    await breadth.fill(String(widthCm));
    if (await button("Точное размещение PNG").count()) await expect(button("Точное размещение PNG")).toBeDisabled();
    await button("Проверка лекал и DXF").click();
    await expect(editor.getByRole("group", { name: "Мерки к сохранению" })).toContainText("Длина +5");
    await expect(button("Сохранить тестовый образец K52")).toBeDisabled();
    const [download, dxf] = await Promise.all([
        editor.waitForEvent("download"),
        editor.waitForResponse(response => response.url().includes("format=dxf") && response.ok()),
        button("Скачать DXF").click(),
    ]);
    assert.equal(new URL(dxf.url()).searchParams.get("calculationId"), calculation.calculationId);
    const target = path.join(home, "k52-dock-preview.dxf");
    await download.saveAs(target);
    assert.match(fs.readFileSync(target, "latin1"), /ENTITIES[\s\S]+EOF\s*$/);

    await button("К посадке").click();
    await fabric.click();
    await checkScreen();
    await button("Варка").click();
    await button("460").click();
    await button("80% хлопок · 20% ПЭ").click();
    const dark = await sharp(await canvas.screenshot()).removeAlpha().raw().toBuffer();
    await editor.getByRole("group", { name: "Цвет" }).getByRole("button", { name: "Молочный" }).click();
    await expect.poll(async () => {
        const light = await sharp(await canvas.screenshot()).removeAlpha().raw().toBuffer();
        assert.equal(light.length, dark.length);
        let changed = 0;
        for (let i = 0; i < light.length; i += 3) if (light[i] - dark[i] > 28) changed++;
        return changed;
    }).toBeGreaterThan(900);
    await editor.getByRole("button", { name: "Гладкая" }).click();
    await expect(editor.getByRole("button", { name: "Гладкая" })).toHaveAttribute("aria-pressed", "true");
    await shot("fabric");
    await design.click();
    await expect(board).toBeVisible();
    assert(await paintedBoard.evaluate(element => element.isConnected), "Use the same board after tab changes.");
    await checkLayers("Спинка");
    await settings.click();
    assert.equal(Number((await angle.inputValue()).replace(",", ".")), rotation);
    await editor.keyboard.press("Escape");
    await fit.click();
    await expect(length).toHaveValue("50");
    await expect(bodyWidth).toHaveValue("45");
    await button("Больше параметров").click();
    await expect(growth).toHaveValue(String(heightCm));
    await expect(breadth).toHaveValue(String(widthCm));
    await length.fill("0");
    await bodyWidth.fill("0");
    await editor.emulateMedia({ reducedMotion: "no-preference" });
    await fabric.click();
    for (const name of ["Варка", "460", "80% хлопок · 20% ПЭ", "Молочный", "Гладкая"]) {
        await expect(button(name)).toHaveAttribute("aria-pressed", "true");
    }
    await design.click();
    await editor.getByRole("button", { name: "Каталог", exact: true }).click();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await first.click();
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await design.click();
    await expect(catalog).toBeHidden();
    await expect(nav).toBeVisible();
    await design.click();
    await expect(catalog).toBeVisible();
    await checkScreen();
    console.log("PASS | " + width + "px | size, layers, pan, pinch, resize, rotation, back, sleeve, undo/redo, fit, DXF and fabric");
}

async function checkMobileEditor(editor, expect, home, ownedPng) {
    const model = editor.getByRole("region", { name: "Примерка К52" });
    await expect(model.getByRole("button", { name: "Сбросить ракурс 3D" })).toBeVisible({ timeout: 25_000 });
    const modes = editor.getByRole("group", { name: "Режим работы с лекалами" });
    const fit = modes.getByRole("button", { name: "Посадка" });
    const prints = modes.getByRole("button", { name: "Принты" });
    await expect(fit).toHaveAttribute("aria-pressed", "true");
    await prints.click();
    if (ownedPng) await editor.getByRole("button", { name: "Редактор эскиза" }).click();
    const pane = editor.getByRole("region", { name: "Редактор лекал" });
    const board = pane.getByLabel(/^Раскладка лекал\./);
    await expect(board).toBeVisible();
    await pane.getByRole("button", { name: /Выбрать деталь/ }).click();
    await editor.getByRole("button", { name: "Спинка", exact: true }).click();
    await expect(pane.getByRole("heading", { name: "Спинка" })).toBeVisible();
    const heightBeforeUpload = await board.evaluate(node => node.clientHeight);
    const graphic = await require("sharp")({ create: { width: 240, height: 160, channels: 4, background: "#203ddb" } }).png().toBuffer();
    const [chooser] = await Promise.all([
        editor.waitForEvent("filechooser"),
        pane.getByRole("button", { name: "Загрузить принт", exact: true }).click(),
    ]);
    await chooser.setFiles({ name: "synthetic-preview.png", mimeType: "image/png", buffer: graphic });
    const canvas = model.getByLabel(/^3D-модель худи К52\./);
    await expect.poll(() => blueInkCenter(canvas)).toBeGreaterThan(0);
    await expect.poll(() => blueInkCenter(board)).toBeGreaterThan(0);
    await expect.poll(() => board.evaluate(node => node.clientHeight)).toBe(heightBeforeUpload);
    const before = await blueInkPosition(board);
    const beforeModel = await blueInkCenter(canvas);
    const bounds = await board.boundingBox();
    assert(before && bounds, "The uploaded print should have a touchable area on the 2D board.");
    await touchDrag(editor, bounds.x + before.x * bounds.width / before.width,
        bounds.y + before.y * bounds.height / before.height, 14, 0);
    await expect.poll(() => blueInkCenter(board)).toBeGreaterThan(before.x + 5);
    await expect.poll(() => blueInkCenter(canvas)).toBeGreaterThan(beforeModel + 3);
    await pane.getByRole("button", { name: "Отменить действие" }).click();
    await expect.poll(async () => Math.abs(await blueInkCenter(board) - before.x)).toBeLessThan(3);
    await pane.getByRole("button", { name: "Параметры принта" }).click();
    await editor.getByRole("button", { name: "Удалить принт" }).click();
    await pane.getByRole("button", { name: "Ещё", exact: true }).click();
    await editor.getByRole("button", { name: "Добавить текст", exact: true }).click();
    await pane.getByLabel("Текст принта").fill("K52");
    await pane.getByRole("button", { name: "Применить" }).click();
    await expect(editor.getByLabel("Ширина, см", { exact: true })).toBeHidden();
    await pane.getByRole("button", { name: "Параметры принта" }).click();
    const width = editor.getByLabel("Ширина, см", { exact: true });
    await expect(editor.getByRole("checkbox", { name: "Сохранять пропорции" })).toBeChecked();
    await width.fill("20");
    await width.press("Enter");
    await expect(width).toHaveValue("20");
    await editor.keyboard.press("Escape");
    await expect(width).toBeHidden();
    const separator = editor.getByRole("separator", { name: "Высота 3D и лекал" });
    const normalHeight = await model.evaluate(node => node.clientHeight);
    await separator.press("ArrowUp");
    await expect.poll(() => model.evaluate(node => node.clientHeight)).toBeLessThan(normalHeight);
    await separator.press("ArrowDown");
    const handle = await separator.boundingBox();
    assert(handle, "The mobile pane should have a visible drag handle.");
    await touchDrag(editor, handle.x + handle.width / 2, handle.y + handle.height / 2, 0, -28);
    await expect.poll(() => model.evaluate(node => node.clientHeight)).toBeLessThan(normalHeight);
    await separator.press("ArrowDown");
    await separator.blur();
    await editor.screenshot({ path: path.join(home, "k52-mobile-editor.png"), animations: "disabled" });
    await editor.getByRole("button", { name: "Свернуть", exact: true }).click();
    await expect(board).toBeHidden();
    await expect.poll(() => model.evaluate(node => node.clientHeight)).toBeGreaterThan(normalHeight + 150);
    const views = model.getByRole("group", { name: "Ракурсы худи" });
    const shots = [];
    await editor.emulateMedia({ reducedMotion: "reduce" });
    for (const [label, angle] of [["Перед", "front"], ["Спинка", "back"], ["Бок", "side"]]) {
        await views.getByRole("button", { name: label, exact: true }).tap();
        await canvas.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        shots.push(createHash("sha256").update(await canvas.screenshot()).digest("hex"));
        await editor.screenshot({ path: path.join(home, `k52-mobile-${angle}.png`), animations: "disabled" });
    }
    assert.equal(new Set(shots).size, 3, "The three shortcuts must render distinct views of the garment.");
    await editor.emulateMedia({ reducedMotion: "no-preference" });
    await editor.getByRole("button", { name: "Развернуть", exact: true }).click();
    await expect(board).toBeVisible();
    await fit.click();
    await editor.getByRole("status").filter({ hasText: /Принт доступен только в предпросмотре/ }).waitFor();
    await prints.click();
    await pane.getByRole("button", { name: "Параметры принта" }).click();
    await expect(width).toHaveValue("20");
    await editor.getByRole("button", { name: "Удалить принт" }).click();
    await fit.click();
    console.log("PASS | direct file chooser, stable 2D space, touch drag and undo in 2D and 3D, mobile split and contextual tools");
}

async function launch() {
    const opt=args();
    assert(!process.env.DROPZONE_DB_PATH || (qaDb.test(process.env.DROPZONE_DB_PATH) && path.isAbsolute(process.env.DROPZONE_DB_PATH)),
        "An external/non-QA DROPZONE_DB_PATH is set. Use a clean shell. No database was opened.");
    const engine=path.resolve(source,"..","k52-pattern-engine");
    const python=path.join(engine,".venv","Scripts","python.exe");
    assert(fs.existsSync(python),"Missing the local K52 engine Python venv.");
    assert(fs.existsSync(path.join(source,"node_modules","next","package.json")),"Install the project's existing dependencies first.");
    await assertFree(opt.appPort);
    await assertFree(opt.patternPort);
    const home=fs.mkdtempSync(path.join(os.tmpdir(),"dot-k52-cutter-"));
    const work=path.join(home,"app"), file=path.join(home,"isolated.sqlite");
    assert(qaDb.test(file));
    fs.closeSync(fs.openSync(file,"wx"));
    const segmentRoot=path.join(process.env.LOCALAPPDATA || "", "Collaba-K52-QA-segmentation");
    const segmentPython=path.join(segmentRoot,"venv","Scripts","python.exe"),segmentModel=path.join(segmentRoot,"u2netp.onnx");
    const segment=fs.existsSync(segmentPython)&&fs.existsSync(segmentModel)?{K52_QA_SEGMENT_PYTHON:segmentPython,K52_QA_SEGMENT_MODEL:segmentModel}:{};
    const env=childEnv({
        ...segment,
        DROPZONE_DB_PATH:file,DROPZONE_CHECKOUT_MODE:"demo",DROPZONE_K52_CUT_QA:"1",DROPZONE_K52_PREPAY_QA:"1",
        DROPZONE_K52_PNG_QA:opt.ownedPng ? "1" : "0",
        K52_PREVIEW_PORT:String(opt.patternPort),K52_QA_APP_PORT:String(opt.appPort),
        K52_QA_BICEP:"1",K52_QA_HEM:"1",PYTHONDONTWRITEBYTECODE:"1",NEXT_TELEMETRY_DISABLED:"1",
    });
    const base="http://"+host+":"+opt.appPort;
    let app, pattern, browser, prompt, stopped=false;
    const signal=()=>{stopped=true; prompt?.close(); void browser?.close().catch(()=>{}); void stopChild(app); void stopChild(pattern); };
    process.on("SIGINT",signal);
    process.on("SIGTERM",signal);
    console.log("K52 QA | DO NOT CUT | files and logs: "+home);
    try {
        copyInputs(work);
        pattern=launchChild(python,["-m","k52.web","--port",String(opt.patternPort)],{cwd:engine,env},path.join(home,"pattern.log"));
        app=launchChild(process.execPath,[__filename,"--serve-internal"],{cwd:work,env},path.join(home,"app.log"));
        await awaitApp(base,[app,pattern],()=>stopped);
        const {chromium,expect}=require("@playwright/test");
        const checking = opt.check || opt.checkDock;
        browser=await chromium.launch({channel:"msedge",headless:checking,
            args:checking ? ["--use-angle=swiftshader","--enable-unsafe-swiftshader"] : []});
        const buyer=await browser.newContext({baseURL:base,viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
        const cutter=await browser.newContext({baseURL:base,serviceWorkers:"block"});
        const tech=await browser.newContext({baseURL:base,serviceWorkers:"block"});
        for(const ctx of [buyer,cutter,tech]) await ctx.route("**/*",route=>new URL(route.request().url()).origin===base ? route.continue() : route.abort());
        const buyerId=await seedSessions(base,file,buyer,cutter,tech);
        const editor=await buyer.newPage();
        if (checking) {
            const log = path.join(home, "editor-browser-errors.log");
            editor.on("pageerror", error => fs.appendFileSync(log, `${error.stack || error.message}\n`));
            editor.on("console", message => {
                if (message.type() === "error") fs.appendFileSync(log, `${message.text()}\n`);
            });
        }
        let latest;
        editor.on("response",async response=>{
            if(response.url()===base+"/api/partner/constructor" && response.ok() && response.request().method()==="POST"){
                const {item}=await response.json().catch(()=>({}));
                if(item?.id){ latest={item:item.id,requestId:randomUUID()}; console.log("QA sample saved. Enter O to create its demo order."); }
            }
        });
        const previewMode=opt.check || opt.technical ? "k52-qa" : "k52";
        const preview=base+"/constructor?mode=partner&productId=6&preview="+previewMode;
        await editor.goto(preview);
        const save=editor.getByRole("button",{name:"Сохранить тестовый образец K52"});
        if (previewMode === "k52-qa") await expect(save).toBeEnabled({timeout:25_000});
        else await expect(editor.getByRole("navigation",{name:"Разделы конструктора К52"})).toBeVisible({timeout:25_000});
        console.log("QA preview: "+preview+" (use the opened isolated Edge window)");
        if(opt.checkDock){
            try {
                for (const [width, height] of [[390,844],[320,640],[430,932]]) {
                    const out = path.join(home, "dock-" + width);
                    fs.mkdirSync(out);
                    if (editor.viewportSize().width !== width) {
                        await editor.setViewportSize({ width, height });
                        await editor.reload({ waitUntil: "domcontentloaded" });
                    }
                    await checkPatternDock(editor, expect, out);
                    await editor.reload({ waitUntil: "domcontentloaded" });
                    await checkFinishing(editor, expect, out);
                }
            }
            catch (error) {
                await editor.screenshot({path: path.join(home, "k52-dock-failure.png"), animations: "disabled"}).catch(()=>{});
                throw error;
            }
        } else if(opt.check){
            await checkMobileEditor(editor, expect, home, opt.ownedPng);
            const finalFit=editor.getByRole("group",{name:"Мерки к сохранению"});
            const starterSummary=editor.getByText("С чего начать",{exact:true});
            const starter=editor.getByRole("group",{name:"Стартовые мерки"});
            await starterSummary.click();
            await starter.getByRole("combobox").selectOption("changed");
            await expect(starter.locator('[data-starter-axis="widthMm"] dd')).toHaveText("0 → +2,5 см");
            const configured=editor.waitForResponse(r=>r.url().includes("lengthMm=20") && r.url().includes("/api/k52/pattern") && r.status()===200);
            await starter.getByRole("button",{name:"Применить мерки"}).click();
            const preset=(await (await configured).json());
            await expect(finalFit.getByText("Проверено · прибавка к базе, см",{exact:false})).toBeVisible();
            await starterSummary.click();
            await editor.reload();
            const savedLocally=editor.getByRole("button",{name:"Восстановить мерки после перезагрузки"});
            await expect(savedLocally).toBeEnabled();
            await expect(editor.getByRole("slider",{name:"Длина корпуса"})).toHaveValue("0");
            await savedLocally.click();
            await expect(finalFit.locator('[data-summary-axis="lengthMm"]')).toHaveText("Длина +2");
            await expect(save).toBeEnabled();
            const ownedPreviewEndpoint="/api/design/k52-qa-cad-preview";
            const uploadEndpoint="/api/design/k52-qa-png";
            let synthetic, otherBuyer, draggedPosition, resizedPrint, checkedOutline;
            if(opt.ownedPng){
                const sleevePrint=opt.printPanel.startsWith("sleeve");
                const sharp=require("sharp");
                synthetic=await sharp({create:{width:233,height:179,channels:4,background:"#2935ba"}}).png().toBuffer();
                const jpg=await sharp(synthetic).jpeg().toBuffer();
                const tooSmall=await sharp(synthetic).resize(32,20).png().toBuffer();
                assert.equal((await buyer.request.post(uploadEndpoint,{data:jpg})).status(),422);
                assert.equal((await buyer.request.post(uploadEndpoint,{data:tooSmall})).status(),422);
                const anonymous=await browser.newContext({baseURL:base});
                assert.equal((await anonymous.request.post(uploadEndpoint,{data:synthetic})).status(),401);
                await anonymous.close();
                otherBuyer=await browser.newContext({baseURL:base});
                await secondSyntheticBuyer(base,file,otherBuyer);
                await openPrints(editor);
                await editor.getByRole("combobox",{name:"Деталь для печати"}).selectOption(opt.printPanel);
                const emptyOutline=editor.getByRole("img",{name:/^Лекало\./}).locator("polygon");
                await expect(emptyOutline).toBeVisible();
                const seamBeforeUpload=(await emptyOutline.getAttribute("points")).split(/[ ,]+/).map(Number);
                const uploaded=editor.waitForResponse(r=>r.url()===base+uploadEndpoint && r.status()===201);
                await editor.getByLabel("Учебный PNG",{exact:true}).setInputFiles({name:"synthetic-qa.png",mimeType:"image/png",buffer:synthetic});
                await uploaded;
                await expect(save).toBeEnabled();
                const cadBoard=editor.getByRole("img",{name:/^2D-проверка PNG\./});
                checkedOutline=await cadBoard.locator("polygon").getAttribute("points");
                const dxfSeam=checkedOutline.split(/[ ,]+/).map(Number);
                assert.equal(seamBeforeUpload.length,dxfSeam.length);
                assert(Math.max(...seamBeforeUpload.map((value,index)=>Math.abs(value-dxfSeam[index])))<.002,
                    "The outline before upload must agree with the confirmed DXF contour.");
                const ink=cadBoard.locator("image");
                const model=editor.getByLabel(/^3D-модель худи К52\./);
                const inkArea=async()=>(await blueInkPosition(model))?.matches ?? 0;
                await expect(ink).toHaveAttribute("width","80");
                const xInput=editor.getByLabel("От центра вправо, мм",{exact:true});
                const yInput=editor.getByLabel("От верха вниз, мм",{exact:true});
                const startX=await xInput.inputValue(),startY=await yInput.inputValue();
                const grip=cadBoard.locator("[data-k52-print-resize]");
                const gripBox=await grip.boundingBox();
                assert(gripBox && gripBox.width>=43 && gripBox.height>=43,"The print resize grip must have a touch target.");
                const scale=await cadBoard.evaluate(node=>node.getScreenCTM().a);
                const gripX=gripBox.x+gripBox.width/2,gripY=gripBox.y+gripBox.height/2;
                const dx=60*scale*Number(await grip.getAttribute("data-corner-x"));
                const dy=60*scale*(179/233)*Number(await grip.getAttribute("data-corner-y"));
                await touchDrag(editor,gripX,gripY,dx/2,dy/2,{cancel:true,duringDrag:async()=>{
                    await expect.poll(async()=>Number(await ink.getAttribute("width"))).toBeGreaterThan(110);
                }});
                await expect(ink).toHaveAttribute("width","80");
                await expect(save).toBeEnabled();
                await expect.poll(inkArea).toBeGreaterThan(80);
                const originalArea=await inkArea();
                await touchDrag(editor,gripX,gripY,dx,dy,{duringDrag:async()=>{
                    await expect.poll(inkArea).toBeGreaterThan(originalArea*1.5);
                    await expect.poll(async()=>Number(await ink.getAttribute("width"))).toBeGreaterThan(192);
                }});
                const resizedWidth=Number(await ink.getAttribute("width"));
                const resizedHeight=Math.round(100*resizedWidth*179/233)/100;
                assert(Math.abs(resizedWidth-200)<=8,"The visible resize must correspond to the physical movement.");
                await expect(ink).toHaveAttribute("height",String(resizedHeight));
                assert.equal(await xInput.inputValue(),startX);
                assert.equal(await yInput.inputValue(),startY);
                resizedPrint={widthMm:resizedWidth,heightMm:resizedHeight};
                await expect(save).toHaveCount(0);
                await editor.getByRole("button",{name:"Проверить размещение PNG"}).click();
                await expect(save).toBeEnabled();
                const axis=sleevePrint ? "y" : "x";
                const colorPosition=async()=>(await blueInkPosition(model))?.[axis] ?? -1;
                await expect.poll(colorPosition).toBeGreaterThan(0);
                const before=await colorPosition();
                await ink.scrollIntoViewIfNeeded();
                const inkBox=await ink.boundingBox();
                assert(inkBox,"The archived source must be visible on the interactive CAD board.");
                const anchor=sleevePrint ? yInput : xInput;
                const startAnchor=Number(await anchor.inputValue());
                await touchDrag(editor,inkBox.x+inkBox.width/2,inkBox.y+inkBox.height/2,sleevePrint ? 0 : 12,sleevePrint ? 12 : 0);
                await expect.poll(async()=>Number(await anchor.inputValue())).toBeGreaterThan(startAnchor+20);
                draggedPosition={xFromCenterMm:Number(await xInput.inputValue()),downFromTopMm:Number(await yInput.inputValue())};
                await expect(ink).toHaveAttribute("x",String(draggedPosition.xFromCenterMm-resizedWidth/2));
                await expect(ink).toHaveAttribute("y",String(draggedPosition.downFromTopMm-resizedHeight/2));
                await expect.poll(colorPosition).toBeGreaterThan(before+3);
                await expect(save).toHaveCount(0);
                await editor.getByRole("button",{name:"Проверить размещение PNG"}).click();
                await expect(save).toBeEnabled();
                await ink.scrollIntoViewIfNeeded();
                await editor.screenshot({path:path.join(home,"k52-mobile-owned-print.png"),animations:"disabled"});
                await editor.getByRole("button",{name:"Посадка",exact:true}).click();
            }else{
                await expect(editor.getByRole("region",{name:"Печать по лекалу К52"})).toHaveCount(0);
                assert.equal((await buyer.request.post(uploadEndpoint,{data:Buffer.from([0])})).status(),404);
                await editor.getByRole("checkbox",{name:/Пробный принт QA на спинке/}).check();
            }
            await expect(save).toBeEnabled();
            // The starter only replaces dimensions. It must not discard a print or reuse it at the wrong geometry.
            await starterSummary.click();
            await starter.getByRole("combobox").selectOption("base");
            await starter.getByRole("button",{name:"Применить мерки"}).click();
            await expect(finalFit.locator('[data-summary-axis="widthMm"]')).toHaveText("Ширина 0");
            await expect(finalFit.getByText("Проверено · прибавка к базе, см",{exact:false})).toBeVisible();
            if(opt.ownedPng) {
                await expect(save).toBeDisabled();
                await openPrints(editor);
                const resizedBoard=editor.getByRole("img",{name:/^2D-проверка PNG\./});
                await expect(resizedBoard.locator("polygon")).not.toHaveAttribute("points",checkedOutline);
                await expect(resizedBoard.locator("image")).toHaveAttribute("width",String(resizedPrint.widthMm));
                await expect(editor.getByRole("button",{name:"Проверить размещение PNG"})).toBeEnabled();
                await editor.getByRole("button",{name:"Посадка",exact:true}).click();
                await starterSummary.click();
            }
            else await expect(editor.getByRole("checkbox",{name:/Пробный принт QA на спинке/})).toBeChecked();
            await starter.getByRole("button",{name:"Отменить применение"}).click();
            await expect(save).toBeEnabled();
            await starterSummary.click();
            await expect(finalFit.getByText("Проверено · прибавка к базе, см",{exact:false})).toBeVisible();
            for(const [axis,text] of Object.entries({lengthMm:"Длина +2",widthMm:"Ширина +2,5",sleeveMm:"Длина -3",hemMm:"Низ +2",bicepMm:"Ширина +1,5"})){
                await expect(finalFit.locator(`[data-summary-axis="${axis}"]`)).toHaveText(text);
            }
            const scratchKeys=await editor.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith("dropzone:k52-scratch:v1:")));
            assert(scratchKeys.length>0,"a pending record must exist for this tab before save");
            const saved=editor.waitForResponse(r=>r.url()===base+"/api/partner/constructor" && r.request().method()==="POST");
            await save.click();
            const result=await saved;
            assert(result.ok(),"QA sample save failed.");
            const savedJson=await result.json();
            const item=savedJson.item.id;
            const savedBody=result.request().postDataJSON();
            const png=savedBody.draft.customization.k52.qaPng;
            assert.deepEqual(savedBody.draft.customization.k52.dimensions,{lengthMm:20,widthMm:25,sleeveMm:-30,bicepMm:15,hemMm:20});
            assert.equal(savedBody.draft.customization.k52.calculationId,preset.calculationId);
            await expect.poll(()=>editor.evaluate(keys=>keys.filter(key=>sessionStorage.getItem(key)===null).length,scratchKeys)).toBe(1);
            if(!opt.ownedPng) assert.equal(savedBody.draft.customization.k52.fixturePrint,"k52-qa-back-80x50-v1");
            console.log("PASS | QA starter explicit apply/undo, preserved print, and confirmed preset calculation saved");
            if(opt.ownedPng){
                const selection=savedBody.draft.customization.k52;
                assert.equal(png.widthMm,resizedPrint.widthMm);
                assert.equal(png.heightMm,resizedPrint.heightMm);
                assert.equal(png.panel ?? "back",opt.printPanel);
                assert.equal(png.xFromCenterMm,draggedPosition.xFromCenterMm);
                assert.equal(png.downFromTopMm,draggedPosition.downFromTopMm);
                assert.equal((await otherBuyer.request.post(ownedPreviewEndpoint,{data:selection})).status(),403);
                assert.equal((await otherBuyer.request.post(ownedPreviewEndpoint,{data:selection,headers:{Accept:"application/json"}})).status(),403);
                const stolen={...savedBody,requestId:randomUUID(),itemId:undefined,previousRevision:undefined};
                assert.equal((await otherBuyer.request.post("/api/partner/constructor",{data:stolen})).status(),403);
                for(const invalid of [{...png,widthMm:png.widthMm+1},{...png,xFromCenterMm:399}]){
                    const response=await buyer.request.post(ownedPreviewEndpoint,{data:{...selection,qaPng:invalid}});
                    assert.equal(response.status(),422);
                }
                const replay=await buyer.request.post("/api/partner/constructor",{data:savedBody});
                assert.equal((await replay.json()).revision,savedJson.revision);
                const changedPlacement={...savedBody,draft:{...savedBody.draft,customization:{...savedBody.draft.customization,
                    k52:{...selection,qaPng:{...png,xFromCenterMm:draggedPosition.xFromCenterMm+5}}}}};
                assert.equal((await buyer.request.post("/api/partner/constructor",{data:changedPlacement})).status(),409);
                await otherBuyer.close();
            }
            // Two independently frozen sample configurations, neither published.
            const initialSelection=await sampleSelectionFor(item,buyer);
            const firstDesign=savedBody.draft.customization.k52;
            const otherDims={...firstDesign.dimensions,lengthMm:10};
            const pattern=await buyer.request.get("/api/k52/pattern?"+new URLSearchParams(Object.entries(otherDims)));
            assert(pattern.ok());
            const {calculationId:otherCalc}=await pattern.json();
            assert.notEqual(otherCalc,firstDesign.calculationId);
            const otherDraft={...savedBody.draft,customization:{...savedBody.draft.customization,
                k52:{...firstDesign,dimensions:otherDims,calculationId:otherCalc}}};
            const otherSaved=await buyer.request.post("/api/partner/constructor",{data:{...savedBody,
                requestId:randomUUID(),itemId:undefined,previousRevision:undefined,draft:otherDraft}});
            assert(otherSaved.ok(),await otherSaved.text());
            const secondarySelection=await sampleSelectionFor((await otherSaved.json()).item.id,buyer);
            await assertMultipartRejected(buyer,file,initialSelection,secondarySelection);
            const oneOrderKey=randomUUID();
            const pendingOrder=await createDemoOrder({item,requestId:oneOrderKey},buyer);
            const singleReplay=await buyer.request.post("/api/orders",{data:orderRequest(oneOrderKey,[{selection:initialSelection,quantity:1}])});
            assert(singleReplay.ok() && (await singleReplay.json()).order.id===pendingOrder.id);
            const prepayApi="/api/production/qa-k52-prepay/"+pendingOrder.id+"?station=tech";
            const buyerPay="/api/orders/"+pendingOrder.id+"/pay";
            const checkout=await buyer.newPage();
            await checkout.goto(base+"/checkout/"+pendingOrder.id);
            const demoPay=checkout.getByRole("button",{name:"Подтвердить тестовую оплату"});
            const rejected=checkout.waitForResponse(r=>r.url()===base+buyerPay && r.request().method()==="POST");
            await demoPay.click();
            assert.equal((await rejected).status(),409);
            assert.deepEqual(readOrderRow(file,pendingOrder.id).status,"pending");
            assert.equal(readOrderRow(file,pendingOrder.id).work,0);
            assert.equal((await buyer.request.get(prepayApi)).status(),401);
            assert.equal((await cutter.request.get(prepayApi)).status(),403);
            const staffDraft=await tech.newPage();
            await staffDraft.goto(base+"/production/qa-k52-prepay/"+pendingOrder.id);
            const frozen=staffDraft.getByRole("region",{name:"Зафиксированный пакет К52"});
            await expect(frozen.getByText("Учебная оплата ждёт проверки технолога.")).toBeVisible();
            const first=(await (await tech.request.get(prepayApi)).json());
            assert.equal(first.manifest.phase,"before-demo-payment");
            assert.equal(first.release,false);
            const firstArtifacts={};
            for(const artifact of ["dxf","pattern-2d","print"]){
                const result=await tech.request.get(prepayApi+"&artifact="+artifact);
                assert(result.ok() && (await result.text()).includes("DO NOT CUT"));
                firstArtifacts[artifact]=await result.body();
            }
            const clickDxf=staffDraft.waitForEvent("download");
            await frozen.getByRole("link",{name:/Скачать зафиксированный DXF/}).click();
            assert.equal((await clickDxf).suggestedFilename(),first.manifest.dxf.filename);
            if(opt.ownedPng){
                const svg=firstArtifacts.print.toString();
                assert(svg.includes(`width="${resizedPrint.widthMm}mm" height="${resizedPrint.heightMm}mm"`));
                const embedded=svg.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)"/);
                assert(embedded);
                const raster=await require("sharp")(Buffer.from(embedded[1],"base64")).removeAlpha().raw().toBuffer({resolveWithObject:true});
                assert.equal(raster.info.width,233);
                assert.equal(raster.info.height,179);
                assert.deepEqual([...raster.data.subarray(0,3)],[41,53,186]);
                assert.equal((await buyer.request.get(prepayApi+"&artifact=print")).status(),401);
                assert.equal((await cutter.request.get(prepayApi+"&artifact=print")).status(),403);
            }
            const approve=frozen.getByRole("button",{name:"Разрешить учебную оплату"});
            await expect(approve).toBeDisabled();
            await frozen.getByRole("checkbox",{name:/Файлы и редакция заказа сверены/}).check();
            const reviewResponse=staffDraft.waitForResponse(r=>r.url()===base+prepayApi && r.request().method()==="POST");
            await approve.click();
            const posted=await reviewResponse;
            assert(posted.ok(),await posted.text());
            const allowed=await posted.json();
            assert(allowed.demoPaymentAllowed && !allowed.release);
            const reviewId=posted.request().headers()["idempotency-key"];
            const reviewBody=posted.request().postDataJSON();
            const again=await tech.request.post(prepayApi,{data:reviewBody,headers:{"Idempotency-Key":reviewId}});
            assert.deepEqual((await again.json()).decision,allowed.decision);
            assert.equal(readOrderRow(file,pendingOrder.id).work,0);
            await withTemporaryQaQuantity(file,pendingOrder.id,async()=>{
                const rejectedReview=await tech.request.get(prepayApi);
                assert.equal(rejectedReview.status(),409);
                assert.match((await rejectedReview.json()).detail,/ровно один образец К52/);
                for(const n of [0,1]){
                    const attempt=await buyer.request.post(buyerPay,{data:{}});
                    assert.equal(attempt.status(),409);
                    assert.match((await attempt.json()).error,/ровно один образец К52/);
                }
                assert.equal(readOrderRow(file,pendingOrder.id).status,"pending");
                assert.equal(readOrderRow(file,pendingOrder.id).work,0);
            });
            await checkout.reload();
            await demoPay.click();
            await expect(checkout.getByText("Заказ оплачен")).toBeVisible();
            const replayPayment=await buyer.request.post(buyerPay,{data:{}});
            assert(replayPayment.ok());
            assert.equal((await replayPayment.json()).order.id,pendingOrder.id);
            const confirmationDb=new (require("node:sqlite").DatabaseSync)(file,{readOnly:true});
            try {
                assert.equal(confirmationDb.prepare("SELECT count(*) n FROM fulfillment_history WHERE order_id=? AND stage='confirmed'").get(pendingOrder.id).n,1);
                assert.equal(confirmationDb.prepare("SELECT count(*) n FROM qa_k52_prepay WHERE order_id=?").get(pendingOrder.id).n,1);
            } finally { confirmationDb.close(); }
            const terminal=await cutter.newPage();
            const {num,unit}=await openFloor(pendingOrder,base,file,cutter,terminal);
            for(const artifact of ["dxf","pattern-2d","print"]){
                const target=artifact==="dxf" ? "/api/production/units/"+unit+"/k52-dxf?station=cut" :
                    "/api/production/projects/"+num+"/qa-cut/"+unit+"?station=cut&artifact="+artifact;
                assert(firstArtifacts[artifact].equals(await (await cutter.request.get(target)).body()),"pre/post payment "+artifact+" mismatch");
            }
            const training=terminal.getByRole("region",{name:"Учебный пакет раскроя"});
            await training.getByRole("button",{name:"Открыть учебный пакет"}).click();
            const api="/api/production/projects/"+num+"/qa-cut/"+unit+"?station=cut";
            const physicalOnly=new (require("node:sqlite").DatabaseSync)(file,{readOnly:true});
            try {
                assert.equal(physicalOnly.prepare(`SELECT COUNT(*) n FROM production_units u JOIN order_items i ON i.id=u.line_id WHERE i.order_id=?`).get(pendingOrder.id).n,1);
            } finally {physicalOnly.close();}
            assert.equal((await cutter.request.get("/api/production/projects/"+num+"/qa-cut/"+(unit+999)+"?station=cut")).status(),404);
            await withTemporaryQaQuantity(file,pendingOrder.id,async()=>{
                const result=await cutter.request.get(api);
                assert.equal(result.status(),409);
                assert.match((await result.json()).detail,/ровно один образец К52/);
            });
            // Directly exercise the physical-unit count, even when the cart quantity is correctly one.
            assert(qaDb.test(file) && path.isAbsolute(file));
            const malformed=new (require("node:sqlite").DatabaseSync)(file);
            try {
                const inserted=malformed.prepare(`INSERT INTO production_units(line_id,ordinal,specification)
                    SELECT line_id,2,specification FROM production_units WHERE id=? AND ordinal=1`).run(unit);
                assert.equal(inserted.changes,1);
                try {
                    const result=await cutter.request.get(api);
                    assert.equal(result.status(),409);
                    assert.match((await result.json()).detail,/ровно один образец К52/);
                } finally {
                    assert.equal(malformed.prepare("DELETE FROM production_units WHERE id=? AND ordinal=2").run(inserted.lastInsertRowid).changes,1);
                }
            } finally {malformed.close();}
            console.log("PASS | QA one unit only: quantity two and two frozen configurations rejected; malformed prepay and cut blocked; repeat create/pay still one unit");
            for(const artifact of ["pattern-2d","print"]){
                const result=await cutter.request.get(api+"&artifact="+artifact);
                assert(result.ok() && (await result.text()).includes("DO NOT CUT"),"Missing labeled "+artifact);
                assert.equal((await buyer.request.get(api+"&artifact="+artifact)).status(),401);
            }
            const dxf=await cutter.request.get("/api/production/units/"+unit+"/k52-dxf");
            assert(dxf.ok() && (await dxf.text()).includes("RELEASE=false / DO NOT CUT"));
            const preflight=training.getByRole("group",{name:"Перед физическим контрольным образцом"});
            await expect(preflight.getByText("Физический допуск не подтверждён.",{exact:true})).toBeVisible();
            const sheetPath=api+"&artifact=scale-a4";
            const target=await cutter.request.get(sheetPath);
            assert(target.ok() && target.headers()["content-type"]==="application/pdf");
            const bytes=await target.body();
            const text=bytes.toString("latin1");
            assert.match(text,/\/MediaBox \[0 0 595\.27559\d* 841\.88976\d*\]/);
            const seg=[...text.matchAll(/([\d.]+) ([\d.]+) m\s+([\d.]+) ([\d.]+) l/g)].map(([,x,y,a,b])=>[Number(a)-Number(x),Number(b)-Number(y)]);
            const close=(a,b)=>Math.abs(a-b)<0.00001;
            const size=100*72/25.4;
            assert(seg.some(([x,y])=>close(x,size) && close(y,0)) && seg.some(([x,y])=>close(x,0) && close(y,size)));
            const square=[...text.matchAll(/[\d.]+ [\d.]+ ([\d.]+) ([\d.]+) re/g)];
            assert(square.some(([,x,y])=>close(Number(x),size/2) && close(Number(y),size/2)));
            assert.equal((await buyer.request.get(sheetPath)).status(),401);
            const click=terminal.waitForEvent("download");
            await preflight.getByRole("link",{name:/Скачать контрольную мишень 1:1/}).click();
            assert.equal((await click).suggestedFilename(),"K52-QA-A4-SCALE-DO-NOT-CUT.pdf");
            await expect(training.getByRole("button",{name:"Учебный старт",exact:true})).toBeDisabled();
            const review=await tech.newPage();
            await review.goto(base+"/production/floor?project="+num);
            const gate=review.getByRole("region",{name:"Учебная проверка К52"});
            await gate.getByRole("button",{name:"Открыть учебный пакет"}).click();
            const techSheet=sheetPath.replace("/qa-cut/","/qa-k52-review/").replace("station=cut","station=tech");
            const techTarget=await tech.request.get(techSheet);
            assert(techTarget.ok() && bytes.equals(await techTarget.body()));
            await gate.getByRole("checkbox",{name:/Файлы и редакция сверены/}).check();
            await gate.getByRole("button",{name:"Подтвердить для QA"}).click();
            await expect(gate.getByText("Технолог подтвердил именно этот учебный пакет.")).toBeVisible();
            await training.getByRole("button",{name:"Обновить учебный пакет"}).click();
            await training.getByRole("checkbox",{name:/Проверки прочитаны/}).check();
            await training.getByRole("button",{name:"Учебный старт",exact:true}).click();
            await expect(training.getByText("Учебный старт подтверждён.",{exact:false})).toBeVisible();
            await expect(preflight.getByText("Физический допуск не подтверждён.",{exact:true})).toBeVisible();
            const {preflight:status,manifest,event}=await (await cutter.request.get(api)).json();
            assert.equal(status.physicalApproval,false);
            assert.equal(manifest.release,false);
            assert.equal(event.release,false);
            assert.equal(status.checks.filter(row=>row.state==="missing").length,4);
            assert.equal(status.checks.find(row=>row.id==="print-route").state,"example-only");
            assert(bytes.equals(await (await cutter.request.get(sheetPath)).body()),"Scale sheet must stay byte-stable after QA acknowledgment.");
            fs.writeFileSync(path.join(home,status.scaleTarget.filename),bytes,{flag:"wx"});
            const edit=await buyer.newPage();
            await edit.goto(base+"/constructor?mode=partner&item="+encodeURIComponent(item)+"&preview=k52-qa",{waitUntil:"domcontentloaded"});
            const savedFitSlider=edit.getByRole("slider",{name:"Длина корпуса"});
            await expect(savedFitSlider).toHaveValue("20");
            await savedFitSlider.fill("10");
            await edit.reload();
            await expect(savedFitSlider).toHaveValue("20");
            await expect(edit.getByRole("button",{name:"Восстановить мерки после перезагрузки"})).toHaveCount(0);
            if(opt.ownedPng){
                await openPrints(edit);
                await expect(edit.getByRole("img",{name:/^2D-проверка PNG\./}).locator("image"))
                    .toHaveAttribute("width",String(resizedPrint.widthMm));
                await expect(edit.getByRole("button",{name:"Сохранить тестовый образец K52"})).toBeEnabled();
                await edit.getByRole("button",{name:"Посадка",exact:true}).click();
            }
            await savedFitSlider.fill("15");
            console.log("PASS | QA same-tab restore/recalculate; saved draft stays authoritative and old archive remains separate");
            const saveAgain=edit.getByRole("button",{name:"Сохранить тестовый образец K52"});
            if(opt.ownedPng){
                await expect(saveAgain).toBeDisabled();
                await openPrints(edit);
                await edit.getByRole("button",{name:"Проверить размещение PNG"}).click();
                await expect(edit.getByRole("img",{name:/^2D-проверка PNG\./})).toBeVisible();
                await expect(edit.getByRole("combobox",{name:"Деталь для печати"})).toHaveValue(opt.printPanel);
                await edit.getByText("Размер и координаты",{exact:true}).click();
                await expect(edit.getByLabel("Ширина принта, см",{exact:true})).toHaveValue(String(resizedPrint.widthMm/10));
                const heightLabel=new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2}).format(resizedPrint.heightMm/10);
                await expect(edit.getByLabel("Высота принта",{exact:true})).toHaveText(`${heightLabel} см`);
                await edit.getByText("Размер и координаты",{exact:true}).click();
            }
            await expect(saveAgain).toBeEnabled();
            const forked=edit.waitForResponse(r=>r.url()===base+"/api/partner/constructor" && r.request().method()==="POST");
            await saveAgain.click();
            const forkResult=await forked;
            assert(forkResult.ok());
            const forkJson=await forkResult.json();
            const revised=forkJson.item.id;
            if(opt.ownedPng){
                const changedBody=forkResult.request().postDataJSON();
                assert.deepEqual(changedBody.draft.customization.k52.qaPng,png);
                const stale={...changedBody,previousRevision:savedJson.revision,requestId:randomUUID()};
                assert.equal((await buyer.request.post("/api/partner/constructor",{data:stale})).status(),409);
                const db=new (require("node:sqlite").DatabaseSync)(file,{readOnly:true});
                try{
                    const original=db.prepare("SELECT owner,sha,bytes FROM design_originals WHERE id=?").get(png.originalId);
                    assert(original.owner===buyerId && original.sha===digest(synthetic) && Buffer.from(original.bytes).equals(synthetic));
                    const row=db.prepare("SELECT meta,bytes FROM qa_k52_back_print WHERE revision=?");
                    const old=row.get(savedJson.revision),next=row.get(forkJson.revision);
                    const a=JSON.parse(old.meta),b=JSON.parse(next.meta);
                    assert(a.artworkSha256===original.sha && b.artworkSha256===original.sha);
                    assert(a.widthMm===resizedPrint.widthMm && a.heightMm===resizedPrint.heightMm && a.widthMm===b.widthMm && a.heightMm===b.heightMm && a.dxfSha256!==b.dxfSha256);
                    assert.equal(a.panel,opt.printPanel);
                    const rotates=["front_left","front_right","sleeve1"].includes(opt.printPanel);
                    assert.equal(a.rotationToDxfDeg,rotates ? 180 : undefined);
                    assert.deepEqual(a.anchor,{datum:`${opt.printPanel}-seam-top-center`,xRightMm:draggedPosition.xFromCenterMm,downMm:draggedPosition.downFromTopMm});
                    assert.equal(a.centerMm.length,2);
                    assert(a.centerMm.every(Number.isFinite));
                    assert.deepEqual(a.anchor,b.anchor);
                    assert(Buffer.from(old.bytes).equals(firstArtifacts.print) && Buffer.from(next.bytes).equals(firstArtifacts.print));
                } finally { db.close(); }
                const oldCut=await cutter.request.get(api+"&artifact=print");
                assert(oldCut.ok() && (await oldCut.body()).equals(firstArtifacts.print));
                console.log(`PASS | touch resize, cancellation and move in CAD and rendered 3D for ${opt.printPanel}, ${png.widthMm} × ${png.heightMm} mm preserved in the archive and after fit changes`);
            }
            const newOrder=await createDemoOrder({item:revised,requestId:randomUUID()},buyer);
            const newApi="/api/production/qa-k52-prepay/"+newOrder.id+"?station=tech";
            const newPay="/api/orders/"+newOrder.id+"/pay";
            const draft=await (await tech.request.get(newApi)).json();
            assert.notEqual(draft.manifest.revision,first.manifest.revision);
            assert.equal(draft.decision,null);
            assert.equal((await tech.request.post(newApi,{data:reviewBody,headers:{"Idempotency-Key":reviewId}})).status(),409);
            assert.equal((await buyer.request.post(newPay,{data:{}})).status(),409);
            const returnPage=await tech.newPage();
            await returnPage.goto(base+"/production/qa-k52-prepay/"+newOrder.id);
            const returnButton=returnPage.getByRole("button",{name:"Вернуть на доработку"});
            await expect(returnButton).toBeDisabled();
            await returnPage.getByLabel("Причина возврата").fill("Сверить новую длину корпуса");
            await returnButton.click();
            await expect(returnPage.getByText("Возвращено: Сверить новую длину корпуса")).toBeVisible();
            assert.equal((await buyer.request.post(newPay,{data:{}})).status(),409);
            assert.equal(readOrderRow(file,newOrder.id).work,0);
            // A third revision gets valid approval first. Age only this isolated fixture
            // to simulate the real reservation deadline without a wall-clock wait.
            const expireEdit=await buyer.newPage();
            await expireEdit.goto(base+"/constructor?mode=partner&item="+encodeURIComponent(revised)+"&preview=k52-qa",{waitUntil:"domcontentloaded"});
            await expireEdit.getByRole("slider",{name:"Длина корпуса"}).fill("25");
            const expireSave=expireEdit.getByRole("button",{name:"Сохранить тестовый образец K52"});
            if(opt.ownedPng){
                await openPrints(expireEdit);
                await expireEdit.getByRole("button",{name:"Проверить размещение PNG"}).click();
                await expect(expireEdit.getByRole("img",{name:/^2D-проверка PNG\./})).toBeVisible();
            }
            await expect(expireSave).toBeEnabled();
            const expiredDraft=expireEdit.waitForResponse(r=>r.url()===base+"/api/partner/constructor" && r.request().method()==="POST");
            await expireSave.click();
            const expiryResult=await expiredDraft;
            assert(expiryResult.ok());
            const expiring=await createDemoOrder({item:(await expiryResult.json()).item.id,requestId:randomUUID()},buyer);
            const expiresApi="/api/production/qa-k52-prepay/"+expiring.id+"?station=tech";
            const expiresPay="/api/orders/"+expiring.id+"/pay";
            const beforeExpiry=(await (await tech.request.get(expiresApi)).json());
            const expiryApproval=await tech.request.post(expiresApi,{data:{binding:beforeExpiry.manifest.binding,decision:"approve",checked:true},
              headers:{"Idempotency-Key":randomUUID()}});
            assert((await expiryApproval.json()).demoPaymentAllowed);
            assert(qaDb.test(file) && path.isAbsolute(file));
            const db=new (require("node:sqlite").DatabaseSync)(file);
            try {
                const {changes}=db.prepare("UPDATE orders SET created_at=datetime('now','-45 minutes') WHERE id=? AND status='pending'").run(expiring.id);
                assert.equal(changes,1);
            } finally { db.close(); }
            const expired=await (await tech.request.get(expiresApi)).json();
            assert.equal(expired.state,"expired");
            assert.equal(expired.demoPaymentAllowed,false);
            assert.equal((await buyer.request.post(expiresPay,{data:{}})).status(),409);
            assert.equal(readOrderRow(file,expiring.id).work,0);
            assert.equal((await tech.request.post(expiresApi,{data:{binding:expired.manifest.binding,decision:"approve",checked:true},
              headers:{"Idempotency-Key":randomUUID()}})).status(),409);
            console.log("PASS | immutable pre-payment review, paid QA only; old decision cannot approve new revision; return/expiry block; no physical release");
        } else {
            prompt=readline.createInterface({input:process.stdin,output:process.stdout});
            let terminal, review, payment, pending;
            while(!stopped){
                const answer=(await prompt.question("[O] create unpaid demo and open review / [P] open paid QA floor / [Q] quit: ").catch(()=>"q")).toLowerCase();
                if(answer==="q") break;
                try {
                    if(answer==="o"){
                        if(!latest){ console.log("Save a test sample in the isolated browser first."); continue; }
                        pending=await createDemoOrder(latest,buyer); latest=undefined;
                        payment=(payment && !payment.isClosed()) ? payment : await buyer.newPage();
                        await payment.goto(base+"/checkout/"+pending.id);
                        review=(review && !review.isClosed()) ? review : await tech.newPage();
                        await review.goto(base+"/production/qa-k52-prepay/"+pending.id);
                        console.log("Approve the frozen order in the tech tab, then press the demo payment button in the buyer tab.");
                    } else if(answer==="p"){
                        if(!pending){ console.log("Create an unpaid sample first with O."); continue; }
                        terminal=(terminal && !terminal.isClosed()) ? terminal : await cutter.newPage();
                        const order=await openFloor(pending,base,file,cutter,terminal);
                        review=(review && !review.isClosed()) ? review : await tech.newPage();
                        await review.goto(base+"/production/floor?project="+order.num);
                    }
                } catch(error){ console.error(error.message); }
            }
        }
    } finally {
        prompt?.close();
        await browser?.close().catch(()=>{});
        await Promise.all([stopChild(app),stopChild(pattern)]);
        console.log("QA processes stopped. The fresh QA database and logs remain in "+home);
    }
}

if(process.argv[2]==="--serve-internal") serve().catch(error=>{console.error(error.message);process.exitCode=1;});
else launch().catch(error=>{console.error(error.message);process.exitCode=1;});

