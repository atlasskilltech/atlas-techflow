"use client";

import { useState } from "react";
import type { ExtraKpi, LogDef, WorkspaceConfig } from "@/lib/types";
import { KPI_KINDS, KPI_UNIT, type KpiKind } from "@/lib/teamtypes/def";
import { creditFieldsOf, dateFieldsOf, describeExtraKpi, newExtraKpiId, validateExtraKpi } from "@/lib/kpi/settings";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { UNIT_SUFFIX, inputToTarget, targetToInput } from "./role-targets";

/** Who a new KPI is for: individuals (every role), the whole team, or both. */
export type KpiScope = "individual" | "team" | "both";

const SCOPES: { scope: KpiScope; label: string; help: string }[] = [
  { scope: "individual", label: "Individual", help: "Scored per person, for every role (Productivity Matrix, Scorecard, Team Actuals)." },
  { scope: "team", label: "Team", help: "Scored for the team as a whole (Dashboard, Team Actuals' whole-team row)." },
  { scope: "both", label: "Individual & team", help: "Scored per person and for the whole team." },
];

/** Logs a KPI can be built on: they need a date and a team-member field. */
const usableLogs = (config: WorkspaceConfig) =>
  config.logs.filter((l) => dateFieldsOf(l).length > 0 && creditFieldsOf(l).length > 0);

/** Fields whose values can be picked from a list (Dropdown, Yes / No). */
const choiceFields = (log: LogDef | undefined) =>
  (log?.fields ?? []).filter((f) => (f.type === "select" || f.type === "yesno") && f.listKey && f.listKey !== "members");

function blank(config: WorkspaceConfig): ExtraKpi {
  const log = usableLogs(config)[0];
  return {
    id: "",
    name: "",
    logKey: log?.key ?? "",
    kind: "count",
    dateField: log ? (dateFieldsOf(log).find((f) => f.key === log.dateKey)?.key ?? dateFieldsOf(log)[0].key) : "",
    byField: creditFieldsOf(log)[0]?.key ?? "",
    target: 10,
  };
}

/**
 * Add a KPI (choose Individual or Team) or change one added earlier: a formula
 * over one log, the same kinds as the Team Type Builder.
 */
