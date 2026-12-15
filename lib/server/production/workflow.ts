import { database } from "../db";
import { RequestError } from "../errors";

export function workEvent(orderId:string,actor:number,action:string,unitId?:number,note?:string,requestId?:string,payload?:string) {
  const db = database();
  const version = Number(db.prepare("UPDATE work_projects SET version=version+1 WHERE order_id=? RETURNING version").get(orderId)!.version);
  db.prepare("INSERT INTO work_events(order_id,version,action,actor,unit_id,note,created,request_id,payload) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(orderId,version,action,actor,unitId ?? null,note ?? null,new Date().toISOString(),requestId ?? null,payload ?? null);
  return version;
}

function source(unitId:number) {
  const unit = database().prepare(`SELECT w.*,i.order_id FROM work_units w JOIN production_units u ON w.id=u.id
    JOIN order_items i ON i.id=u.line_id WHERE w.id=?`).get(unitId);
  if (!unit) throw new RequestError("Изделие не найдено.",404);
  return unit;
}

export function problemTargets(unitId:number) {
  const unit = source(unitId);
  const route = ["cut","kit","workshop","packing"];
  const lane = unit.lane==="waiting_dtf" ? "kit" : unit.lane==="done" ? "packing" : String(unit.lane);
  const available = route.slice(0,route.indexOf(lane)+1);
  if (unit.requires_dtf && available.includes("kit")) available.push("dtf");
  return ["resume",...available];
}

// Called by the support transaction so a resolved ticket can never leave its unit locked.
export function resolveProblem(unitId:number,staffId:number,note:string,route="resume") {
  const db = database();
  const unit = source(unitId);
  if (!unit.issue || !problemTargets(unitId).includes(route)) throw new RequestError("Участок недоступен.",409);
  const lane = route==="resume" ? unit.lane : route==="dtf" ? "waiting_dtf" : route;
  db.prepare(`UPDATE work_units SET lane=?,issue=NULL,checks=CASE WHEN ? IN ('cut','kit') THEN '{}' ELSE checks END,
    dtf=CASE WHEN ?='dtf' THEN 0 ELSE dtf END, deadline=CASE WHEN ?='dtf' THEN NULL ELSE deadline END,
    inserted=CASE WHEN ? IN ('cut','kit','dtf') THEN 0 ELSE inserted END WHERE id=?`)
    .run(lane,route,route,route,route,unitId);
  if (route!=="resume") db.prepare("UPDATE work_projects SET state='workshop' WHERE order_id=? AND state='packed'").run(unit.order_id);
  workEvent(String(unit.order_id),staffId,"ticket_routed",unitId,route+" · "+note);
}
