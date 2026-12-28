/**
 * Who can be picked as a platform owner: the people in HRMS, by their HRMS name.
 * KPIs are credited by the ROSTER name, so someone on the team is stored under that,
 * whatever HRMS calls them. Pure, client-safe.
 */
import type { Member } from "@/lib/types";
import type { ComboOption } from "@/lib/ui/combobox-filter";
import type { HrDirectory } from "./directory";
import { titleMatches } from "./titles";

/** HRMS name → roster name, for the team members found in HRMS (e-mail first, then name). Needs the e-mails, so server-side. */
export function rosterInHr(roster: Member[], dir: HrDirectory): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of titleMatches(roster, dir)) if (m.hrName && !out[m.hrName]) out[m.hrName] = m.member.name;
  return out;
}

export interface OwnerPerson {
  name: string;
  designation: string | null;
  department?: string;
}

/** Everyone in the directory, with their department. */
export function ownerPeople(people: Record<string, { name: string; designation: string | null }[]>): OwnerPerson[] {
  return Object.entries(people).flatMap(([department, list]) => list.map((p) => ({ name: p.name, designation: p.designation, department })));
}

/** The team first, then everyone else in HRMS, A→Z. Names already chosen stay in the list. */
export function ownerOptions(people: OwnerPerson[], onTeam: Record<string, string>, chosen: string[]): ComboOption[] {
  const seen = new Set<string>();
  const team: ComboOption[] = [];
  const others: ComboOption[] = [];
  for (const p of [...people].sort((a, b) => a.name.localeCompare(b.name))) {
    const value = onTeam[p.name] ?? p.name;
    // ";" separates several owners in the stored value
    if (!value || value.includes(";") || seen.has(value)) continue;
    seen.add(value);
    const hint = [p.designation, p.department].filter(Boolean);
    if (onTeam[p.name]) team.push({ value, label: p.name, hint: hint.join(" · ") || undefined });
    else others.push({ value, label: p.name, hint: [...hint, "not on the team roster, so not scored"].join(" · ") });
  }
  const kept = chosen.filter((c) => c && !seen.has(c)).map((c) => ({ value: c, label: c }));
  return [...kept, ...team, ...others];
}
