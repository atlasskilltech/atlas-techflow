/**
 * Password hashing using Node's built-in scrypt — no external dependency.
 * Stored format: `scrypt$<saltHex>$<hashHex>`. SERVER-ONLY.
 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, KEYLEN).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, salt, KEYLEN);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Generate a readable, reasonably strong temporary password. */
export function generatePassword(): string {
  // ~13 url-safe chars; avoid ambiguous leading/trailing characters.
  return randomBytes(10).toString("base64url");
}
