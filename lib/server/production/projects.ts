import { checkoutMode, checkoutStore } from "../checkout-store";
import type { CheckoutDetails } from "@/lib/checkout";
import type { ProductionFile, Project, QueueItem, Specification, Station, Unit } from "@/lib/production/types";
import { garmentColors } from "@/lib/contracts";
import { database } from "../db";
import { RequestError } from "../errors";
import type { Job } from "../unit-spec";
import { productionReferences } from "./assortment";
import type { Staff } from "./auth";

export const extraFileBase = 1_000_000;
type Work = {id:number;order_id:string;state:string;version:number;token:string|null;tech:string|null;dtf:string|null;
  checkout:string|null;paid_at:string|null;stage:string|null;tracking_number:string|null;
  order_status:string;payment_status:string|null;hold_expires_at:number|null;hold_action:string|null};
type Piece = {id:number;specification:string;lane:string;token:string|null;issue:string|null;confirmed:number;
  checks:string;plan:string|null;requires_dtf:number;deadline:string|null;dtf:number;inserted:number};

const projectSelect = `SELECT p.*,o.rowid AS id,o.paid_at,o.checkout,f.stage,f.tracking_number,
 o.status AS order_status,cp.status AS payment_status,h.expires_at AS hold_expires_at,h.action AS hold_action
 FROM work_projects p JOIN orders o ON o.id=p.order_id LEFT JOIN order_fulfillment f ON f.order_id=o.id
 LEFT JOIN checkout_payments cp ON cp.order_id=o.id LEFT JOIN checkout_holds h ON h.order_id=o.id`;

function paymentStatus(work:Work) {
  if (work.order_status==="paid" && work.paid_at) return "paid";
  if (work.order_status!=="pending" || work.payment_status==="paid") return "attention";
  if (work.payment_status==="held") {
    if (work.hold_action==="cancel") return "releasing";
    if (work.hold_action==="capture") return "capturing";
    if (!work.hold_expires_at || work.hold_expires_at<=Date.now()) return "attention";
  }
  return work.payment_status ?? "pending";
}

export function findWork(id:number) {
  const work = checkoutStore().prepare(projectSelect+" WHERE o.rowid=?").get(id) as Work|undefined;
  if (!work) throw new RequestError("Производственный заказ не найден.",404);
  return work;
}
function pieces(orderId:string) {
  return database().prepare(`SELECT w.*,u.specification FROM work_units w JOIN production_units u ON w.id=u.id
    JOIN order_items i ON i.id=u.line_id WHERE i.order_id=? ORDER BY i.id,u.ordinal`).all(orderId) as unknown as Piece[];
}

function orderHead(work:Work,units:Piece[],payment=paymentStatus(work)):QueueItem {
  const counts:NonNullable<QueueItem["stage_counts"]>={};
  let dtf_pending=0,dtf_overdue=0;
  for (const unit of units) {
    const lane=unit.lane as keyof typeof counts;
    if (lane!=="tech" && work.state==="workshop") counts[lane]=(counts[lane] ?? 0)+1;
    if (unit.requires_dtf && !unit.dtf && ["kit","waiting_dtf"].includes(unit.lane)) {
      dtf_pending++;
      if (unit.deadline && Date.parse(unit.deadline)<Date.now()) dtf_overdue++;
    }
    if (unit.lane==="done" && work.state==="workshop") counts.packing=(counts.packing??0)+1;
  }
  const customer = units.some(unit=>JSON.parse(unit.specification).sample) ? "Образец" : "Заказ";
  return {project_id:work.id,order_id:work.id,customer:customer+" №"+work.id,units_count:units.length,
    flow_version:2,requires_dtf:units.some(unit=>Boolean(unit.requires_dtf)),dtf_pending,dtf_overdue,
    tech_approved:Boolean(work.tech),dtf_approved:Boolean(work.dtf),qr_ready:payment==="paid" && Boolean(work.token),
    public_token:payment==="paid" ? work.token : null,
    stage_counts:counts,state:work.state,version:work.version,paid_at:work.paid_at ? work.paid_at.replace(" ","T")+"Z" : null,
    blocked:units.some(unit=>unit.issue!==null) || work.stage==="cancelled" || !["paid","held","capturing"].includes(payment),
    is_demo:(JSON.parse(work.checkout ?? "{}")?.mode ?? "demo")!=="live"};
}

