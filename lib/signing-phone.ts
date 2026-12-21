export function signingPhone(value: string) {
  if (!/^[+]?[\d ().-]+$/.test(value.trim())) return "";
  let digits = value.replace(/\D/g, "");
  if (!value.trim().startsWith("+")) {
    if (digits.length === 10) digits = "7" + digits;
    else if (/^8\d{10}$/.test(digits)) digits = "7" + digits.slice(1);
  }
  return /^(?:7\d{10}|[1-689]\d{9,14})$/.test(digits) ? "+" + digits : "";
}
