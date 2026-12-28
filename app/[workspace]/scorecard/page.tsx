"use client";

import { useMemo, useState } from "react";
import { Download, Save, UserRound, UserCheck, Users } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import { areaRollup, scoreSubject } from "@/lib/kpi/engine";
import { contextMetrics } from "@/lib/kpi/context";
import { fmtDate, toDate, fmtPct } from "@/lib/utils";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, RatingBadge, statusTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { DateRangeFilter, FilterBar, FilterSelect, TextFilter } from "@/components/ui/filter-pills";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { nextStep } from "@/lib/kpi/insights";
import { MemberBriefCard, useBrief } from "@/components/kpi/matrix-brief";
import { formatActual, formatTarget } from "@/components/kpi/format";
import { ATTAIN_COLOR, RATING_COLOR, Section, StatGrid, StatTile, TABLE_HEAD } from "@/components/ui/summary";
import { PersonTag } from "@/components/ui/tags";
import { TONES } from "@/lib/ui/tag-colors";
import { cn } from "@/lib/utils";
import type { KpiStatus, Member, Review } from "@/lib/types";

/** The KPI statuses as tiles, in order, with their colour. */
const STATUS_TILES: { status: KpiStatus; label: string; color: (typeof ATTAIN_COLOR)["green"] }[] = [
  { status: "On target", label: "On target", color: ATTAIN_COLOR.green },
  { status: "Watch", label: "Watch", color: ATTAIN_COLOR.amber },
  { status: "Below target", label: "Below target", color: ATTAIN_COLOR.red },
  { status: "No data", label: "No data", color: TONES.slate },
];

type ReviewNotesValue = Pick<Review, "strengths" | "improve" | "actions" | "focus" | "comments">;

