/**
 * Options for a form field fed by the HRMS directory. Pure — unit tested.
 * A value the record already holds is always kept as an option, so editing an
 * old entry (or one whose person has since left) never silently blanks it.
 */
import type { LogField } from "@/lib/types";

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

const withCurrent = (opts: Opt[], current: string): Opt[] =>
  current && !opts.some((o) => o.value === current) ? [{ value: current, label: current }, ...opts] : opts;

/** null = not an HR field, or HRMS unavailable for departments (use the normal list). */
export function hrOptions(
  field: LogField,
  dir: Directory | null,
  form: Record<string, string>,
): Opt[] | null {
  const current = form[field.key] ?? "";
  if (field.hrSource === "departments") {
    if (!dir || dir.departments.length === 0) return null;
    return withCurrent(dir.departments.map((d) => ({ value: d, label: d })), current);
  }
  if (field.hrSource === "people") {
    const dept = field.dependsOn ? (form[field.dependsOn] ?? "") : "";
    const people = dept && dir ? (dir.people[dept] ?? []) : [];
    return withCurrent(
      people.map((p) => (p.designation ? { value: p.name, label: p.name, hint: p.designation } : { value: p.name, label: p.name })),
      current,
    );
  }
  return null;
}

/** When the department changes, drop a person who isn't in the new department. */
export function keepDependent(field: LogField, dir: Directory | null, form: Record<string, string>): boolean {
  if (field.hrSource !== "people" || !field.dependsOn) return true;
  const v = form[field.key];
  if (!v) return true;
  const dept = form[field.dependsOn];
  return Boolean(dept && dir?.people[dept]?.some((p) => p.name === v));
}
