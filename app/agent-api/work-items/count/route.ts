/** GET /agent-api/work-items/count — count_work_items, as the named person (TARA's count_entries tool). */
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
  const out = await runReadTool(me, q.get("teamType") ?? me.workspace ?? null, "count_entries", {
    workspace: q.get("teamType") ?? undefined,
    log_key: q.get("log") ?? undefined,
    group_by: q.get("groupBy") ?? undefined,
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
  });
  const err = (out as { error?: string }).error;
  return json(out, err ? 400 : 200);
}
