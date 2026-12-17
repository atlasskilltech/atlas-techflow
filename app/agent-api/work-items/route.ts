/** GET /agent-api/work-items — search_work_items, as the named person (TARA's own search_entries tool). */
import type { NextRequest } from "next/server";
import { guard, json } from "@/lib/intos/api";
import { runReadTool } from "@/lib/agent/agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = await guard(req, { scope: "read", needUser: true });
  if ("response" in g) return g.response;
  const me = g.user!;
  const q = new URL(req.url).searchParams;
  const out = await runReadTool(me, q.get("teamType") ?? me.workspace ?? null, "search_entries", {
    workspace: q.get("teamType") ?? undefined,
    log_key: q.get("log") ?? undefined,
    text: q.get("text") ?? undefined,
    status: q.get("status") ?? undefined,
    person: q.get("person") ?? undefined,
    mine: q.get("mine") === "true",
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
    limit: Number(q.get("limit")) || 20,
  });
  const err = (out as { error?: string }).error;
  return json(out, err ? 400 : 200);
}