export function KpiEditor({
  open,
  config,
  lists,
  editing,
  onClose,
  onSave,
}: {
  open: boolean;
  config: WorkspaceConfig;
  lists: Record<string, string[]>;
  /** An added KPI to change; absent = a new one. */
  editing?: ExtraKpi | null;
  onClose: () => void;
  onSave: (kpi: ExtraKpi, scope: KpiScope) => void;
}) {
  const [k, setK] = useState<ExtraKpi>(() => editing ?? blank(config));
  const [scope, setScope] = useState<KpiScope>("individual");
  const [error, setError] = useState("");
  const isNew = !editing;
  const logs = usableLogs(config);
  const log = config.logs.find((l) => l.key === k.logKey);
  const unit = KPI_UNIT[k.kind];
  const set = (patch: Partial<ExtraKpi>) => {
    setError("");
    setK((x) => ({ ...x, ...patch }));
  };
  const optionsOf = (fieldKey?: string) => {
    const f = log?.fields.find((x) => x.key === fieldKey);
    return f?.listKey ? (lists[f.listKey] ?? (f.type === "yesno" ? ["Yes", "No"] : [])) : [];
  };

  const chooseLog = (logKey: string) => {
    const l = config.logs.find((x) => x.key === logKey);
    const dates = dateFieldsOf(l);
    set({
      logKey,
      dateField: dates.find((f) => f.key === l?.dateKey)?.key ?? dates[0]?.key ?? "",
      byField: creditFieldsOf(l)[0]?.key ?? "",
      field: undefined,
      values: undefined,
      filterField: undefined,
      filterValues: undefined,
      startField: undefined,
      endField: undefined,
    });
  };

  const fieldsFor = (kind: KpiKind) => {
    const fs = log?.fields ?? [];
    if (kind === "sum") return fs.filter((f) => f.type === "number");
    if (kind === "average") return fs.filter((f) => f.type === "number" || f.type === "rating");
    if (kind === "percent") return choiceFields(log);
    return [];
  };

  const save = () => {
    const name = k.name.trim();
    const out: ExtraKpi = {
      ...k,
      name,
      id: k.id || newExtraKpiId(name, config.kpis.map((x) => x.id)),
      field: ["sum", "average", "percent"].includes(k.kind) ? k.field : undefined,
      values: k.kind === "percent" ? k.values : undefined,
      startField: k.kind === "within" ? k.startField : undefined,
      endField: k.kind === "within" ? k.endField : undefined,
      hours: k.kind === "within" ? Number(k.hours) || 24 : undefined,
      filterField: k.filterField || undefined,
      filterValues: k.filterField ? k.filterValues : undefined,
    };
    const problem = validateExtraKpi(out, config);
    if (problem) return setError(problem);
    onSave(out, scope);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isNew ? "Add a KPI" : `Change “${editing?.name}”`}
      subtitle="Counted from the entries in one log. It shows in every view it is switched on for."
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-xs text-red">{error}</p>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save}>{isNew ? "Add KPI" : "Done"}</Button>
          </div>
        </div>
      }
    >
      {logs.length === 0 ? (
        <p className="text-sm text-muted">No log here has both a date and a team-member field, so a KPI cannot be counted from it.</p>
      ) : (
        <div className="grid gap-4">
          <Field label="KPI name" required>
            {(id) => (
              <Input id={id} autoFocus value={k.name} maxLength={60} placeholder="e.g. Hotfixes shipped" onChange={(e) => set({ name: e.target.value })} />
            )}
          </Field>

          {isNew && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted">Applies to</p>
              <div className="grid gap-2 sm:grid-cols-3">
                {SCOPES.map((s) => (
                  <button
                    key={s.scope}
                    type="button"
                    onClick={() => setScope(s.scope)}
                    aria-pressed={scope === s.scope}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left",
                      scope === s.scope ? "border-primary bg-accent ring-1 ring-primary/30" : "border-border hover:border-primary/40",
                    )}
                  >
                    <span className={cn("block text-sm font-semibold", scope === s.scope ? "text-primary" : "text-foreground")}>{s.label}</span>
                    <span className="block text-[11px] leading-snug text-muted">{s.help}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-muted">
                It is switched on with an equal share of the weight; the other KPIs shrink to keep 100%. Switch it off for single
                roles afterwards in the table.
              </p>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Counted from">
              {(id) => (
                <Select id={id} value={k.logKey} onChange={(e) => chooseLog(e.target.value)}>
                  {logs.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Calculation" help={KPI_KINDS.find((x) => x.kind === k.kind)?.help}>
              {(id) => (
                <Select id={id} value={k.kind} onChange={(e) => set({ kind: e.target.value as KpiKind, field: undefined, values: undefined })}>
                  {KPI_KINDS.map((x) => (
                    <option key={x.kind} value={x.kind}>
                      {x.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="In the month by">
              {(id) => (
                <Select id={id} value={k.dateField} onChange={(e) => set({ dateField: e.target.value })}>
                  {dateFieldsOf(log).map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Credited to">
              {(id) => (
                <Select id={id} value={k.byField} onChange={(e) => set({ byField: e.target.value })}>
                  {creditFieldsOf(log).map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          {(k.kind === "sum" || k.kind === "average" || k.kind === "percent") && (
            <Field label={k.kind === "percent" ? "Field tested" : k.kind === "sum" ? "Field added up" : "Field averaged"}>
              {(id) => (
                <Select id={id} value={k.field ?? ""} onChange={(e) => set({ field: e.target.value || undefined, values: [] })}>
                  <option value="">Choose…</option>
                  {fieldsFor(k.kind).map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          {k.kind === "percent" && k.field && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted">Counts as a “yes” when it is</p>
              <Checks options={optionsOf(k.field)} value={k.values ?? []} onChange={(values) => set({ values })} />
            </div>
          )}
          {k.kind === "within" && (
            <div className="grid gap-3 sm:grid-cols-3">
              {(["startField", "endField"] as const).map((key) => (
                <Field key={key} label={key === "startField" ? "From" : "To"}>
                  {(id) => (
                    <Select id={id} value={k[key] ?? ""} onChange={(e) => set({ [key]: e.target.value || undefined })}>
                      <option value="">Choose…</option>
                      {dateFieldsOf(log).map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              ))}
              <Field label="Within (hours)">
                {(id) => <Input id={id} type="number" min={1} value={k.hours ?? 24} onChange={(e) => set({ hours: Number(e.target.value) })} />}
              </Field>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Only entries where (optional)">
              {(id) => (
                <Select id={id} value={k.filterField ?? ""} onChange={(e) => set({ filterField: e.target.value || undefined, filterValues: [] })}>
                  <option value="">All entries</option>
                  {choiceFields(log).map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {isNew && (
              <Field label="Monthly target" help="For the whole team and every role; change it per role in the table.">
                {(id) => (
                  <div className="flex items-center gap-1.5">
                    <Input
                      id={id}
                      type="number"
                      min={0}
                      max={unit === "rating" ? 5 : undefined}
                      step={unit === "count" ? 1 : 0.1}
                      value={targetToInput(unit, k.target)}
                      onChange={(e) => set({ target: inputToTarget(unit, Number(e.target.value)) })}
                      className="w-28 text-right"
                    />
                    <span className="text-xs text-muted">{UNIT_SUFFIX[unit]}</span>
                  </div>
                )}
              </Field>
            )}
          </div>
          {k.filterField && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted">…is one of</p>
              <Checks options={optionsOf(k.filterField)} value={k.filterValues ?? []} onChange={(filterValues) => set({ filterValues })} />
            </div>
          )}

          {log && k.name.trim() && (
            <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
              <span className="font-medium text-foreground">{k.name.trim()}:</span> {describeExtraKpi(k, log)}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Pick values from a list (chips). */
function Checks({ options, value, onChange }: { options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return options.length ? (
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button
              key={o}
              type="button"
              onClick={() => onChange(on ? value.filter((v) => v !== o) : [...value, o])}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs",
                on ? "border-primary bg-accent font-medium text-primary" : "border-border text-muted hover:border-primary/40",
              )}
            >
              {o}
            </button>
          );
        })}
      </div>
    ) : (
      <p className="text-xs text-muted">This list has no choices yet (Master Configuration).</p>
    );
}
