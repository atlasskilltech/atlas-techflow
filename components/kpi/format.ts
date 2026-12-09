import type { KpiUnit, StatusThresholds } from "@/lib/types";
import { fmtNum, fmtPct, round } from "@/lib/utils";

/** Format a raw actual value for display according to its unit. */
export function formatActual(unit: KpiUnit, v: number | null): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (unit === "ratio") return fmtPct(v, 0);
  if (unit === "rating") return fmtNum(v, 2);
  return `${round(v, 0)}`;
}

/** Format a target value (same rules as actual). */
export function formatTarget(unit: KpiUnit, v: number): string {
  if (unit === "ratio") return fmtPct(v, 0);
  if (unit === "rating") return fmtNum(v, 1);
  return `${round(v, 0)}`;
}

export type AttainTone = "green" | "amber" | "red" | "muted";

export function attainTone(attainment: number | null, t: StatusThresholds): AttainTone {
  if (attainment === null) return "muted";
  if (attainment >= t.green) return "green";
  if (attainment >= t.amber) return "amber";
  return "red";
}

export const attainBg: Record<AttainTone, string> = {
  green: "bg-green-soft text-green",
  amber: "bg-amber-soft text-amber",
  red: "bg-red-soft text-red",
  muted: "bg-surface-2 text-muted",
};
