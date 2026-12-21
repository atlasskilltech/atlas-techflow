/**
 * POST /api/survey — a stakeholder's answers, from the survey link. No sign-in:
 * the signed link is the permission. An invitation link (it names the person)
 * keeps one response per person; answering again replaces it. A portal owner's
 * answers are kept to the portal(s) they own.
 */
import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { cleanResponse } from "@/lib/survey/def";
import { getSurvey, saveResponse } from "@/lib/survey/store";
import { inviteResponseId, verifySurveyToken } from "@/lib/survey/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const target = verifySurveyToken(String(body?.token ?? ""));
  if (!target) return json({ error: "This survey link is not valid." }, 400);
  try {
    const row = await getSurvey(target.surveyId);
    if (!row) return json({ error: "This survey no longer exists." }, 404);
    if (row.def.status !== "open") return json({ error: "This survey is not taking answers right now." }, 400);
    const raw = (body ?? {}) as Parameters<typeof cleanResponse>[1];
    if (target.email && !row.def.anonymous) raw.respondent = { ...(raw.respondent ?? {}), email: target.email };
    // a portal owner rates their own portal(s) only: the invitation's e-mail decides, else the one typed
    const out = cleanResponse(row.def, raw, target.email);
    if ("error" in out) return json({ error: out.error }, 400);
    await saveResponse({
      ...out.response,
      id: target.email ? inviteResponseId(target.surveyId, target.email) : `rs_${randomUUID().slice(0, 16)}`,
      surveyId: target.surveyId,
      submittedAt: new Date().toISOString(),
    });
    return json({ ok: true });
  } catch (err) {
    console.error("[survey:submit]", err);
    return json({ error: "Could not save your answers. Please try again." }, 500);
  }
}
