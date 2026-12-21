/** Who may run surveys: Managers and Admins of the team type (as for KPI Targets). SERVER-ONLY. */
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth";
import type { User } from "@/lib/auth/types";
import { getSurvey, type SurveyRow } from "./store";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function surveyManager(workspace: string): Promise<{ me: User } | { error: Response }> {
  const me = await currentUser();
  if (!me) return { error: json({ error: "Unauthorized" }, 401) };
  if (!canOpenWorkspace(me, workspace)) return { error: json({ error: "You can only open your own team's surveys." }, 403) };
  if (!can(me.role, "editTargets")) return { error: json({ error: "Only Managers and Admins can run surveys." }, 403) };
  return { me };
}

/** The survey, if the signed-in person may manage it. */
export async function managedSurvey(id: string): Promise<{ me: User; row: SurveyRow } | { error: Response }> {
  const row = await getSurvey(id).catch(() => null);
  if (!row) return { error: json({ error: "Survey not found." }, 404) };
  const g = await surveyManager(row.def.workspace);
  if ("error" in g) return g;
  return { me: g.me, row };
}
