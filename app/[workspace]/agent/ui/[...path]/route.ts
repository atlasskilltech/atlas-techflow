/**
 * /<team type>/agent/ui/… — TARA's agent page contract (atlas-agent-ui, IntelligenceOS
 * docs/AGENT_UI_KIT.md). The page next door (/<team type>/agent) mounts the kit with this base.
 * The portal's own session decides who the person is; lib/agent/page/adapter.ts maps every
 * endpoint onto TARA's existing engine, stores and permission rules.
 */
import type { NextRequest } from "next/server";
import { handle } from "@/lib/agent/page/adapter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// an answer runs TARA's turn (45 s budget, lib/agent/agent.ts)
export const maxDuration = 60;

type Ctx = { params: Promise<{ workspace: string; path: string[] }> };

async function run(req: NextRequest, ctx: Ctx) {
  const { workspace, path } = await ctx.params;
  return handle(req, workspace, path ?? []);
}

export const GET = run;
export const POST = run;
export const PUT = run;
export const PATCH = run;
export const DELETE = run;
