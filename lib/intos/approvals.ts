/**
 * IntelligenceOS Approvals for TARA (AGENT_API_SPEC §2d): the request side. SERVER-ONLY.
 * The three routes under /agent-api/actions call these. Everything runs AS the named person
 * (runAs), through decideProposal — TechTrack's one confirm path, with the owner rule and the
 * workspace route's role rules. Nothing here is a new way to save.
 */
import { decideProposal, getProposalRow, listPendingFor } from "@/lib/agent/proposals";
import { wireOf } from "@/lib/agent/proposal-events";
import type { User } from "@/lib/auth/types";
import { runAs } from "./acting";
import { appUrl, guard, json } from "./api";

const ID_RE = /^[A-Za-z0-9_\-:.]{1,120}$/;

/** GET /agent-api/actions/pending */
export async function pendingResponse(req: Request): Promise<Response> {
  const g = await guard(req, { scope: "approve", needUser: true });
  if ("response" in g) return g.response;
  const me = g.user!;
  try {
    const limit = Number(new URL(req.url).searchParams.get("limit")) || 200;
    const rows = await runAs(me.id, () => listPendingFor(me, limit));
    const base = appUrl(req);
    return json({ actions: await Promise.all(rows.map((r) => wireOf(r, base))) });
  } catch (err) {
    console.error("[agent-api:actions] pending", err);
    return json({ error: "TARA's waiting changes can't be read right now." }, 500);
  }
}

/** POST /agent-api/actions/{actionId}/approve | reject, body { note? } */
export async function decideResponse(req: Request, actionId: string, decision: "approve" | "reject"): Promise<Response> {
  const g = await guard(req, { scope: "approve", needUser: true });
  if ("response" in g) return g.response;
  const me: User = g.user!;
  const id = String(actionId ?? "");
  if (!ID_RE.test(id)) return json({ error: "Unknown action." }, 404);
  const body = (await req.json().catch(() => ({}))) as { note?: unknown };
  const note = typeof body?.note === "string" ? body.note.slice(0, 500) : "";
  try {
    const out = await runAs(me.id, () => decideProposal(req, me, id, decision === "approve" ? "confirm" : "cancel", { note }));
    const row = await getProposalRow(id);
    const base = appUrl(req);
    if (!out.ok && !out.decided) return json({ error: out.error, ...(row ? { action: await wireOf(row, base) } : {}) }, out.status);
    if (!row) return json({ error: "Unknown action." }, 404);
    const action = await wireOf(row, base);
    if (decision === "reject") return json({ action });
    // approved: it ran now; a failed save is the decision's outcome, not a refused request
    return json({
      action,
      result: out.ok ? { status: "done", summary: out.note.replace(/^✅\s*/, "") } : { status: "failed", summary: "Approved, but TechTrack could not save it.", error: out.error },
    });
  } catch (err) {
    console.error("[agent-api:actions] decide", err);
    return json({ error: "The decision could not be taken right now." }, 500);
  }
}
