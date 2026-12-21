"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, CheckCircle2, ChevronDown, ClipboardList, Pencil, Trash2, TriangleAlert, X } from "lucide-react";
import type { ConfigState, KpiDef, KpiTargets, WorkspaceConfig } from "@/lib/types";
import { cn, round } from "@/lib/utils";
import { Input, Switch } from "@/components/ui/field";
import { toggleWeight } from "@/lib/kpi/weights";
import { kpiReach } from "@/lib/kpi/settings";

type Grids = Pick<ConfigState, "targets" | "weights">;

/** A target as the person reads it: ratios as %, ratings out of 5, counts per month. */
export function targetToInput(unit: KpiDef["unit"], v: number): number {
  return unit === "ratio" ? round(v * 100, 4) : v;
}
export function inputToTarget(unit: KpiDef["unit"], v: number): number {
  return unit === "ratio" ? round(v / 100, 6) : v;
}
export const UNIT_SUFFIX: Record<KpiDef["unit"], string> = { ratio: "%", rating: "/ 5", count: "per month" };

const valueOf = (t: KpiTargets | undefined, col: string) => (t ? (col === "wholeTeam" ? t.wholeTeam : t.byRole[col] ?? 0) : 0);

/**
 * Targets and weights in ONE table, one role at a time: pick a role on the left,
 * set each KPI's target and weight on the right. Replaces the two wide grids
 * (targets × roles, weights × roles), which needed 22 inputs per KPI row.
 */
