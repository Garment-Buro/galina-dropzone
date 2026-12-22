import type { AdminClient, AdminClientDetail, AdminOrder, AdminOrderDetail, AdminStats } from "@/lib/production/adminTypes";
import type { CheckoutDetails } from "@/lib/checkout";
import { checkoutMode, checkoutStore } from "../checkout-store";
import { RequestError } from "../errors";
import { clientTicketCount,problemCount,supportCount,supportForClient } from "../support";
import { supportDatabase } from "../support-db";
import { employees,type Staff } from "./auth";
import { project } from "./projects";

type Order = AdminOrder & {uuid:string;checkout:CheckoutDetails|null;productionId:number|null;clientKey:string;refunded:number};
const utc=(s:string)=>s.includes("T") ? s : s.replace(" ","T")+"Z";
function orders():Order[] {
  const rows=checkoutStore().prepare(`SELECT o.rowid AS id,o.id AS uuid,o.status,o.checkout,o.total,o.created_at,p.rowid AS user_id,
    COALESCE(c.email,p.verified_email) AS email,COALESCE(c.name,p.display_name) AS user_name,f.stage,
    w.state,cp.status AS payment_status,
    (SELECT COALESCE(sum(r.amount),0) FROM checkout_refunds r WHERE r.order_id=o.id AND r.status='succeeded') AS refunded
    FROM orders o LEFT JOIN partners p ON o.buyer_partner_id=p.identity_id LEFT JOIN partner_credentials c ON c.partner_id=p.identity_id
    LEFT JOIN order_fulfillment f ON o.id=f.order_id LEFT JOIN work_projects w ON w.order_id=o.id
    LEFT JOIN checkout_payments cp ON cp.order_id=o.id
    WHERE ?<>'live' OR json_extract(o.checkout,'$.mode')='live' ORDER BY o.rowid DESC`).all(checkoutMode());
  return rows.map(row=>{
    const checkout:CheckoutDetails|null=row.checkout ? JSON.parse(String(row.checkout)) : null;
    const id=Number(row.id),user_id=row.user_id ? Number(row.user_id) : null;
    const paid=row.status==="paid";
    const status=row.stage==="cancelled" ? "cancelled" : row.stage==="delivered" ? "completed" : row.stage==="shipped" ? "shipped"
      : row.payment_status==="attention" ? "attention" : row.payment_status==="capturing" ? "capture_pending"
      : row.payment_status==="releasing" ? "cancel_pending" : row.payment_status==="held" ? "moderation" : !paid ? "awaiting_payment" : row.stage==="in_production" ? "production" : "processing";
    return {id,user_id,status,uuid:String(row.uuid),total:String(row.total),created_at:utc(String(row.created_at)),checkout,
      payment_status:paid ? "paid" : String(row.payment_status ?? "pending"),refunded:Number(row.refunded),
      workflow_state:["shipped","completed","cancelled","attention"].includes(status) ? null : row.state as string|null,productionId:row.state ? id : null,
      name:String(row.user_name || checkout?.recipient.name || "Гость"),email:row.email as string|null,
      phone:checkout?.anotherRecipient ? null : checkout?.recipient.phone ?? null,clientKey:user_id ? "user-"+user_id : "order-"+id};
  });
}
function summary({uuid,checkout,clientKey,productionId,refunded,...row}:Order):AdminOrder {return {...row,reference:uuid};}
const net=(row:Order)=>row.status!=="cancelled" && row.payment_status==="paid" ? Number(row.total)-row.refunded : 0;
const sum=(items:Order[],paid=false)=>String(items.reduce((n,item)=>n+(paid ? net(item) : Number(item.total)),0));
function customer(key:string,items:Order[]):AdminClient {
  const row=items[0];
  return {key,user_id:row.user_id,name:row.name,phone:row.phone,email:row.email,last_order_at:row.created_at,last_order_id:row.id,
    orders_count:items.length,orders_total:sum(items),paid_orders_total:sum(items,true)};
}
function orderDetail(row:Order,staff:Staff):AdminOrderDetail {
  const db=checkoutStore(),checkout=row.checkout;
  const production=row.productionId ? project(row.id,staff) : null;
  const items=db.prepare(`SELECT id,name AS title,model_id AS sku,image,quantity,size,color,CAST(price AS TEXT) AS unit_price,
    CAST(price*quantity AS TEXT) AS total,inscription,lettering,fit FROM order_items WHERE order_id=? ORDER BY id`).all(row.uuid);
  return {...summary(row),name:checkout?.recipient.name ?? row.name,phone:checkout?.recipient.phone ?? row.phone,moderation:null,production,
    delivery_city:checkout?.city?.city ?? null,delivery_address:checkout?.deliveryAddress ?? null,delivery_method:checkout?.delivery.method ?? null,
    pickup_point:checkout?.delivery.method==="pickup" ? checkout.delivery.pointCode ?? null : null,delivery_price:String(checkout?.deliveryPrice ?? 0),
    items:items.map(item=>{
      const source=production?.units.find(u=>u.source.customization?.lineId===item.id)?.source;
      const fallback={text:item.inscription,lettering:item.lettering && JSON.parse(String(item.lettering)),fit:item.fit && JSON.parse(String(item.fit))};
      return {...item,image:source?.image ?? item.image,customization:source?.customization ?? fallback};
    }) as AdminOrderDetail["items"]};
}
function detail(client:AdminClient,last:Order):AdminClientDetail {
  const {user_id:id}=client;
  const account=id && checkoutStore().prepare(`SELECT p.display_name,p.offer_accepted_at,p.verified_email,c.birth_date
    FROM partners p LEFT JOIN partner_credentials c ON p.identity_id=c.partner_id WHERE p.rowid=?`).get(id);
  const c=last.checkout;
  return {...client,tickets_count:id ? clientTicketCount(id) : 0,
    account:id && account ? {id,username:account.display_name as string|null,email:client.email,phone:client.phone,email_verified:Boolean(account.verified_email),
      registered_at:String(account.offer_accepted_at || last.created_at),birth_date:account.birth_date as string|null,gender:null,height_cm:null,weight_kg:null} : null,
    recipient:{patronymic:null,city:c?.city?.city ?? null,address:c?.deliveryAddress ?? null,delivery_method:c?.delivery.method ?? null,
      pickup_point:c?.delivery.method==="pickup" ? c.delivery.pointCode ?? null : null}};
}
function stats(items:Order[]):AdminStats {
  const people=employees();
  const lastWeek=new Date(Date.now()-7*86400000).toISOString();
  const recent=items.filter(o=>o.created_at>=lastWeek);
  const clients=Map.groupBy(items,o=>o.clientKey);
  const tickets=supportDatabase().prepare(`SELECT kind,count(*) AS n FROM support_tickets WHERE created_at>=? AND status IN ('new','in_progress') GROUP BY kind`);
  const counts=tickets.all(lastWeek);
  return {as_of:new Date().toISOString(),orders_count:items.length,orders_total:sum(items),paid_orders_total:sum(items,true),
    employees_count:people.length,clients_count:clients.size,support_open_count:supportCount(),problems_open_count:problemCount(),
    week_change:{orders_count:recent.length,orders_total:sum(recent),paid_orders_total:sum(recent,true),
      clients_count:[...clients.values()].filter(group=>group.at(-1)!.created_at>=lastWeek).length,
      employees_count:people.filter(p=>utc(p.created_at)>=lastWeek).length,
      support_open_count:Number(counts.find(row=>row.kind==="support")?.n ?? 0),problems_open_count:Number(counts.find(row=>row.kind==="production_problem")?.n ?? 0)},
    order_states:[...Map.groupBy(items,o=>o.status)].map(([status,group])=>({status,count:group.length})),payout_states:[]};
}
function page(items:object[],params:URLSearchParams) {
  const q=params.get("q")?.trim().toLowerCase().replace(/^[#№]\s*/,"");
  const sort=params.get("sort") || "created_at";
  const field=sort==="client" ? "name" : sort==="station" ? "primary_station" : sort;
  const sign=params.get("direction")==="asc" ? 1 : -1;
  const offset=Math.max(0,Number(params.get("offset"))||0),limit=Math.min(100,Math.max(1,Number(params.get("limit"))||30));
  const rows=(items as Record<string,unknown>[]).filter(row=>{
    if (q && !["id","reference","user_id","email","phone","name","last_order_id"].some(key=>String(row[key] ?? "").toLowerCase().includes(q))) return false;
    for (const key of ["status","availability"]) if (params.get(key) && row[key]!==params.get(key)) return false;
    const station=params.get("station");
    if (station && !(station==="manager" ? row.is_production_admin : (row.stations as string[])?.includes(station))) return false;
    return !params.get("kind") || params.get("kind")===(row.user_id ? "registered":"guest");
  }).sort((a,b)=>sign*String(a[field] ?? "").localeCompare(String(b[field] ?? ""),"ru",{numeric:true}));
  return {items:rows.slice(offset,offset+limit),next_offset:offset+limit<rows.length ? offset+limit : null};
}
export function adminData([section,id]:string[],params:URLSearchParams,staff:Staff) {
  if (section==="employees") return page(employees(),params);
  const items=orders();
  if (section==="stats") return stats(items);
  if (section==="orders") {
    if (!id) return page(items.map(summary),params);
    const order=items.find(item=>item.id===Number(id));
    if (order) return orderDetail(order,staff);
  }
  if (section==="clients") {
    const groups=Map.groupBy(items,o=>o.clientKey);
    if (!id) return page([...groups].map(([key,rows])=>customer(key,rows)),params);
    const key=params.get("key") ?? "";
    const rows=groups.get(key);
    if (rows) {
      const client=customer(key,rows);
      if (id==="detail") return detail(client,rows[0]);
      const offset=Math.max(0,Number(params.get("cursor"))||0);
      if (id==="tickets") return client.user_id ? supportForClient(client.user_id,params.get("cursor")) : {items:[],next_cursor:null};
      if (id==="orders") return {items:rows.slice(offset,offset+24).map(o=>({...summary(o),delivery_city:o.checkout?.city?.city ?? null,
        delivery_method:o.checkout?.delivery.method ?? null,payment_method:o.checkout?.payment ?? null})),next_cursor:offset+24<rows.length ? String(offset+24) : null};
    }
  }
  throw new RequestError("Запись не найдена.",404);
}
