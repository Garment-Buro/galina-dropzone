import type { K52Dimensions } from "@/lib/gb-constructor/k52-dimensions";
type QaArtifact = {filename:string;sha256:string};
export type QaPrepayManifest = {
  schemaVersion:1; phase:"before-demo-payment"; release:false; orderId:string; lineId:number;
  revision:string; calculationId:string; dimensions:K52Dimensions; size:string; amountRub:number; expiresAt:number;
  specificationSha256:string; orderSnapshotSha256:string; dxf:QaArtifact; picture:QaArtifact|null; print:QaArtifact|null;
  artworkSha256:{front:string|null;back:string|null};binding:string;
};
export type QaPrepayDecision = { id:string; binding:string; revision:string; actorId:number; at:string;
  decision:"approve"|"return";reason:string|null;release:false };
export type QaPrepayView = { manifest:QaPrepayManifest; state:"paid-demo"|"expired"|"cancelled"|"awaiting-demo-payment";
  decision:QaPrepayDecision|null;demoPaymentAllowed:boolean;release:false };

