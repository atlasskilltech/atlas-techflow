/**
 * POST { workItem, remarks?, platform?, workType?, status? } → { text }
 * Drafts the Remarks of a work item. Nothing is saved: the text goes into the open form.
 * Anyone who can open the team type.
 */
import { AiError, completeJson } from "@/lib/agent/openai";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { resolveConfig } from "@/lib/db/team-types";
import { normalizeRemarks, remarksInput, remarksPrompt } from "@/lib/log/remarks-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (!(await resolveConfig(id))) return json({ error: "Unknown team type" }, 404);
  if (!canOpenWorkspace(me, id)) return json({ error: "You can only open your own team's data." }, 403);
  const input = remarksInput(await req.json().catch(() => null));
  if (!input.workItem) return json({ error: "Enter the work item title first." }, 400);
  try {
    const { system, user } = remarksPrompt(input);
    const raw = await completeJson(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      30_000,
    );
    const text = normalizeRemarks(raw, input);
    return text ? json({ text }) : json({ error: "The AI could not write remarks from this title. Add a few words about the work and try again." }, 502);
  } catch (err) {
    if (err instanceof AiError) return json({ error: err.message }, err.status);
    console.error("[log:remarks]", err);
    return json({ error: "Could not write the remarks." }, 500);
  }
}
