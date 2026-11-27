import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const keyLength = 32;
const cost = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const fallbackSalt = randomBytes(24).toString("base64url");

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, cost, (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPartnerPassword(password: string) {
  const salt = randomBytes(24).toString("base64url");
  const key = await derive(password, salt);
  return `scrypt-v1$${salt}$${key.toString("base64url")}`;
}

export async function verifyPartnerPassword(password: string, stored?: string) {
  const [version, salt, encodedKey] = stored?.split("$") ?? [];
  const expected = Buffer.from(encodedKey ?? "", "base64url");
  const usable = version === "scrypt-v1" && Boolean(salt) && expected.length === keyLength;
  const actual = await derive(password, usable ? salt : fallbackSalt);
  const matches = timingSafeEqual(actual, usable ? expected : Buffer.alloc(keyLength));
  return usable && matches;
}
