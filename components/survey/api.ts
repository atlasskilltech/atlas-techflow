/** Browser calls to the survey API. */
import type { PortalOwner, SurveyDef, SurveyResponse } from "@/lib/survey/def";
import type { AiSurveyInsights } from "@/lib/survey/insights";
import type { SurveySummary } from "@/lib/survey/analysis";

export interface SurveyListRow {
  def: SurveyDef;
  responses: number;
  analysedAt: string | null;
  summary?: SurveySummary;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

export interface SurveyBundle {
  survey: SurveyDef;
  responses: SurveyResponse[];
  analysis: AiSurveyInsights | null;
  analysedAt: string | null;
  link: string;
  /** E-mails of the portal owners who have answered. */
  ownersAnswered: string[];
  /** Portal owner's e-mail → their response id, for those who have answered. */
  ownerResponses?: Record<string, string>;
}

export const surveyApi = {
  list: (ws: string) => call<{ surveys: SurveyListRow[] }>(`/api/surveys?workspace=${encodeURIComponent(ws)}`),
  create: (ws: string) => call<{ survey: SurveyDef }>("/api/surveys", { method: "POST", body: JSON.stringify({ workspace: ws }) }),
  get: (id: string) => call<SurveyBundle>(`/api/surveys/${encodeURIComponent(id)}`),
  save: (s: SurveyDef) => call<{ survey: SurveyDef }>(`/api/surveys/${encodeURIComponent(s.id)}`, { method: "PUT", body: JSON.stringify({ survey: s }) }),
  remove: (id: string) => call<{ ok: true }>(`/api/surveys/${encodeURIComponent(id)}`, { method: "DELETE" }),
  removeResponse: (id: string, rid: string) =>
    call<{ ok: true }>(`/api/surveys/${encodeURIComponent(id)}?response=${encodeURIComponent(rid)}`, { method: "DELETE" }),
  analyse: (id: string) => call<{ analysis: AiSurveyInsights; analysedAt: string }>(`/api/surveys/${encodeURIComponent(id)}/analyse`, { method: "POST" }),
  lookupOwner: (id: string, by: { email: string } | { department: string; name: string }) =>
    call<{ owner: PortalOwner }>(`/api/surveys/${encodeURIComponent(id)}/owners?${new URLSearchParams(by).toString()}`),
  emailOwners: (id: string, emails?: string[]) =>
    call<{ sent: number; failed: number; failedEmails: string[]; skipped: number; note?: string }>(`/api/surveys/${encodeURIComponent(id)}/owners`, {
      method: "POST",
      body: JSON.stringify(emails ? { emails } : {}),
    }),
  links: (id: string) =>
    call<{ link: string; owners: (PortalOwner & { portals: string[]; answered: boolean; link: string })[] }>(`/api/surveys/${encodeURIComponent(id)}/links`),
  invite: (id: string, departments: string[], emails: string[], people: { department: string; name: string }[] = []) =>
    call<{ sent: number; failed: number; failedEmails: string[]; unknown: number }>(`/api/surveys/${encodeURIComponent(id)}/invite`, {
      method: "POST",
      body: JSON.stringify({ departments, emails, people }),
    }),
};
