/**
 * POST /api/inbound/procurement — the Procurement app pushes a Support Ticket here once it is
 * assigned, and again on every status / assignee / comment change. Server-to-server, no
 * session: the body must be signed with PROCUREMENT_SYNC_SECRET (lib/procurement/sign.ts).
 * Answers { ok, workItemId } so Procurement can link the ticket to the Work Item.
 * { type: "ping" } (Procurement's connection Test) answers { ok, pong, platform } and changes nothing.
 */
import { applyInbound, InboundError, platformName, procurementSyncEnabled, syncSecret } from "@/lib/procurement/sync";
import { verify } from "@/lib/procurement/sign";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: Request) {
  if (!procurementSyncEnabled()) return json({ ok: false, error: "Procurement sync is not configured" }, 503);
  const raw = await req.text();
  if (raw.length > 2 * 1024 * 1024) return json({ ok: false, error: "Too large" }, 413);
  if (!verify(raw, req.headers.get("x-atlas-timestamp"), req.headers.get("x-atlas-signature"), syncSecret())) {
    return json({ ok: false, error: "Bad signature" }, 401);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }
  // Procurement's Settings → Connections "Test": a signed ping. Reaching here proves the address
  // and the shared secret are right; nothing is created.
  if (payload && typeof payload === "object" && (payload as { type?: unknown }).type === "ping") {
    return json({ ok: true, pong: true, platform: platformName() });
  }
  try {
    return json(await applyInbound(payload));
  } catch (err) {
    if (err instanceof InboundError) return json({ ok: false, error: err.message }, err.status);
    console.error("[procurement-sync:inbound]", err);
    return json({ ok: false, error: "Could not apply the change" }, 500);
  }
}
