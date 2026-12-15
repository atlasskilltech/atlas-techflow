"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Save, TriangleAlert, Undo2 } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import type { ConfigState, KpiTargets } from "@/lib/types";
import { fmtPct, round } from "@/lib/utils";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";

export default function TargetsPage() {
  const { config, state, updateConfig, resetDemo } = useWorkspace();
  const { user } = useAuth();
  const confirm = useConfirm();
  const router = useRouter();
  const toast = useToast();
  const canEdit = can(user?.role, "editTargets");
  const hasSla = Object.keys(config.defaultSlaHours).length > 0;
  const canReset = can(user?.role, "resetDemo");
  const saved = state.config;

  // Edits go to a DRAFT; nothing reaches the server until "Save changes".
  // Dropdown lists are kept as the raw text being typed, so a new blank line
  // isn't swallowed mid-typing; they are split into items on save.
  type Draft = Pick<ConfigState, "targets" | "weights" | "slaHours" | "ratingThresholds" | "statusThresholds"> & {
    listText: Record<string, string>;
  };
  const toDraft = (c: ConfigState): Draft => ({
    targets: c.targets,
    weights: c.weights,
    slaHours: c.slaHours,
    ratingThresholds: c.ratingThresholds,
    statusThresholds: c.statusThresholds,
    listText: Object.fromEntries(Object.entries(c.lists).map(([k, v]) => [k, (v ?? []).join("\n")])),
  });
  const toPatch = (d: Draft): Partial<ConfigState> => ({
    targets: d.targets,
    weights: d.weights,
    slaHours: d.slaHours,
    ratingThresholds: d.ratingThresholds,
    statusThresholds: d.statusThresholds,
    lists: Object.fromEntries(
      Object.entries(d.listText).map(([k, t]) => [k, t.split("\n").map((x) => x.trim()).filter(Boolean)]),
    ),
  });
  const savedPatch = useMemo(() => JSON.stringify(toPatch(toDraft(saved))), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<Draft>(() => toDraft(saved));
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(toPatch(draft)) !== savedPatch;
  const cfg = draft;

  // Pick up a fresh copy from the server (another tab, a reload) while there is nothing unsaved.
  const [seen, setSeen] = useState(savedPatch);
  if (seen !== savedPatch) {
    setSeen(savedPatch);
    if (!dirty) setDraft(toDraft(saved));
  }

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    // In-app links (sidebar, breadcrumbs): ask before moving on.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== window.location.origin) return;
      if (a.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      void confirm({
        title: "Leave without saving?",
        message: "Your changes to targets and settings have not been saved.",
        confirmLabel: "Leave without saving",
        danger: true,
      }).then((leave) => {
        if (leave) router.push(a.pathname + a.search + a.hash);
      });
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, confirm, router]);

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  const save = async () => {
    setSaving(true);
    const ok = await updateConfig(toPatch(draft));
    setSaving(false);
    if (ok) toast.success("Targets & settings saved.");
  };
  const discard = () => setDraft(toDraft(saved));

  const setCell = (field: "targets" | "weights", kpiId: string, col: string, value: number) => {
    setDraft((d) => {
      const current = d[field][kpiId];
      const next: KpiTargets =
        col === "wholeTeam"
          ? { ...current, wholeTeam: value }
          : { ...current, byRole: { ...current.byRole, [col]: value } };
      return { ...d, [field]: { ...d[field], [kpiId]: next } };
    });
  };

  const saveButtons = canEdit ? (
    <>
      <Button variant="outline" onClick={discard} disabled={!dirty || saving}>
        <Undo2 className="h-4 w-4" /> Discard
      </Button>
      <Button onClick={save} disabled={!dirty || saving}>
        <Save className="h-4 w-4" /> {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
      </Button>
    </>
  ) : undefined;

  const columns = ["wholeTeam", ...config.roleGroups];
  const colLabel = (c: string) => (c === "wholeTeam" ? "Whole team" : c);

  const weightTotal = (col: string) =>
    config.kpis.reduce((s, k) => s + (col === "wholeTeam" ? cfg.weights[k.id].wholeTeam : cfg.weights[k.id].byRole[col] ?? 0), 0);

  return (
    <div>
      <PageHeader
        title="KPI Targets & Settings"
        description="Set targets and weights per role, SLA hours, thresholds and dropdown lists. Changes apply when you press Save."
        action={saveButtons}
      />

      {/* Targets */}
      <Card className="mb-6 overflow-hidden">
        <CardHeader title="Targets by role" subtitle="Per person, per month. Ratios are 0–1 (e.g. 0.90 = 90%); ratings are 1–5." />
        <Grid
          columns={columns}
          colLabel={colLabel}
          kpis={config.kpis}
          getValue={(kpiId, col) => (col === "wholeTeam" ? cfg.targets[kpiId].wholeTeam : cfg.targets[kpiId].byRole[col] ?? 0)}
          onChange={(kpiId, col, v) => setCell("targets", kpiId, col, v)}
          canEdit={canEdit}
        />
      </Card>

      {/* Weights */}
      <Card className="mb-6 overflow-hidden">
        <CardHeader title="Weights by role" subtitle="0% = not applicable. Each column must total 100%." />
        <Grid
          columns={columns}
          colLabel={colLabel}
          kpis={config.kpis}
          getValue={(kpiId, col) => (col === "wholeTeam" ? cfg.weights[kpiId].wholeTeam : cfg.weights[kpiId].byRole[col] ?? 0)}
          onChange={(kpiId, col, v) => setCell("weights", kpiId, col, v)}
          canEdit={canEdit}
          footer={(col) => {
            const total = weightTotal(col);
            const ok = round(total, 4) === 1;
            return (
              <Badge tone={ok ? "green" : "amber"}>
                {ok ? "" : "⚠ "}
                {fmtPct(total, 0)}
              </Badge>
            );
          }}
        />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* SLA + thresholds */}
        <Card>
          <CardHeader title={hasSla ? "SLA hours & thresholds" : "Rating thresholds"} />
          <CardBody className="space-y-5">
            {hasSla && (
            <div>
              <p className="mb-2 text-xs font-medium text-muted">{config.slaLabel} — resolution SLA (hours)</p>
              <div className="grid grid-cols-2 gap-2">
                {Object.keys(config.defaultSlaHours).map((name) => (
                  <label key={name} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                    <span className="truncate text-muted">{name}</span>
                    <Input
                      type="number"
                      disabled={!canEdit}
                      value={cfg.slaHours[name] ?? ""}
                      onChange={(e) => patch({ slaHours: { ...cfg.slaHours, [name]: Number(e.target.value) } })}
                      className="h-8 w-20 text-right"
                    />
                  </label>
                ))}
              </div>
            </div>
            )}
            <div>
              <p className="mb-2 text-xs font-medium text-muted">Overall rating — minimum score</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["excellent", "Excellent"],
                    ["good", "Good"],
                    ["needsImprovement", "Needs impr."],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="rounded-lg border border-border px-3 py-1.5 text-sm">
                    <span className="block text-[11px] text-muted">{label}</span>
                    <Input
                      type="number"
                      step="0.01"
                      disabled={!canEdit}
                      value={cfg.ratingThresholds[key]}
                      onChange={(e) =>
                        patch({ ratingThresholds: { ...cfg.ratingThresholds, [key]: Number(e.target.value) } })
                      }
                      className="h-8"
                    />
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-muted">KPI status colours — minimum attainment</p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["green", "On target (green)"],
                    ["amber", "Watch (amber)"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="rounded-lg border border-border px-3 py-1.5 text-sm">
                    <span className="block text-[11px] text-muted">{label}</span>
                    <Input
                      type="number"
                      step="0.01"
                      disabled={!canEdit}
                      value={cfg.statusThresholds[key]}
                      onChange={(e) => patch({ statusThresholds: { ...cfg.statusThresholds, [key]: Number(e.target.value) } })}
                      className="h-8"
                    />
                  </label>
                ))}
              </div>
            </div>
          </CardBody>
        </Card>

        {/* Lists */}
        <Card>
          <CardHeader title="Dropdown lists" subtitle="One item per line. Do not rename items the scorecard counts by name." />
          <CardBody className="space-y-3">
            {Object.keys(cfg.listText).map((key) => (
              <div key={key}>
                <label className="mb-1 block text-xs font-medium text-muted">{listLabel(key)}</label>
                <Textarea
                  rows={2}
                  disabled={!canEdit}
                  value={cfg.listText[key] ?? ""}
                  onChange={(e) => patch({ listText: { ...cfg.listText, [key]: e.target.value } })}
                  className="text-xs"
                />
              </div>
            ))}
          </CardBody>
        </Card>
      </div>

      {/* Danger zone */}
      <Card className="mt-6 border-red/30">
        <CardBody className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 text-red" />
            <div>
              <p className="text-sm font-medium text-foreground">Clear all data</p>
              <p className="text-xs text-muted">Deletes every entry, roster member and review for this team type and resets targets to defaults. Login users are not affected.</p>
            </div>
          </div>
          <Button
            variant="danger"
            disabled={!canReset}
            onClick={async () => {
              const ok = await confirm({
                title: `Clear all ${config.name} data?`,
                message: "Every log entry, roster member and review here will be permanently deleted. Download an Excel export first if you need a copy.",
                danger: true,
                confirmLabel: "Delete everything",
              });
              if (ok) {
                await resetDemo();
                toast.success("All data cleared.");
              }
            }}
          >
            <RotateCcw className="h-4 w-4" /> Clear all data
          </Button>
        </CardBody>
      </Card>

      {!canEdit && <p className="mt-3 text-xs text-muted">You have view-only access to settings.</p>}

      {canEdit && dirty && (
        <div className="animate-in sticky bottom-4 z-20 mt-6 flex flex-col gap-3 rounded-2xl border border-primary/30 bg-surface/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span className="h-2 w-2 rounded-full bg-amber" aria-hidden />
            You have unsaved changes.
          </p>
          <div className="flex gap-2">{saveButtons}</div>
        </div>
      )}
    </div>
  );
}

