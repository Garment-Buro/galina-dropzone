import { test,expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname,join } from "node:path";
import { baseURL,isolated } from "./account-fixture";

test.use({baseURL,viewport:{width:1366,height:900}});
test.skip(process.env.DROPZONE_CHECKOUT_ADMIN_TEST!=="1" || !isolated,"Нужен изолированный сервер с одноразовой учётной записью");

test("Сотрудник видит только свой участок. Замена кода и блокировка отзывают сессию",async ({page,request})=>{
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(isolated).toMatch(/^\.data\/[\w-]+\/(qa|test)[\w-]*\.sqlite$/);
  const credentials=JSON.parse(readFileSync(join(dirname(isolated!), "setup.json"),"utf8"));
  const login="/api/production/auth/login";
  const employees="/api/production/admin/employees";
  const profile={
    first_name:"Саша",last_name:"Пример",phone:null,email:null,availability:"available",status:"active",
    primary_station:"dtf",stations:["dtf"],is_production_admin:false,
  };
  expect((await request.post(login,{data:credentials})).ok()).toBe(true);
  const {employee,code}=await (await request.post(employees,{data:profile})).json();
  expect(code).toMatch(/^\d{6}$/);
  await page.goto("/production");
  await page.getByLabel("Личный код сотрудника").fill(code);
  await page.getByRole("button",{name:"Войти в терминал"}).click();
  const tabs=page.getByRole("navigation",{name:"Производственный контур"});
  await expect(tabs.getByRole("button")).toHaveCount(1);
  await expect(tabs.getByRole("button",{name:/DTF-печатник/})).toBeVisible();
  expect((await page.request.get(employees)).status()).toBe(403);
  expect((await page.request.get("/api/production/projects?station=shipping")).status()).toBe(403);
  expect((await page.request.get("/api/production/projects?station=dtf")).status()).toBe(200);
  const person=employees+"/"+employee.id;
  const reset=await (await request.post(person+"/code")).json();
  expect(reset.code).not.toEqual(code);
  expect((await page.request.get("/api/production/me")).status()).toBe(401);
  expect((await page.request.post(login,{data:{code}})).status()).toBe(401);
  expect((await page.request.post(login,{data:{code:reset.code}})).status()).toBe(200);
  expect((await request.put(person,{data:{...profile,status:"blocked"}})).ok()).toBe(true);
  expect((await page.request.get("/api/production/me")).status()).toBe(401);
  expect((await page.request.post(login,{data:{code:reset.code}})).status()).toBe(401);
});
