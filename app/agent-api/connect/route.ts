/**
 * POST /agent-api/connect — IntelligenceOS registers where TechTrack sends its signed
 * events (manifest `events.register`). Body { callbackUrl, webhookSecret, platformName }.
 * Auth: the IntelligenceOS project key (no person needed). Answers { ok: true, events }.
 */
import type { NextRequest } from "next/server";
import { guard, json } from "@/lib/intos/api";
import { EVENTS, saveConnection } from "@/lib/intos/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const g = await guard(req, { needUser: false });
  if ("response" in g) return g.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "Body must be JSON." }, 400);
  try {
    const r = await saveConnection({ callbackUrl: body.callbackUrl, webhookSecret: body.webhookSecret, platformName: body.platformName }, `intos-key:${g.key.name}`);
    if (!r.ok) return json({ error: r.error }, 400);
    return json({ ok: true, events: [...EVENTS] });
  } catch (err) {
    console.error("[agent-api:connect]", err);
    return json({ error: "The connection could not be saved right now." }, 500);
  }
}
