import { expect,test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { transaction } from "@/lib/server/db";
import { partnerSessionCookie,signInVerifiedPartner } from "@/lib/server/partners";

const baseURL=process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000";
const file=process.env.DROPZONE_BUYER_JOURNEY_QA_DB;
test.use({baseURL,channel:process.env.K52_TEST_BROWSER_CHANNEL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});

test("signed-out public Atelier product keeps configuration through the real demo checkout",async({page,context})=>{
  test.skip(!file,"Only an isolated demo QA database can run this journey.");
  test.setTimeout(120_000);
  expect(isAbsolute(file!)).toBe(true);
  expect(file).toMatch(/[/\\]dot-k52-cutter-[\w-]+[/\\]isolated\.sqlite$/i);
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:(?!3001$)\d+$/);
  expect(await (await page.request.get("/api/delivery/config")).json()).toEqual({mode:"demo"});
  await context.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin===baseURL) return route.continue();
    if(url.hostname==="tile.openstreetmap.org") return route.fulfill({contentType:"image/svg+xml",
      body:'<svg width="256" height="256" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#eeeeea"/></svg>'});
    return route.abort();
  });
  const signedOut=async()=>expect((await (await page.request.get("/api/customer")).json()).customer).toBeNull();
  const product="/product/atelier-collaba";
  await page.goto(product+"?preview=k52");
  await signedOut();
  await expect(page.getByRole("region",{name:"Размеры К52"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Низ QA",exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:/Размер:/}).click();
  const dialog=page.getByRole("dialog",{name:"Настройка посадки"});
  await dialog.getByRole("button",{name:"L",exact:true}).tap();
  const height=dialog.getByRole("slider",{name:"Рост, см"});
  await height.press("ArrowRight");
  const lengthCm=Number(await height.inputValue());
  await dialog.getByRole("button",{name:"СОХРАНИТЬ"}).tap();
  await page.getByRole("button",{name:"Добавить надпись"}).tap();
  await page.getByLabel("Текст надписи").fill("Тверь QA");
  const layer=page.getByRole("button",{name:"Редактировать надпись Тверь QA",exact:true});
  await layer.press("Shift+ArrowRight");
  await layer.press("ArrowDown");
  const position=()=>layer.evaluate(el=>[el.parentElement!.style.left,el.parentElement!.style.top]);
  const xy=await position();
  await page.getByRole("button",{name:"Готово",exact:true}).tap();
  const assertRestored=async()=>{
    await expect(page.getByRole("button",{name:"Размер: L"})).toBeVisible();
    await expect(layer).toBeVisible();
    expect(await position()).toEqual(xy);
    await page.getByRole("button",{name:"Размер: L"}).tap();
    await expect(height).toHaveValue(String(lengthCm));
    await dialog.getByRole("button",{name:"СОХРАНИТЬ"}).tap();
  };
  await page.reload();
  await assertRestored();
  await page.goto("/");
  await page.goBack();
  await assertRestored();
  await signedOut();
  expect(await page.evaluate(()=>localStorage.getItem("galina-dropzone-cart"))).toBeNull();
  await page.getByRole("button",{name:"Купить",exact:true}).tap();
  await expect(page).toHaveURL(/\/cart/);
  const items=await page.evaluate(()=>JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
  expect(items).toHaveLength(1);
  expect(items[0].selection).toMatchObject({kind:"product",slug:"atelier-collaba",size:"L",fit:{lengthCm},
    customization:{lettering:[{text:"Тверь QA",x:parseFloat(xy[0]),y:parseFloat(xy[1])}]}});
  await page.reload();
  await expect(page.getByText("Худи Atelier Collaba",{exact:true}).first()).toBeVisible();
  await signedOut();
  expect((await page.request.post("/api/orders",{data:{}})).status()).toBe(401);

  // The actual guest gate is email verification. Simulate only its two endpoints in
  // this isolated browser: no mail, real account, sign-in bypass, network or payment provider.
  const prior=process.env.DROPZONE_DB_PATH;
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  process.env.DROPZONE_DB_PATH=file;
  let demo;
  try { demo=transaction(db=>signInVerifiedPartner(db,randomUUID()+"@example.test")); }
  finally {
    const db=globalThis.galinaDropzoneDatabase;
    if(db) db.close();
    globalThis.galinaDropzoneDatabase=undefined;
    if(prior) process.env.DROPZONE_DB_PATH=prior; else delete process.env.DROPZONE_DB_PATH;
  }
  await page.route("**/api/partner/email-code/request",route=>route.fulfill({
    json:{challengeId:randomUUID(),resendAt:new Date(Date.now()+45_000).toISOString()},
  }));
  await page.route("**/api/partner/email-code/verify",async route=>{
    await context.addCookies([{name:partnerSessionCookie,value:demo.token,url:baseURL,httpOnly:true,sameSite:"Strict"}]);
    await route.fulfill({json:{account:demo.partner}});
  });
  await page.getByRole("button",{name:"Войти по почте"}).tap();
  await page.getByLabel("Электронная почта").fill(demo.partner.email!);
  await page.getByRole("button",{name:"Получить код"}).tap();
  await page.getByLabel("Код из письма",{exact:true}).fill("120314");
  await expect(page.getByText(/Почта подтверждена/)).toBeVisible();
  await page.getByText("Выберите город",{exact:true}).click();
  await page.getByRole("searchbox",{name:"Город"}).fill("Мос");
  await page.getByRole("button",{name:"Москва",exact:true}).tap();
  await page.getByRole("button",{name:"Выбрать пункт выдачи"}).tap();
  await page.getByRole("button",{name:"Список",exact:true}).tap();
  await page.getByRole("button",{name:/Тверская/}).tap();
  await page.getByRole("button",{name:"Получить здесь"}).tap();
  await expect(page.getByText("Плановая готовность")).toBeVisible();
  await page.getByText("Укажите получателя").tap();
  await page.getByRole("textbox",{name:"Имя получателя"}).fill("Учебный покупатель");
  await page.getByRole("textbox",{name:"Телефон"}).fill("+79990000001");
  await page.getByRole("checkbox",{name:"Согласие с публичной офертой"}).tap();
  await page.getByRole("checkbox",{name:"Согласие с политикой конфиденциальности"}).tap();
  const orderResponse=page.waitForResponse(r=>r.url()===baseURL+"/api/orders" && r.request().method()==="POST");
  await page.getByRole("button",{name:/К оплате/}).tap();
  const order=await orderResponse;
  expect(order.ok(),await order.text()).toBe(true);
  expect(order.request().postDataJSON().items[0].selection).toEqual(items[0].selection);
  await page.getByRole("button",{name:"Подтвердить тестовую оплату"}).tap();
  await expect(page.getByText("Заказ оплачен")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Заказ оплачен")).toBeVisible();
});

