/**
 * POST /api/inbound/portal/[source] — a connected portal (crm, career, international, hr,
 * dashboard) posts every change to one of its support tickets here, straight away
 * (contract v2, docs/TECHTRACK_PORTAL_SYNC.md). Server-to-server, no session: the body is
 * signed with the secret TechTrack gave that portal (POST {base}/techtrack/connect).
 */
import { verify } from "@/lib/procurement/sign";
import { applyInbound, callbackSecret, InboundError } from "@/lib/portalsync/sync";
import { isPortalSource } from "@/lib/portalsync/map";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: Request, ctx: { params: Promise<{ source: string }> }) {
  const { source } = await ctx.params;
  if (!isPortalSource(source)) return json({ ok: false, error: "Unknown portal" }, 404);
  const raw = await req.text();
  if (raw.length > 5 * 1024 * 1024) return json({ ok: false, error: "Too large" }, 413);
  const secret = await callbackSecret(source).catch(() => "");
  if (!secret) return json({ ok: false, error: "This portal is not registered with TechTrack" }, 503);
  if (!verify(raw, req.headers.get("x-atlas-timestamp"), req.headers.get("x-atlas-signature"), secret)) {
    return json({ ok: false, error: "Bad signature" }, 401);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }
  try {
    return json(await applyInbound(source, payload));
  } catch (err) {
    if (err instanceof InboundError) return json({ ok: false, error: err.message }, err.status);
    console.error(`[portal-sync:inbound:${source}]`, err);
    return json({ ok: false, error: "Could not apply the change" }, 500);
  }
}
