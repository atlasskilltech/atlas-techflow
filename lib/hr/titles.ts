/**
 * Roster designations from HRMS: each team member's "title" is their real
 * designation in HRMS, matched by e-mail, else by a name only one person in
 * HRMS has (exact, then first + last name). The role group (which sets KPI
 * targets and weights) is NOT touched.
 */
import type { Member } from "@/lib/types";
import type { HrDirectory } from "./directory";

const fold = (s: string) => s.replace(/[^a-z0-9 ]+/gi, " ").replace(/\s+/g, " ").trim().toLowerCase();
const loose = (s: string) => {
  const w = fold(s).split(" ").filter(Boolean);
  return w.length >= 2 ? `${w[0]} ${w[w.length - 1]}` : "";
};

export type TitleMatchHow = "email" | "name" | "first-last" | "ambiguous" | "no-designation" | "not-found";

export interface TitleMatch {
  member: Member;
  how: TitleMatchHow;
  designation: string | null;
  hrName: string | null;
}

interface Hit {
  name: string;
  designation: string | null;
}

/** How each roster member matches HRMS. Pure. */
export function titleMatches(roster: Member[], dir: HrDirectory): TitleMatch[] {
  const byEmail = new Map<string, Hit>();
  const byName = new Map<string, Hit[]>();
  const byLoose = new Map<string, Hit[]>();
  const add = (map: Map<string, Hit[]>, k: string, h: Hit) => {
    if (!k) return;
    const list = map.get(k) ?? [];
    if (!list.some((x) => x.designation === h.designation)) list.push(h);
    map.set(k, list);
  };
  for (const list of Object.values(dir.people)) {
    for (const p of list) {
      const h = { name: p.name, designation: p.designation };
      if (p.email) byEmail.set(p.email.toLowerCase(), h);
      add(byName, fold(p.name), h);
      add(byLoose, loose(p.name), h);
    }
  }
  return roster.map((member) => {
    const email = (member.email ?? "").trim().toLowerCase();
    const viaEmail = email ? byEmail.get(email) : undefined;
    if (viaEmail) return result(member, "email", [viaEmail]);
    const named = byName.get(fold(member.name));
    if (named) return result(member, "name", named);
    const l = loose(member.name);
    const near = l ? byLoose.get(l) : undefined;
    if (near) return result(member, "first-last", near);
    return { member, how: "not-found", designation: null, hrName: null };
  });
}

function result(member: Member, how: TitleMatchHow, hits: Hit[]): TitleMatch {
  if (hits.length > 1) return { member, how: "ambiguous", designation: null, hrName: null };
  const h = hits[0];
  if (!h.designation) return { member, how: "no-designation", designation: null, hrName: h.name };
  return { member, how, designation: h.designation, hrName: h.name };
}

/** Members whose title should change, with the HRMS designation. Pure. */
export function titleUpdates(roster: Member[], dir: HrDirectory): { member: Member; title: string }[] {
  return titleMatches(roster, dir)
    .filter((m) => m.designation && m.designation !== (m.member.title ?? "").trim())
    .map((m) => ({ member: m.member, title: m.designation as string }));
}