export default function ScorecardPage() {
  const { config, state, now, setScorecard, saveReview, getReview, myMember } = useWorkspace();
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

  // TARA's advice: managers see everyone's, others only their own (the API checks the same)
  const brief = useBrief(config.id, sc.start, sc.end, false);
  const mayAdvise = !!member && (canEdit || myMember?.id === member.id);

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

  // Only the KPIs switched on for this person (their role, minus any set N/A for them).
  const cells = useMemo(() => (result ? result.cells.filter((c) => c.status !== "Not applicable") : []), [result]);
  const hidden = result ? result.cells.length - cells.length : 0;

  // review notes form
  const existing = member ? getReview(member.id, sc.start, sc.end) : undefined;
  // a status tile filters the KPI detail table
  const [statusOnly, setStatusOnly] = useState<KpiStatus | null>(null);
  const sec = (name: string) => `scorecard-${name}:${config.id}:${user?.id ?? "anon"}`;

  // Export: this person, or everyone on the roster (an overview + one sheet each), for the chosen period.
  const [exporting, setExporting] = useState<"one" | "all" | null>(null);
  const exportScorecards = async (which: "one" | "all") => {
    const members: Member[] = which === "one" ? (member ? [member] : []) : state.roster;
    if (!members.length) return;
    setExporting(which);
    try {
      const { downloadScorecardExcel } = await import("@/lib/export/scorecard");
      await downloadScorecardExcel(
        {
          config,
          state,
          members,
          period: { start: toDate(sc.start) ?? now, end: toDate(sc.end) ?? now },
          periodKey: { start: sc.start, end: sc.end },
          reviewer: sc.reviewer,
          now,
        },
        which === "one" ? members[0].name : "All_members",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the scorecard.");
    } finally {
      setExporting(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Individual Scorecard"
        description="A full per-member scorecard with context metrics and review notes."
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => void exportScorecards("all")}
              disabled={!!exporting || state.roster.length === 0}
              title="Every team member's scorecard for this period: an overview, then one sheet each (Excel)"
            >
              <Users className="h-4 w-4" /> {exporting === "all" ? "Exporting…" : "Export all members"}
            </Button>
            <Button
              onClick={() => void exportScorecards("one")}
              disabled={!!exporting || !member}
              title={member ? `${member.name}'s scorecard for this period (Excel)` : "Pick a team member first"}
            >
              <Download className="h-4 w-4" /> {exporting === "one" ? "Exporting…" : "Export"}
            </Button>
          </div>
        }
      />

      {/* Selectors */}
      <Card className="mb-5">
        <CardBody>
          <FilterBar>
            <FilterSelect
              label="Team member"
              icon={<UserRound className="h-4 w-4" />}
              value={sc.memberId}
              onChange={(v) => setScorecard({ memberId: v })}
              options={state.roster.map((m) => ({ value: m.id, label: m.name, hint: m.title || m.roleGroup }))}
            />
            <DateRangeFilter
              label="Period"
              start={sc.start}
              end={sc.end}
              onChange={({ start, end }) => setScorecard({ start, end })}
            />
            <TextFilter
              label="Reviewer / manager"
              icon={<UserCheck className="h-4 w-4" />}
              value={sc.reviewer}
              onChange={(v) => setScorecard({ reviewer: v })}
              placeholder="Name"
              className="min-w-[260px] flex-1 sm:max-w-sm"
            />
          </FilterBar>
        </CardBody>
      </Card>

      {!member ? (
        <Card>
          <EmptyState title="Select a team member" message="Pick a member above to see their scorecard." />
        </Card>
      ) : !result ? null : (
        <div>
          <StatGrid count={5}>
            <StatTile
              value={fmtPct(result.score, 0)}
              label="Score"
              sub={result.rating ?? "No data yet"}
              color={result.rating ? RATING_COLOR[result.rating] : TONES.slate}
              on={!statusOnly}
              onClick={() => setStatusOnly(null)}
              title="Show every KPI"
            />
            {STATUS_TILES.map((t) => {
              const n = cells.filter((c) => c.status === t.status).length;
              return (
                <StatTile
                  key={t.status}
                  value={String(n)}
                  label={`${t.label} KPIs`}
                  sub={`of ${cells.length}`}
                  color={t.color}
                  on={statusOnly === t.status}
                  onClick={() => setStatusOnly(statusOnly === t.status ? null : t.status)}
                  title={statusOnly === t.status ? "Clear this filter" : `Show only ${t.label.toLowerCase()} KPIs`}
                />
              );
            })}
          </StatGrid>

          {mayAdvise && (
            <div className="mt-4">
              <MemberBriefCard
                name={member.id === myMember?.id ? "you" : member.name}
                state={brief}
                memberId={member.id}
                step={nextStep(config, state, { member, ...result })}
                canRefresh={canEdit || !brief.view?.brief || brief.view.stale}
              />
            </div>
          )}

          <Section id={sec("areas")} title="Score by area" note={member.name}>
            <div className="grid gap-5 lg:grid-cols-3">
              {/* Overall */}
              <Card>
                <CardHeader title={<PersonTag name={member.name} />} subtitle={member.title || member.roleGroup} />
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
                      const inArea = cells.filter((c) => config.kpis.find((k) => k.id === c.kpiId)?.area === area.key);
                      if (!inArea.length) return null;
                      const { attain, weight } = areaRollup(inArea);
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
          </Section>

          {/* KPI detail */}
          <Section
            id={sec("kpis")}
            title="KPI detail"
            note={
              statusOnly
                ? `${statusOnly} only · click the tile again to show all`
                : `the KPIs switched on for ${member.roleGroup}${hidden ? ` · ${hidden} not applicable hidden` : ""}`
            }
          >
          <Card className="overflow-hidden">
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className={cn(TABLE_HEAD, "text-left")}>
                    <th className="px-3 py-2 font-semibold">KPI</th>
                    <th className="px-3 py-2 text-right font-semibold">Target</th>
                    <th className="px-3 py-2 text-right font-semibold">Actual</th>
                    <th className="px-3 py-2 text-right font-semibold">Attainment</th>
                    <th className="px-3 py-2 text-right font-semibold">Weight</th>
                    <th className="px-3 py-2 text-right font-semibold">Contribution</th>
                    <th className="px-3 py-2 text-center font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {cells.filter((c) => !statusOnly || c.status === statusOnly).map((cell) => {
                    const kpi = config.kpis.find((k) => k.id === cell.kpiId)!;
                    return (
                      <tr key={cell.kpiId} className="border-b border-border last:border-0">
                        <td className="px-3 py-2">
                          <div className="font-medium text-foreground">{kpi.shortName}</div>
                          <div className="text-[11px] text-muted">{config.areas.find((a) => a.key === kpi.area)?.label ?? kpi.area}</div>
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
          </Section>

          <Section id={sec("review")} title="Context & review notes" note="context metrics are not scored">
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
          </Section>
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
        subtitle={existing ? `Last saved ${fmtDate(existing.updatedAt)}` : "Not saved yet"}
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
