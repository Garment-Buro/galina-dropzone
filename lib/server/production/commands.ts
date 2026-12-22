import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Station,Unit } from "@/lib/production/types";
import { transaction } from "../db";
import { RequestError } from "../errors";
import { updateFulfillment,recordPacked } from "../fulfillment";
import { createProductionProblem } from "../support";
import { shipmentInfo } from "../shipping";
import type { Staff } from "./auth";
import { project,findWork,extraFileBase } from "./projects";
import { workEvent } from "./workflow";

const text=z.string().trim().min(1).max(500);
const id=z.int().positive();
const files=z.array(id).max(60);
const specification=z.object({
  tech_card_revision_id:z.int().nonnegative(),garment_size_id:id.nullable(),
  route:z.array(z.enum(["cut","application","sewing","press","qc","packing"])).min(1).max(6),
  components:z.array(z.object({key:z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),name:text,
    quantity:z.coerce.string().max(15).refine(v=>Number(v)>0 && Number(v)<=1e6),unit:z.enum(["шт","м","комплект"]),location:z.string().max(200)})).min(1).max(60),
  pattern_file_ids:files,print_file_ids:files,instructions:z.string().max(4000),quality_checks:z.array(text).min(1).max(30),
});
const schema=z.object({
  action:text,expected_version:id,unit_id:id.optional(),specification:specification.optional(),
  component_key:z.string().max(60).optional(),checked:z.boolean().optional(),stage:z.string().optional(),
  quality_confirmed:z.array(z.int().nonnegative()).max(30).optional(),note:z.string().trim().max(2000).optional(),
  tracking_number:z.string().trim().min(3).max(100).optional(),
});
const conflict=(message="Проверьте этап и обязательные действия.")=>new RequestError(message,409);
const token=()=>randomBytes(32).toString("base64url");
function snapshot(unit:Unit) {
  const {cards,sizes,files,tech_card,specification,patternWarning}=unit;
  return JSON.stringify({cards,sizes,files,tech_card,specification,patternWarning});
}

