"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Plus, RotateCcw, Save, TriangleAlert, Undo2 } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { SLA_FALLBACK_HOURS, storyPointDefaults, turnaroundDays } from "@/lib/kpi/derive";
import { WORKSPACES } from "@/lib/config";
import Link from "next/link";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import type { ConfigState, ExtraKpi, KpiTargets } from "@/lib/types";
import { individualKpis, withKpiSettings } from "@/lib/kpi/settings";
import { toggleWeight } from "@/lib/kpi/weights";
import { KpiEditor, type KpiScope } from "@/components/targets/kpi-editor";
import { downloadTargetsExcel } from "@/lib/export/targets";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Switch } from "@/components/ui/field";
import { RoleTargets, AllRolesGlance } from "@/components/targets/role-targets";
import { KpiGuide } from "@/components/targets/kpi-guide";
import { ListsEditor } from "@/components/targets/list-editor";
import { PageHeader } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";

export default function TargetsPage() {
  const { baseConfig, state, updateConfig, resetDemo } = useWorkspace();
  const { user } = useAuth();
  const confirm = useConfirm();
  const router = useRouter();
  const toast = useToast();
  const canEdit = can(user?.role, "editTargets");
  const hasSla = Object.keys(baseConfig.defaultSlaHours).length > 0;
  // The list the SLA hours belong to (Bug severity / Ticket priority) and the hours used when one is blank.
  const slaListKey = baseConfig.logs.flatMap((l) => l.fields).find((f) => f.key === baseConfig.slaField)?.listKey ?? baseConfig.slaField;
  const slaFallback = SLA_FALLBACK_HOURS[baseConfig.slaField] ?? 72;
  const canReset = can(user?.role, "resetDemo");
  const saved = state.config;

  // Edits go to a DRAFT; nothing reaches the server until "Save changes".
  type Draft = Pick<ConfigState, "targets" | "weights" | "slaHours" | "ratingThresholds" | "statusThresholds" | "lists"> & {
    storyPointDefaults: Record<string, number>;
    turnaroundDays: Record<string, number>;
    platformOwners: Record<string, string>;
    memberNa: Record<string, string[]>;
    kpiNames: Record<string, string>;
    extraKpis: ExtraKpi[];
  };
  // Only team types with a Work Item Log that has story points (Software Development) get defaults.
  const hasStoryPoints = !!baseConfig.defaultStoryPoints;
  const toDraft = (c: ConfigState): Draft => ({
    targets: c.targets,
    weights: c.weights,
    slaHours: c.slaHours,
    ratingThresholds: c.ratingThresholds,
    statusThresholds: c.statusThresholds,
    lists: c.lists,
    storyPointDefaults: storyPointDefaults(baseConfig, c) ?? {},
    turnaroundDays: turnaroundDays(baseConfig, c) ?? {},
    platformOwners: c.platformOwners ?? {},
    memberNa: c.memberNa ?? {},
    kpiNames: c.kpiNames ?? {},
    extraKpis: c.extraKpis ?? [],
  });
  const toPatch = (d: Draft): Partial<ConfigState> => ({
    targets: d.targets,
    weights: d.weights,
    slaHours: d.slaHours,
    ratingThresholds: d.ratingThresholds,
    statusThresholds: d.statusThresholds,
    lists: d.lists,
    memberNa: d.memberNa,
    kpiNames: d.kpiNames,
    extraKpis: d.extraKpis,
    ...(hasStoryPoints
      ? { storyPointDefaults: d.storyPointDefaults, turnaroundDays: d.turnaroundDays, platformOwners: d.platformOwners }
      : {}),
  });
  const savedPatch = useMemo(() => JSON.stringify(toPatch(toDraft(saved))), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<Draft>(() => toDraft(saved));
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(toPatch(draft)) !== savedPatch;
  const cfg = draft;
  // The team type with the KPIs renamed / added in the draft: what this page shows.
  const config = useMemo(() => withKpiSettings(baseConfig, draft), [baseConfig, draft]);
  const [editor, setEditor] = useState<{ editing: ExtraKpi | null } | null>(null);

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

  /** Rename a KPI (blank, or its own name = no override). */
  const renameKpi = (kpiId: string, name: string) => {
    setDraft((d) => {
      const extra = d.extraKpis.find((k) => k.id === kpiId);
      if (extra) {
        if (!name) return d;
        return { ...d, extraKpis: d.extraKpis.map((k) => (k.id === kpiId ? { ...k, name } : k)) };
      }
      const own = baseConfig.kpis.find((k) => k.id === kpiId)?.shortName;
      const kpiNames = { ...d.kpiNames };
      if (!name || name === own) delete kpiNames[kpiId];
      else kpiNames[kpiId] = name;
      return { ...d, kpiNames };
    });
  };

  /** Every column: whole team, then each role. */
  const columns = ["wholeTeam", ...baseConfig.roleGroups];
  const colWeights = (d: Draft, col: string, ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, col === "wholeTeam" ? (d.weights[id]?.wholeTeam ?? 0) : (d.weights[id]?.byRole[col] ?? 0)]));
  /** Write one column's weights into the weights grid. */
  const putWeights = (weights: Draft["weights"], col: string, w: Record<string, number>) => {
    for (const [id, v] of Object.entries(w)) {
      const cur = weights[id] ?? { wholeTeam: 0, byRole: {} };
      weights[id] = col === "wholeTeam" ? { ...cur, wholeTeam: v } : { ...cur, byRole: { ...cur.byRole, [col]: v } };
    }
  };

  /** Add a KPI, switched on (with an equal share of the weight) for the whole team and / or every role. */
  const addKpi = (k: ExtraKpi, scope: KpiScope) => {
    setDraft((d) => {
      const ids = [...config.kpis.map((x) => x.id), k.id];
      const weights = { ...d.weights, [k.id]: { wholeTeam: 0, byRole: {} } };
      for (const col of columns) {
        const on = col === "wholeTeam" ? scope !== "individual" : scope !== "team";
        const current = colWeights({ ...d, weights }, col, ids);
        putWeights(weights, col, on ? toggleWeight(current, k.id, true) : { [k.id]: 0 });
      }
      const targets = {
        ...d.targets,
        [k.id]: { wholeTeam: k.target, byRole: Object.fromEntries(baseConfig.roleGroups.map((rg) => [rg, k.target])) },
      };
      return { ...d, extraKpis: [...d.extraKpis, k], targets, weights };
    });
  };

  /** Remove an added KPI: its weight is shared out over the KPIs still on. */
  const removeKpi = async (kpiId: string) => {
    const name = config.kpis.find((k) => k.id === kpiId)?.shortName ?? "this KPI";
    const ok = await confirm({
      title: `Remove “${name}”?`,
      message: "It disappears from every view and its weight is shared out over the other KPIs. Nothing logged is deleted. Applies when you press Save.",
      confirmLabel: "Remove KPI",
      danger: true,
    });
    if (!ok) return;
    setDraft((d) => {
      const ids = config.kpis.map((x) => x.id);
      const weights = { ...d.weights };
      for (const col of columns) {
        const current = colWeights(d, col, ids);
        if (current[kpiId] > 0) putWeights(weights, col, toggleWeight(current, kpiId, false));
      }
      delete weights[kpiId];
      const targets = { ...d.targets };
      delete targets[kpiId];
      const kpiNames = { ...d.kpiNames };
      delete kpiNames[kpiId];
      const memberNa = Object.fromEntries(
        Object.entries(d.memberNa)
          .map(([m, list]) => [m, list.filter((x) => x !== kpiId)] as const)
          .filter(([, list]) => list.length > 0),
      );
      return { ...d, extraKpis: d.extraKpis.filter((k) => k.id !== kpiId), weights, targets, kpiNames, memberNa };
    });
  };

  const [exporting, setExporting] = useState(false);
  const exportTargets = async () => {
    setExporting(true);
    try {
      await downloadTargetsExcel(config, { targets: cfg.targets, weights: cfg.weights });
      if (dirty) toast.success("Exported, including your unsaved changes.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the targets.");
    } finally {
      setExporting(false);
    }
  };

  const setRoleWeights = (col: string, weights: Record<string, number>) => {
    setDraft((d) => {
      const all = { ...d.weights };
      for (const [kpiId, value] of Object.entries(weights)) {
        const current = all[kpiId] ?? { wholeTeam: 0, byRole: {} };
        all[kpiId] =
          col === "wholeTeam" ? { ...current, wholeTeam: value } : { ...current, byRole: { ...current.byRole, [col]: value } };
      }
      return { ...d, weights: all };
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

  return (
    <div>
      <PageHeader
        title="KPI Targets & Settings"
        description="Set targets and weights per role, SLA hours, thresholds and dropdown lists. Changes apply when you press Save."
        action={saveButtons}
      />

      {/* Targets & weights: one role at a time */}
      <Card className="mb-6 overflow-hidden">
        <CardHeader
          title="Targets & weights by role"
          subtitle="Pick a role on the left, then set each KPI's monthly target and its weight in the score. Weights for a role must total 100%. Click the pencil to rename a KPI; Individual KPIs show in the Productivity Matrix, Team Actuals and Scorecard, Team KPIs on the Dashboard."
          action={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={exportTargets} disabled={exporting} title="Download the targets and weights for the whole team and every role (Excel)">
                <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export"}
              </Button>
              {canEdit && (
                <Button size="sm" onClick={() => setEditor({ editing: null })}>
                  <Plus className="h-4 w-4" /> Add KPI
                </Button>
              )}
            </div>
          }
        />
        <RoleTargets
          config={config}
          grids={{ targets: cfg.targets, weights: cfg.weights }}
          canEdit={canEdit}
          onCell={setCell}
          onWeights={setRoleWeights}
          onRename={renameKpi}
          onEditAdded={(id) => setEditor({ editing: cfg.extraKpis.find((k) => k.id === id) ?? null })}
          onRemoveAdded={(id) => void removeKpi(id)}
        />
        {editor && (
          <KpiEditor
            key={editor.editing?.id ?? "new"}
            open
            config={config}
            lists={cfg.lists}
            editing={editor.editing}
            onClose={() => setEditor(null)}
            onSave={(k, scope) => {
              if (editor.editing) setDraft((d) => ({ ...d, extraKpis: d.extraKpis.map((x) => (x.id === k.id ? k : x)) }));
              else addKpi(k, scope);
              setEditor(null);
              toast.success(editor.editing ? "KPI changed — press Save to apply." : `“${k.name}” added — press Save to apply.`);
            }}
          />
        )}
        <AllRolesGlance config={config} grids={{ targets: cfg.targets, weights: cfg.weights }} />
      </Card>

      {/* What each KPI means and which logged tasks feed it */}
      <Card className="mb-6 overflow-hidden">
        <CardHeader
          title="How each KPI is calculated"
          subtitle="What every KPI measures and which log entries (tasks) count towards it. The number matches the KPI's row above."
        />
        <KpiGuide config={config} />
        <div className="border-t border-border bg-surface-2/60 px-4 py-3 text-xs text-muted sm:px-5">
          <p className="mb-1 font-semibold text-foreground">Changing a KPI</p>
          <ul className="list-disc space-y-0.5 pl-4">
            <li>
              <strong className="text-foreground">Target and weight</strong> per role: edit them in the table above and press Save.
            </li>
            {hasSla && (
              <li>
                <strong className="text-foreground">SLA hours</strong> ({config.slaLabel}): set them below, under SLA hours &amp; thresholds or on the {config.slaLabel} card in Master Configuration.
              </li>
            )}
            <li>
              <strong className="text-foreground">Name</strong>: click the pencil next to a KPI in the table above. The new name shows
              everywhere (Dashboard, Productivity Matrix, Team Actuals, Scorecard, Trends, exports).
            </li>
            <li>
              <strong className="text-foreground">Add a KPI</strong> for individuals or the team: press <em>Add KPI</em> above.
              It is counted from a log you choose; KPIs added here can be changed or removed with Edit / the bin.
            </li>
            <li>
              <strong className="text-foreground">What a built-in KPI counts</strong>:{" "}
              {Object.hasOwn(WORKSPACES, config.id) ? (
                <>
                  {config.name} is a built-in team type, so its own formulas are fixed. In{" "}
                  <Link href={`/${config.id}/team-types`} className="text-primary hover:underline">
                    Team Types
                  </Link>
                  , duplicate it to get an editable copy where every KPI can be changed or removed.
                </>
              ) : (
                <>
                  open{" "}
                  <Link href={`/${config.id}/team-types`} className="text-primary hover:underline">
                    Team Types
                  </Link>{" "}
                  and edit this team type&apos;s KPIs.
                </>
              )}
            </li>
          </ul>
        </div>
      </Card>

      <div className="grid gap-6">
        {/* SLA + thresholds */}
        <Card>
          <CardHeader title={hasSla ? "SLA hours & thresholds" : "Rating thresholds"} />
          <CardBody className="grid gap-6 xl:grid-cols-3">
            {hasSla && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted">{config.slaLabel} — maximum hours to resolve</p>
              <p className="mb-2 text-[11px] text-muted">
                Counted from when it is reported to when it is resolved. Over the limit = outside SLA. Blank = {slaFallback} h.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(cfg.lists[slaListKey]?.length ? cfg.lists[slaListKey] : Object.keys(config.defaultSlaHours)).map((name) => (
                  <label key={name} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                    <span className="text-muted">{name}</span>
                    <Input
                      type="number"
                      disabled={!canEdit}
                      min={0}
                      value={cfg.slaHours[name] ?? ""}
                      placeholder={String(slaFallback)}
                      onChange={(e) => patch({ slaHours: setSla(cfg.slaHours, name, e.target.value) })}
                      className="h-8 w-16 shrink-0 text-right"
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

        <Card className="overflow-hidden">
          <CardHeader
            title="Not applicable — by person"
            subtitle="Switch a KPI off to make it not applicable for that person only: it shows N/A in the Productivity Matrix and Scorecard and is left out of their score (their other KPIs re-weight). A greyed-out switch is off for their whole role, set in the role's targets above."
          />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2/60 text-[11px] text-muted">
                <tr>
                  <th className="sticky left-0 z-10 min-w-[200px] bg-surface-2 px-4 py-2 text-left font-medium">Team member</th>
                  {individualKpis(config, cfg).map((k) => (
                    <th key={k.id} className="min-w-[96px] px-2 py-2 text-center font-medium leading-snug" title={k.name}>
                      {k.shortName}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.roster.map((m) => {
                  const mine = new Set(cfg.memberNa[m.id] ?? []);
                  return (
                    <tr key={m.id} className="border-t border-border">
                      <td className="sticky left-0 z-10 bg-surface px-4 py-1.5">
                        <span className="block font-medium text-foreground">{m.name}</span>
                        <span className="block text-[11px] text-muted">{m.roleGroup}</span>
                      </td>
                      {individualKpis(config, cfg).map((k) => {
                        const byRole = (cfg.weights[k.id]?.byRole[m.roleGroup] ?? 0) === 0;
                        return (
                          <td key={k.id} className="px-2 py-1.5 text-center"><div className="flex justify-center">
                            <Switch
                              label={`${k.shortName} applies to ${m.name}`}
                              title={byRole ? `Off for every ${m.roleGroup} (switch it on in the role's targets above)` : mine.has(k.id) ? "Off for this person" : "On"}
                              disabled={!canEdit || byRole}
                              checked={!byRole && !mine.has(k.id)}
                              onChange={(on) => {
                                const next = new Set(mine);
                                if (on) next.delete(k.id);
                                else next.add(k.id);
                                const all = { ...cfg.memberNa };
                                if (next.size) all[m.id] = [...next];
                                else delete all[m.id];
                                patch({ memberNa: all });
                              }}
                            />
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {hasStoryPoints && (
          <Card className="overflow-hidden">
            <CardHeader
              title="Work type rules — filled automatically"
              subtitle="Every work item (from the portals or typed in) gets its Story points and, when it has no due date, its Committed date (date created + turnaround days) from its work type, within one sync (about 2 minutes). A value changed by hand on an entry is kept. An item with several work types takes the largest. Blank = not filled."
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2/60 text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Work type</th>
                    <th className="px-4 py-2 text-right font-medium">Story points</th>
                    <th className="px-4 py-2 text-right font-medium">Turnaround (days)</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...new Set([
                      ...(cfg.lists.workType ?? []),
                      ...Object.keys(cfg.storyPointDefaults),
                      ...Object.keys(cfg.turnaroundDays),
                    ]),
                  ].map((name) => (
                    <tr key={name} className="border-t border-border">
                      <td className="px-4 py-1.5 text-foreground">{name}</td>
                      <td className="px-4 py-1.5">
                        <Input
                          type="number"
                          aria-label={`${name} story points`}
                          disabled={!canEdit}
                          min={0}
                          value={cfg.storyPointDefaults[name] ?? ""}
                          onChange={(e) => patch({ storyPointDefaults: setSla(cfg.storyPointDefaults, name, e.target.value) })}
                          className="ml-auto h-8 w-20 text-right"
                        />
                      </td>
                      <td className="px-4 py-1.5">
                        <Input
                          type="number"
                          aria-label={`${name} turnaround days`}
                          disabled={!canEdit}
                          min={0}
                          value={cfg.turnaroundDays[name] ?? ""}
                          onChange={(e) => patch({ turnaroundDays: setSla(cfg.turnaroundDays, name, e.target.value) })}
                          className="ml-auto h-8 w-20 text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {hasStoryPoints && (
          <Card className="overflow-hidden">
            <CardHeader
              title="Platform owners"
              subtitle="Platform uptime is read from Web Insights (Portal Activity → Connections) into the Platform Health Log, one row per platform per month. The owner chosen here is credited with that platform's uptime. Changing the owner on a row by hand keeps it."
            />
            {(() => {
              const platforms = [
                ...new Set([
                  ...(state.records.platformHealth ?? []).filter((r) => r.source === "sync").map((r) => String(r.platform ?? "")),
                  ...Object.keys(cfg.platformOwners),
                ]),
              ]
                .filter(Boolean)
                .sort();
              if (!platforms.length) {
                return (
                  <CardBody>
                    <p className="text-sm text-muted">
                      Platforms appear here once Web Insights is connected and its first uptime reading is in (within one sync).
                    </p>
                  </CardBody>
                );
              }
              return (
                <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
                  {platforms.map((p) => (
                    <label key={p} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                      <span className="truncate text-muted" title={p}>
                        {p}
                      </span>
                      <Select
                        aria-label={`${p} owner`}
                        disabled={!canEdit}
                        value={cfg.platformOwners[p] ?? ""}
                        onChange={(e) => {
                          const next = { ...cfg.platformOwners };
                          if (e.target.value) next[p] = e.target.value;
                          else delete next[p];
                          patch({ platformOwners: next });
                        }}
                        className="h-8 w-48 shrink-0"
                      >
                        <option value="">No owner</option>
                        {state.roster.map((m) => (
                          <option key={m.id} value={m.name}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                </div>
              );
            })()}
          </Card>
        )}

        {/* Lists */}
        <Card className="overflow-hidden">
          <CardHeader
            title="Master Configuration"
            subtitle={`The choices offered in the logs. Type and press Enter to add; × removes. ${hasSla ? `${config.slaLabel} also sets the maximum hours to resolve each level. ` : ""}Don't rename or remove items the scorecard counts by name (e.g. “Successful”, “Rolled back”, “Yes”).`}
          />
          <ListsEditor
            config={config}
            lists={cfg.lists}
            canEdit={canEdit}
            sla={hasSla ? { listKey: slaListKey, hours: cfg.slaHours, fallback: slaFallback, onChange: (name, v) => patch({ slaHours: setSla(cfg.slaHours, name, v) }) } : undefined}
            onChange={(key, items) => patch({ lists: { ...cfg.lists, [key]: items } })}
          />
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

/** Set one SLA (blank removes it, so the default applies). */
/** Set or clear (blank / invalid) one number in a name → number map. */
function setSla(hours: Record<string, number>, name: string, raw: string): Record<string, number> {
  const next = { ...hours };
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n) || n < 0) delete next[name];
  else next[name] = n;
  return next;
}
