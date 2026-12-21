/**
 * TechTrack's Agent API (atlas-agent-api/1) — the request side. SERVER-ONLY.
 *
 * guard(req, scope) checks the bearer key (401), the scope (403), the rate limit
 * (429) and — for data / action calls — the named person in
 * `X-IntelligenceOS-User` (403 USER_REQUIRED when missing; a plain-language 403
 * for an unknown person, 403 USER_INACTIVE for a deactivated one). It never falls back to an admin or the key's issuer.
 * The work then runs inside runAs(person), so every rule is theirs.
 */
import { findByEmail } from "@/lib/db/users";
import { isActiveUser } from "@/lib/auth/active";
import type { User } from "@/lib/auth/types";
import { findKey, type IntosKey, type Scope } from "./keys";
import { publicPerson, type AgentOwnerSetting } from "@/lib/agent/owner";
import { EVENTS } from "./events";

export const SPEC = "atlas-agent-api/1";
const RATE_PER_MIN = Math.max(10, Number(process.env.INTOS_RATE_PER_MIN) || 120);

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const hits = new Map<string, number[]>();
/** True when this key is still under its per-minute budget. */
export function underLimit(keyId: string, now = Date.now()): boolean {
  const list = (hits.get(keyId) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= RATE_PER_MIN) {
    hits.set(keyId, list);
    return false;
  }
  list.push(now);
  hits.set(keyId, list);
  return true;
}

export function bearerOf(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  return /^Bearer\s+/i.test(h) ? h.replace(/^Bearer\s+/i, "").trim() : "";
}

export function namedEmail(req: Request): string {
  return String(req.headers.get("x-intelligenceos-user") ?? "").trim().toLowerCase();
}

export type Guarded = { key: IntosKey; user: User | null } | { response: Response };

/**
 * Check the key and, when `needUser`, the named person.
 * Returns { key, user } or { response } to send back as is.
 */
export async function guard(req: Request, opts: { scope?: Scope; needUser: boolean }): Promise<Guarded> {
  const key = await findKey(bearerOf(req));
  if (!key) return { response: json({ error: "The IntelligenceOS key is missing, wrong, expired or revoked." }, 401) };
  if (opts.scope && !key.scopes.includes(opts.scope)) {
    return { response: json({ error: `This key is not allowed to do this (needs the "${opts.scope}" scope).` }, 403) };
  }
  if (!underLimit(key.id)) return { response: json({ error: "Too many requests. Try again in a minute." }, 429) };
  const email = namedEmail(req);
  if (!email) {
    if (!opts.needUser) return { key, user: null };
    return {
      response: json(
        { code: "USER_REQUIRED", error: "IntelligenceOS must name the signed-in user (X-IntelligenceOS-User). TechTrack never acts without a person." },
        403,
      ),
    };
  }
  const user = await findByEmail(email);
  if (!user) return { response: json({ error: `${email} has no TechTrack account. An admin adds people on Users & Teams.` }, 403) };
  if (!isActiveUser(user)) {
    return {
      response: json(
        { code: "USER_INACTIVE", error: `${email}'s TechTrack account is deactivated. An admin can reactivate it on Users & Teams.` },
        403,
      ),
    };
  }
  return { key, user };
}

export interface ManifestAction {
  id: string;
  name: string;
  description: string;
  method: "GET" | "POST";
  path: string;
  risk: "read" | "write";
  scope: Scope;
  params: { name: string; in: "query" | "body" | "path"; type: "string" | "integer" | "boolean"; required?: boolean; description?: string; enum?: string[] }[];
}

