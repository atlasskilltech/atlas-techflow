/**
 * Signed webhooks between TechTrack and the Procurement app (Support Tickets).
 * SERVER-ONLY. Pure, exported for tests.
 *
 * Both directions sign the raw JSON body: HMAC-SHA256 of "<timestamp>.<raw body>" with
 * the shared secret (PROCUREMENT_SYNC_SECRET here = TECHTRACK_SYNC_SECRET in Procurement),
 * sent as  X-Atlas-Timestamp: <ms>  and  X-Atlas-Signature: sha256=<hex>.
 * A request older than 10 minutes is refused (replay guard).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const MAX_SKEW_MS = 10 * 60 * 1000;

export function sign(raw: string, timestamp: string, secret: string): string {
  return "sha256=" + createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex");
}

export function verify(
  raw: string,
  timestamp: string | null,
  signature: string | null,
  secret: string,
  now = Date.now(),
): boolean {
  if (!secret || !raw || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > MAX_SKEW_MS) return false;
  const want = Buffer.from(sign(raw, timestamp, secret));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}
