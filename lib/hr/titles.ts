/**
 * Roster designations from HRMS: each team member's "title" is their real
 * designation in HRMS, matched by e-mail (else by a name only one person in
 * HRMS has). The role group (which sets KPI targets and weights) is NOT touched.
 */
import type { Member } from "@/lib/types";
import type { HrDirectory } from "./directory";

const fold = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Members whose title should change, with the HRMS designation. Pure. */
export function titleUpdates(roster: Member[], dir: HrDirectory): { member: Member; title: string }[] {
  const byEmail = new Map<string, string>();
  const byName = new Map<string, string | null>(); // null = more than one person with this name
  for (const list of Object.values(dir.people)) {
    for (const p of list) {
      if (!p.designation) continue;
      if (p.email) byEmail.set(p.email.toLowerCase(), p.designation);
      const k = fold(p.name);
      byName.set(k, byName.has(k) && byName.get(k) !== p.designation ? null : p.designation);
    }
  }
  const out: { member: Member; title: string }[] = [];
  for (const m of roster) {
    const email = (m.email ?? "").trim().toLowerCase();
    const title = (email && byEmail.get(email)) || byName.get(fold(m.name)) || null;
    if (title && title !== (m.title ?? "").trim()) out.push({ member: m, title });
  }
  return out;
}
