/** POST /api/surveys/[id]/analyse — AI analysis of the written remarks with the numbers; saved with the survey. */
import { AiError } from "@/lib/agent/openai";
import { managedSurvey } from "@/lib/survey/access";
import { aiInsights } from "@/lib/survey/ai";
import { listResponses, saveAnalysis } from "@/lib/survey/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  try {
    const responses = await listResponses(id);
    if (!responses.length) return json({ error: "There are no responses to analyse yet." }, 400);
    const analysis = await aiInsights(g.row.def, responses);
    const analysedAt = await saveAnalysis(id, analysis);
    return json({ analysis, analysedAt });
  } catch (err) {
    if (err instanceof AiError) return json({ error: err.message }, err.status);
    console.error(`[survey:analyse:${id}]`, err);
    return json({ error: "Could not analyse the survey." }, 500);
  }
}
