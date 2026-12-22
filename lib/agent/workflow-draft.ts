/**
 * The agent page's "＋ New workflow" (kit 1.6, POST /automations): a plain-language description
 * becomes a DRAFT custom mission (switched off). The AI writes the name, the standing instruction
 * and the schedule; a bad answer, a missing AI key or a failed call falls back to a plain draft —
 * creating the draft never fails because of the model. SERVER-ONLY (calls the AI).
 */
import { AGENT_NAME, AGENT_PORTAL } from "./persona";
import { aiKey, completeJson } from "./openai";
import { parseSchedule, type MissionSchedule } from "./missions-core";

export const WORKFLOW_DESCRIPTION_MAX = 3000;
const NAME_MAX = 120;
const PROMPT_MAX = 4000;

export interface WorkflowDraft {
  name: string;
  prompt: string;
  schedule: MissionSchedule;
  atMinute: number;
  /** "ai" when the model wrote it, "fallback" when the plain rule did. */
  source: "ai" | "fallback";
}

const NEW_ONLY =
  "Act ONLY on what is new since your last run: if nothing new matches, reply NOTHING_NEW and send nothing.";

/** The plain draft: name = the description's start, prompt = the description. Pure. */
export function fallbackDraft(description: string, onlyWhenAlert: boolean): WorkflowDraft {
  const d = description.trim().replace(/\s+/g, " ");
  const name = d.length > 60 ? `${d.slice(0, 60).replace(/\s+\S*$/, "")}…` : d;
  const prompt = onlyWhenAlert ? `${description.trim()}\n\n${NEW_ONLY}` : description.trim();
  const sched = parseSchedule(onlyWhenAlert ? "hourly" : "daily 09:00")!;
  return { name: (name || "New workflow").slice(0, NAME_MAX), prompt: prompt.slice(0, PROMPT_MAX), ...sched, source: "fallback" };
}

/** Read the model's JSON into a draft, or null when it is not usable. Pure. */
export function readDraft(raw: unknown, onlyWhenAlert: boolean): WorkflowDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim().replace(/\s+/g, " ") : "";
  let prompt = typeof o.prompt === "string" ? o.prompt.trim() : "";
  const sched = parseSchedule(o.schedule);
  if (!name || !prompt || !sched) return null;
  if (onlyWhenAlert && !/NOTHING_NEW/.test(prompt)) prompt = `${prompt}\n\n${NEW_ONLY}`;
  return { name: name.slice(0, NAME_MAX), prompt: prompt.slice(0, PROMPT_MAX), ...sched, source: "ai" };
}

/** Turn the description into a draft mission (the model first, the fallback on any failure). */
export async function draftWorkflow(description: string, onlyWhenAlert: boolean): Promise<WorkflowDraft> {
  if (!aiKey()) return fallbackDraft(description, onlyWhenAlert);
  try {
    const raw = await completeJson(
      [
        {
          role: "system",
          content: [
            `You are ${AGENT_NAME}, the agent of ${AGENT_PORTAL}. A person describes a workflow in plain words; you turn it into a standing mission you will run on a schedule.`,
            'Reply with JSON only: {"name": string (≤ 80 chars), "prompt": string, "schedule": string}.',
            "prompt: the full standing instruction you will follow on every run — what records to look at, the exact conditions, who to tell or what to change, and the wording of the message.",
            onlyWhenAlert ? `The person wants it to act only on what is new: the prompt must say to act only on what is new since the last run, and to reply NOTHING_NEW when nothing new matches.` : "",
            'schedule: exactly one of "hourly", "daily HH:MM" or "weekdays HH:MM" (24-hour, IST). Something that should react to an event ("when …") → "hourly" (a frequent scan). "Every morning" → "daily 09:00". Weekday-only work → "weekdays HH:MM".',
          ]
            .filter(Boolean)
            .join("\n"),
        },
        { role: "user", content: description },
      ],
      30_000,
    );
    return readDraft(raw, onlyWhenAlert) ?? fallbackDraft(description, onlyWhenAlert);
  } catch (err) {
    console.error("[agent:workflow-draft]", err);
    return fallbackDraft(description, onlyWhenAlert);
  }
}
