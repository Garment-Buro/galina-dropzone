export async function sendSigningSms(phone: string, code: string, payout = false) {
  const { SMSAERO_EMAIL: email, SMSAERO_API_KEY: key, SMSAERO_SIGN: sign } = process.env;
  if (!email || !key) throw new Error("SMS Aero is not configured");
  const response = await fetch("https://gate.smsaero.ru/v2/sms/send", {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(email + ":" + key).toString("base64") },
    body: new URLSearchParams({
      number: phone.slice(1), sign: sign || "SMS Aero",
      text: (payout ? "Garment Buro: код изменения реквизитов " : "Garment Buro: код подписи договора ") + code + ". Никому не сообщайте.",
    }),
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok || result?.success !== true || !result.data?.id) throw new Error("SMS Aero rejected message");
}
