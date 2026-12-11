"use client";

import { useState } from "react";
import { Blocks, Lock, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { useTeamTypes } from "@/components/providers/team-types";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/misc";
import type { FieldType } from "@/lib/types";
import {
  BY_KEY,
  DATE_KEY,
  FIELD_TYPES,
  KPI_KINDS,
  blankDef,
  describeKpi,
  slugKey,
  validateDef,
  type CustomField,
  type CustomKpi,
  type CustomLog,
  type KpiKind,
  type TeamTypeDef,
} from "@/lib/teamtypes/def";

const AS_PERCENT: KpiKind[] = ["percent", "within"];

/** Trim labels and dropdown choices before saving. */
function cleaned(def: TeamTypeDef): TeamTypeDef {
  const list = (xs?: string[]) => (xs ?? []).map((x) => x.trim()).filter(Boolean);
  return {
    ...def,
    name: def.name.trim(),
    tagline: def.tagline.trim(),
    roleGroups: list(def.roleGroups),
    logs: def.logs.map((l) => ({
      ...l,
      label: l.label.trim(),
      singular: l.singular.trim(),
      fields: l.fields.map((f) => ({ ...f, label: f.label.trim(), options: f.type === "select" ? list(f.options) : undefined })),
    })),
    kpis: def.kpis.map((k) => ({ ...k, name: k.name.trim(), values: list(k.values), filterValues: list(k.filterValues) })),
  };
}

/** Comma-separated text ⇄ list, keeping what is typed as-is (trimmed on save). */
const splitList = (s: string) => s.split(",");
const joinList = (xs?: string[]) => (xs ?? []).join(",");

/** Fields a KPI can use: the fixed Date / Done by plus the log's own. */
function fieldChoices(log: CustomLog | undefined, types?: FieldType[]): { key: string; label: string; type: FieldType; options?: string[] }[] {
  const all = [
    { key: DATE_KEY, label: "Date", type: "date" as FieldType },
    { key: BY_KEY, label: "Done by", type: "select" as FieldType },
    ...(log?.fields ?? []),
  ];
  return types ? all.filter((f) => types.includes(f.type)) : all;
}

/** Values a field can take, for "percent" and filter pickers. */
function valuesOf(f?: { type: FieldType; options?: string[] }): string[] | null {
  if (!f) return null;
  if (f.type === "yesno") return ["Yes", "No"];
  if (f.type === "select" && f.options) return f.options.map((o) => o.trim()).filter(Boolean);
  return null;
}

function ValuePicker({ field, value, onChange }: { field?: CustomField | { type: FieldType; options?: string[] }; value?: string[]; onChange: (v: string[]) => void }) {
  const choices = valuesOf(field);
  if (!choices) {
    return <Input placeholder="Values, comma separated" value={joinList(value)} onChange={(e) => onChange(splitList(e.target.value))} />;
  }
  const set = new Set(value ?? []);
  return (
    <div className="flex flex-wrap gap-1.5">
      {choices.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(set.has(c) ? [...set].filter((x) => x !== c) : [...set, c])}
          className={`rounded-full border px-2.5 py-1 text-xs ${set.has(c) ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted hover:bg-surface-2"}`}
        >
          {c}
        </button>
      ))}
    </div>
  );
}

function FieldRow({ field, onChange, onRemove }: { field: CustomField; onChange: (f: CustomField) => void; onRemove: () => void }) {
  return (
    <div className="grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_150px_auto_auto] sm:items-center">
      <Input value={field.label} placeholder="Field name" onChange={(e) => onChange({ ...field, label: e.target.value })} />
      <Select value={field.type} onChange={(e) => onChange({ ...field, type: e.target.value as FieldType })}>
        {FIELD_TYPES.map((t) => (
          <option key={t.type} value={t.type}>
            {t.label}
          </option>
        ))}
      </Select>
      <label className="flex items-center gap-1.5 text-xs text-muted">
        <input type="checkbox" checked={!!field.required} onChange={(e) => onChange({ ...field, required: e.target.checked })} />
        Required
      </label>
      <Button variant="ghost" size="icon" aria-label="Remove field" onClick={onRemove}>
        <X className="h-4 w-4" />
      </Button>
      {field.type === "select" && (
        <Input
          className="sm:col-span-4"
          placeholder="Dropdown choices, comma separated (e.g. Planned, Done, Cancelled)"
          value={joinList(field.options)}
          onChange={(e) => onChange({ ...field, options: splitList(e.target.value) })}
        />
      )}
    </div>
  );
}

