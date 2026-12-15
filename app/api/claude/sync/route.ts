import { claudeUser, str } from "@/lib/claude/access";
import { syncClaude } from "@/lib/claude/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** POST { accountId? } — pull from GitHub / Anthropic now (every enabled account when none is named). */
export async function POST(req: Request) {
  const me = await claudeUser("projects");
  if (me instanceof Response) return me;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const results = await syncClaude(str(b.accountId, 64) || undefined);
  return Response.json({ results, ok: results.every((r) => r.ok) });
}
