/**
 * POST /agent-api/email-blocklist — IntelligenceOS pushes the ATLAS email block list
 * (Email Log & Block List contract v1, manifest `emailBlocklist.push`).
 * Body { version, blocked: [{ email, reason, by, at }] } REPLACES TechTrack's list;
 * it applies to every e-mail at once. Auth: the IntelligenceOS project key.
 * Answers { ok: true, count }.
 */
import type { NextRequest } from "next/server";
import { guard, json } from "@/lib/intos/api";
import { normalizeBlocklist, replaceBlocklist } from "@/lib/email/blocklist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const g = await guard(req, { needUser: false });
  if ("response" in g) return g.response;
  const list = normalizeBlocklist(await req.json().catch(() => null));
  if (!list) return json({ error: "Body must be { version, blocked: [{ email, reason, by, at }] }." }, 400);
  try {
    const count = await replaceBlocklist(list, `intos-key:${g.key.name}`);
    return json({ ok: true, count });
  } catch (err) {
    console.error("[agent-api:email-blocklist]", err);
    return json({ error: "The block list could not be saved right now." }, 500);
  }
}
