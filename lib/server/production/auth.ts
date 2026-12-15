import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { employeeStation, employeeStations, type AdminEmployee, type AdminEmployeeWrite } from "@/lib/production/adminTypes";
import type { Employee } from "@/lib/production/types";
import { database,transaction } from "../db";
import { RequestError } from "../errors";

const key = "dz_workshop";
const expires = 12*3600;
const digest = (s:string)=>createHash("sha256").update(s).digest("hex");
export type Staff = Employee & {role:"admin"|"manager"|"employee"};

export function staffDb() {
  const db = database();
  db.exec(`
    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY, profile TEXT NOT NULL, root INTEGER NOT NULL DEFAULT 0, code TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, code_at TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS staff_session (
      digest TEXT PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id), expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS staff_attempts (origin TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS staff_settings (id INTEGER PRIMARY KEY, salt TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS staff_log (id INTEGER PRIMARY KEY,actor INTEGER,action TEXT NOT NULL,subject INTEGER,at TEXT DEFAULT CURRENT_TIMESTAMP) STRICT;
  `);
  if (!db.prepare("SELECT 1 FROM staff_settings").get()) db.prepare("INSERT OR IGNORE INTO staff_settings VALUES (1,?)").run(randomBytes(32).toString("hex"));
  return db;
}

type Row = {id:number;profile:string;root:number;code:string|null;code_at:string|null;created_at:string};
function employee(row:Row):AdminEmployee {
  const profile:AdminEmployeeWrite = JSON.parse(row.profile);
  // Old employee records can still refer to the former separate finishing station.
  return {...profile,primary_station:employeeStation(profile.primary_station),
    stations:[...new Set(profile.stations.map(employeeStation))],id:row.id,name:[profile.first_name,profile.last_name].join(" ").trim(),code_active:Boolean(row.code),
    code_updated_at:row.code_at,created_at:row.created_at,is_demo:false};
}
export function employees() {
  return (staffDb().prepare("SELECT * FROM staff ORDER BY id DESC").all() as unknown as Row[]).map(employee);
}

export function getStaff(request:NextRequest):Staff|null {
  const token = request.cookies.get(key)?.value;
  if (!token) return null;
  const row = staffDb().prepare(`SELECT s.* FROM staff s JOIN staff_session a ON a.staff_id=s.id WHERE a.digest=? AND a.expires>?`)
    .get(digest(token),Date.now()) as Row|undefined;
  if (!row) return null;
  const info = employee(row);
  if (info.status!=="active" || info.availability!=="available") return null;
  const role = row.root ? "admin" : info.is_production_admin ? "manager" : "employee";
  return {id:info.id,name:info.name,role,stations:[info.primary_station,...info.stations.filter(s=>s!==info.primary_station)],
    can_administer:role!=="employee",admin_scope:role==="admin" ? "system" : role==="manager" ? "production" : null};
}

function hashCode(code:string) {
  const salt = database().prepare("SELECT salt FROM staff_settings WHERE id=1").get()!;
  return scryptSync(code,String(salt.salt),32).toString("hex");
}
function issue(id:number,root=false) {
  const db = database();
  for (let i=0;i<5;i++) {
    const code = (root?"99":"")+String(randomInt(100000,1000000));
    const hash = hashCode(code);
    if (db.prepare("SELECT id FROM staff WHERE code=?").get(hash)) continue;
    db.prepare("UPDATE staff SET code=?,code_at=CURRENT_TIMESTAMP WHERE id=?").run(hash,id);
    db.prepare("DELETE FROM staff_session WHERE staff_id=?").run(id);
    return code;
  }
  throw new RequestError("Не удалось выпустить код.",409);
}

