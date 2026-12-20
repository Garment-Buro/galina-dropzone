import { command } from "@/lib/server/production/commands";
import { jobFile,productionFile,storeFile } from "@/lib/server/production/files";
import { findWork,assertNoExperimentalK52Fulfillment } from "@/lib/server/production/projects";
import { downloadWaybill } from "@/lib/server/shipping";
import { adminData } from "@/lib/server/production/admin";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { database } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { staffTickets } from "@/lib/server/support";
import { editEmployee,getStaff,staffSession } from "@/lib/server/production/auth";
import { assortment } from "@/lib/server/production/assortment";
import { operations } from "@/lib/server/production/operations";
import { label,productionQueue,project } from "@/lib/server/production/projects";
import { stations } from "@/lib/production/types";
import { acknowledgeQaCut,downloadQaCut2d,downloadQaCutPrint,downloadQaScaleSheet,readQaCut,reviewQaCut } from "@/lib/server/production/qa-cut";

import { decideQaPrepay,downloadQaPrepay,readQaPrepay } from "@/lib/server/production/qa-prepay";

export const runtime="nodejs";
const json = (body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function dispatch(request:NextRequest,path:string[]):Promise<Response> {
  const [section,resource,part,sub] = path;
  const method=request.method;
  const origin=request.headers.get("origin");
  const expected=process.env.DROPZONE_PUBLIC_ORIGIN || request.nextUrl.protocol+"//"+request.headers.get("host");
  if (method!=="GET" && (origin && new URL(expected).origin!==origin || request.headers.get("sec-fetch-site")==="cross-site"))
    throw new RequestError("Действие доступно со страницы терминала.",403);
  if (section==="auth" && method==="POST") return staffSession(request,resource);
  if (section==="labels" && method==="GET") return json(label(resource));
  const staff=getStaff(request);
  if (!staff) throw new RequestError("Войди в терминал.",401);
  const admin=staff.role==="admin";
  if (section==="me" && method==="GET") return json(staff);
  if (section==="admin") {
    if (!admin && !(staff.role==="manager" && ["orders","problems"].includes(resource))) throw new RequestError("Нет доступа к разделу.",403);
    if (resource==="employees" && (method==="POST" || method==="PUT")) {
      const reset = sub==="code" && method==="POST";
      if ((part && !/^[1-9]\d*$/.test(part)) || (part && !reset && method!=="PUT") || (!part && method!=="POST")) throw new RequestError("Проверьте сотрудника.");
      return json(editEmployee(staff.id,part ? Number(part) : undefined,reset ? null : await request.json(),reset));
    }
    if (resource==="orders" && sub==="operations") {
      if (!admin) throw new RequestError("Расчёты доступны системному администратору.",403);
      const order=database().prepare("SELECT id FROM orders WHERE rowid=?").get(Number(part));
      if (!order) throw new RequestError("Заказ не найден.",404);
      return operations(request,String(order.id),staff.id);
    }
    if (resource==="support" || resource==="problems") {
      const result=await staffTickets(request,path.slice(1),staff.id);
      if (result) return result;
    }
    if (resource==="assortment") {
      const result=await assortment(request,path,staff.id);
      if (result) return result;
    }
    if (method==="GET") return json(adminData(path.slice(1),request.nextUrl.searchParams,staff));
  }
  const params=request.nextUrl.searchParams;
  const selected=params.get("station");
  const station=selected ? z.enum(stations).parse(selected) : staff.stations[0];
  if (!staff.stations.includes(station)) throw new RequestError("Нет доступа к участку.",403);
  if (section==="qa-k52-prepay" && !part) {
    if(station!=="tech") throw new RequestError("Нужен учебный доступ технолога.",403);
    const id=z.uuid().parse(resource);
    if(method==="GET") {
      const artifact=params.get("artifact");
      return artifact ? downloadQaPrepay(staff,id,artifact) : json(readQaPrepay(staff,id));
    }
    if(method==="POST") return json(decideQaPrepay(staff,id,request.headers.get("idempotency-key"),await request.json()));
    throw new RequestError("Метод недоступен.",405);
  }
  if (section==="orders" && part==="project" && method==="GET") {
    const row=database().prepare("SELECT o.rowid AS id FROM orders o JOIN work_projects p ON o.id=p.order_id WHERE o.rowid=?").get(Number(resource));
    if (!row) throw new RequestError("Заказ не найден на производстве.",404);
    return json({project_id:row.id});
  }
  if (section==="projects" && (part==="qa-cut" || part==="qa-k52-review")) {
    const qaStation=part==="qa-cut" ? "cut" : "tech";
    if (station!==qaStation) throw new RequestError("Нет доступа к этому учебному участку.",403);
    if (method!=="GET" && method!=="POST") throw new RequestError("Метод недоступен.",405);
    const projectId=z.coerce.number().int().positive().parse(resource);
    const unitId=z.coerce.number().int().positive().parse(sub);
    if(method==="GET" && params.get("artifact")==="scale-a4") return downloadQaScaleSheet(staff,projectId,unitId,qaStation);
    if(method==="GET" && params.get("artifact")==="print") return downloadQaCutPrint(staff,projectId,unitId,qaStation);
    if(method==="GET" && params.get("artifact")==="pattern-2d") return downloadQaCut2d(staff,projectId,unitId,qaStation);
    if(method==="GET") return json(readQaCut(staff,projectId,unitId,qaStation));
    const input=await request.json();
    const key=request.headers.get("idempotency-key");
    return json(qaStation==="tech" ? reviewQaCut(staff,projectId,unitId,key,input) : acknowledgeQaCut(staff,projectId,unitId,key,input));
  }
  if (section==="projects" && method==="GET") {
    return json(resource ? project(Number(resource),staff,station) : productionQueue(Number(params.get("cursor") || 0)));
  }
  if (section==="projects" && part==="commands" && method==="POST")
    return json(command(staff,station,Number(resource),request.headers.get("idempotency-key"),await request.json()));
  if (section==="projects" && part==="cdek-waybill" && method==="POST" && station==="packing") {
    const {order_id}=findWork(Number(resource));
    assertNoExperimentalK52Fulfillment(order_id);
    const file=await downloadWaybill(order_id);
    return new Response(new Uint8Array(file),{headers:{"Content-Type":"application/pdf"}});
  }
  if (section==="units" && part==="files" && method==="POST") return storeFile(request,staff,Number(resource));
  if (section==="units" && method==="GET") return jobFile(staff,Number(resource),path.slice(2));
  if (section==="files" && method==="GET") return productionFile(staff,Number(resource),part==="download");
  throw new RequestError("Раздел не найден.",404);
}

async function handle(request:NextRequest,context:{params:Promise<{path:string[]}>}) {
  try {
    const response=await dispatch(request,(await context.params).path);
    response.headers.set("Cache-Control","private, no-store");
    return response;
  } catch (error) {
    if (error instanceof RequestError) return json({detail:error.message},error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return json({detail:"Проверьте введённые данные."},422);
    console.error("Production request failed",error);
    return json({detail:"Не удалось выполнить действие. Проверьте журнал."},500);
  }
}
export {handle as GET,handle as POST,handle as PUT,handle as PATCH,handle as DELETE};
