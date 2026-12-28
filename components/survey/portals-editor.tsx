"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { MAX_OWNERS, type PortalOwner, type SurveyDef } from "@/lib/survey/def";
import { surveyApi } from "./api";
import { personKey, splitKey, useHrDirectory, type HrDir } from "./hr";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The portals a survey covers, one row each, with their owner(s). An owner is
 * added by e-mail and checked against HRMS, which gives their name, department
 * and designation. An owner rates their own portal(s) only.
 */
export function PortalsEditor({ survey, onChange }: { survey: SurveyDef; onChange: (p: Pick<SurveyDef, "portals" | "owners">) => void }) {
  const [name, setName] = useState("");
  const dir = useHrDirectory();
  const owners = survey.owners ?? {};
  const setPortals = (portals: string[]) => {
    const kept: SurveyDef["owners"] = {};
    for (const p of portals) if (owners[p]?.length) kept[p] = owners[p];
    onChange({ portals, owners: kept });
  };
  const setOwners = (portal: string, list: PortalOwner[]) => {
    const next = { ...owners };
    if (list.length) next[portal] = list;
    else delete next[portal];
    onChange({ portals: survey.portals, owners: next });
  };
  const add = () => {
    const v = name.trim();
    if (v && !survey.portals.includes(v)) setPortals([...survey.portals, v]);
    setName("");
  };
  const moveTo = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= survey.portals.length) return;
    const out = [...survey.portals];
    [out[i], out[j]] = [out[j], out[i]];
    setPortals(out);
  };

  return (
    <div>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {survey.portals.map((p, i) => (
          <li key={p} className="grid gap-2 px-3 py-3 sm:grid-cols-[minmax(10rem,14rem)_1fr_auto] sm:items-start">
            <div className="flex items-center gap-2 pt-1">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-primary">{i + 1}</span>
              <span className="text-sm font-medium text-foreground">{p}</span>
            </div>
            <OwnerList surveyId={survey.id} dir={dir} portal={p} owners={owners[p] ?? []} onChange={(list) => setOwners(p, list)} />
            <div className="flex items-center gap-0.5 justify-self-end">
              <button
                type="button"
                className="rounded p-1 text-muted hover:text-primary disabled:opacity-30"
                aria-label={`Move ${p} up`}
                disabled={i === 0}
                onClick={() => moveTo(i, -1)}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="rounded p-1 text-muted hover:text-primary disabled:opacity-30"
                aria-label={`Move ${p} down`}
                disabled={i === survey.portals.length - 1}
                onClick={() => moveTo(i, 1)}
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="rounded p-1 text-muted hover:text-red"
                aria-label={`Remove ${p}`}
                onClick={() => setPortals(survey.portals.filter((x) => x !== p))}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Input
          value={name}
          placeholder="Add a portal, e.g. ATLAS LMS"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          className="h-8 max-w-xs text-sm"
        />
        <Button size="sm" variant="outline" onClick={add} disabled={!name.trim()}>
          <Plus className="h-3.5 w-3.5" /> Add portal
        </Button>
      </div>
    </div>
  );
}

function OwnerList({
  surveyId,
  dir,
  portal,
  owners,
  onChange,
}: {
  surveyId: string;
  dir: HrDir | null;
  portal: string;
  owners: PortalOwner[];
  onChange: (list: PortalOwner[]) => void;
}) {
  const [email, setEmail] = useState("");
  const [depts, setDepts] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]); // personKey()s
  const [typed, setTyped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // pick Departments → People from HRMS (several of each, with search); type an e-mail when HRMS can't be read, or by choice
  const pick = !typed && !!dir?.departments.length;
  const people = depts.flatMap((d) =>
    (dir?.people[d] ?? []).map((x) => ({
      value: personKey(d, x.name),
      label: x.name,
      hint: [x.designation, depts.length > 1 ? d : ""].filter(Boolean).join(" · ") || undefined,
    })),
  );
  const room = MAX_OWNERS - owners.length;
  const add = async () => {
    let asks: ({ email: string } | { department: string; name: string })[];
    if (pick) {
      if (!picked.length) return setError("Choose the department(s), then the people.");
      asks = picked
        .map(splitKey)
        .filter((p) => !owners.some((o) => o.name === p.name && o.department === p.department))
        .map((p) => ({ department: p.department, name: p.name }));
      if (!asks.length) return setError("They are already owners.");
    } else {
      const e = email.trim().toLowerCase();
      if (!EMAIL.test(e)) return setError("Type a full e-mail address.");
      if (owners.some((o) => o.email === e)) return setError("Already an owner.");
      asks = [{ email: e }];
    }
    if (asks.length > room) return setError(`A portal can have at most ${MAX_OWNERS} owners; pick ${room} or fewer.`);
    setBusy(true);
    setError("");
    const next = [...owners];
    const problems: string[] = [];
    for (const by of asks) {
      try {
        const { owner } = await surveyApi.lookupOwner(surveyId, by);
        if (!next.some((o) => o.email === owner.email)) next.push(owner);
      } catch (err) {
        problems.push(err instanceof Error ? err.message : "Could not check the owner in HRMS.");
      }
    }
    if (next.length > owners.length) onChange(next);
    setBusy(false);
    setError(problems.slice(0, 2).join(" ") + (problems.length > 2 ? ` (+${problems.length - 2} more)` : ""));
    if (!problems.length) {
      setEmail("");
      setPicked([]);
    }
  };
  return (
    <div className="min-w-0">
      {owners.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {owners.map((o) => (
            <span key={o.email} className="inline-flex max-w-full items-start gap-1.5 rounded-lg border border-border bg-surface-2 py-1 pl-2.5 pr-1 text-xs">
              <span className="min-w-0">
                <span className="block truncate font-medium text-foreground">{o.name || o.email}</span>
                <span className="block break-words text-[11px] text-muted">
                  {[o.designation, o.department].filter(Boolean).join(" · ") || "—"} · {o.email}
                </span>
              </span>
              <button
                type="button"
                className="rounded p-0.5 text-muted hover:text-red"
                aria-label={`Remove ${o.name || o.email} as owner of ${portal}`}
                onClick={() => onChange(owners.filter((x) => x.email !== o.email))}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {owners.length < MAX_OWNERS && (
        <div className="flex flex-wrap items-center gap-2">
          {pick ? (
            <>
              <Combobox
                multiple
                values={depts}
                onChangeMulti={(v) => {
                  setDepts(v);
                  setPicked((p) => p.filter((k) => v.includes(splitKey(k).department)));
                  setError("");
                }}
                options={dir!.departments.map((d) => ({ value: d, label: d, hint: dir!.people[d]?.length ? `${dir!.people[d].length} people` : undefined }))}
                placeholder="Departments…"
                searchThreshold={0}
                size="sm"
                aria-label={`Departments of the owners of ${portal}`}
                className="w-56"
              />
              <Combobox
                multiple
                values={picked}
                onChangeMulti={(v) => {
                  setPicked(v);
                  setError("");
                }}
                options={people}
                placeholder={!depts.length ? "Choose departments first" : people.length ? "People…" : "Nobody in HRMS"}
                disabled={!depts.length}
                searchThreshold={0}
                size="sm"
                aria-label={`Owners of ${portal}`}
                className="w-60"
              />
            </>
          ) : (
            <Input
              type="email"
              value={email}
              placeholder="Owner's e-mail (checked in HRMS)"
              aria-label={`Owner e-mail for ${portal}`}
              onChange={(e) => {
                setEmail(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void add();
                }
              }}
              className="h-8 min-w-0 max-w-xs text-sm"
            />
          )}
          <Button size="sm" variant="outline" onClick={() => void add()} disabled={busy || (pick ? !picked.length : !email.trim())}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}{" "}
            {pick && picked.length > 1 ? `Add ${picked.length} owners` : "Add owner"}
          </Button>
          {!!dir?.departments.length && (
            <button
              type="button"
              className="text-[11px] text-muted hover:text-primary"
              onClick={() => {
                setTyped((t) => !t);
                setError("");
              }}
            >
              {typed ? "Pick from HRMS" : "or type an e-mail"}
            </button>
          )}
        </div>
      )}
      {pick && depts.length > 0 && owners.length < MAX_OWNERS && (
        // the box above has room for the start of a long name only
        <ul aria-label={`Departments chosen for ${portal}`} className="mt-1 text-[11px] text-muted">
          {depts.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      {error && <p className="mt-1 text-[11px] text-red">{error}</p>}
    </div>
  );
}
