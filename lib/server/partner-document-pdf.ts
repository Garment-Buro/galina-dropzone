import { once } from "node:events";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import type { PartnerProfile } from "@/lib/contracts";
import { documents, formatDocumentDate, getDocumentText, getProfileDocuments } from "@/lib/partner-documents";
import { database } from "./db";
import { RequestError } from "@/lib/server/errors";

const regular = join(process.cwd(), "assets/fonts/PTSans-Regular.ttf");
const bold = join(process.cwd(), "assets/fonts/PTSans-Bold.ttf");
const ink = "#171717";
const muted = "#646462";
const border = "#dededb";

export async function downloadPartnerDocument(partner: PartnerProfile, id: string) {
  const entry = getProfileDocuments(partner).find((document) => document.id === id);
  if (!entry?.acceptedAt) throw new RequestError("Принятый документ не найден.", 404);

  const record = partner.verificationMethod === "fns" ? database().prepare(`
    SELECT r.documents, s.challenge_id, s.phone FROM partner_signatures s
    JOIN partner_signature_records r USING (challenge_id)
    WHERE s.partner_id = ? AND s.accepted_at = ?
  `).get(partner.identityId, entry.acceptedAt.slice(0, -1).replace("T", " ")) : undefined;
  const copy = record ? JSON.parse(String(record.documents))[entry.id] : undefined;
  const title = copy?.title ?? documents[entry.id].title;
  const text = copy?.text ?? getDocumentText(entry.id, !partner.email);
  const partnerLabel = partner.name ?? partner.email ?? "—";
  const margin = 54;
  const pdf = new PDFDocument({
    size: "A4",
    margin,
    lang: "ru-RU",
    info: { Title: title, Author: "Ателье Коллаба", Subject: partner.verificationMethod === "fns" ? title : "Принятый демо-документ Galina DropZone" },
  });
  const chunks: Buffer[] = [];
  pdf.on("data", (chunk: Buffer) => chunks.push(chunk));

  const contentWidth = pdf.page.width - margin * 2;
  pdf.font(bold).fontSize(10).fillColor(ink).text("АТЕЛЬЕ КОЛЛАБА", { characterSpacing: .8 });
  const headerRule = pdf.y + 12;
  pdf.moveTo(margin, headerRule).lineTo(margin + contentWidth, headerRule).strokeColor(border).stroke();
  pdf.fontSize(28).text(title, margin, headerRule + 22, { width: contentWidth });

  const summaryY = pdf.y + 19;
  const dateColumn = margin + 16;
  const nameColumn = margin + contentWidth / 2 + 16;
  const columnWidth = contentWidth / 2 - 32;
  pdf.font(bold).fontSize(14);
  const summaryHeight = Math.max(68, 44 + pdf.heightOfString(partnerLabel, { width: columnWidth }));
  pdf.rect(margin, summaryY, contentWidth, summaryHeight).fillAndStroke("#f4f4f1", border);
  pdf.font(regular).fontSize(10).fillColor(muted);
  pdf.text("Дата принятия", dateColumn, summaryY + 13, { width: columnWidth });
  pdf.text("Партнёр", nameColumn, summaryY + 13, { width: columnWidth });
  pdf.font(bold).fontSize(14).fillColor(ink);
  pdf.text(formatDocumentDate(entry.acceptedAt), dateColumn, summaryY + 31, { width: columnWidth });
  pdf.text(partnerLabel, nameColumn, summaryY + 31, { width: columnWidth });

  pdf.font(regular).fontSize(12).text(text, margin, summaryY + summaryHeight + 23, { width: contentWidth, lineGap: 4 });
  if (record) {
    pdf.moveDown().fontSize(10).text("Подписано по СМС на номер •••• " + String(record.phone).slice(-4));
    pdf.text("Подтверждение: " + record.challenge_id);
  }
  if (entry.id === "parentalConsent") {
    pdf.moveDown(.6).text("Согласие зафиксировано при активации тестового профиля.", { width: contentWidth });
  }
  const footerRule = pdf.y + 22;
  pdf.moveTo(margin, footerRule).lineTo(margin + contentWidth, footerRule).strokeColor(border).stroke();
  pdf.fontSize(10).fillColor(muted).text(partner.verificationMethod === "fns" ? "Ателье Коллаба" : "Демонстрационный документ Galina DropZone", margin, footerRule + 11);

  const done = once(pdf, "end");
  pdf.end();
  await done;
  return new Response(new Uint8Array(Buffer.concat(chunks)), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${entry.id}.pdf"; filename*=UTF-8''${encodeURIComponent(title + ".pdf")}`,
    },
  });
}
