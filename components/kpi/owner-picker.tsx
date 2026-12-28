"use client";

/** Picks a platform's owners (one or several) from the HRMS employee master. */
import { useEffect, useMemo, useState } from "react";
import { ownerOptions, ownerPeople, type OwnerPerson } from "@/lib/hr/owner-options";
import { joinMulti, splitMulti } from "@/lib/log/multi";
import { useWorkspace } from "@/components/providers/workspace-store";
import { Combobox } from "@/components/ui/combobox";

interface Directory {
  source: "hr" | "none";
  people: Record<string, { name: string; designation: string | null }[]>;
  onTeam?: Record<string, string>;
}

export interface OwnerSource {
  /** "loading", "hr", or "roster" when HRMS can't be read and the team roster is offered instead. */
  from: "loading" | "hr" | "roster";
  people: OwnerPerson[];
  onTeam: Record<string, string>;
}

/** One read for all the pickers of a page. */
export function useOwnerSource(workspace: string, enabled = true): OwnerSource {
  const { state } = useWorkspace();
  const [dir, setDir] = useState<Directory | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch(`/api/hr/directory?workspace=${encodeURIComponent(workspace)}`)
      .then((r) => (r.ok ? (r.json() as Promise<Directory>) : null))
      .catch(() => null)
      .then((d) => {
        if (live) setDir(d ?? { source: "none", people: {} });
      });
    return () => {
      live = false;
    };
  }, [workspace, enabled]);
  return useMemo(() => {
    if (!dir) return { from: "loading", people: [], onTeam: {} };
    if (dir.source === "hr") return { from: "hr", people: ownerPeople(dir.people), onTeam: dir.onTeam ?? {} };
    return {
      from: "roster",
      people: state.roster.map((m) => ({ name: m.name, designation: m.title || m.roleGroup || null })),
      onTeam: Object.fromEntries(state.roster.map((m) => [m.name, m.name])),
    };
  }, [dir, state.roster]);
}

export function OwnerPicker({ platform, value, onChange, source, disabled, className }: { platform: string; value: string; onChange: (value: string) => void; source: OwnerSource; disabled?: boolean; className?: string }) {
  const values = splitMulti(value);
  const options = useMemo(() => ownerOptions(source.people, source.onTeam, splitMulti(value)), [source, value]);
  return (
    <Combobox
      multiple
      values={values}
      onChangeMulti={(v) => onChange(joinMulti(v))}
      options={options}
      placeholder={source.from === "loading" ? "Loading…" : "No owner"}
      disabled={disabled || source.from === "loading"}
      className={className}
      aria-label={`${platform}: owners`}
    />
  );
}
