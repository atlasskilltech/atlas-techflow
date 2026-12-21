"use client";

import { useState } from "react";
import { Building2, Crown, Users, X } from "lucide-react";
import { Combobox } from "@/components/ui/combobox";
import type { PortalOwner } from "@/lib/survey/def";
import { personKey, splitKey, type HrDir } from "./hr";

export interface Recipients {
  /** Whole departments: everyone in them. */
  departments: string[];
  /** People picked one by one. */
  people: { department: string; name: string }[];
}

export const NO_RECIPIENTS: Recipients = { departments: [], people: [] };

const samePerson = (a: { department: string; name: string }, b: { department: string; name: string }) => a.department === b.department && a.name === b.name;

/**
 * Who gets the survey: choose departments, then the people in them (several of
 * each, with search), or everyone in them. Portal owners are marked, and can be
 * picked in one click; they get the owner's e-mail (rate your own portal).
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
  const [depts, setDepts] = useState<string[]>([]);
  const ownerOf = (d: string, name: string) => owners.find((o) => o.department === d && o.name === name);
  const ownersByDept = new Map<string, number>();
  for (const o of owners) if (o.department) ownersByDept.set(o.department, (ownersByDept.get(o.department) ?? 0) + 1);

  // people of the departments being browsed (not those already sent to as a whole)
  const browse = depts.filter((d) => !value.departments.includes(d));
  const options = browse.flatMap((d) =>
    (dir.people[d] ?? []).map((p) => {
      const own = ownerOf(d, p.name);
      return {
        value: personKey(d, p.name),
        label: own ? `${p.name} ★` : p.name,
        hint: [own ? `Owner · ${own.portals.join(", ")}` : "", p.designation, browse.length > 1 ? d : ""].filter(Boolean).join(" · ") || undefined,
      };
    }),
  );
  const pickedHere = value.people.filter((p) => browse.includes(p.department)).map((p) => personKey(p.department, p.name));
  const setPicked = (keys: string[]) =>
    onChange({ ...value, people: [...value.people.filter((p) => !browse.includes(p.department)), ...keys.map(splitKey)] });
  const ownersHere = browse.flatMap((d) => (dir.people[d] ?? []).filter((p) => ownerOf(d, p.name)).map((p) => personKey(d, p.name)));
  const ownersLeft = ownersHere.filter((k) => !pickedHere.includes(k));
  const everyone = browse.reduce((n, d) => n + (dir.people[d] ?? []).length, 0);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start gap-2">
        <Combobox
          multiple
          values={depts}
          onChangeMulti={setDepts}
          options={dir.departments.map((d) => ({
            value: d,
            label: d,
            hint: [`${(dir.people[d] ?? []).length} people`, ownersByDept.get(d) ? `${ownersByDept.get(d)} portal owner${ownersByDept.get(d) === 1 ? "" : "s"}` : ""]
              .filter(Boolean)
              .join(" · "),
          }))}
          placeholder="Departments…"
          searchThreshold={0}
          aria-label="Departments"
          className="w-full sm:w-80"
        />
        <Combobox
          multiple
          values={pickedHere}
          onChangeMulti={setPicked}
          options={options}
          placeholder={!depts.length ? "Choose departments first" : !browse.length ? "Everyone in them is chosen" : options.length ? "People…" : "Nobody in HRMS"}
          disabled={!browse.length}
          searchThreshold={0}
          aria-label="People"
          className="w-full sm:w-80"
        />
      </div>
      {browse.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {ownersLeft.length > 0 && (
            <button
              type="button"
              onClick={() => setPicked([...pickedHere, ...ownersLeft])}
              className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-accent px-2.5 py-1 text-xs font-medium text-primary"
            >
              <Crown className="h-3 w-3" /> Pick the portal owner{ownersLeft.length === 1 ? "" : "s"} ({ownersLeft.length})
            </button>
          )}
          {everyone > 0 && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  departments: [...value.departments, ...browse],
                  // everyone in a department covers the people picked from it
                  people: value.people.filter((p) => !browse.includes(p.department)),
                })
              }
              className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-foreground hover:border-primary/40"
            >
              <Users className="h-3 w-3" /> Everyone in {browse.length === 1 ? browse[0] : `these ${browse.length} departments`} ({everyone})
            </button>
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
