/**
 * TARA's waiting proposals as IntelligenceOS Approvals sees them (docs: IntelligenceOS
 * AGENT_API_SPEC §2d, the Proposal object). Pure and client-safe: the store is ./proposals.ts.
 *
 * Only rows of agent_proposals_techtrack are proposals: the changes a mission prepared by itself
 * that wait for TARA's owner. A change TARA prepares in a chat (a new ticket too) is a card the
 * asking person confirms within 30 minutes — it is never listed here (the agent page shows it in
 * that person's own Waiting for you).
 *
 * Labels are honest and, when unsure, cautious: a change that reaches another portal (a Work Item
 * linked to / naming a connected portal is pushed there, and that portal may e-mail its people) is
 * "external" and not reversible; a row from before these labels existed is "unknown".
 */
import type { AgentAction } from "./action-token";
import type { AgentCard } from "./types";
import { AGENT_NAME } from "./persona";

/** A person's rejection keeps the same fix from being proposed again for this long. */
export const SUPPRESS_DAYS = 14;
export const SUPPRESS_MS = SUPPRESS_DAYS * 24 * 3600_000;

export type WireCategory = "note" | "task" | "reminder" | "assign" | "update" | "stage" | "message" | "payment" | "delete" | "bulk" | "config" | "other";
export type WireAudience = "internal" | "external" | "unknown";
export type WireStatus = "proposed" | "running" | "done" | "partial" | "failed" | "cancelled" | "expired";

export interface WireChange {
  record: string;
  field: string;
  from: string;
  to: string;
}

/** Labels fixed when the proposal is made (column meta). Every key is optional. */
export interface ProposalMeta {
  audience?: WireAudience;
  category?: WireCategory;
  count?: number;
  reversible?: boolean;
  /** "mission" (the daily analysis) or "watcher" (the hourly watcher's fixes). */
  origin?: string;
  evidence?: string;
  summary?: string;
  lines?: string[];
  changes?: WireChange[];
}

/** What a stored proposal row carries (see ./proposals.ts toProposal). */
export interface StoredProposal {
  id: string;
  status: string;
  kind: string;
  title: string;
  card: AgentCard;
  action?: AgentAction | null;
  missionName: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decidedAs: string | null;
  note: string | null;
  decisionNote: string | null;
  dedupeKey: string | null;
  meta: ProposalMeta | null;
}

export interface WireProposal {
  id: string;
  kind: string;
  title: string;
  summary: string;
  status: WireStatus;
  category: WireCategory;
  audience: WireAudience;
  count: number;
  reversible: boolean;
  agentOriginated: true;
  origin: string;
  agentName: string;
  requestedBy: { name: string; email: string } | null;
  createdAt: string;
  expiresAt: string;
  evidence: string;
  preview: { lines: string[]; changes: WireChange[] };
  url?: string;
  dedupeKey: string;
  decidedBy?: { name: string; email: string };
  decidedAt?: string;
  decisionNote?: string;
  result?: { status: string; summary: string; error: string };
}

/** A short stable hash (FNV-1a, base36). Pure. */
export function shortHash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * "The same fix on the same record": the kind, the record and what would change. A new entry has
 * no record yet, so its normalised title stands in for it. Pure.
 */
export function dedupeKeyFor(a: AgentAction, title = ""): string {
  if (a.kind === "delete") return `delete_entry:${a.workspace}:${a.logKey}:${a.id}`;
  if (a.kind === "update") {
    const values = Object.keys(a.values)
      .sort()
      .map((k) => `${k}=${norm(a.values[k])}`)
      .join("|");
    return `update_entry:${a.workspace}:${a.logKey}:${a.id}:${shortHash(values)}`;
  }
  return `add_entry:${a.workspace}:${a.logKey}:${shortHash(norm(title))}`;
}

/**
 * The category of a change. An update that only sets who is assigned is "assign"; one that moves
 * the status is "stage" (it moves the entry along its workflow, and may close it); else "update".
 * Pure. `ownerKeys` / `statusKey` come from the log's config when known.
 */
export function categoryFor(a: AgentAction, opts: { ownerKeys?: string[]; statusKey?: string | null } = {}): WireCategory {
  if (a.kind === "delete") return "delete";
  if (a.kind === "add") return "task";
  const keys = Object.keys(a.values);
  if (!keys.length) return "update";
  const owners = new Set(opts.ownerKeys?.length ? opts.ownerKeys : ["assignedTo", "owner"]);
  const status = opts.statusKey ?? "status";
  if (keys.includes(status)) return "stage";
  if (keys.every((k) => owners.has(k))) return "assign";
  return "update";
}

/** Can a person undo it in TechTrack? Not a delete, not anything already sent to another portal. Pure. */
export function reversibleFor(kind: AgentAction["kind"], audience: WireAudience): boolean {
  if (kind === "delete") return false;
  return audience === "internal";
}

