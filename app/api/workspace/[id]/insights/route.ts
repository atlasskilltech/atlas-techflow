/**
 * TARA's brief on the Productivity Matrix for one period.
 *   GET  ?start&end                  — the saved brief
 *   POST { start, end, force? }      — write it (reused while the numbers have not changed)
 * Admins and Managers: the team and everyone. A Standard User: only their own part, like reviews.
 */
import { AiError } from "@/lib/agent/openai";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { resolveConfig } from "@/lib/db/team-types";
import { memberByEmail } from "@/lib/db/workspace";
import { readBrief, writeBrief, type PeriodKey } from "@/lib/kpi/insights-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
type Ctx = { params: Promise<{ id: string }> };

function periodOf(start: unknown, end: unknown): PeriodKey | null {
  const ok = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
  return ok(start) && ok(end) && start <= end ? { start, end } : null;
}

async function open(ctx: Ctx) {
  const { id } = await ctx.params;
  const me = await currentUser();
  if (!me) return { error: json({ error: "Unauthorized" }, 401) };
  const config = await resolveConfig(id);
  if (!config) return { error: json({ error: "Unknown team type" }, 404) };
  if (!canOpenWorkspace(me, id)) return { error: json({ error: "You can only open your own team's data." }, 403) };
  if (can(me.role, "editLogs")) return { me, config, memberId: undefined };
  const mine = await memberByEmail(id, me.email);
  if (!mine) return { error: json({ error: "You're not on the roster yet. Ask an admin to add you." }, 403) };
  return { me, config, memberId: mine.id };
}

function failed(err: unknown, what: string) {
  if (err instanceof AiError) return json({ error: err.message }, err.status);
  console.error(`[matrix:brief:${what}]`, err);
  return json({ error: "Could not prepare the brief." }, 500);
}

export async function GET(req: Request, ctx: Ctx) {
  const o = await open(ctx);
  if ("error" in o) return o.error;
  const q = new URL(req.url).searchParams;
  const period = periodOf(q.get("start"), q.get("end"));
  if (!period) return json({ error: "Choose a valid period." }, 400);
  try {
    return json(await readBrief(o.config, period, o.memberId));
  } catch (err) {
    return failed(err, "read");
  }
}

export async function POST(req: Request, ctx: Ctx) {
  const o = await open(ctx);
  if ("error" in o) return o.error;
  const body = ((await req.json().catch(() => null)) ?? {}) as { start?: unknown; end?: unknown; force?: unknown };
  const period = periodOf(body.start, body.end);
  if (!period) return json({ error: "Choose a valid period." }, 400);
  try {
    // only managers can ask for a rewrite of unchanged numbers
    return json(await writeBrief(o.config, period, o.me.name, { memberId: o.memberId, force: body.force === true && !o.memberId }));
  } catch (err) {
    return failed(err, "write");
  }
}
