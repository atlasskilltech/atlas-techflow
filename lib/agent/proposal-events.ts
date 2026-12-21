/**
 * TARA's proposals for IntelligenceOS Approvals (AGENT_API_SPEC §2d). SERVER-ONLY.
 *
 *   labelsFor(action)  — the honest labels fixed when a change is proposed: category, audience
 *                        (external when it would be pushed to a connected portal), reversible.
 *   wireOf(row)        — a stored row as the §2d Proposal object (names resolved).
 *   announce(event, …) — action.proposed / action.decided through the signed emitter. Detached
 *                        and best effort: a failure is logged, never thrown into the portal action.
 */
import { findByEmail, findById } from "@/lib/db/users";
import { resolveConfig } from "@/lib/db/team-types";
import { getRecord } from "@/lib/db/workspace";
import { emit } from "@/lib/intos/events";
import type { LogRecord } from "@/lib/types";
import type { AgentAction } from "./action-token";
import { categoryFor, reversibleFor, toWire, type ProposalMeta, type StoredProposal, type WireAudience, type WireProposal } from "./proposal-wire";

/** Where TechTrack is served, for deep links (APP_URL). */
export function appBase(): string {
  return String(process.env.APP_URL ?? "").replace(/\/+$/, "");
}

/** The labels for one change, read from the log's config and the record. Never throws. */
export async function labelsFor(a: AgentAction): Promise<ProposalMeta> {
  let audience: WireAudience = "unknown";
  let ownerKeys: string[] | undefined;
  let statusKey: string | null | undefined;
  try {
    const cfg = await resolveConfig(a.workspace);
    const log = cfg?.logs.find((l) => l.key === a.logKey);
    if (log) {
      ownerKeys = log.fields.filter((f) => f.listKey === "members").map((f) => f.key);
      statusKey = log.statusFlow?.field ?? log.fields.find((f) => f.key === "status")?.key ?? null;
    }
    let rec: LogRecord | null = null;
    if (a.kind === "add") rec = { id: "", ...a.values } as LogRecord;
    else {
      const found = cfg ? await getRecord(cfg.id, a.id) : null;
      rec = found ? (a.kind === "update" ? ({ ...found.record, ...a.values } as LogRecord) : found.record) : null;
    }
    if (rec) {
      const { shouldPushPortal } = await import("@/lib/portalsync/sync");
      // a Work Item linked to (or naming) a connected portal is pushed there, and that portal may e-mail its people
      audience = (await shouldPushPortal(a.workspace, a.logKey, rec)) || rec.source === "sync" ? "external" : "internal";
    }
  } catch (err) {
    console.warn("[agent:proposals] labels", err instanceof Error ? err.message : err);
  }
  return { audience, category: categoryFor(a, { ownerKeys, statusKey }), count: 1, reversible: reversibleFor(a.kind, audience) };
}

type Row = StoredProposal & { runAsUserId?: string | null };

/** One stored row as the §2d Proposal object (requester = the person the mission ran as). */
export async function wireOf(row: Row, base = appBase()): Promise<WireProposal> {
  const runner = row.runAsUserId ? await findById(row.runAsUserId).catch(() => null) : null;
  const decider = row.decidedBy && row.decidedBy.includes("@") ? await findByEmail(row.decidedBy).catch(() => null) : null;
  return toWire(row, {
    appUrl: base,
    requestedBy: runner ? { name: runner.name || runner.email, email: runner.email.toLowerCase() } : null,
    nameOf: () => decider?.name || "",
  });
}

/** Send action.proposed / action.decided for these rows (≤ 200). Never throws. */
export async function announce(event: "action.proposed" | "action.decided", rows: Row[]): Promise<boolean> {
  try {
    if (!rows.length) return false;
    const list = await Promise.all(rows.slice(0, 200).map((r) => wireOf(r)));
    return await emit(event, list.length === 1 ? { action: list[0] } : { actions: list });
  } catch (err) {
    console.warn(`[agent:proposals] ${event} not sent`, err instanceof Error ? err.message : err);
    return false;
  }
}
