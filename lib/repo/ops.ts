/**
 * Per-entry write operations sent to POST /api/workspace/[id].
 * Shared by the browser store and the server route (no server imports here).
 */
import type { ConfigState, LogRecord, LogValue, Member, Review, WorkspaceConfig, WorkspaceState } from "@/lib/types";

export type WorkspaceOp =
  | { op: "init"; state: Pick<WorkspaceState, "config" | "period" | "scorecard" | "trendFirstMonth"> }
  | { op: "record.add"; logKey: string; record: LogRecord; attachmentIds?: string[] }
  | { op: "record.update"; id: string; patch: Record<string, LogValue | undefined>; attachmentIds?: string[] }
  | { op: "record.delete"; id: string }
  | { op: "record.import"; logKey: string; records: LogRecord[] }
  | { op: "member.add"; member: Member }
  | { op: "member.update"; id: string; patch: Partial<Member> }
  | { op: "member.delete"; id: string }
  | { op: "member.reorder"; ids: string[] }
  | { op: "config.patch"; patch: Partial<ConfigState> }
  | { op: "review.save"; review: Review };

/** The roster ("Assigned to"-style) field of a log, e.g. tickets → assignedTo. */
export function ownerFieldOf(config: WorkspaceConfig, logKey: string): string | null {
  const log = config.logs.find((l) => l.key === logKey);
  return log?.fields.find((f) => f.listKey === "members")?.key ?? null;
}

/** logKey → owner field, for every log in the workspace. */
export function ownerFields(config: WorkspaceConfig): Record<string, string> {
  const out: Record<string, string> = {};
  for (const log of config.logs) {
    const f = ownerFieldOf(config, log.key);
    if (f) out[log.key] = f;
  }
  return out;
}

/** Role group for members added automatically: the general one if there is one. */
export function defaultRoleGroup(config: WorkspaceConfig): string {
  return config.roleGroups.find((g) => /all-round/i.test(g)) ?? config.roleGroups[0] ?? "";
}
