import type { Product, FulfillmentStage, PurchaseSelection } from "./contracts";

export type PartnerRelease = {
  id:string; product:Product; revision:string; published:boolean; profileComplete:boolean;
  issue?:string; notes:string[]; sampleSelection:PurchaseSelection;
  sample?:{orderId:string;stage:FulfillmentStage;trackingNumber?:string;decision?:"approved"|"changes";comment?:string;plannedShipAt?:string};
  earlier?:string;
};
export type ReleaseAction = {revision:string} & (
  {action:"rename";name:string} | {action:"approve"|"publish"} | {action:"changes";comment:string}
);
