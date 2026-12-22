import type { Product, FulfillmentStage, PurchaseSelection } from "./contracts";

export type PublicationSettings = { name: string; description: string; edition: number; price: number };
export const authorSamplePrice = (cost: number) => Math.round(cost * 0.9);

export type PhotoSide = "front" | "back";
export type CardPhoto = {
  id:string;
  state:"pending" | "ready" | "failed" | "retry";
  selected:boolean;
};
export type PhotoStudio = {
  enabled:boolean;
  latest:Partial<Record<PhotoSide,CardPhoto>>;
  selected:Partial<Record<PhotoSide,string>>;
};
export type PartnerRelease = {
  id:string; product:Product; revision:string; published:boolean; profileComplete:boolean;
  settings?: PublicationSettings; cost?: number; samplePrice?: number;
  issue?:string; notes:string[]; sampleSelection:PurchaseSelection;
  sample?:{orderId:string;stage:FulfillmentStage;paymentState?:"held"|"capturing"|"releasing"|"attention"|null;trackingNumber?:string;decision?:"approved"|"changes";comment?:string;plannedShipAt?:string};
  earlier?:string; studio?:PhotoStudio;
};
export type ReleaseAction = {revision:string} & (
  ({action:"settings"} & PublicationSettings) | {action:"rename";name:string} | {action:"approve"|"publish"} | {action:"changes";comment:string}
);