const body = z.object({
  first_name:z.string().trim().min(1).max(80),last_name:z.string().trim().max(80),
  email:z.email().nullable(),phone:z.string().max(40).nullable(),is_production_admin:z.boolean(),
  availability:z.enum(["available","sick","vacation","absent"]),status:z.enum(["active","blocked"]),
  primary_station:z.enum(employeeStations),stations:z.array(z.enum(employeeStations)).min(1).max(11),
}).refine(value=>value.stations.includes(value.primary_station));
export function editEmployee(actor:number,id:number|undefined,input:unknown,reset:boolean) {
  return transaction(db=>{
    const row = id ? db.prepare("SELECT * FROM staff WHERE id=?").get(id) as Row|undefined : null;
    if (id && !row) throw new RequestError("Сотрудник не найден.",404);
    if (row?.root && !reset) throw new RequestError("Основная учётная запись защищена от изменения.",403);
    const parsed = body.safeParse(input);
    if (!reset && !parsed.success) throw new RequestError("Проверьте контакты и участки сотрудника.");
    if (!reset && parsed.success) {
      if (!id) id=Number(db.prepare("INSERT INTO staff(profile) VALUES(?)").run(JSON.stringify(parsed.data)).lastInsertRowid);
      else {
        db.prepare("UPDATE staff SET profile=? WHERE id=?").run(JSON.stringify(parsed.data),id);
        db.prepare("DELETE FROM staff_session WHERE staff_id=?").run(id);
      }
    }
    const saved = db.prepare("SELECT * FROM staff WHERE id=?").get(id!) as Row;
    const active = employee(saved).status==="active";
    if (reset && !active) throw new RequestError("Сотрудник заблокирован.",409);
    if (!active) db.prepare("UPDATE staff SET code=NULL WHERE id=?").run(id!);
    const code = active && (reset || !saved.code) ? issue(saved.id,Boolean(saved.root)) : null;
    db.prepare("INSERT INTO staff_log(actor,action,subject) VALUES(?,?,?)").run(actor,reset?"reissue":"employee",id!);
    return {employee:employee(db.prepare("SELECT * FROM staff WHERE id=?").get(id!) as Row),code};
  });
}

export async function staffSession(request:NextRequest,action:string) {
  const db = staffDb();
  const response = NextResponse.json({ok:true});
  if (action==="logout") {
    db.prepare("DELETE FROM staff_session WHERE digest=?").run(digest(request.cookies.get(key)?.value ?? ""));
    response.cookies.delete(key);
    return response;
  }
  const input = await request.json().catch(()=>null);
  if (action==="bootstrap") {
    // Bootstrap only a pristine database, without a shared built-in credential or a permanent recovery endpoint.
    const expected = process.env.DROPZONE_STAFF_SETUP_KEY;
    if (!expected || expected.length<24 || typeof input?.setupKey!=="string" ||
      !timingSafeEqual(Buffer.from(digest(input.setupKey)),Buffer.from(digest(expected)))) throw new RequestError("Недоступно.",403);
    return transaction(connection=>{
      if (connection.prepare("SELECT 1 FROM staff").get()) throw new RequestError("Администратор уже создан.",409);
      const profile:AdminEmployeeWrite = {first_name:"Администратор",last_name:"",status:"active",stations:[...employeeStations],
        primary_station:"tech",email:null,phone:null,is_production_admin:true,availability:"available"};
      connection.prepare("INSERT INTO staff(id,profile,root) VALUES(1,?,1)").run(JSON.stringify(profile));
      return NextResponse.json({code:issue(1,true)},{headers:{"Cache-Control":"no-store"}});
    });
  }
  if (action!=="login") throw new RequestError("Не найдено.",404);
  const now=Date.now();
  const origin=digest((process.env.DROPZONE_PUBLIC_ORIGIN && request.headers.get("x-real-ip")) || "local");
  db.prepare("DELETE FROM staff_attempts WHERE at<?").run(now-15*60000);
  db.prepare("DELETE FROM staff_session WHERE expires<?").run(now);
  if (Number(db.prepare("SELECT count(*) AS n FROM staff_attempts WHERE origin=?").get(origin)?.n)>=8)
    throw new RequestError("Слишком много попыток. Повторите вход через 15 минут.",429);
  db.prepare("INSERT INTO staff_attempts VALUES(?,?)").run(origin,now);
  const code=input?.code;
  const row=typeof code==="string" && /^(?:99)?\d{6}$/.test(code) ?
    db.prepare("SELECT * FROM staff WHERE code=?").get(hashCode(code)) as Row|undefined : undefined;
  if (!row || employee(row).status!=="active" || employee(row).availability!=="available") throw new RequestError("Код не подходит или доступ закрыт.",401);
  db.prepare("DELETE FROM staff_attempts WHERE origin=? AND at=?").run(origin,now);
  const token=randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO staff_session VALUES(?,?,?)").run(digest(token),row.id,now+expires*1000);
  response.cookies.set(key,token,{httpOnly:true,secure:process.env.DROPZONE_PUBLIC_ORIGIN?.startsWith("https:") ?? false,
    sameSite:"strict",path:"/",maxAge:expires});
  return response;
}
