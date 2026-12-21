/** Surveys and their responses in MySQL. SERVER-ONLY. */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import type { SurveyDef, SurveyResponse } from "./def";
import type { AiSurveyInsights } from "./insights";

function parse<T>(v: unknown, fallback: T): T {
  if (typeof v !== "string" || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

export interface SurveyRow {
  def: SurveyDef;
  responses: number;
  analysis: AiSurveyInsights | null;
  analysedAt: string | null;
}

export async function listSurveys(workspace: string): Promise<SurveyRow[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT s.definition, s.analysis, s.analysed_at,
            (SELECT COUNT(*) FROM survey_responses_techtrack r WHERE r.survey_id = s.survey_id) AS n
       FROM surveys_techtrack s WHERE s.workspace_id = ? ORDER BY s.created_at DESC`,
    [workspace],
  );
  return rows.map(toRow).filter((r): r is SurveyRow => !!r);
}

function toRow(r: RowDataPacket): SurveyRow | null {
  const def = parse<SurveyDef | null>(r.definition, null);
  if (!def) return null;
  return {
    def: { ...def, owners: def.owners ?? {} },
    responses: Number(r.n ?? 0),
    analysis: parse<AiSurveyInsights | null>(r.analysis, null),
    analysedAt: r.analysed_at ? new Date(r.analysed_at).toISOString() : null,
  };
}

export async function getSurvey(id: string): Promise<SurveyRow | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT s.definition, s.analysis, s.analysed_at,
            (SELECT COUNT(*) FROM survey_responses_techtrack r WHERE r.survey_id = s.survey_id) AS n
       FROM surveys_techtrack s WHERE s.survey_id = ?`,
    [id],
  );
  return rows[0] ? toRow(rows[0]) : null;
}

export async function saveSurvey(def: SurveyDef): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO surveys_techtrack (survey_id, workspace_id, title, status, definition) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE title = VALUES(title), status = VALUES(status), definition = VALUES(definition)`,
    [def.id, def.workspace, def.title.slice(0, 255), def.status, JSON.stringify(def)],
  );
}

export async function deleteSurvey(id: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM survey_responses_techtrack WHERE survey_id = ?", [id]);
  await getPool().query("DELETE FROM surveys_techtrack WHERE survey_id = ?", [id]);
}

export async function saveAnalysis(id: string, analysis: AiSurveyInsights): Promise<string> {
  await ensureSchema();
  const at = new Date();
  await getPool().query("UPDATE surveys_techtrack SET analysis = ?, analysed_at = ? WHERE survey_id = ?", [JSON.stringify(analysis), at, id]);
  return at.toISOString();
}

export async function listResponses(surveyId: string): Promise<SurveyResponse[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT response_id, data, submitted_at FROM survey_responses_techtrack WHERE survey_id = ? ORDER BY submitted_at",
    [surveyId],
  );
  return rows
    .map((r) => {
      const d = parse<Omit<SurveyResponse, "id" | "surveyId" | "submittedAt"> | null>(r.data, null);
      return d ? { ...d, id: String(r.response_id), surveyId, submittedAt: new Date(r.submitted_at).toISOString() } : null;
    })
    .filter((r): r is SurveyResponse => !!r);
}

/** Save a response; the same id replaces the earlier one (an invited person answering again). */
export async function saveResponse(r: SurveyResponse): Promise<void> {
  await ensureSchema();
  const { id, surveyId, submittedAt, ...data } = r;
  await getPool().query(
    `INSERT INTO survey_responses_techtrack (response_id, survey_id, department, data, submitted_at) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE department = VALUES(department), data = VALUES(data), submitted_at = VALUES(submitted_at)`,
    [id, surveyId, data.respondent.department.slice(0, 160), JSON.stringify(data), new Date(submittedAt)],
  );
}

export async function deleteResponse(surveyId: string, responseId: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM survey_responses_techtrack WHERE survey_id = ? AND response_id = ?", [surveyId, responseId]);
}