function Grid({
  columns,
  colLabel,
  kpis,
  getValue,
  onChange,
  canEdit,
  footer,
}: {
  columns: string[];
  colLabel: (c: string) => string;
  kpis: { id: string; shortName: string; unit: string }[];
  getValue: (kpiId: string, col: string) => number;
  onChange: (kpiId: string, col: string, v: number) => void;
  canEdit: boolean;
  footer?: (col: string) => React.ReactNode;
}) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border bg-surface-2">
            <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-left font-semibold text-foreground">KPI</th>
            {columns.map((c) => (
              <th key={c} className="min-w-[96px] px-2 py-2 text-center text-xs font-medium text-muted">
                {colLabel(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {kpis.map((k) => (
            <tr key={k.id} className="border-b border-border last:border-0">
              <td className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-xs font-medium text-foreground">{k.shortName}</td>
              {columns.map((c) => (
                <td key={c} className="px-1.5 py-1">
                  <Input
                    type="number"
                    step="0.01"
                    disabled={!canEdit}
                    value={getValue(k.id, c)}
                    onChange={(e) => onChange(k.id, c, Number(e.target.value))}
                    className="h-8 w-20 text-center text-xs"
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && (
          <tfoot>
            <tr className="border-t-2 border-border bg-surface-2">
              <td className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-xs font-semibold text-foreground">Total</td>
              {columns.map((c) => (
                <td key={c} className="px-2 py-2 text-center">
                  {footer(c)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function listLabel(key: string): string {
  const map: Record<string, string> = {
    priority: "Ticket priority",
    ticketCategory: "Ticket category",
    channel: "Channel",
    lifecycleType: "Lifecycle type",
    assetType: "Asset type",
    assetStatus: "Asset status",
    yesNo: "Yes / No",
    platform: "Platform",
    department: "Department",
    workType: "Work type",
    releaseType: "Release type",
    releaseOutcome: "Release outcome",
    rootCause: "Root cause",
    severity: "Bug severity",
  };
  return map[key] ?? key;
}