export function productionQueue(cursor=0) {
  const db=checkoutStore();
  const projects=db.prepare(projectSelect+` WHERE p.state NOT IN ('dispatched','archived') AND COALESCE(f.stage,'') NOT IN ('cancelled','delivered','shipped')
    AND (?<>'live' OR json_extract(o.checkout,'$.mode')='live')
    AND o.rowid>? ORDER BY o.rowid LIMIT 51`).all(checkoutMode(),cursor) as unknown as Work[];
  return {items:projects.slice(0,50).map(work=>orderHead(work,pieces(work.order_id))),next_cursor:projects.length>50 ? projects[49].id : null};
}

function details(row:Piece,index:number,isDemo:boolean,paid:boolean):Unit {
  const db=database();
  const job = JSON.parse(row.specification) as Job;
  const frozen = row.plan ? JSON.parse(row.plan) as Pick<Unit,"tech_card"|"specification"|"files"|"sizes"|"cards"|"patternWarning"> : null;
  // Bind patterns when the technologist signs off. Edits before that point must see the latest library.
  const refs = frozen && row.confirmed ? frozen : productionReferences(job.modelId,job.size,job);
  const card = refs.cards[0];
  const size = refs.sizes.find(s=>s.code===job.size);
  const uploads = db.prepare(`SELECT id+? AS id,filename AS name,content_type,length(bytes) AS size_bytes,sha AS sha256,NULL AS card_id
    FROM work_files WHERE unit_id=?`).all(extraFileBase,row.id) as unknown as ProductionFile[];
  const files=row.confirmed && frozen ? frozen.files : [...refs.files,...uploads];
  const cardFiles=refs.files.filter(f=>f.id<extraFileBase && f.card_id===card?.id);
  const instructions = [
    job.sample ? "Образец для автора" : "",job.comment,job.garmentLengthCm ? "Длина "+job.garmentLengthCm+" см" : "",job.heightCm ? "Рост "+job.heightCm+" см" : "",
    job.material ? "Ткань · "+job.material.name+" ("+job.material.code+")" : "",
    job.inscription ? "Надпись · "+job.inscription : "",
  ].filter(Boolean).join(" · ");
  const spec:Specification=frozen?.specification ?? {
    tech_card_revision_id:card?.id ?? 0,garment_size_id:size?.id ?? null,
    route:row.requires_dtf?["cut","application","sewing","press","qc","packing"]:["cut","sewing","press","qc","packing"],
    components:[{key:"base",name:job.name+" · "+job.size+" · "+job.color,quantity:"1",unit:"комплект",location:"По техкарте"}],
    pattern_file_ids:cardFiles.map(f=>f.id),print_file_ids:[],instructions,
    quality_checks:["Проверены размер и посадка","Проверены швы, нанесения и комплектность"],
  };
  const blockers:string[]=[];
  if (!isDemo) {
    if (!spec.tech_card_revision_id) blockers.push("Назначьте опубликованную техкарту модели.");
    if (!spec.pattern_file_ids.length || spec.pattern_file_ids.some(id=>id>=extraFileBase ||
        !files.some(f=>f.id===id && f.card_id===spec.tech_card_revision_id)))
      blockers.push(refs.patternWarning ?? "Выберите лекала для мерок заказа и действующей техкарты.");
    if (!refs.cards.some(c=>c.id===spec.tech_card_revision_id) && spec.tech_card_revision_id)
      blockers.push("Выбранная техкарта больше не опубликована.");
    if (row.requires_dtf && !job.layers.length && !spec.print_file_ids.length) blockers.push("Требуется исходник нанесения.");
  }
  const stage_index = row.lane==="done" ? spec.route.length : row.lane==="packing" ? spec.route.length-1 :
    row.lane==="workshop" ? spec.route.indexOf("sewing") :
    row.lane==="kit" || row.lane==="waiting_dtf" ? 1 : 0;
  const root="/api/production/units/"+row.id;
  const image = job.revision ? root+"/front" : job.image;
  const color=garmentColors.find(c=>c.id===job.color)?.name ?? job.color;
  return {id:row.id,number:index+1,source:{title:job.name,color,size:job.size,sku:job.modelId,image,
    customization:{...job,fit:{lengthCm:job.heightCm,garmentLengthCm:job.garmentLengthCm,widthCm:job.widthCm},
      decorations:job.layers.map(layer=>({...layer,view:layer.side})),modelImages:job.revision ? {front:image,back:root+"/back"} : {front:image},
      garment:{widthCm:job.widthCm,heightCm:job.garmentLengthCm}}},
    ...refs,files,specification:spec,tech_card:(row.confirmed ? frozen?.tech_card : null) ?? refs.cards.find(c=>c.id===spec.tech_card_revision_id) ?? null,
    specification_id:row.id,revision:1,stage_index,documents_confirmed:Boolean(row.confirmed),
    crm_status:row.lane,lane:row.lane,issue:row.issue,public_token:paid ? row.token : null,requires_dtf:Boolean(row.requires_dtf),
    dtf_due_at:row.deadline,checks:JSON.parse(row.checks),dtf_ready:Boolean(row.dtf),dtf_inserted:Boolean(row.inserted),blockers,
    cutting:{pattern_code:spec.pattern_file_ids.length ? job.modelId+"-"+job.size : null,fabric:job.material ? {...job.material,color} : null,fabric_location:"",
      back_width_cm:job.widthCm,garment_length_cm:job.garmentLengthCm,sleeve_variant:job.sleeveMode ?? "standard",has_dtf:Boolean(row.requires_dtf)}};
}

