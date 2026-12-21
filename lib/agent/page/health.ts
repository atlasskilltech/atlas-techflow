/**
 * TARA's real health for the agent page's status pill. SERVER-ONLY.
 *   ready   — an AI key is set and the AI service answered in the last minute
 *   basic   — no AI key (AI_API_KEY): fixed-rule answers only, with the setup steps for admins
 *   offline — a key is set but the AI service can't be reached / refused the key
 * The probe (GET /v1/models, 5 s) is cached for 60 s, so the page's 60 s poll costs one call a minute.
 */
import { aiKey } from "../openai";

export type HealthState = "ready" | "basic" | "offline";
export interface Health {
  state: HealthState;
  note: string;
}

const TTL_MS = 60_000;
let cache: { at: number; value: Health } | null = null;

export function _resetHealth(): void {
  cache = null;
}

export async function aiHealth(now = Date.now(), probe: typeof fetch = fetch): Promise<Health> {
  if (!aiKey()) return { state: "basic", note: "No AI key is set on the server (AI_API_KEY), so TARA answers with fixed rules only." };
  if (cache && now - cache.at < TTL_MS) return cache.value;
  let value: Health;
  try {
    const res = await probe("https://api.openai.com/v1/models?limit=1", { headers: { Authorization: `Bearer ${aiKey()}` }, signal: AbortSignal.timeout(5_000) });
    value = res.ok
      ? { state: "ready", note: "" }
      : res.status === 401
        ? { state: "offline", note: "The AI key was refused. Check AI_API_KEY on the server." }
        : res.status === 429
          ? { state: "ready", note: "The AI service is busy — answers may be slow." }
          : { state: "offline", note: "The AI service is not answering right now." };
  } catch {
    value = { state: "offline", note: "The AI service can't be reached right now." };
  }
  cache = { at: now, value };
  return value;
}