function LogEditor({ log, onChange, onRemove, canRemove }: { log: CustomLog; onChange: (l: CustomLog) => void; onRemove: () => void; canRemove: boolean }) {
  const [newField, setNewField] = useState("");
  const addField = () => {
    const label = newField.trim();
    if (!label) return;
    const key = slugKey(label, log.fields.map((f) => f.key));
    onChange({ ...log, fields: [...log.fields, { key, label, type: "text" }] });
    setNewField("");
  };
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-2/40 p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <Field label="Log name" required>
          {(id) => <Input id={id} value={log.label} placeholder="e.g. Lab Visit Log" onChange={(e) => onChange({ ...log, label: e.target.value })} />}
        </Field>
        <Field label="One entry is called">
          {(id) => <Input id={id} value={log.singular} placeholder="e.g. lab visit" onChange={(e) => onChange({ ...log, singular: e.target.value })} />}
        </Field>
        <div className="flex items-end">
          <Button variant="ghost" size="icon" aria-label="Remove log" disabled={!canRemove} onClick={onRemove}>
            <Trash2 className="h-4 w-4 text-red" />
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted">
        Every entry already has <b>Date</b> and <b>Done by</b> (the team member). Add the other columns you need:
      </p>
      <div className="space-y-2">
        {log.fields.map((f, i) => (
          <FieldRow
            key={f.key}
            field={f}
            onChange={(nf) => onChange({ ...log, fields: log.fields.map((x, j) => (j === i ? nf : x)) })}
            onRemove={() => onChange({ ...log, fields: log.fields.filter((_, j) => j !== i) })}
          />
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          value={newField}
          placeholder="New field name (e.g. Status)"
          onChange={(e) => setNewField(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addField();
            }
          }}
        />
        <Button variant="secondary" onClick={addField} disabled={!newField.trim()}>
          <Plus className="h-4 w-4" /> Field
        </Button>
      </div>
    </div>
  );
}

function KpiEditor({ kpi, def, onChange, onRemove, canRemove }: { kpi: CustomKpi; def: TeamTypeDef; onChange: (k: CustomKpi) => void; onRemove: () => void; canRemove: boolean }) {
  const log = def.logs.find((l) => l.key === kpi.logKey);
  const pct = AS_PERCENT.includes(kpi.kind);
  const fieldsFor = (types?: FieldType[]) =>
    fieldChoices(log, types).map((f) => (
      <option key={f.key} value={f.key}>
        {f.label}
      </option>
    ));
  const field = fieldChoices(log).find((f) => f.key === kpi.field);
  const filter = fieldChoices(log).find((f) => f.key === kpi.filterField);
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface-2/40 p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <Field label="KPI name" required>
          {(id) => <Input id={id} value={kpi.name} placeholder="e.g. Visits completed" onChange={(e) => onChange({ ...kpi, name: e.target.value })} />}
        </Field>
        <Field label="From log">
          {(id) => (
            <Select id={id} value={kpi.logKey} onChange={(e) => onChange({ ...kpi, logKey: e.target.value, field: undefined, filterField: undefined, startField: undefined, endField: undefined })}>
              {def.logs.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.label || "(unnamed log)"}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Calculation">
          {(id) => (
            <Select id={id} value={kpi.kind} onChange={(e) => onChange({ ...kpi, kind: e.target.value as KpiKind, target: AS_PERCENT.includes(e.target.value as KpiKind) ? 0.9 : kpi.target > 1 ? kpi.target : 10 })}>
              {KPI_KINDS.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="flex items-end">
          <Button variant="ghost" size="icon" aria-label="Remove KPI" disabled={!canRemove} onClick={onRemove}>
            <Trash2 className="h-4 w-4 text-red" />
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {(kpi.kind === "sum" || kpi.kind === "average") && (
          <Field label={kpi.kind === "sum" ? "Field to total" : "Field to average"}>
            {(id) => (
              <Select id={id} value={kpi.field ?? ""} onChange={(e) => onChange({ ...kpi, field: e.target.value || undefined })}>
                <option value="">Choose…</option>
                {fieldsFor(["number", "rating"])}
              </Select>
            )}
          </Field>
        )}
        {kpi.kind === "percent" && (
          <>
            <Field label="Field">
              {(id) => (
                <Select id={id} value={kpi.field ?? ""} onChange={(e) => onChange({ ...kpi, field: e.target.value || undefined, values: [] })}>
                  <option value="">Choose…</option>
                  {fieldsFor(["select", "yesno", "text"]).filter((o) => o.key !== BY_KEY)}
                </Select>
              )}
            </Field>
            <div className="sm:col-span-2">
              <p className="mb-1 text-xs font-medium text-muted">Counts as “yes” when the value is</p>
              <ValuePicker field={field} value={kpi.values} onChange={(values) => onChange({ ...kpi, values })} />
            </div>
          </>
        )}
        {kpi.kind === "within" && (
          <>
            <Field label="Start">
              {(id) => (
                <Select id={id} value={kpi.startField ?? ""} onChange={(e) => onChange({ ...kpi, startField: e.target.value || undefined })}>
                  <option value="">Choose…</option>
                  {fieldsFor(["date", "datetime"])}
                </Select>
              )}
            </Field>
            <Field label="End">
              {(id) => (
                <Select id={id} value={kpi.endField ?? ""} onChange={(e) => onChange({ ...kpi, endField: e.target.value || undefined })}>
                  <option value="">Choose…</option>
                  {fieldsFor(["date", "datetime"])}
                </Select>
              )}
            </Field>
            <Field label="Within (hours)">
              {(id) => <Input id={id} type="number" min={1} value={kpi.hours ?? 24} onChange={(e) => onChange({ ...kpi, hours: Number(e.target.value) })} />}
            </Field>
          </>
        )}
      </div>

      {kpi.kind !== "percent" && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Only count entries where (optional)">
            {(id) => (
              <Select id={id} value={kpi.filterField ?? ""} onChange={(e) => onChange({ ...kpi, filterField: e.target.value || undefined, filterValues: [] })}>
                <option value="">All entries</option>
                {fieldsFor(["select", "yesno"]).filter((o) => o.key !== BY_KEY)}
              </Select>
            )}
          </Field>
          {kpi.filterField && (
            <div className="sm:col-span-2">
              <p className="mb-1 text-xs font-medium text-muted">is one of</p>
              <ValuePicker field={filter} value={kpi.filterValues} onChange={(filterValues) => onChange({ ...kpi, filterValues })} />
            </div>
          )}
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-[180px_1fr] sm:items-end">
        <Field label={pct ? "Target (%)" : kpi.kind === "average" ? "Target (average)" : "Target (per period)"}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={0}
              step={kpi.kind === "average" ? 0.1 : 1}
              value={pct ? Math.round(kpi.target * 1000) / 10 : kpi.target}
              onChange={(e) => onChange({ ...kpi, target: pct ? Number(e.target.value) / 100 : Number(e.target.value) })}
            />
          )}
        </Field>
        <p className="pb-2 text-xs text-muted">{describeKpi(kpi, def)}</p>
      </div>
    </div>
  );
}

function Builder({ initial, isNew, onDone }: { initial: TeamTypeDef; isNew: boolean; onDone: () => void }) {
  const toast = useToast();
  const { reload } = useTeamTypes();
  const [def, setDef] = useState<TeamTypeDef>(initial);
  const [saving, setSaving] = useState(false);
  const [newLog, setNewLog] = useState("");
  const set = (patch: Partial<TeamTypeDef>) => setDef((d) => ({ ...d, ...patch }));

  const addLog = () => {
    const label = newLog.trim();
    if (!label) return;
    const key = slugKey(label, def.logs.map((l) => l.key));
    set({ logs: [...def.logs, { key, label, singular: "", fields: [] }] });
    setNewLog("");
  };
  const addKpi = () => {
    const id = slugKey(`k_${def.kpis.length + 1}`, def.kpis.map((k) => k.id));
    set({ kpis: [...def.kpis, { id, name: "", logKey: def.logs[0]?.key ?? "", kind: "count", target: 10 }] });
  };

  const save = async () => {
    const body = cleaned(def);
    const problem = validateDef(body);
    if (problem) return toast.error(problem);
    setSaving(true);
    try {
      const res = await fetch(isNew ? "/api/team-types" : `/api/team-types/${def.id}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return toast.error(data.error ?? "Could not save the team type.");
      await reload();
      toast.success(isNew ? `“${body.name}” created. Now make a team of this type on the Users page.` : "Team type saved.");
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title={isNew ? "New team type" : `Edit “${initial.name}”`} subtitle="1 · Name and roles" />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            {(id) => <Input id={id} value={def.name} placeholder="e.g. Lab Operations" onChange={(e) => set({ name: e.target.value })} />}
          </Field>
          <Field label="Short description">
            {(id) => <Input id={id} value={def.tagline} placeholder="What this team does" onChange={(e) => set({ tagline: e.target.value })} />}
          </Field>
          <Field className="sm:col-span-2" label="Role groups" help="Comma separated. Targets and weights can differ per role group (e.g. Lab Assistant, Lab Incharge).">
            {(id) => <Input id={id} value={joinList(def.roleGroups)} onChange={(e) => set({ roleGroups: splitList(e.target.value) })} />}
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="2 · Logs" subtitle="What the team records day to day. Each log becomes a page where members add entries." />
        <CardBody className="space-y-3">
          {def.logs.map((log, i) => (
            <LogEditor
              key={log.key}
              log={log}
              canRemove={def.logs.length > 1}
              onChange={(nl) => set({ logs: def.logs.map((x, j) => (j === i ? nl : x)) })}
              onRemove={() => set({ logs: def.logs.filter((_, j) => j !== i), kpis: def.kpis.filter((k) => k.logKey !== log.key) })}
            />
          ))}
          <div className="flex gap-2">
            <Input
              value={newLog}
              placeholder="New log name (e.g. Maintenance Log)"
              onChange={(e) => setNewLog(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addLog();
                }
              }}
            />
            <Button variant="secondary" onClick={addLog} disabled={!newLog.trim()}>
              <Plus className="h-4 w-4" /> Log
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="3 · KPIs" subtitle="What you measure. Each KPI is calculated from a log, per member and for the whole team." />
        <CardBody className="space-y-3">
          {def.kpis.map((k, i) => (
            <KpiEditor
              key={k.id}
              kpi={k}
              def={def}
              canRemove={def.kpis.length > 1}
              onChange={(nk) => set({ kpis: def.kpis.map((x, j) => (j === i ? nk : x)) })}
              onRemove={() => set({ kpis: def.kpis.filter((_, j) => j !== i) })}
            />
          ))}
          <Button variant="secondary" onClick={addKpi}>
            <Plus className="h-4 w-4" /> KPI
          </Button>
        </CardBody>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving ? <Spinner /> : <Save className="h-4 w-4" />}
          {isNew ? "Create team type" : "Save changes"}
        </Button>
      </div>
    </div>
  );
}

export default function TeamTypesPage() {
  const { user } = useAuth();
  const { configs, defs, loading, reload } = useTeamTypes();
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<{ def: TeamTypeDef; isNew: boolean } | null>(null);

  if (user?.role !== "Admin") {
    return <EmptyState icon={<Lock className="h-6 w-6" />} title="Admins only" message="Only an admin can create or change team types." />;
  }
  if (editing) {
    return (
      <>
        <PageHeader title="Team Type Builder" description="Design what a team logs and how it is scored — no code needed." />
        <Builder key={editing.def.id} initial={editing.def} isNew={editing.isNew} onDone={() => setEditing(null)} />
      </>
    );
  }

  const remove = async (def: TeamTypeDef) => {
    const ok = await confirm({
      title: `Delete “${def.name}”?`,
      message: "All entries, roster and targets saved for this team type are deleted. This can't be undone.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/team-types/${def.id}`, { method: "DELETE" });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return toast.error(data.error ?? "Could not delete.");
    await reload();
    toast.success("Team type deleted.");
  };

  const custom = new Set(defs.map((d) => d.id));

  return (
    <>
      <PageHeader
        title="Team Types"
        description="A team type decides what a team logs and which KPIs it is scored on. Make one per department, then create teams of that type on the Users page."
        action={
          <Button onClick={() => setEditing({ def: blankDef(""), isNew: true })}>
            <Plus className="h-4 w-4" /> New team type
          </Button>
        }
      />
      {loading ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {configs.map((c) => {
            const def = defs.find((d) => d.id === c.id);
            return (
              <Card key={c.id}>
                <CardHeader
                  title={
                    <span className="flex items-center gap-2">
                      <Blocks className="h-4 w-4 text-primary" /> {c.name}
                    </span>
                  }
                  subtitle={c.tagline}
                  action={
                    custom.has(c.id) && def ? (
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`} onClick={() => setEditing({ def, isNew: false })}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Delete ${c.name}`} onClick={() => void remove(def)}>
                          <Trash2 className="h-4 w-4 text-red" />
                        </Button>
                      </div>
                    ) : (
                      <Badge tone="slate">Built-in</Badge>
                    )
                  }
                />
                <CardBody className="space-y-2 text-sm">
                  <p>
                    <span className="text-muted">Logs: </span>
                    {c.logs.map((l) => l.label).join(", ")}
                  </p>
                  <p>
                    <span className="text-muted">KPIs ({c.kpis.length}): </span>
                    {c.kpis.map((k) => k.shortName).join(", ")}
                  </p>
                  <p>
                    <span className="text-muted">Role groups: </span>
                    {c.roleGroups.join(", ")}
                  </p>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
