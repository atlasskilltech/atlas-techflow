/**
 * What TARA may do BY HERSELF (ATLAS Agent Autonomy Standard v1, Phase 2). Client-safe and pure —
 * the store is ./autonomy-store.ts.
 *
 * A mission may PROPOSE changes with TARA's own propose tools. Each proposal is one of
 * ACTION_KINDS. A kind in `autoRunKinds` is saved straight away, as the mission's owner and
 * within their own permissions; every other kind waits for TARA's owner (Phase 1 routing).
 * Default: every kind except the high-risk set. For TARA that set is deleting an entry, plus
 * any change touching more than BULK_LIMIT records. TARA sends no messages to people outside
 * the institution and has no money / permission actions, so those high-risk families don't exist here.
 */
import type { AgentAction } from "./action-token";

export type ActionKind = "add_entry" | "update_entry" | "delete_entry";

export const ACTION_KINDS: ActionKind[] = ["add_entry", "update_entry", "delete_entry"];

export const KIND_LABELS: Record<ActionKind, string> = {
  add_entry: "Raise a new ticket / work item",
  update_entry: "Change an entry (status, remarks …)",
  delete_entry: "Delete an entry",
};

/** Deletes / removals. TARA has no other high-risk kind (no outside messages, money or access). */
export const HIGH_RISK_KINDS: ActionKind[] = ["delete_entry"];

/** Kinds that always wait for a person, whatever autoRunKinds says. TARA has none today. */
export const ALWAYS_CONFIRM_KINDS: ActionKind[] = [];

/** More records than this in one change is a bulk change: high-risk. */
export const BULK_LIMIT = 25;

export const DEFAULT_MAX_PROPOSALS = 10;
export const MAX_PROPOSALS_CAP = 25;

export interface AutonomySetting {
  autoRunKinds: ActionKind[];
  maxProposalsPerRun: number;
}

export function defaultAutoRun(): ActionKind[] {
  return ACTION_KINDS.filter((k) => !HIGH_RISK_KINDS.includes(k));
}

export const DEFAULT_AUTONOMY: AutonomySetting = { autoRunKinds: defaultAutoRun(), maxProposalsPerRun: DEFAULT_MAX_PROPOSALS };

export function kindOf(a: Pick<AgentAction, "kind">): ActionKind {
  return a.kind === "add" ? "add_entry" : a.kind === "update" ? "update_entry" : "delete_entry";
}

export function isHighRisk(kind: ActionKind, opts: { recordCount?: number } = {}): boolean {
  return HIGH_RISK_KINDS.includes(kind) || (opts.recordCount ?? 1) > BULK_LIMIT;
}

/** "auto": save it now as the mission's owner; "owner": wait for TARA's owner. Pure. */
export function routeFor(kind: ActionKind, setting: AutonomySetting, opts: { recordCount?: number } = {}): "auto" | "owner" {
  if (ALWAYS_CONFIRM_KINDS.includes(kind)) return "owner";
  // a bulk change (more than BULK_LIMIT records) always waits for the owner
  if ((opts.recordCount ?? 1) > BULK_LIMIT) return "owner";
  return setting.autoRunKinds.includes(kind) ? "auto" : "owner";
}

/** A stored value read back safely; absent / malformed ⇒ the defaults. Pure. */
export function parseAutonomy(raw: unknown): AutonomySetting {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      return { ...DEFAULT_AUTONOMY, autoRunKinds: [...DEFAULT_AUTONOMY.autoRunKinds] };
    }
  }
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const kinds = Array.isArray(o.autoRunKinds)
    ? [...new Set(o.autoRunKinds.map(String).filter((k): k is ActionKind => (ACTION_KINDS as string[]).includes(k)))]
    : defaultAutoRun();
  const n = Math.round(Number(o.maxProposalsPerRun));
  const max = Number.isFinite(n) && n >= 0 ? Math.min(MAX_PROPOSALS_CAP, n) : DEFAULT_MAX_PROPOSALS;
  return { autoRunKinds: kinds, maxProposalsPerRun: max };
}

/** What changed between two settings, in plain words (for the audit trail). Pure. */
export function describeChange(before: AutonomySetting, after: AutonomySetting): string[] {
  const out: string[] = [];
  for (const k of ACTION_KINDS) {
    const was = before.autoRunKinds.includes(k);
    const now = after.autoRunKinds.includes(k);
    if (was !== now) out.push(`${KIND_LABELS[k]}: ${now ? "runs by itself" : "waits for the owner"}${now && HIGH_RISK_KINDS.includes(k) ? " (high-risk)" : ""}`);
  }
  if (before.maxProposalsPerRun !== after.maxProposalsPerRun) out.push(`Max proposals per run: ${before.maxProposalsPerRun} → ${after.maxProposalsPerRun}`);
  return out;
}
