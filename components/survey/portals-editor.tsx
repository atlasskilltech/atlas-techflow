"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { MAX_OWNERS, type PortalOwner, type SurveyDef } from "@/lib/survey/def";
import { surveyApi } from "./api";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The portals a survey covers, one row each, with their owner(s). An owner is
 * added by e-mail and checked against HRMS, which gives their name, department
 * and designation. An owner rates their own portal(s) only.
 */
export function PortalsEditor({ survey, onChange }: { survey: SurveyDef; onChange: (p: Pick<SurveyDef, "portals" | "owners">) => void }) {
  const [name, setName] = useState("");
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
            <OwnerList surveyId={survey.id} portal={p} owners={owners[p] ?? []} onChange={(list) => setOwners(p, list)} />
            <div className="flex items-center gap-0.5 justify-self-end">
              <button type="button" className="rounded p-1 text-muted hover:text-primary disabled:opacity-30" aria-label={`Move ${p} up`} disabled={i === 0} onClick={() => moveTo(i, -1)}>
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
              <button type="button" className="rounded p-1 text-muted hover:text-red" aria-label={`Remove ${p}`} onClick={() => setPortals(survey.portals.filter((x) => x !== p))}>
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

function OwnerList({ surveyId, portal, owners, onChange }: { surveyId: string; portal: string; owners: PortalOwner[]; onChange: (list: PortalOwner[]) => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async () => {
    const e = email.trim().toLowerCase();
    if (!EMAIL.test(e)) return setError("Type a full e-mail address.");
    if (owners.some((o) => o.email === e)) return setError("Already an owner.");
    setBusy(true);
    setError("");
    try {
      const { owner } = await surveyApi.lookupOwner(surveyId, e);
      onChange([...owners, owner]);
      setEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check the e-mail in HRMS.");
    } finally {
      setBusy(false);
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
                <span className="block truncate text-[11px] text-muted">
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
        <div className="flex gap-2">
          <Input
            type="email"
            value={email}
            placeholder={owners.length ? "Add another owner's e-mail" : "Owner's e-mail (checked in HRMS)"}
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
          <Button size="sm" variant="outline" onClick={() => void add()} disabled={busy || !email.trim()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />} Owner
          </Button>
        </div>
      )}
      {error && <p className="mt-1 text-[11px] text-red">{error}</p>}
    </div>
  );
}
