"use client";

import { useMemo, useState } from "react";
import { Save } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import { scoreSubject } from "@/lib/kpi/engine";
import { contextMetrics } from "@/lib/kpi/context";
import { toDate, fmtPct } from "@/lib/utils";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, RatingBadge, statusTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { formatActual, formatTarget } from "@/components/kpi/format";
import type { CellResult, Review } from "@/lib/types";

type ReviewNotesValue = Pick<Review, "strengths" | "improve" | "actions" | "focus" | "comments">;

export default function ScorecardPage() {
  const { config, state, now, setScorecard, saveReview, getReview } = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = can(user?.role, "editLogs");

  const sc = state.scorecard;
  const member = state.roster.find((m) => m.id === sc.memberId) ?? null;

  const result = useMemo(() => {
    if (!member) return null;
    return scoreSubject(
      config,
      state,
      member.roleGroup,
      member.name,
      { start: toDate(sc.start) ?? now, end: toDate(sc.end) ?? now },
      now,
    );
  }, [config, state, member, sc.start, sc.end, now]);

  const metrics = useMemo(() => {
    if (!member) return [];
    return contextMetrics({
      config,
      state,
      member: member.name,
      start: toDate(sc.start) ?? now,
      end: toDate(sc.end) ?? now,
      today: new Date(),
      now,
    });
  }, [config, state, member, sc.start, sc.end, now]);

  // review notes form
  const existing = member ? getReview(member.id, sc.start, sc.end) : undefined;

  return (
    <div>
      <PageHeader title="Individual Scorecard" description="A full per-member scorecard with context metrics and review notes." />

      {/* Selectors */}
      <Card className="mb-5">
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Team member">
            {(id) => (
              <Select id={id} value={sc.memberId} onChange={(e) => setScorecard({ memberId: e.target.value })}>
                <option value="">Select…</option>
                {state.roster.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Reviewer / manager">
            {(id) => (
              <Input id={id} value={sc.reviewer} onChange={(e) => setScorecard({ reviewer: e.target.value })} placeholder="Name" />
            )}
          </Field>
          <Field label="Period start">
            {(id) => <Input id={id} type="date" value={sc.start} onChange={(e) => setScorecard({ start: e.target.value })} />}
          </Field>
          <Field label="Period end">
            {(id) => <Input id={id} type="date" value={sc.end} onChange={(e) => setScorecard({ end: e.target.value })} />}
          </Field>
        </CardBody>
      </Card>

      {!member ? (
        <Card>
          <EmptyState title="Select a team member" message="Pick a member above to see their scorecard." />
        </Card>
      ) : !result ? null : (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-3">
            {/* Overall */}
            <Card>
              <CardHeader title={member.name} subtitle={member.title || member.roleGroup} />
              <CardBody className="flex items-center gap-5">
                <div className="text-center">
                  <div className="text-4xl font-bold text-foreground">{fmtPct(result.score, 0)}</div>
                  <div className="mt-1">
                    <RatingBadge rating={result.rating} />
                  </div>
                </div>
                <p className="text-xs text-muted">
                  Weighted across applicable KPIs for the role. A KPI with no data is left out and the score re-weights.
                </p>
              </CardBody>
            </Card>

            {/* Score by area */}
            <Card className="lg:col-span-2">
              <CardHeader title="Score by area" />
              <CardBody>
                <div className="grid gap-3 sm:grid-cols-2">
                  {config.areas.map((area) => {
                    const cells = result.cells.filter((c) => config.kpis.find((k) => k.id === c.kpiId)?.area === area.key);
                    const { attain, weight } = areaRollup(cells);
                    return (
                      <div key={area.key} className="rounded-lg border border-border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-foreground">{area.label}</span>
                          <span className="text-sm font-bold text-foreground">{attain === null ? "—" : fmtPct(attain, 0)}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${(attain ?? 0) * 100}%` }} />
                        </div>
                        <p className="mt-1 text-[11px] text-muted">Weight {fmtPct(weight, 0)}</p>
                      </div>
                    );
                  })}
                </div>
              </CardBody>
            </Card>
          </div>

          {/* KPI detail */}
          <Card className="overflow-hidden">
            <CardHeader title="KPI detail" subtitle="Target, actual, attainment, weight, contribution and status for the role." />
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-surface-2 text-left">
                    <th className="px-3 py-2 font-semibold">KPI</th>
                    <th className="px-3 py-2 text-right font-medium text-muted">Target</th>
                    <th className="px-3 py-2 text-right font-medium text-muted">Actual</th>
                    <th className="px-3 py-2 text-right font-medium text-muted">Attainment</th>
                    <th className="px-3 py-2 text-right font-medium text-muted">Weight</th>
                    <th className="px-3 py-2 text-right font-medium text-muted">Contribution</th>
                    <th className="px-3 py-2 text-center font-medium text-muted">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.cells.map((cell) => {
                    const kpi = config.kpis.find((k) => k.id === cell.kpiId)!;
                    return (
                      <tr key={cell.kpiId} className="border-b border-border last:border-0">
                        <td className="px-3 py-2">
                          <div className="font-medium text-foreground">{kpi.shortName}</div>
                          <div className="text-[11px] text-muted">{kpi.area}</div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">{formatTarget(kpi.unit, cell.target)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-foreground">{formatActual(kpi.unit, cell.actual)}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium text-foreground">
                          {cell.attainment === null ? "—" : fmtPct(cell.attainment, 0)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">{fmtPct(cell.weight, 0)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">
                          {cell.contribution === null ? "—" : fmtPct(cell.contribution, 1)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <Badge tone={statusTone(cell.status)}>{cell.status}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Context metrics */}
            <Card>
              <CardHeader title="Context metrics (not scored)" />
              <CardBody className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                {metrics.map((m) => (
                  <div key={m.label} className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5">
                    <span className="text-xs text-muted">{m.label}</span>
                    <span className="text-sm font-semibold tabular-nums text-foreground">{m.display}</span>
                  </div>
                ))}
              </CardBody>
            </Card>

            {/* Review notes */}
            <ReviewNotes
              key={`${member.id}:${sc.start}:${sc.end}`}
              existing={existing}
              canEdit={canEdit}
              onSave={(notes) => {
                saveReview({ memberId: member.id, periodStart: sc.start, periodEnd: sc.end, reviewer: sc.reviewer, ...notes });
                toast.success("Review notes saved.");
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ReviewNotes({
  existing,
  canEdit,
  onSave,
}: {
  existing: Review | undefined;
  canEdit: boolean;
  onSave: (notes: ReviewNotesValue) => void;
}) {
  const [notes, setNotes] = useState<ReviewNotesValue>({
    strengths: existing?.strengths ?? "",
    improve: existing?.improve ?? "",
    actions: existing?.actions ?? "",
    focus: existing?.focus ?? "",
    comments: existing?.comments ?? "",
  });

  return (
    <Card>
      <CardHeader
        title="Review notes"
        subtitle={existing ? `Last saved ${new Date(existing.updatedAt).toLocaleDateString("en-GB")}` : "Not saved yet"}
        action={
          canEdit ? (
            <Button size="sm" onClick={() => onSave(notes)}>
              <Save className="h-4 w-4" /> Save
            </Button>
          ) : (
            <Badge tone="slate">View only</Badge>
          )
        }
      />
      <CardBody className="space-y-3">
        {(
          [
            ["strengths", "Key strengths"],
            ["improve", "Areas to improve"],
            ["actions", "Actions agreed"],
            ["focus", "Focus for next period"],
            ["comments", "Employee comments"],
          ] as const
        ).map(([key, label]) => (
          <Field key={key} label={label}>
            {(id) => (
              <Textarea
                id={id}
                rows={2}
                disabled={!canEdit}
                value={notes[key]}
                onChange={(e) => setNotes((n) => ({ ...n, [key]: e.target.value }))}
              />
            )}
          </Field>
        ))}
      </CardBody>
    </Card>
  );
}

function areaRollup(cells: CellResult[]): { attain: number | null; weight: number } {
  let weightedSum = 0;
  let weightWithData = 0;
  let totalWeight = 0;
  for (const c of cells) {
    totalWeight += c.weight;
    if (c.attainment !== null) {
      weightedSum += c.attainment * c.weight;
      weightWithData += c.weight;
    }
  }
  return { attain: weightWithData === 0 ? null : weightedSum / weightWithData, weight: totalWeight };
}
