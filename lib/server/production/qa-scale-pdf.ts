import PDFDocument from "pdfkit";
import type { QaCutManifest } from "@/lib/production/qa-cut-types";

const mm=(value:number)=>value*72/25.4;
// A measurement target, never a garment pattern or physical sign-off form.
export async function makeQaScaleSheet(manifest:QaCutManifest):Promise<Buffer> {
  const doc=new PDFDocument({size:[mm(210),mm(297)],margin:mm(18),compress:false,
    info:{Title:"K52 QA scale check - DO NOT CUT",CreationDate:new Date("2000-01-01T00:00:00.000Z")}});
  const chunks:Buffer[]=[];
  const result=new Promise<Buffer>((resolve,reject)=>{
    doc.on("data",chunk=>chunks.push(Buffer.from(chunk)));
    doc.once("end",()=>resolve(Buffer.concat(chunks)));
    doc.once("error",reject);
  });
  const label=(value:string,x:number,y:number,size=10)=>doc.fontSize(size).text(value,mm(x),mm(y),{lineBreak:false});
  const line=(x1:number,y1:number,x2:number,y2:number)=>doc.moveTo(mm(x1),mm(y1)).lineTo(mm(x2),mm(y2)).stroke();
  label("K52 QA - 1:1 SCALE TARGET - DO NOT CUT",18,18,16);
  label(`${manifest.bagId} / unit ${manifest.unitId} / version ${manifest.version}`,18,30);
  label("Revision: "+manifest.revision,18,36);
  label("Package SHA-256: "+manifest.packageHash,18,42,8);
  label("Archived DXF SHA-256: "+manifest.artifact.sha256,18,47,8);
  label("Print: Actual size / 100%. Disable Fit, Shrink and scaling.",18,58,11);
  label("Use A4 paper. Measure between the CENTERS of the end marks.",18,65,11);
  label("Measure both X and Y in mm. Repeat after any printer or driver change.",18,72,11);
  label("If either differs, do not use that output; check printer settings and reprint.",18,79,11);
  label("Record actual values separately. This sheet does not attest physical scale.",18,86,11);

  doc.lineWidth(mm(.2));
  line(28,110,128,110);
  line(28,107,28,113); line(128,107,128,113);
  label("X = 100.00 mm",62,101,12);
  line(151,115,151,215);
  line(148,115,154,115); line(148,215,154,215);
  label("Y = 100.00 mm",156,160,11);
  doc.rect(mm(38),mm(137),mm(50),mm(50)).stroke();
  label("50.00 x 50.00 mm",42,156,11);
  label("between line centers",42,163,9);
  label("OBSERVED X: __________ mm    OBSERVED Y: __________ mm",18,237,11);
  label("Output / printer: ______________________   Date: _____________",18,246,11);
  label("QA measurement only. No fit, fabric, cutter or production approval.",18,260,11);
  doc.end();
  return result;
}

