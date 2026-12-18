/**
 * GET /agent-api/activity — tara_activity. An Admin sees the org view; anyone
 * else only their own activity (scope "own").
 */
import type { NextRequest } from "next/server";
import { guard, json } from "@/lib/intos/api";
import { summarize } from "@/lib/intos/activity";
import { isAdmin } from "@/lib/auth/roles";
import { getAgentOwner } from "@/lib/agent/owner-store";
import { publicPerson } from "@/lib/agent/owner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = await guard(req, { scope: "read", needUser: true });
  if ("response" in g) return g.response;
  const me = g.user!;
  const q = new URL(req.url).searchParams;
  try {
    const [out, owner] = await Promise.all([
      summarize({ userId: isAdmin(me.role) ? null : me.id, since: q.get("since"), limit: Number(q.get("limit")) || 30 }),
      getAgentOwner(),
    ]);
    // who approves what TARA does by herself (name and email only)
    return json({ ...out, status: { ...out.status, owner: publicPerson(owner.owner) } });
  } catch (err) {
    console.error("[agent-api:activity]", err);
    return json({ error: "TARA's activity can't be read right now." }, 500);
  }
}
