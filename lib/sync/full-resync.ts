/**
 * When the sync re-reads every portal from the start date by itself, so nobody
 * has to press "Re-sync". Pure — no DB, unit tested.
 *
 * The incremental sync only reads what CHANGED in a portal since its cursor. A
 * ticket that did not change is never read again, so anything that changes WHO
 * gets credit for old work needs a full re-read:
 *  - a team member added / renamed in TechTrack (their past tickets),
 *  - an alias linked or removed,
 *  - a portal connected, disconnected or switched API ↔ database,
 *  - the crediting rules themselves changed (SYNC_RULES_VERSION, bump on deploy),
 * plus a periodic full pass (SYNC_FULL_EVERY_HOURS, default 6) that catches
 * anything else, e.g. a fix deployed on a portal's side.
 */
import { createHash } from "node:crypto";
import type { TeamPerson } from "./types";

/** Bump when a change to the crediting rules must re-credit old tickets. */
export const SYNC_RULES_VERSION = "2026-12-30.1"; // only "bug" tickets are bugs; Work type exactly as the portal sends it

/** The sync_state row that remembers the last full re-read. */
export const FULL_RESYNC_KEY = "__full_resync__";

export function fullResyncEveryMs(): number {
  const h = Number(process.env.SYNC_FULL_EVERY_HOURS);
  return (Number.isFinite(h) && h > 0 ? h : 6) * 3_600_000;
}

/** A short fingerprint (fits sync_state.cursor_value) of everything that decides credit. */
export function syncFingerprint(input: {
  team: TeamPerson[];
  aliases: { source: string; alias: string; memberEmail: string }[];
  sources: { id: string; stateKey?: string; mode?: string; configured: boolean }[];
  rulesVersion?: string;
}): string {
  const lines = [
    `rules:${input.rulesVersion ?? SYNC_RULES_VERSION}`,
    ...input.team.map((t) => `team:${t.email.trim().toLowerCase()}|${t.name.trim().toLowerCase()}`).sort(),
    ...input.aliases
      .map((a) => `alias:${a.source}|${a.alias.trim().toLowerCase()}|${a.memberEmail.trim().toLowerCase()}`)
      .sort(),
    ...input.sources.map((s) => `src:${s.stateKey ?? s.id}|${s.mode ?? ""}|${s.configured ? 1 : 0}`).sort(),
  ];
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export type FullResyncReason = "first_run" | "changed" | "periodic" | null;

/** Whether this run should start every source again from the start date, and why. */
export function fullResyncReason(
  last: { cursor: string | null; lastRunAt: Date | null } | undefined,
  fingerprint: string,
  now: Date = new Date(),
  everyMs: number = fullResyncEveryMs(),
): FullResyncReason {
  if (!last || !last.cursor || !last.lastRunAt) return "first_run";
  if (last.cursor !== fingerprint) return "changed";
  const at = new Date(last.lastRunAt).getTime();
  if (!Number.isFinite(at) || now.getTime() - at >= everyMs) return "periodic";
  return null;
}
