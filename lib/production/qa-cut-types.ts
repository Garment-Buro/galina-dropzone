import type { K52Dimensions, K52QaPrintPanel } from "@/lib/gb-constructor/k52-dimensions";
export type QaPrintMeta = { fixtureId:"k52-qa-back-80x50-v1"|"k52-qa-owned-png-v1"; artworkSha256:string; svgSha256:string;
    dxfSha256:string; panel:K52QaPrintPanel; widthMm:number; heightMm:number; centerMm:[number,number]; minClearanceMm:number;
    keepoutQaMm:number; revision:string; calculationId:string; filename:string; release:false;
    rotationToDxfDeg?:180;
    anchor?:{datum:`${K52QaPrintPanel}-seam-top-center`;xRightMm:number;downMm:number}; };
export type QaCutPreflight = {
    physicalApproval:false;
    scaleTarget:{ horizontalMm:100; verticalMm:100; squareMm:50; format:"A4"; filename:string };
    checks:readonly {id:"fabric"|"scale"|"grain-notches"|"print-route"|"equipment"; evidence:string; state:"missing"|"example-only"}[];
};
export type QaCutManifest = {
    schemaVersion:1; mode:"cut-training"; release:false; bagId:string; projectId:number;
    unitId:number; version:number; revision:string; calculationId:string; dimensions:K52Dimensions;
    specificationHash:string; artifact:{filename:string;sha256:string}; print?:QaPrintMeta; pattern2d?:{filename:string;sha256:string;dxfSha256:string}; checks:readonly string[]; packageHash:string;
};
export type QaCutEvent = {
    id:string; kind:"cut_start_training"; actorId:number; at:string; packageHash:string; bagId:string;
    projectId:number; unitId:number; version:number; release:false; reviewId:string;
};
export type QaReviewDecision = "approve"|"return";
export type QaReview = {
    id:string; actorId:number; at:string; decision:QaReviewDecision; reason:string|null;
    packageHash:string; revision:string; release:false;
};
export type QaPackageBinding = {packageHash:string;bagId:string;expectedVersion:number};
export type QaCutView = { manifest:QaCutManifest; event:QaCutEvent|null; review:QaReview|null; preflight:QaCutPreflight };
