import { command } from "@/lib/server/production/commands";
import { captureApprovedOrder } from "@/lib/server/checkout-payment";
import { jobFile,productionFile,storeFile } from "@/lib/server/production/files";
import { findWork } from "@/lib/server/production/projects";
import { downloadWaybill } from "@/lib/server/shipping";
import { adminData,payoutSigningLink } from "@/lib/server/production/admin";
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
    if (resource==="payouts" && sub==="sign" && path.length===4 && method==="GET") {
      if (!/^[1-9]\d*$/.test(part)) throw new RequestError("Проверьте номер выплаты.");
      return new Response(null,{status:302,headers:{
        Location:payoutSigningLink(Number(part),staff),"Referrer-Policy":"no-referrer",
      }});
    }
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
  if (section==="orders" && part==="project" && method==="GET") {
    const row=database().prepare("SELECT o.rowid AS id FROM orders o JOIN work_projects p ON o.id=p.order_id WHERE o.rowid=?").get(Number(resource));
    if (!row) throw new RequestError("Заказ не найден на производстве.",404);
    return json({project_id:row.id});
  }
  if (section==="projects" && method==="GET") {
    return json(resource ? project(Number(resource),staff,station) : productionQueue(Number(params.get("cursor") || 0)));
  }
  if (section==="projects" && part==="commands" && method==="POST") {
    const body=await request.json();
    const result=command(staff,station,Number(resource),request.headers.get("idempotency-key"),body);
    if (body.action.trim()==="approve_order") {
      // Approval has committed. An ambiguous provider response is reconciled by the payment worker.
      try {
        await captureApprovedOrder(findWork(Number(resource)).order_id);
      } catch {
        console.warn("Production approval saved. Payment reconciliation pending.",Number(resource));
      }
    }
    return json(result);
  }
  if (section==="projects" && part==="cdek-waybill" && method==="POST" && station==="packing") {
    const file=await downloadWaybill(findWork(Number(resource)).order_id);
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
