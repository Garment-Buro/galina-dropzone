import { join } from "node:path";
import type { SendMailOptions } from "nodemailer";
import { routes, type OrderEvent } from "@/lib/contracts";
import { customerOrderEvent, customerOrderShortNumber } from "@/lib/customer-orders";

export type EmailContent = { subject: string; text: string; html: string; attachments: SendMailOptions["attachments"] };

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

// Keep the layout usable without remote images, web fonts or a <style> block.
const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const font = "font-family:Inter,'Helvetica Neue',Arial,sans-serif";
const wordmark = `${font};font-size:18px;line-height:24px;letter-spacing:-0.5px;font-weight:700;color:#171717`;
const heading = `margin:0;${font};font-size:26px;line-height:30px;letter-spacing:-1px;font-weight:800;color:#111111;text-wrap:balance`;
const hint = `${font};font-size:15px;line-height:21px;color:#565553;text-wrap:balance`;

function action(label: string, url: string) {
  return `<table ${table} width="100%" align="center" style="max-width:352px">
    <tr><td align="center" style="padding-top:22px">
      <table ${table} width="100%">
        <tr><td align="center" bgcolor="#171717" style="border-radius:10px;mso-padding-alt:13px 10px">
          <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:block;padding:13px 10px;${font};font-size:15px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none">${label}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>`;
}

function inlineImage(name: string) {
  const filename = name + ".png";
  return {
    filename, cid: name + "@atelier-collaba", path: join(process.cwd(), "public", "mail", filename),
    contentType: "image/png", contentDisposition: "inline" as const,
  };
}

function layout(graphic: "mail" | "cart", subject: string, content: string, footer: string) {
  const wave = inlineImage(graphic + "-wave");
  const html = `<!doctype html>
<html lang="ru" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <meta name="x-apple-disable-message-reformatting">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#eeeeef">
  <table ${table} width="100%" bgcolor="#eeeeef" style="width:100%;table-layout:fixed">
    <tr><td align="center" style="padding:28px 12px">
      <!--[if mso]><table ${table} width="496" align="center"><tr><td><![endif]-->
      <table ${table} align="center" width="100%" style="width:100%;max-width:496px;table-layout:fixed">
        <tr><td align="center" style="padding-bottom:24px">
          <table ${table} align="center">
            <tr>
              <td style="${wordmark}">АТЕЛЬЕ</td>
              <td valign="middle" style="padding:0 6px">
                <table ${table} width="32" aria-hidden="true">
                  <tr><td height="8" bgcolor="#ff961d" style="height:8px;font-size:1px;line-height:8px">&nbsp;</td></tr>
                </table>
              </td>
              <td style="${wordmark}">КОЛЛАБА</td>
            </tr>
          </table>
        </td></tr>
        <tr><td align="center" bgcolor="#f7f6f4" style="padding:16px 0 26px;border-radius:27px">
          <table ${table} width="100%" style="table-layout:fixed">
            <tr><td align="center">
              <img src="cid:${wave.cid}" width="496" border="0" alt="" style="display:block;width:100%;max-width:496px;height:auto">
            </td></tr>
            <tr><td align="center" style="padding:12px 20px 0;${font};color:#111111;overflow-wrap:anywhere;word-break:break-word">
              ${content}
            </td></tr>
          </table>
        </td></tr>
        <tr><td align="center" style="padding:18px 12px 0;${font};font-size:14px;line-height:20px;color:#565553;text-wrap:balance">
          ${footer}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
  return { html, attachments: [wave] };
}

export function signInEmail(code: string): EmailContent {
  const subject = "Код для входа в Ателье Коллаба";
  const label = "Ваш код для входа:";
  const note = "Если вы не запрашивали код, просто проигнорируйте письмо.";
  // AutoFill and copying need a single text run, including any leading zeroes.
  return {
    subject,
    text: `${label} ${code}\n\n${note}`,
    ...layout("mail", subject, `
      <h1 style="${heading}">${label}</h1>
      <p style="margin:16px 0 0;padding-left:5px"><strong dir="ltr" style="font-family:'IBM Plex Mono','Courier New',monospace;font-size:36px;line-height:44px;letter-spacing:5px;color:#111111;white-space:nowrap;-webkit-user-select:all;user-select:all">${escapeHtml(code)}</strong></p>
      <p style="margin:12px 0 0;${hint}">Выделите цифры, чтобы скопировать код.</p>`, note),
  };
}

export function orderEmail(origin: URL, orderId: string, event: OrderEvent): EmailContent {
  const { title, detail } = customerOrderEvent(event);
  const number = customerOrderShortNumber(orderId);
  const subject = title + " · №" + number;
  const orderUrl = origin.origin + routes.customerOrder(orderId);
  const settingsUrl = origin.origin + routes.customerProfile("notifications");
  return {
    subject,
    text: [
      "Заказ №" + number + " · " + title, detail,
      "Открыть заказ в кабинете\n" + orderUrl,
      "Настроить уведомления\n" + settingsUrl,
    ].filter(Boolean).join("\n\n"),
    ...layout("cart", subject, `
      <h1 style="${heading}">${escapeHtml(title)}</h1>
      <p style="margin:10px 0 0;${hint}">Заказ №${escapeHtml(number)}</p>
      ${detail ? `<p style="margin:2px 0 0;${hint}">${escapeHtml(detail)}</p>` : ""}
      ${action("Открыть заказ в кабинете", orderUrl)}`,
      `<a href="${escapeHtml(settingsUrl)}" style="color:#565553;text-decoration:underline">Настроить уведомления</a>`),
  };
}
