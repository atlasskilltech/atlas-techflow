/**
 * Stakeholder surveys of the portals (Managers and Admins).
 *   GET  /api/surveys?workspace=…   the team type's surveys, each with its headline numbers
 *   POST /api/surveys { workspace }  a new survey with the suggested portals and questions
 */
import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { resolveConfig } from "@/lib/db/team-types";
import { getHrDirectory } from "@/lib/hr/directory";
import { newSurvey, ownerList } from "@/lib/survey/def";
import { summarizeSurvey } from "@/lib/survey/analysis";
import { surveyManager } from "@/lib/survey/access";
import { listResponses, listSurveys, saveSurvey } from "@/lib/survey/store";
import { responsesOf } from "@/lib/survey/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function GET(req: NextRequest) {
  const ws = (req.nextUrl.searchParams.get("workspace") ?? "").trim();
  if (!(await resolveConfig(ws))) return json({ error: "Unknown team type" }, 404);
  const g = await surveyManager(ws);
  if ("error" in g) return g.error;
  try {
    const rows = await listSurveys(ws);
    const surveys = await Promise.all(
      rows.map(async (r) => {
        const responses = r.responses ? await listResponses(r.def.id).catch(() => []) : [];
        const owners = ownerList(r.def).map((o) => o.email);
        const answered = Object.keys(responsesOf(r.def.id, responses, owners)).length;
        return { def: r.def, responses: r.responses, analysedAt: r.analysedAt, summary: summarizeSurvey(r.def, responses, answered) };
      }),
    );
    return json({ surveys });
  } catch (err) {
    console.error("[surveys:GET]", err);
    return json({ error: "Could not load the surveys." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { workspace?: unknown } | null;
  const ws = String(body?.workspace ?? "").trim();
  if (!(await resolveConfig(ws))) return json({ error: "Unknown team type" }, 404);
  const g = await surveyManager(ws);
  if ("error" in g) return g.error;
  try {
    const dir = await getHrDirectory().catch(() => null);
    const def = newSurvey({ id: `sv_${randomUUID().slice(0, 12)}`, workspace: ws, createdBy: g.me.name || g.me.email, departments: dir?.departments ?? [] });
    await saveSurvey(def);
    return json({ survey: def });
  } catch (err) {
    console.error("[surveys:POST]", err);
    return json({ error: "Could not create the survey." }, 500);
  }
}
