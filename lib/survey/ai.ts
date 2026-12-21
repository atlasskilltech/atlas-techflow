/** Runs the AI analysis of a survey (OpenAI, as TARA). SERVER-ONLY. */
import { completeJson } from "@/lib/agent/openai";
import type { SurveyDef, SurveyResponse } from "./def";
import { analyseSurvey } from "./analysis";
import { insightsPrompt, normalizeInsights, type AiSurveyInsights } from "./insights";

export async function aiInsights(def: SurveyDef, responses: SurveyResponse[]): Promise<AiSurveyInsights> {
  const { system, user, remarksRead } = insightsPrompt(def, analyseSurvey(def, responses));
  const raw = await completeJson([
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
  return normalizeInsights(raw, remarksRead);
}
