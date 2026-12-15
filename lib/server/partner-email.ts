import { createTransport } from "nodemailer";
import { RequestError } from "./errors";

const unavailableMessage = "Отправка кодов сейчас недоступна. Попробуйте позже.";

export function partnerEmailCodeSecret() {
  const secret = process.env.DROPZONE_EMAIL_CODE_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new RequestError(unavailableMessage, 503);
  return secret;
}

export function createPartnerEmailTransport() {
  try {
    const url = new URL(process.env.DROPZONE_SMTP_URL ?? "");
    const secure = url.protocol === "smtps:";
    const user = decodeURIComponent(url.username);
    const pass = decodeURIComponent(url.password);
    if ((!secure && url.protocol !== "smtp:") || !url.hostname || !user || !pass ||
      !/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(user) ||
      (url.pathname !== "" && url.pathname !== "/") || url.search || url.hash) {
      throw new Error("Invalid SMTP configuration");
    }

    return {
      from: { name: "Ателье Коллаба", address: user },
      transport: createTransport({
        host: url.hostname,
        port: url.port ? Number(url.port) : secure ? 465 : 587,
        secure,
        requireTLS: !secure,
        auth: { user, pass },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
        dnsTimeout: 5000,
      }),
    };
  } catch {
    throw new RequestError(unavailableMessage, 503);
  }
}

export async function sendPartnerSignInCode(email: string, code: string) {
  const { from, transport } = createPartnerEmailTransport();
  try {
    await transport.sendMail({
      from,
      to: { name: "", address: email },
      subject: "Код для входа в Ателье Коллаба",
      text: `Ваш код для входа: ${code}\n\nЕсли вы не запрашивали код, просто проигнорируйте письмо.`,
    });
  } catch {
    throw new RequestError(unavailableMessage, 503);
  }
}
