/**
 * Roster designations from HRMS: each team member's Role / Title is their real
 * designation in HRMS, matched by E-MAIL ONLY. A name match is reported (so the
 * roster says why nothing changed) but never written: two people can share a
 * name, and the e-mail is the identity both systems agree on.
 *
 * KPI targets follow the designation: when the designation is one of the team
 * type's target roles (KPI Targets columns), the member's target role (the
 * stored `roleGroup` field) is set to it too. A designation with no targets
 * column keeps the member's current target role, and the report says so.
 */
import type { Member } from "@/lib/types";
import type { HrDirectory } from "./directory";

const fold = (s: string) => s.replace(/[^a-z0-9 ]+/gi, " ").replace(/\s+/g, " ").trim().toLowerCase();
const loose = (s: string) => {
  const w = fold(s).split(" ").filter(Boolean);
  return w.length >= 2 ? `${w[0]} ${w[w.length - 1]}` : "";
};

export type TitleMatchHow = "email" | "name" | "first-last" | "name-only" | "ambiguous" | "no-designation" | "not-found";

export interface TitleMatch {
  member: Member;
  how: TitleMatchHow;
  designation: string | null;
  hrName: string | null;
  /** E-mails HRMS holds for a person found by name only — why the e-mail didn't match. */
  hrEmails?: string[];
}

interface Hit {
  name: string;
  designation: string | null;
  emails: string[];
}

/** How each roster member matches HRMS. Pure. */
export function titleMatches(roster: Member[], dir: HrDirectory, opts: { emailOnly?: boolean } = {}): TitleMatch[] {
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
      const emails = [...new Set([p.email, ...(p.emails ?? [])].filter((e): e is string => Boolean(e)).map((e) => e.toLowerCase()))];
      const h = { name: p.name, designation: p.designation, emails };
      for (const e of emails) if (!byEmail.has(e)) byEmail.set(e, h);
      add(byName, fold(p.name), h);
      add(byLoose, loose(p.name), h);
    }
  }
  return roster.map((member) => {
    const email = (member.email ?? "").trim().toLowerCase();
    const viaEmail = email ? byEmail.get(email) : undefined;
    if (viaEmail) return result(member, "email", [viaEmail]);
    const named = byName.get(fold(member.name));
    const l = loose(member.name);
    const near = named ?? (l ? byLoose.get(l) : undefined);
    if (opts.emailOnly) {
      // Found only by name: say who, but write nothing.
      if (near && near.length === 1) {
        return { member, how: "name-only", designation: near[0].designation, hrName: near[0].name, hrEmails: near[0].emails };
      }
      if (near && near.length > 1) return { member, how: "ambiguous", designation: null, hrName: null };
      return { member, how: "not-found", designation: null, hrName: null };
    }
    if (named) return result(member, "name", named);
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

/** Members whose title should change, with the HRMS designation (any match). Pure. */
export function titleUpdates(roster: Member[], dir: HrDirectory): { member: Member; title: string }[] {
  return titleMatches(roster, dir)
    .filter((m) => m.designation && m.designation !== (m.member.title ?? "").trim())
    .map((m) => ({ member: m.member, title: m.designation as string }));
}

/** The KPI Targets column a designation belongs to (case / spacing / punctuation folded), or null. */
export function targetRoleFor(designation: string | null | undefined, roleGroups: string[]): string | null {
  const d = fold(designation ?? "");
  if (!d) return null;
  return roleGroups.find((rg) => fold(rg) === d) ?? null;
}

export interface TitleSyncRow {
  memberId: string;
  name: string;
  email: string | null;
  how: TitleMatchHow;
  hrName: string | null;
  /** E-mails HRMS has for a name-only match (shown so the roster e-mail can be fixed). */
  hrEmails: string[];
  /** HRMS designation (also set for a name-only match, which is never written). */
  designation: string | null;
  currentTitle: string;
  newTitle: string;
  currentTargetRole: string;
  newTargetRole: string;
  /** The designation has no KPI Targets column; targets stay on currentTargetRole. */
  noTargetColumn: boolean;
  /** Something will be (or was) written. */
  change: boolean;
}

/**
 * What an HRMS sync does to each roster member: e-mail matches only. The title
 * becomes the HRMS designation, and the target role follows it when the
 * designation is a targets column. Pure — the caller writes.
 */
export function planTitleSync(roster: Member[], dir: HrDirectory, roleGroups: string[]): TitleSyncRow[] {
  return titleMatches(roster, dir, { emailOnly: true }).map((m) => {
    const currentTitle = (m.member.title ?? "").trim();
    const currentTargetRole = m.member.roleGroup ?? "";
    const writes = m.how === "email" && !!m.designation;
    const newTitle = writes ? (m.designation as string) : currentTitle;
    const column = writes ? targetRoleFor(m.designation, roleGroups) : null;
    const newTargetRole = column ?? currentTargetRole;
    return {
      memberId: m.member.id,
      name: m.member.name,
      email: m.member.email ?? null,
      how: m.how,
      hrName: m.hrName,
      hrEmails: m.hrEmails ?? [],
      designation: m.designation,
      currentTitle,
      newTitle,
      currentTargetRole,
      newTargetRole,
      noTargetColumn: writes && !column,
      change: newTitle !== currentTitle || newTargetRole !== currentTargetRole,
    };
  });
}
