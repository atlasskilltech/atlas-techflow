/**
 * GET /api/surveys/[id]/links (Managers and Admins) — the survey's open link and
 * every portal owner's personal link (it fills their details from HRMS and keeps
 * them to their own portals), with whether they have answered. For the Share
 * tab's Export, so links can be sent on WhatsApp / Teams as well as by e-mail.
 */
import type { NextRequest } from "next/server";
import { ownerList } from "@/lib/survey/def";
import { managedSurvey } from "@/lib/survey/access";
import { listResponses } from "@/lib/survey/store";
import { responsesOf, surveyLink, surveyToken } from "@/lib/survey/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  try {
    const base = (process.env.APP_URL ?? "").trim() || req.nextUrl.origin;
    const owners = ownerList(g.row.def);
    const answered = responsesOf(id, await listResponses(id), owners.map((o) => o.email));
    return Response.json({
      link: surveyLink(base, surveyToken(id)),
      owners: owners.map((o) => ({ ...o, answered: !!answered[o.email], link: surveyLink(base, surveyToken(id, o.email)) })),
    });
  } catch (err) {
    console.error(`[survey:links:${id}]`, err);
    return Response.json({ error: "Could not make the links." }, { status: 500 });
  }
}
