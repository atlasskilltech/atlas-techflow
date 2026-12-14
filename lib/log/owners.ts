/**
 * Who an employee's NEW entry is assigned to. They are always on it (first,
 * can't be taken off) and may add teammates from the roster; anyone else is
 * dropped. A single-owner field is just them. On EDIT an employee can't change
 * the assignees at all (only a Manager / Admin can). Client-safe, pure.
 */
import { joinMulti, splitMulti } from "./multi";

export function employeeAssignees(requested: unknown, me: string, roster: string[], multiple: boolean): string {
  if (!multiple) return me;
  const byLower = new Map(roster.map((n) => [n.toLowerCase(), n]));
  const out = [me];
  for (const v of splitMulti(typeof requested === "string" ? requested : requested == null ? "" : String(requested))) {
    const name = byLower.get(v.toLowerCase());
    if (name && !out.some((o) => o.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return joinMulti(out);
}
