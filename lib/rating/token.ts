/**
 * Signed links for the requester rating page (/rate/<token>). The token names
 * the team type and the log entry and expires; it is signed with AUTH_SECRET
 * (HMAC-SHA256), so nobody can rate an entry they were not sent. SERVER-ONLY.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { authSecret } from "@/lib/auth/secret";

/** How long a rating link works. */
export const RATING_LINK_DAYS = 30;

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function sign(payload: string, secret: string): string {
  return createHmac("sha256", `techtrack-rating:${secret}`).update(payload).digest("base64url").slice(0, 32);
}

export function ratingToken(workspace: string, recordId: string, now: Date = new Date(), secret: string = authSecret()): string {
  const exp = Math.floor(now.getTime() / 1000) + RATING_LINK_DAYS * 86_400;
  const payload = b64(JSON.stringify([workspace, recordId, exp]));
  return `${payload}.${sign(payload, secret)}`;
}

/** The entry a token names, or null if it is forged, broken or expired. */
export function verifyRatingToken(
  token: string,
  now: Date = new Date(),
  secret: string = authSecret(),
): { workspace: string; recordId: string } | null {
  const [payload, sig] = String(token ?? "").split(".");
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload, secret));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const [workspace, recordId, exp] = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as [string, string, number];
    if (typeof workspace !== "string" || typeof recordId !== "string" || typeof exp !== "number") return null;
    if (exp * 1000 < now.getTime()) return null;
    return { workspace, recordId };
  } catch {
    return null;
  }
}
