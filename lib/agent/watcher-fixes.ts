/**
 * The hourly watcher's fix (Goal missions, IntelligenceOS AGENT_API_SPEC §2d). Pure and client-safe.
 *
 * The watcher alerts when open entries have nobody assigned. Where the fix is clear it now also
 * PROPOSES it: an open entry with nobody assigned, on exactly one platform, whose platform has a
 * "Platform owner" in the team type's Platform Health Log (the latest month that names one, and
 * that person is still on the roster) → assign it to that owner. One proposal per entry; the
 * watcher never saves anything itself — TARA's owner (or IntelligenceOS Approvals) decides.
 */
import { splitMulti } from "@/lib/log/multi";
import { ownerFieldOf } from "@/lib/repo/ops";
import type { LogRecord, Member, WorkspaceConfig } from "@/lib/types";
import type { AgentAction } from "./action-token";
import type { AgentCard } from "./types";
import { shortHash, type ProposalMeta } from "./proposal-wire";

export const ASSIGN_OWNER_FIX = "watcher_assign_platform_owner";
const HEALTH_LOG = "platformHealth";

export interface WatcherFix {
  card: AgentCard;
  action: AgentAction;
  dedupeKey: string;
  meta: ProposalMeta;
}

/** Platform → its owner, from the latest Platform Health Log month that names one on the roster. Pure. */
export function platformOwners(records: LogRecord[], roster: Pick<Member, "name">[]): Map<string, { owner: string; month: string }> {
  const names = new Set(roster.map((m) => m.name).filter(Boolean));
  const out = new Map<string, { owner: string; month: string }>();
  const sorted = [...records].sort((a, b) => String(b.month ?? "").localeCompare(String(a.month ?? "")));
  for (const r of sorted) {
    const owner = splitMulti(r.owner)[0];
    if (!owner || !names.has(owner)) continue;
    for (const platform of splitMulti(r.platform)) {
      const key = platform.toLowerCase();
      if (!out.has(key)) out.set(key, { owner, month: String(r.month ?? "").slice(0, 7) });
    }
  }
  return out;
}

/**
 * The assign-the-platform-owner fixes for one team type, at most `max`. Pure.
 * `records` is the team type's records by log key.
 */
export function assignOwnerFixes(
  cfg: WorkspaceConfig,
  state: { records: Record<string, LogRecord[]>; roster: Pick<Member, "name">[] },
  max = 10,
): WatcherFix[] {
  const health = cfg.logs.find((l) => l.key === HEALTH_LOG);
  if (!health || !health.fields.some((f) => f.key === "owner") || !health.fields.some((f) => f.key === "platform")) return [];
  const owners = platformOwners(state.records[HEALTH_LOG] ?? [], state.roster);
  if (!owners.size) return [];
  const fixes: WatcherFix[] = [];
  for (const log of cfg.logs) {
    if (log.key === HEALTH_LOG) continue;
    const ownerKey = ownerFieldOf(cfg, log.key);
    const statusKey = log.statusFlow?.field ?? log.fields.find((f) => f.key === "status")?.key ?? null;
    if (!ownerKey || !statusKey || !log.fields.some((f) => f.key === "platform")) continue;
    const ownerLabel = log.fields.find((f) => f.key === ownerKey)?.label ?? "Assigned to";
    const done = new Set((log.statusFlow?.doneOn ?? ["Done", "Closed", "Resolved"]).map((s) => s.toLowerCase()));
    const titleKey = log.fields.find((f) => f.type === "text" && f.required)?.key ?? log.fields.find((f) => f.type === "text")?.key ?? "id";
    const open = (state.records[log.key] ?? []).filter((r) => !done.has(String(r[statusKey] ?? "").toLowerCase()));
    const unassigned = open.filter((r) => !splitMulti(r[ownerKey]).length);
    for (const r of unassigned) {
      if (fixes.length >= max) return fixes;
      const platforms = splitMulti(r.platform);
      if (platforms.length !== 1) continue;
      const hit = owners.get(platforms[0].toLowerCase());
      if (!hit) continue;
      const title = String(r[titleKey] ?? r.id).slice(0, 160);
      fixes.push({
        action: { kind: "update", workspace: cfg.id, logKey: log.key, id: r.id, values: { [ownerKey]: hit.owner } },
        card: {
          token: "",
          kind: "update",
          title: `Update ${log.singular}: ${title}`,
          workspace: cfg.id,
          workspaceName: cfg.name,
          logLabel: log.label,
          fields: [
            { label: ownerLabel, value: `— → ${hit.owner}` },
            { label: "Platform", value: platforms[0] },
            { label: "Status", value: String(r[statusKey] ?? "") || "—" },
          ],
          origin: "agent",
        },
        dedupeKey: `${ASSIGN_OWNER_FIX}:${cfg.id}:${log.key}:${r.id}:${shortHash(hit.owner.toLowerCase())}`,
        meta: {
          origin: "watcher",
          count: 1,
          evidence: `${cfg.name}: ${unassigned.length} open ${log.label} entr${unassigned.length === 1 ? "y has" : "ies have"} nobody assigned; this one is on ${platforms[0]}, whose platform owner is ${hit.owner} (${health.label}${hit.month ? `, ${hit.month}` : ""}).`,
          summary: `Assign "${title}" (${cfg.name} · ${log.label}) to ${hit.owner}, the ${platforms[0]} platform owner. Nobody is assigned to it now.`,
          changes: [{ record: title, field: ownerLabel, from: "", to: hit.owner }],
        },
      });
    }
  }
  return fixes;
}