export function command(staff:Staff,station:Station,number:number,requestId:string|null,body:unknown) {
  const input=schema.parse(body);
  const key=z.uuid().parse(requestId);
  const payload=JSON.stringify([staff.id,number,station,input]);
  return transaction(db=>{
    const previous=db.prepare("SELECT version,payload FROM work_events WHERE request_id=?").get(key);
    if (previous) {
      if (previous.payload!==payload) throw conflict("Повторная команда отличается от сохранённой.");
      return {version:previous.version};
    }
    const work=findWork(number);
    const orderId=work.order_id;
    const job=project(number,staff,station);
    const {units}=job;
    const current=units.find(unit=>unit.id===input.unit_id);
    if (!staff.stations.includes(station)) throw new RequestError("Нет доступа к участку.",403);
    if (input.expected_version!==job.version || job.order_status!=="processing" || job.project_status==="on_hold" || !units.length) throw conflict("Заказ изменился или закрыт.");
    const inbox=work.state==="inbox",released=work.state==="workshop";
    // A card hold permits document review only. Never advance physical work on an authorization.
    if (job.payment_status!=="paid" && !(job.payment_status==="held" && inbox && ["tech","dtf"].includes(station) &&
      ["plan","confirm_documents","approve_order","report_issue"].includes(input.action)))
      throw conflict("Для передачи в производство дождитесь списания оплаты.");
    const needs=(role:Station,lanes:string[])=>{
      if (role!==station || !current || current.issue || !lanes.includes(current.lane!)) throw conflict();
      return current;
    };
    const ready=units.every(unit=>!unit.issue && !unit.blockers.length && unit.documents_confirmed && unit.specification);
    const complete=(unit:Unit,lane:string)=>db.prepare("UPDATE work_units SET lane=? WHERE id=?").run(lane,unit.id);
    switch (input.action) {
      case "plan": {
        const unit=needs("tech",["inbox"]);
        const value=input.specification;
        if (!inbox || unit.documents_confirmed || !value || !unit.cards.some(c=>c.id===value.tech_card_revision_id) ||
          !unit.sizes.some(s=>s.id===value.garment_size_id && s.code===unit.source.size)) throw conflict("Выберите техкарту и размер изделия.");
        const ids=[...value.print_file_ids,...value.pattern_file_ids];
        if (new Set(ids).size!==ids.length || ids.some(id=>!unit.files.some(f=>f.id===id)) ||
          new Set(value.components.map(c=>c.key)).size!==value.components.length) throw conflict("Проверьте файлы и состав.");
        // A print upload is never a substitute for a graded pattern from the library.
        if (value.print_file_ids.some(id=>id<extraFileBase) || (!job.is_demo && (!value.pattern_file_ids.length ||
          value.pattern_file_ids.some(id=>id>=extraFileBase || !unit.files.some(f=>f.id===id && f.card_id===value.tech_card_revision_id)))))
          throw conflict("Проверьте назначение файлов и соответствие лекал меркам заказа.");
        const dtf=unit.requires_dtf || value.print_file_ids.length>0;
        if (value.route[0]!=="cut" || value.route.at(-1)!=="packing" || new Set(value.route).size!==value.route.length ||
          !value.route.includes("sewing") || (dtf && !value.route.includes("application")))
          throw conflict("Сохраните раскрой, нанесение при печати, пошив и упаковку.");
        unit.specification=value;
        unit.tech_card=unit.cards.find(c=>c.id===value.tech_card_revision_id);
        db.prepare("UPDATE work_units SET plan=?,requires_dtf=? WHERE id=?").run(snapshot(unit),dtf ? 1:0,unit.id);
        break;
      }
      case "confirm_documents": {
        const unit=needs("tech",["inbox"]);
        if (!inbox || unit.documents_confirmed || unit.blockers.length) throw conflict("Проверьте документы и исходники.");
        db.prepare("UPDATE work_units SET confirmed=1,plan=? WHERE id=?").run(snapshot(unit),unit.id);
        break;
      }
      case "approve_order": {
        if (!inbox || !ready || !["tech","dtf"].includes(station) || (station==="tech" ? work.tech : !job.requires_dtf || work.dtf))
          throw conflict();
        const field=station==="tech" ? "tech" : "dtf";
        db.prepare(`UPDATE work_projects SET ${field}=? WHERE order_id=?`).run(new Date().toISOString(),orderId);
        if ((station==="tech" || work.tech) && (station==="dtf" || work.dtf || !job.requires_dtf)) {
          db.prepare("UPDATE work_projects SET token=? WHERE order_id=?").run(token(),orderId);
          for (const unit of units) db.prepare("UPDATE work_units SET token=? WHERE id=?").run(token(),unit.id);
        }
        break;
      }
      case "release":
        if (station!=="tech" || !ready || !job.qr_ready || !inbox) throw conflict();
        db.prepare("UPDATE work_projects SET state='workshop' WHERE order_id=?").run(orderId);
        units.forEach(unit=>complete(unit,"cut"));
        updateFulfillment(db,orderId,"in_production",{actor:"staff-"+staff.id});
        break;
      case "complete_stage": {
        if (!released || !input.stage || input.stage!==station || !["cut","packing"].includes(station)) throw conflict();
        const unit=needs(station,[station]);
        if (station==="cut" && (!unit.public_token || !input.note)) throw conflict("Подтвердите упаковку кроя с QR.");
        complete(unit,station==="packing" ? "done" : unit.requires_dtf && !unit.dtf_ready ? "waiting_dtf" : "kit");
        break;
      }
      case "check_component": {
        const unit=needs("kit",["kit","waiting_dtf"]);
        if (!input.component_key || typeof input.checked!=="boolean" || !unit.specification?.components.some(c=>c.key===input.component_key)) throw conflict();
        db.prepare("UPDATE work_units SET checks=? WHERE id=?").run(JSON.stringify({...unit.checks,[input.component_key]:input.checked}),unit.id);
        break;
      }
      case "start_dtf": {
        const unit=needs("dtf",["kit","waiting_dtf"]);
        if (!unit.requires_dtf || unit.dtf_ready || unit.dtf_due_at) throw conflict();
        db.prepare("UPDATE work_units SET deadline=? WHERE id=?").run(new Date(Date.now()+7*3600000).toISOString(),unit.id);
        break;
      }
      case "dtf_ready": {
        const unit=needs("dtf",["kit","waiting_dtf"]);
        if (!unit.requires_dtf || unit.dtf_ready || !unit.dtf_due_at) throw conflict();
        db.prepare("UPDATE work_units SET dtf=1,lane='kit' WHERE id=?").run(unit.id);
        break;
      }
      case "insert_dtf": {
        const unit=needs("kit",["kit"]);
        if (!unit.dtf_ready || unit.dtf_inserted) throw conflict();
        db.prepare("UPDATE work_units SET inserted=1 WHERE id=?").run(unit.id);
        break;
      }
      case "send_unit": {
        const unit=needs("kit",["kit"]);
        if ((unit.requires_dtf && !unit.dtf_inserted) || !unit.specification?.components.every(c=>unit.checks[c.key])) throw conflict();
        complete(unit,"workshop");
        break;
      }
      case "complete_workshop": {
        const unit=needs("workshop",["workshop"]);
        if (!unit.specification?.quality_checks.every((_,i)=>input.quality_confirmed?.includes(i))) throw conflict("Пройдите контроль качества.");
        complete(unit,"packing");
        break;
      }
      case "pack_bag":
        if (station!=="packing" || !released || !ready || !units.every(u=>u.lane==="done")) throw conflict();
        db.prepare("UPDATE work_projects SET state='packed' WHERE order_id=?").run(orderId);
        recordPacked(db,orderId,"staff-"+staff.id);
        break;
      case "dispatch": {
        if (station!=="shipping" || work.state!=="packed" || !ready || !input.tracking_number) throw conflict();
        const shipment=shipmentInfo(orderId);
        if (!shipment?.trackingNumber || shipment.trackingNumber!==input.tracking_number || shipment.status==="cancelled")
          throw conflict("Сверьте номер оформленного отправления СДЭК.");
        updateFulfillment(db,orderId,"shipped",{trackingNumber:shipment.trackingNumber,trackingUrl:shipment.trackingUrl,actor:"staff-"+staff.id});
        db.prepare("UPDATE work_projects SET state='dispatched' WHERE order_id=?").run(orderId);
        break;
      }
      case "report_issue": {
        if (!current || current.issue || !input.note || !(station==="tech" || station===current.lane ||
          (station==="dtf" && current.requires_dtf) || (station==="kit" && current.lane==="waiting_dtf") ||
          (station==="packing" && current.lane==="done") || (station==="shipping" && work.state==="packed"))) throw conflict();
        createProductionProblem({orderId,unitId:current.id,station,staffId:staff.id,note:input.note});
        db.prepare("UPDATE work_units SET issue=? WHERE id=?").run(input.note,current.id);
        break;
      }
      default: throw new RequestError("Действие недоступно для этого маршрута.");
    }
    return {version:workEvent(orderId,staff.id,input.action,current?.id,input.note ?? station,key,payload)};
  });
}