export function RoleTargets({
  config,
  grids,
  canEdit,
  onCell,
  onWeights,
  onRename,
  onEditAdded,
  onRemoveAdded,
}: {
  config: WorkspaceConfig;
  grids: Grids;
  canEdit: boolean;
  onCell: (field: "targets" | "weights", kpiId: string, col: string, value: number) => void;
  /** Set several weights of one role at once (switching a KPI on/off rebalances the rest). */
  onWeights: (col: string, weights: Record<string, number>) => void;
  /** Rename a KPI everywhere (blank = back to its own name). */
  onRename: (kpiId: string, name: string) => void;
  /** Change / remove a KPI added on this page. */
  onEditAdded: (kpiId: string) => void;
  onRemoveAdded: (kpiId: string) => void;
}) {
  const columns = ["wholeTeam", ...config.roleGroups];
  const [col, setCol] = useState(columns[0]);
  const active = columns.includes(col) ? col : columns[0];
  const label = (c: string) => (c === "wholeTeam" ? "Whole team" : c);
  const total = (c: string) => config.kpis.reduce((s, k) => s + valueOf(grids.weights[k.id], c), 0);
  const ok = (c: string) => round(total(c), 4) === 1;
  const areaLabel = new Map(config.areas.map((a) => [a.key, a.label]));
  const logLabel = new Map(config.logs.map((l) => [l.key, l.label]));
  const t = total(active);
  // Weight a KPI had before it was switched off, so switching it back on restores it.
  const [lastWeight, setLastWeight] = useState<Record<string, number>>({});
  const toggle = (kpiId: string, on: boolean) => {
    const current = Object.fromEntries(config.kpis.map((k) => [k.id, valueOf(grids.weights[k.id], active)]));
    const key = `${active}:${kpiId}`;
    if (!on) setLastWeight((m) => ({ ...m, [key]: current[kpiId] }));
    onWeights(active, toggleWeight(current, kpiId, on, lastWeight[key]));
  };

  return (
    <div className="grid lg:grid-cols-[260px_minmax(0,1fr)]">
      {/* Role picker */}
      <div className="border-b border-border lg:border-b-0 lg:border-r">
        <p className="px-4 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-muted">Role / designation</p>
        <ul className="scroll-thin flex gap-1 overflow-x-auto px-2 pb-3 lg:max-h-[620px] lg:flex-col lg:overflow-y-auto">
          {columns.map((c) => (
            <li key={c} className="shrink-0">
              <button
                onClick={() => setCol(c)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors",
                  c === active ? "bg-accent font-semibold text-primary" : "text-foreground hover:bg-surface-2",
                )}
              >
                <span className="truncate" title={label(c)}>
                  {label(c)}
                </span>
                {ok(c) ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green" aria-label="Weights total 100%" />
                ) : (
                  <span className="shrink-0 rounded-full bg-amber-soft px-1.5 text-[10px] font-semibold text-amber">
                    {Math.round(total(c) * 100)}%
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* KPIs for the chosen role */}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-foreground">{label(active)}</p>
            <p className="text-xs text-muted">
              {active === "wholeTeam"
                ? "Targets for the team as a whole, per month (Dashboard, Team Actuals)."
                : "Targets per person in this role, per month (Productivity Matrix, Scorecard)."}
            </p>
          </div>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
              ok(active) ? "bg-green-soft text-green" : "bg-amber-soft text-amber",
            )}
          >
            {ok(active) ? <CheckCircle2 className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}
            Weights total {Math.round(t * 1000) / 10}% {ok(active) ? "" : "· must be 100%"}
          </span>
        </div>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-muted">
                <th className="w-10 px-3 py-2.5 text-center font-medium">#</th>
                <th className="px-3 py-2.5 font-medium">KPI</th>
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Logged in</th>
                <th className="w-20 px-3 py-2.5 font-medium">Applies</th>
                <th className="w-44 px-3 py-2.5 font-medium">Target</th>
                <th className="w-36 px-3 py-2.5 font-medium">Weight</th>
              </tr>
            </thead>
            <tbody>
              {config.kpis.map((k, i) => {
                const target = valueOf(grids.targets[k.id], active);
                const weight = valueOf(grids.weights[k.id], active);
                const on = weight > 0;
                return (
                  <tr key={k.id} className={cn("border-t border-border", !on && "bg-surface-2/40")}>
                    <td className="px-3 py-2 text-center">
                      <a
                        href={`#kpi-${k.id}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-primary hover:bg-primary hover:text-white"
                        title="How this KPI is calculated"
                      >
                        {i + 1}
                      </a>
                    </td>
                    <td className="px-3 py-2">
                      <KpiName
                        name={k.shortName}
                        canEdit={canEdit}
                        onRename={(n) => onRename(k.id, n)}
                      />
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted">
                        <span>{areaLabel.get(k.area) ?? k.area}</span>
                        <ReachBadges reach={kpiReach(grids, k.id, config.roleGroups)} />
                        {k.added && (
                          <>
                            <span className="rounded bg-primary/10 px-1 text-[10px] font-semibold uppercase tracking-wide text-primary">Added</span>
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onEditAdded(k.id)}
                                  className="rounded px-1 text-primary hover:bg-accent"
                                  title="Change how this KPI is counted"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRemoveAdded(k.id)}
                                  className="inline-flex items-center rounded px-1 text-red hover:bg-red-soft"
                                  title="Remove this KPI"
                                  aria-label={`Remove ${k.shortName}`}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                    <td className="hidden px-3 py-2 md:table-cell">
                      {k.source && logLabel.has(k.source.log) ? (
                        <Link
                          href={`/${config.id}/logs/${k.source.log}`}
                          className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted hover:text-primary"
                        >
                          <ClipboardList className="h-3.5 w-3.5" /> {logLabel.get(k.source.log)}
                        </Link>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Switch
                        checked={on}
                        disabled={!canEdit}
                        onChange={(v) => toggle(k.id, v)}
                        label={`${k.shortName} applies to ${label(active)}`}
                        title={on ? "On: counts in the score. Switch off if this KPI does not apply." : "Off: not applicable, left out of the score"}
                      />
                    </td>
                    <td className={cn("px-3 py-2", !on && "opacity-40")}>
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="number"
                          step={k.unit === "count" ? 1 : 0.1}
                          min={0}
                          max={k.unit === "rating" ? 5 : undefined}
                          disabled={!canEdit || !on}
                          value={targetToInput(k.unit, target)}
                          onChange={(e) => onCell("targets", k.id, active, inputToTarget(k.unit, Number(e.target.value)))}
                          className="h-8 w-20 text-right text-xs"
                          aria-label={`${k.shortName} target`}
                        />
                        <span className="whitespace-nowrap text-[11px] text-muted">{UNIT_SUFFIX[k.unit]}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {on ? (
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            step={1}
                            min={1}
                            max={100}
                            disabled={!canEdit}
                            value={round(weight * 100, 4)}
                            onChange={(e) => onCell("weights", k.id, active, round(Number(e.target.value) / 100, 6))}
                            className="h-8 w-16 text-right text-xs"
                            aria-label={`${k.shortName} weight`}
                          />
                          <span className="text-[11px] text-muted">%</span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted">Off</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted">
          Score for each KPI = actual ÷ target (capped at 100%). The overall score is the weighted average of those, using
          the weights above. Switch a KPI off when it does not apply to this role: its weight is shared out over the KPIs
          still on, so the total stays 100% (switching it back on restores its weight).
        </p>
      </div>
    </div>
  );
}

/** Where a KPI is switched on: Team (whole team) and / or Individual (at least one role). */
function ReachBadges({ reach }: { reach: { team: boolean; individual: boolean } }) {
  if (!reach.team && !reach.individual)
    return <span className="rounded bg-surface-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Off everywhere</span>;
  return (
    <>
      {reach.individual && (
        <span className="rounded bg-green-soft px-1 text-[10px] font-semibold uppercase tracking-wide text-green" title="On for at least one role: Productivity Matrix, Scorecard, Team Actuals">
          Individual
        </span>
      )}
      {reach.team && (
        <span className="rounded bg-amber-soft px-1 text-[10px] font-semibold uppercase tracking-wide text-amber" title="On for the whole team: Dashboard, Team Actuals' whole-team row">
          Team
        </span>
      )}
    </>
  );
}

/** A KPI's name, with a pencil to rename it in place. */
function KpiName({ name, canEdit, onRename }: { name: string; canEdit: boolean; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  if (!editing) {
    return (
      <div className="group/name flex items-center gap-1.5">
        <span className="font-medium text-foreground">{name}</span>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setValue(name);
              setEditing(true);
            }}
            className="rounded p-0.5 text-muted opacity-60 hover:bg-surface-2 hover:text-primary group-hover/name:opacity-100"
            title="Rename this KPI"
            aria-label={`Rename ${name}`}
          >
            <Pencil className="h-3 w-3" />
          </button>
        )}
      </div>
    );
  }
  const done = () => {
    setEditing(false);
    if (value.trim() !== name) onRename(value.trim());
  };
  return (
    <div className="flex items-center gap-1">
      <Input
        autoFocus
        value={value}
        maxLength={60}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") done();
          if (e.key === "Escape") setEditing(false);
        }}
        className="h-7 w-52 text-sm"
        aria-label="KPI name"
        placeholder="Blank = its own name"
      />
      <button type="button" onClick={done} className="rounded p-1 text-green hover:bg-green-soft" aria-label="Save name">
        <Check className="h-3.5 w-3.5" />
      </button>
      <button type="button" onClick={() => setEditing(false)} className="rounded p-1 text-muted hover:bg-surface-2" aria-label="Cancel">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** Every role side by side, read-only: "target · weight". Collapsed by default. */
export function AllRolesGlance({ config, grids }: { config: WorkspaceConfig; grids: Grids }) {
  const [open, setOpen] = useState(false);
  const columns = ["wholeTeam", ...config.roleGroups];
  const fmt = (k: KpiDef, v: number) =>
    k.unit === "ratio" ? `${round(v * 100, 1)}%` : k.unit === "rating" ? `${v}` : `${v}`;
  return (
    <div className="border-t border-border">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-foreground hover:bg-surface-2"
      >
        Compare all roles at a glance
        <ChevronDown className={cn("h-4 w-4 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="scroll-thin overflow-x-auto border-t border-border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-left font-medium text-muted">KPI</th>
                {columns.map((c) => (
                  <th key={c} className="min-w-[110px] px-2 py-2 text-center font-medium text-muted">
                    {c === "wholeTeam" ? "Whole team" : c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {config.kpis.map((k) => (
                <tr key={k.id} className="border-t border-border">
                  <td className="sticky left-0 z-10 bg-surface px-3 py-1.5 font-medium text-foreground">{k.shortName}</td>
                  {columns.map((c) => {
                    const w = valueOf(grids.weights[k.id], c);
                    return (
                      <td key={c} className={cn("px-2 py-1.5 text-center", w === 0 && "text-muted")}>
                        {w === 0 ? (
                          "N/A"
                        ) : (
                          <>
                            <span className="font-semibold text-foreground">{fmt(k, valueOf(grids.targets[k.id], c))}</span>
                            <span className="text-muted"> · {round(w * 100, 1)}%</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-[11px] text-muted">Each cell: target · weight. Edit a role above.</p>
        </div>
      )}
    </div>
  );
}
