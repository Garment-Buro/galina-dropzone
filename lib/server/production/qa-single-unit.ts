import type { DatabaseSync } from "node:sqlite";
import { RequestError } from "../errors";

export const qaSingleUnitMessage = "Учебный заказ принимает ровно один образец К52. Для второй конфигурации оформите отдельный образец.";

export function assertQaSingleUnit(db:DatabaseSync, orderId:string, atFloor=false) {
  const shape=db.prepare("SELECT COUNT(*) AS lines, COALESCE(SUM(quantity),0) AS qty FROM order_items WHERE order_id=?").get(orderId);
  if(shape?.lines!==1 || shape.qty!==1) throw new RequestError(qaSingleUnitMessage,409);
  if(atFloor) {
    const physical=db.prepare(`SELECT COUNT(*) AS units,MIN(u.ordinal) AS first FROM production_units u
      JOIN order_items i ON i.id=u.line_id WHERE i.order_id=?`).get(orderId);
    if(physical?.units!==1 || physical.first!==1) throw new RequestError(qaSingleUnitMessage,409);
  }
}
