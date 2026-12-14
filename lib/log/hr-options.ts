/**
 * Options for a form field fed by the HRMS directory. Pure — unit tested.
 * Values a record already holds are always kept as options, so editing an old
 * entry (or one whose person has since left) never silently blanks it.
 * Fields may hold several values ("A; B", see lib/log/multi.ts).
 */
import type { LogField } from "@/lib/types";
import { joinMulti, splitMulti } from "./multi";

export interface Opt {
  value: string;
  label: string;
  /** Second line, e.g. the designation. */
  hint?: string;
}

export interface Directory {
  departments: string[];
  people: Record<string, { name: string; designation: string | null }[]>;
}

const withCurrent = (opts: Opt[], current: string): Opt[] => {
  const missing = splitMulti(current).filter((v) => !opts.some((o) => o.value === v));
  return [...missing.map((v) => ({ value: v, label: v })), ...opts];
};

/** The people in the chosen department(s), each once. */
function peopleIn(dir: Directory, depts: string[]): Opt[] {
  const many = depts.length > 1;
  const out: Opt[] = [];
  const seen = new Set<string>();
  for (const d of depts) {
    for (const p of dir.people[d] ?? []) {
      if (seen.has(p.name)) continue;
      seen.add(p.name);
      const hint = [p.designation, many ? d : null].filter(Boolean).join(" · ");
      out.push(hint ? { value: p.name, label: p.name, hint } : { value: p.name, label: p.name });
    }
  }
  return many ? out.sort((a, b) => a.label.localeCompare(b.label)) : out;
}

/** null = not an HR field, or HRMS unavailable for departments (use the normal list). */
export function hrOptions(field: LogField, dir: Directory | null, form: Record<string, string>): Opt[] | null {
  const current = form[field.key] ?? "";
  if (field.hrSource === "departments") {
    if (!dir || dir.departments.length === 0) return null;
    return withCurrent(dir.departments.map((d) => ({ value: d, label: d })), current);
  }
  if (field.hrSource === "people") {
    const depts = field.dependsOn ? splitMulti(form[field.dependsOn]) : [];
    return withCurrent(depts.length && dir ? peopleIn(dir, depts) : [], current);
  }
  return null;
}

/**
 * After the department changes, the person field keeps only people who are in
 * one of the chosen departments. Returns the new value.
 */
export function dependentValue(field: LogField, dir: Directory | null, form: Record<string, string>): string {
  const v = form[field.key] ?? "";
  if (field.hrSource !== "people" || !field.dependsOn || !v) return v;
  const depts = splitMulti(form[field.dependsOn]);
  if (!dir || depts.length === 0) return "";
  const names = new Set(peopleIn(dir, depts).map((o) => o.value));
  return joinMulti(splitMulti(v).filter((n) => names.has(n)));
}