export function project(id:number,staff:Staff,station?:Station):Project {
  const work=findWork(id);
  const rows=pieces(work.order_id);
  const payment=paymentStatus(work);
  const head=orderHead(work,rows,payment);
  const checkout:CheckoutDetails|null=work.checkout ? JSON.parse(work.checkout) : null;
  const canShip=station ? ["packing","shipping"].includes(station) && staff.stations.includes(station) : staff.role!=="employee";
  // A pending cancellation can outlive the browser request. Stop all physical actions until provider reconciliation.
  const refundBlocked=Boolean(checkoutStore().prepare(`SELECT 1 FROM orders o WHERE o.id=? AND
    (SELECT COALESCE(sum(r.amount),0) FROM checkout_refunds r WHERE r.order_id=o.id AND r.status IN ('pending','succeeded'))>=o.total`).get(work.order_id));
  const paused = (checkoutMode()==="live" && head.is_demo) || refundBlocked || !(payment==="paid" || (payment==="held" && work.state==="inbox"));
  const inactive = paused || ["cancelled","delivered","shipped"].includes(work.stage ?? "") || work.state==="archived";
  return {...head,order_status:paused ? "on_hold" : inactive ? work.stage ?? "archived" : "processing",payment_status:payment,
    project_status:inactive ? "on_hold" : "in_production",tracking_number:canShip?work.tracking_number:null,
    tech_approved_at:work.tech,dtf_approved_at:work.dtf,units:rows.map((row,i)=>details(row,i,Boolean(head.is_demo),payment==="paid")),
    delivery:canShip && checkout ? {recipient:checkout.recipient.name,phone:checkout.recipient.phone,city:checkout.city?.city ?? "",
      address:checkout.deliveryAddress,point_code:checkout.delivery.method==="pickup" ? checkout.delivery.pointCode ?? null : null,method:checkout.delivery.method} : null,
    events:database().prepare("SELECT id,version,action,unit_id,actor AS actor_id,created AS at,note FROM work_events WHERE order_id=? ORDER BY version DESC")
      .all(work.order_id) as unknown as Project["events"]};
}

export function label(token:string) {
  const db=database();
  if (!/^[\w-]{43}$/.test(token)) throw new RequestError("Этикетка не найдена.",404);
  const row=db.prepare(`SELECT o.rowid AS id,i.order_id,w.id AS unit_id FROM work_units w
    JOIN production_units u ON w.id=u.id JOIN order_items i ON u.line_id=i.id JOIN orders o ON o.id=i.order_id
    WHERE w.token=? AND o.status='paid' AND o.paid_at IS NOT NULL
    UNION SELECT o.rowid,p.order_id,NULL FROM work_projects p JOIN orders o ON o.id=p.order_id
    WHERE p.token=? AND o.status='paid' AND o.paid_at IS NOT NULL`).get(token,token);
  if (!row) throw new RequestError("Этикетка не найдена.",404);
  const units=pieces(String(row.order_id)).map((piece,index)=>{
    const job=JSON.parse(piece.specification) as Job;
    // Public QR excludes personal lettering, contacts, originals, address and the internal order UUID.
    return {id:piece.id,number:index+1,title:job.modelId,size:job.size,color:job.color,state:piece.lane};
  }).filter(unit=>!row.unit_id || unit.id===row.unit_id);
  return {project_id:row.id,order_id:row.id,unit_id:row.unit_id,units};
}