/** before → after from a card's fields ("Status: To do → Done"), for the preview. Pure. */
export function changesFromCard(card: Pick<AgentCard, "kind" | "title" | "fields">): WireChange[] {
  const record = String(card.title ?? "").replace(/^(New|Update|Delete)\s+[^:]+:\s*/i, "") || String(card.title ?? "");
  const fields = Array.isArray(card.fields) ? card.fields : [];
  if (card.kind === "delete") return [{ record, field: "Entry", from: "exists", to: "deleted" }];
  if (card.kind === "add") return fields.slice(0, 25).map((f) => ({ record: `New: ${record}`, field: f.label, from: "", to: String(f.value ?? "") }));
  return fields.slice(0, 25).map((f) => {
    const v = String(f.value ?? "");
    const at = v.indexOf(" → ");
    return at >= 0 ? { record, field: f.label, from: v.slice(0, at), to: v.slice(at + 3) } : { record, field: f.label, from: "", to: v };
  });
}

/** The card as preview lines: where it lands, then each field. Pure. */
export function linesFromCard(card: Pick<AgentCard, "workspaceName" | "logLabel" | "fields">): string[] {
  const where = [card.workspaceName, card.logLabel].filter(Boolean).join(" · ");
  const fields = (Array.isArray(card.fields) ? card.fields : []).map((f) => `${f.label}: ${f.value}`);
  return [...(where ? [where] : []), ...fields].slice(0, 20).map((l) => l.slice(0, 300));
}

export function wireStatus(status: string, expiresAt: string, now = Date.now()): WireStatus {
  if (status === "pending") return new Date(expiresAt).getTime() > now ? "proposed" : "expired";
  if (status === "running" || status === "done" || status === "failed" || status === "cancelled" || status === "expired") return status;
  return "failed";
}

/**
 * One stored proposal as the §2d Proposal object. Pure.
 * `people` resolves an e-mail / user id to a name; `appUrl` builds the deep link.
 */
export function toWire(
  p: StoredProposal,
  opts: {
    appUrl?: string;
    requestedBy?: { name: string; email: string } | null;
    nameOf?: (email: string) => string;
    now?: number;
  } = {},
): WireProposal {
  const m = p.meta ?? {};
  const kind = p.action?.kind ?? p.card.kind;
  const audience: WireAudience = m.audience ?? "unknown";
  const category: WireCategory = m.category ?? (p.action ? categoryFor(p.action) : kind === "delete" ? "delete" : kind === "add" ? "task" : "update");
  const status = wireStatus(p.status, p.expiresAt, opts.now);
  const changes = m.changes?.length ? m.changes.slice(0, 25) : changesFromCard(p.card);
  const lines = m.lines?.length ? m.lines.slice(0, 20) : linesFromCard(p.card);
  const base = String(opts.appUrl ?? "").replace(/\/+$/, "");
  const ws = p.card.workspace || p.action?.workspace || "";
  // the agent page's Waiting for you (the old /intelligence-os?proposal=<id> link redirects there too)
  const url = /^https?:\/\//i.test(base) && ws ? `${base}/${encodeURIComponent(ws)}/agent?open=waiting` : undefined;
  const summary =
    m.summary ??
    [`${p.missionName ? `${p.missionName} prepared this` : `${AGENT_NAME} prepared this`} by herself`, lines.length ? lines.join("; ") : ""].filter(Boolean).join(": ");
  const evidence = m.evidence ?? `Prepared by ${p.missionName ? `the mission "${p.missionName}"` : AGENT_NAME} on ${p.createdAt.slice(0, 10)} from TechTrack's own data.`;
  const decidedEmail = p.decidedBy && p.decidedBy.includes("@") ? p.decidedBy.toLowerCase() : "";
  const out: WireProposal = {
    id: p.id,
    kind: p.kind,
    title: p.title.slice(0, 200),
    summary: summary.slice(0, 1000),
    status,
    category,
    audience,
    count: Number.isFinite(m.count) && (m.count as number) >= 0 ? Math.trunc(m.count as number) : 1,
    reversible: m.reversible ?? reversibleFor(kind, audience),
    agentOriginated: true,
    origin: m.origin || "mission",
    agentName: AGENT_NAME,
    requestedBy: opts.requestedBy ?? null,
    createdAt: p.createdAt,
    expiresAt: p.expiresAt,
    evidence: evidence.slice(0, 600),
    preview: { lines, changes },
    ...(url ? { url } : {}),
    dedupeKey: p.dedupeKey || (p.action ? dedupeKeyFor(p.action, p.title) : `proposal:${p.id}`),
  };
  if (decidedEmail) out.decidedBy = { name: opts.nameOf?.(decidedEmail) || decidedEmail, email: decidedEmail };
  if (p.decidedAt && status !== "proposed") out.decidedAt = p.decidedAt;
  if (p.decisionNote) out.decisionNote = p.decisionNote;
  if (status === "done" || status === "failed") out.result = { status, summary: status === "done" ? p.note ?? "Saved." : "", error: status === "failed" ? p.note ?? "Failed." : "" };
  else if (status === "cancelled") out.result = { status, summary: p.decisionNote ? `Rejected: ${p.decisionNote}` : "Rejected.", error: "" };
  else if (status === "expired") out.result = { status, summary: "Expired without a decision.", error: "" };
  return out;
}
