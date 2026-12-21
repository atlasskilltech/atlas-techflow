"use client";

import { useState } from "react";
import { Building2, Crown, X } from "lucide-react";
import { Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import type { PortalOwner } from "@/lib/survey/def";
import type { HrDir } from "./hr";

export interface Recipients {
  /** Whole departments: everyone in them. */
  departments: string[];
  /** People picked one by one. */
  people: { department: string; name: string }[];
}

export const NO_RECIPIENTS: Recipients = { departments: [], people: [] };

const samePerson = (a: { department: string; name: string }, b: { department: string; name: string }) => a.department === b.department && a.name === b.name;

/**
 * Who gets the survey: choose a department, then tick the people in it (or
 * everyone). Portal owners are marked, so the owner of a portal can be picked
 * from their department; they get the owner's e-mail (rate your own portal).
 */
export function RecipientPicker({
  dir,
  owners,
  value,
  onChange,
}: {
  dir: HrDir;
  owners: (PortalOwner & { portals: string[] })[];
  value: Recipients;
  onChange: (v: Recipients) => void;
}) {
  const [dept, setDept] = useState("");
  const people = dept ? (dir.people[dept] ?? []) : [];
  const whole = value.departments.includes(dept);
  const ownerOf = (d: string, name: string) => owners.find((o) => o.department === d && o.name === name);
  const deptOwners = people.filter((p) => ownerOf(dept, p.name));
  const ownersByDept = new Map<string, number>();
  for (const o of owners) if (o.department) ownersByDept.set(o.department, (ownersByDept.get(o.department) ?? 0) + 1);

  const togglePerson = (name: string) => {
    const p = { department: dept, name };
    const on = value.people.some((x) => samePerson(x, p));
    onChange({ ...value, people: on ? value.people.filter((x) => !samePerson(x, p)) : [...value.people, p] });
  };
  const toggleWhole = () =>
    onChange({
      departments: whole ? value.departments.filter((d) => d !== dept) : [...value.departments, dept],
      // everyone in the department covers the people picked from it
      people: whole ? value.people : value.people.filter((x) => x.department !== dept),
    });
  const pickOwners = () => {
    const add = deptOwners.map((p) => ({ department: dept, name: p.name })).filter((p) => !value.people.some((x) => samePerson(x, p)));
    onChange({ ...value, people: [...value.people, ...add] });
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department" className="h-9 w-full max-w-sm text-sm">
          <option value="">Choose a department…</option>
          {dir.departments.map((d) => (
            <option key={d} value={d}>
              {d}
              {ownersByDept.get(d) ? ` · ${ownersByDept.get(d)} portal owner${ownersByDept.get(d) === 1 ? "" : "s"}` : ""}
            </option>
          ))}
        </Select>
        {dept && deptOwners.length > 0 && !whole && (
          <button type="button" onClick={pickOwners} className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-accent px-2.5 py-1 text-xs font-medium text-primary">
            <Crown className="h-3 w-3" /> Pick the portal owner{deptOwners.length === 1 ? "" : "s"} ({deptOwners.length})
          </button>
        )}
      </div>

      {dept && (
        <div className="rounded-lg border border-border">
          <label className="flex cursor-pointer items-center gap-2.5 border-b border-border bg-surface-2 px-3 py-2 text-sm font-medium text-foreground">
            <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={whole} onChange={toggleWhole} />
            Everyone in {dept} ({people.length})
          </label>
          {people.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted">HRMS lists nobody in this department.</p>
          ) : (
            <ul className="scroll-thin grid max-h-64 gap-x-4 overflow-y-auto px-3 py-2 sm:grid-cols-2">
              {people.map((p) => {
                const own = ownerOf(dept, p.name);
                const on = whole || value.people.some((x) => samePerson(x, { department: dept, name: p.name }));
                return (
                  <li key={p.name}>
                    <label className={cn("flex items-start gap-2.5 rounded px-1 py-1.5 text-sm", whole ? "opacity-60" : "cursor-pointer hover:bg-surface-2")}>
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
                        checked={on}
                        disabled={whole}
                        onChange={() => togglePerson(p.name)}
                      />
                      <span className="min-w-0">
                        <span className="block text-foreground">{p.name}</span>
                        {p.designation && <span className="block text-[11px] text-muted">{p.designation}</span>}
                        {own && (
                          <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-accent px-1.5 py-px text-[10px] font-medium text-primary">
                            <Crown className="h-2.5 w-2.5" /> Owner · {own.portals.join(", ")}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {(value.departments.length > 0 || value.people.length > 0) && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">Sending to</p>
          <div className="flex flex-wrap gap-1.5">
            {value.departments.map((d) => (
              <Chip key={`d:${d}`} onRemove={() => onChange({ ...value, departments: value.departments.filter((x) => x !== d) })}>
                <Building2 className="h-3 w-3 text-muted" /> Everyone in {d} ({(dir.people[d] ?? []).length})
              </Chip>
            ))}
            {value.people.map((p) => (
              <Chip key={`p:${p.department}:${p.name}`} onRemove={() => onChange({ ...value, people: value.people.filter((x) => !samePerson(x, p)) })}>
                {ownerOf(p.department, p.name) && <Crown className="h-3 w-3 text-primary" />}
                {p.name}
                <span className="text-muted">· {p.department}</span>
              </Chip>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 py-0.5 pl-2.5 pr-1 text-xs text-foreground">
      {children}
      <button type="button" className="rounded p-0.5 text-muted hover:text-red" aria-label="Remove" onClick={onRemove}>
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

/** How many people the choice reaches (a person in a whole department counts once). */
export function recipientCount(dir: HrDir | null, v: Recipients): number {
  const whole = v.departments.reduce((n, d) => n + (dir?.people[d] ?? []).length, 0);
  return whole + v.people.filter((p) => !v.departments.includes(p.department)).length;
}
