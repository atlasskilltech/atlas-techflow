/**
 * Changes TARA prepared by herself (a mission's), waiting for her owner (Agent Autonomy Standard v1).
 *   GET  — { waiting: [...], recent: [...] }
 *   POST — { id, decision: "confirm" | "cancel", note? } — the owner, backup or a Super Admin. A confirmed
 *          change goes through POST /api/workspace/[id] as the person who approved it.
 */
import type { NextRequest } from "next/server";
import { ownerOrSuperAdmin, json } from "@/lib/agent/owner-access";
import { decideProposal, listProposals } from "@/lib/agent/proposals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const g = await ownerOrSuperAdmin();
  if ("response" in g) return g.response;
  try {
    const [waiting, recent] = await Promise.all([listProposals({ status: "waiting", limit: 50 }), listProposals({ status: "recent", limit: 30 })]);
    return json({ waiting, recent });
  } catch (err) {
    console.error("[agent:proposals] list", err);
    return json({ error: "The proposals can't be read right now." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const g = await ownerOrSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await req.json().catch(() => ({}))) as { id?: unknown; decision?: unknown; note?: unknown };
  const id = typeof body.id === "string" ? body.id : "";
  const decision = body.decision === "confirm" ? "confirm" : body.decision === "cancel" ? "cancel" : null;
  if (!id || !decision) return json({ error: "Send { id, decision: confirm | cancel }." }, 400);
  const out = await decideProposal(req, g.me, id, decision, { note: typeof body.note === "string" ? body.note : null });
  if (!out.ok) return json({ error: out.error }, out.status);
  return json(out);
}
