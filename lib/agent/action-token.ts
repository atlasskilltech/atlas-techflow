/**
 * A change Vincenzo proposes is NOT made until the person presses Confirm. The
 * proposal travels to the browser as a signed token (HMAC with the session
 * secret), bound to the user who asked and valid for 30 minutes, so the
 * confirm route can't be fed a change the agent never proposed, or someone
 * else's. SERVER-ONLY.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { authSecret } from "@/lib/auth/secret";
import type { LogValue } from "@/lib/types";

export const ACTION_TTL_MS = 30 * 60 * 1000;

export type AgentAction =
  | { kind: "add"; workspace: string; logKey: string; values: Record<string, LogValue> }
  | { kind: "update"; workspace: string; logKey: string; id: string; values: Record<string, LogValue> }
  | { kind: "delete"; workspace: string; logKey: string; id: string };

interface Payload {
  uid: string;
  exp: number;
  action: AgentAction;
}

function mac(body: string): string {
  return createHmac("sha256", `${authSecret()}:agent-action`).update(body).digest("base64url");
}

export function signAction(userId: string, action: AgentAction, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ uid: userId, exp: now + ACTION_TTL_MS, action } satisfies Payload)).toString("base64url");
  return `${body}.${mac(body)}`;
}

/** The action, or a reason it can't be used. */
export function verifyAction(token: string, userId: string, now = Date.now()): { action: AgentAction } | { error: string } {
  const dot = String(token ?? "").indexOf(".");
  if (dot < 1) return { error: "This request is not valid." };
  const body = token.slice(0, dot);
  const a = Buffer.from(token.slice(dot + 1));
  const b = Buffer.from(mac(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { error: "This request is not valid." };
  let p: Payload;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
  } catch {
    return { error: "This request is not valid." };
  }
  if (p.uid !== userId) return { error: "This request was made for someone else." };
  if (!p.exp || now > p.exp) return { error: "This request has expired. Ask Vincenzo again." };
  return { action: p.action };
}
