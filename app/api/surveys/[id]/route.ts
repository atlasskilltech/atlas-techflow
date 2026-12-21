/**
 * One survey (Managers and Admins).
 *   GET    /api/surveys/[id]                       definition, responses, AI analysis, the open link,
 *                                                  which portal owners have answered (and their response ids)
 *   PUT    /api/surveys/[id] { survey }            save the definition (status included)
 *   DELETE /api/surveys/[id]                       delete it and its responses
 *   DELETE /api/surveys/[id]?response=<id>         delete one response
 */
import type { NextRequest } from "next/server";
import { cleanDef, ownerList, surveyProblem } from "@/lib/survey/def";
import { managedSurvey } from "@/lib/survey/access";
import { deleteResponse, deleteSurvey, listResponses, saveSurvey } from "@/lib/survey/store";
import { responsesOf, surveyLink, surveyToken } from "@/lib/survey/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  try {
    const responses = await listResponses(id);
    const base = (process.env.APP_URL ?? "").trim() || req.nextUrl.origin;
    const owners = ownerList(g.row.def).map((o) => o.email);
    const ownerResponses = responsesOf(id, responses, owners);
    return json({
      ownersAnswered: Object.keys(ownerResponses),
      ownerResponses,
      survey: g.row.def,
      responses,
      analysis: g.row.analysis,
      analysedAt: g.row.analysedAt,
      link: surveyLink(base, surveyToken(id)),
    });
  } catch (err) {
    console.error(`[survey:GET:${id}]`, err);
    return json({ error: "Could not load the survey." }, 500);
  }
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  const body = (await req.json().catch(() => null)) as { survey?: unknown } | null;
  if (!body?.survey || typeof body.survey !== "object") return json({ error: "Nothing to save." }, 400);
  const def = { ...cleanDef(body.survey as object, g.row.def), id, workspace: g.row.def.workspace, updatedAt: new Date().toISOString() };
  if (def.status === "open") {
    const problem = surveyProblem(def);
    if (problem) return json({ error: problem }, 400);
  }
  try {
    await saveSurvey(def);
    return json({ survey: def });
  } catch (err) {
    console.error(`[survey:PUT:${id}]`, err);
    return json({ error: "Could not save the survey." }, 500);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  try {
    const one = (req.nextUrl.searchParams.get("response") ?? "").trim();
    if (one) await deleteResponse(id, one);
    else await deleteSurvey(id);
    return json({ ok: true });
  } catch (err) {
    console.error(`[survey:DELETE:${id}]`, err);
    return json({ error: "Could not delete." }, 500);
  }
}
