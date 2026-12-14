/**
 * Fields that take several values (e.g. a work item assigned to two people)
 * store them as one string joined with "; " — so the Excel template, CSV and
 * every existing single-value entry keep working unchanged. Pure.
 */
import type { LogValue } from "@/lib/types";

export const MULTI_SEP = "; ";

/** "A; B" → ["A", "B"]; a single value → [value]; blank → []. */
export function splitMulti(v: LogValue | undefined): string[] {
  if (v === null || v === undefined) return [];
  return [
    ...new Set(
      String(v)
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

export function joinMulti(values: string[]): string {
  return [...new Set(values.map((s) => s.trim()).filter(Boolean))].join(MULTI_SEP);
}

/** Whether the stored value is, or includes, `x`. */
export function hasValue(v: LogValue | undefined, x: string): boolean {
  return splitMulti(v).includes(x.trim());
}