export const ACTIONS: ManifestAction[] = [
  {
    id: "ask_tara",
    name: "Ask TARA",
    description:
      "Ask TARA, the TechTrack agent, in plain language: questions about work items, tickets, releases and portal tickets, or raise a ticket by describing the issue (she decides the title, remarks, work type and platform, and saves it straight away as the named person). Updates and deletes are prepared for the person to confirm in TechTrack.",
    method: "POST",
    path: "/ask",
    risk: "write",
    scope: "ask",
    params: [
      { name: "question", in: "body", type: "string", required: true, description: "What to ask or do, in the person's words." },
      { name: "teamType", in: "body", type: "string", description: "Team type id (e.g. internal, it). Defaults to the person's own." },
    ],
  },
  {
    id: "tara_brain",
    name: "TARA brain",
    description: "What TechTrack's work looks like for the named person: open / overdue / unassigned work per team type, who holds it, this week's flow, open portal tickets, and what needs attention.",
    method: "GET",
    path: "/brain",
    risk: "read",
    scope: "read",
    params: [],
  },
  {
    id: "tara_memory",
    name: "TARA memory",
    description: "TechTrack's structure: team types, logs, fields and dropdown values (no personal values), plus TARA's rules.",
    method: "GET",
    path: "/memory",
    risk: "read",
    scope: "read",
    params: [],
  },
  {
    id: "tara_activity",
    name: "TARA activity",
    description: "What TARA is doing: status, today's counts and recent activity.",
    method: "GET",
    path: "/activity",
    risk: "read",
    scope: "read",
    params: [
      { name: "since", in: "query", type: "string", description: "ISO time; only activity after it." },
      { name: "limit", in: "query", type: "integer", description: "Max rows (default 30, max 100)." },
    ],
  },
  {
    id: "search_work_items",
    name: "Search work items",
    description: "Find log entries (work items, tickets, releases …) by text, status, person or date, newest first.",
    method: "GET",
    path: "/work-items",
    risk: "read",
    scope: "read",
    params: [
      { name: "teamType", in: "query", type: "string", description: "Team type id. Defaults to the person's own." },
      { name: "log", in: "query", type: "string", description: "Log key (e.g. workItems). Omit for every log." },
      { name: "text", in: "query", type: "string", description: "Words to look for." },
      { name: "status", in: "query", type: "string", description: "Status, e.g. To do, In progress, Done." },
      { name: "person", in: "query", type: "string", description: "A team member's name." },
      { name: "mine", in: "query", type: "boolean", description: "Only entries the named person is on." },
      { name: "from", in: "query", type: "string", description: "Earliest date, YYYY-MM-DD." },
      { name: "to", in: "query", type: "string", description: "Latest date, YYYY-MM-DD." },
      { name: "limit", in: "query", type: "integer", description: "Max rows (default 20, max 40)." },
    ],
  },
  {
    id: "count_work_items",
    name: "Count work items",
    description: "Count a log's entries, optionally grouped by a field (status, assigned to, platform, work type …) over a date range.",
    method: "GET",
    path: "/work-items/count",
    risk: "read",
    scope: "read",
    params: [
      { name: "teamType", in: "query", type: "string", description: "Team type id." },
      { name: "log", in: "query", type: "string", description: "Log key. Defaults to the ticket / work-item log." },
      { name: "groupBy", in: "query", type: "string", description: "Field key or label to group by." },
      { name: "from", in: "query", type: "string", description: "YYYY-MM-DD" },
      { name: "to", in: "query", type: "string", description: "YYYY-MM-DD" },
    ],
  },
  // IntelligenceOS Approvals (AGENT_API_SPEC §2d). Human-only on the IntelligenceOS side.
  {
    id: "list_pending_actions",
    name: "Pending TARA changes",
    description:
      "The changes TARA prepared by herself (her missions) that are still waiting, which the named person may decide (TARA's owner, backup or a Super Admin). A ticket raised in chat is saved straight away and is never listed.",
    method: "GET",
    path: "/actions/pending",
    risk: "read",
    scope: "approve",
    params: [{ name: "limit", in: "query", type: "integer", description: "Max rows (default 200, max 200)." }],
  },
  {
    id: "approve_action",
    name: "Approve a TARA change",
    description: "Approve one waiting change AS the named person: it is saved through the same route and role rules as the forms. 403 if they may not decide it, 409 if it is no longer waiting.",
    method: "POST",
    path: "/actions/{actionId}/approve",
    risk: "write",
    scope: "approve",
    params: [
      { name: "actionId", in: "path", type: "string", required: true, description: "The proposal id." },
      { name: "note", in: "body", type: "string", description: "Why (kept with the decision)." },
    ],
  },
  {
    id: "reject_action",
    name: "Reject a TARA change",
    description: "Reject one waiting change AS the named person. The note is kept and TARA does not propose the same fix again for 14 days.",
    method: "POST",
    path: "/actions/{actionId}/reject",
    risk: "write",
    scope: "approve",
    params: [
      { name: "actionId", in: "path", type: "string", required: true, description: "The proposal id." },
      { name: "note", in: "body", type: "string", description: "Why (TARA learns from it)." },
    ],
  },
];

/**
 * The manifest for this key (only its scopes' actions). Pure. `owner` is TARA's owner
 * (Agent Owner Standard v1): who approves what TARA does by herself — name and email only.
 */
export function manifestFor(key: Pick<IntosKey, "name" | "scopes" | "expiresAt">, appUrl: string, owner?: AgentOwnerSetting) {
  const base = appUrl.replace(/\/+$/, "");
  return {
    spec: SPEC,
    project: { name: "ATLAS TechTrack", version: "1.0", baseUrl: base ? `${base}/agent-api` : undefined },
    agent: {
      name: "TARA",
      meaning: "Technology Assistant for Requests & Actions",
      role: "Tech Desk · TechTrack",
      ...(base ? { avatarUrl: `${base}/agents/tara.svg` } : {}),
      owner: publicPerson(owner?.owner),
      backup: owner?.owner ? publicPerson(owner.backup) : null,
    },
    approvals: { agentOriginated: "owner", personOriginated: "requester" },
    // Email Log & Block List contract v1: register for signed events, receive the block list
    events: { register: "/connect", types: [...EVENTS] },
    emailBlocklist: { push: "/email-blocklist" },
    emailLog: { event: "email.sent" },
    key: {
      name: key.name,
      access: [key.scopes.includes("ask") ? "Read + ask" : "Read only", ...(key.scopes.includes("approve") ? ["approvals"] : [])].join(" + "),
      expiresAt: key.expiresAt,
    },
    actions: ACTIONS.filter((a) => key.scopes.includes(a.scope)).map((a) => {
      const { scope, ...rest } = a;
      void scope;
      return rest;
    }),
  };
}

/** Where TechTrack is served (for links and the avatar URL). */
export const appUrl = (req: Request) => (process.env.APP_URL || new URL(req.url).origin).replace(/\/+$/, "");
