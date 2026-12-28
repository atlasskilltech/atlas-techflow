"use client";

import { useMemo, useState } from "react";
import { ArrowDownWideNarrow, TriangleAlert, TrendingDown, Users, Gauge, Database, Download } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { periodFromState, scoreAllMembers } from "@/lib/kpi/engine";
import { cn, fmtPct } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { RatingBadge } from "@/components/ui/badge";
import { initialsOf } from "@/components/ui/avatar";
import { DateRangeControl } from "@/components/kpi/controls";
import { FilterBar, FilterSelect, SearchFilter } from "@/components/ui/filter-pills";
import { attainTone, type AttainTone } from "@/components/kpi/format";
import { ATTAIN_COLOR, RATING_COLOR, StatGrid, StatTile } from "@/components/ui/summary";
import { TILE_ACCENTS, colorFor } from "@/lib/ui/tag-colors";
import type { Rating } from "@/lib/types";
import { individualKpis } from "@/lib/kpi/settings";
import { useAuth } from "@/components/providers/auth";
import { can } from "@/lib/auth";
import { hasInfraKpis, infraGap } from "@/lib/kpi/infra";
import { THIN_DATA, dataConfidence, nextStep } from "@/lib/kpi/insights";
import { AGENT_NAME } from "@/lib/agent/persona";
import { MemberAdvice, MemberBriefCard, TeamBriefCard, useBrief } from "@/components/kpi/matrix-brief";
import { PlatformChecksModal, PlatformChecksStrip, usePlatformChecks } from "@/components/kpi/platform-checks";
import { ScoreDrill, type Drill, type DrillMember } from "@/components/kpi/score-drill";

type SortKey = "roster" | "score-desc" | "score-asc" | "name";

const RATINGS: Rating[] = ["Excellent", "Good", "Needs improvement", "Critical focus"];

const cellTone: Record<AttainTone, string> = {
  green: "bg-green-soft text-green ring-green/20",
  amber: "bg-amber-soft text-amber ring-amber/20",
  red: "bg-red-soft text-red ring-red/20",
  muted: "",
};

/** A matrix value that opens what is behind it (the drill-down). */
const CELL_BTN = "rounded-md transition-shadow hover:ring-2 hover:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

const barTone: Record<AttainTone, string> = {
  green: "bg-green",
  amber: "bg-amber",
  red: "bg-red",
  muted: "bg-muted",
};

export default function MatrixPage() {
  const { config, state, now, setPeriod, myMember } = useWorkspace();
  const { user } = useAuth();
  const canEdit = can(user?.role, "editLogs");
  const st = state.config.statusThresholds;
  const period = useMemo(() => periodFromState(state.period.start, state.period.end), [state.period]);
  const rows = useMemo(() => scoreAllMembers(config, state, period, now), [config, state, period, now]);
  // Only KPIs switched on for at least one role (KPI Targets & Settings).
  const kpis = useMemo(() => individualKpis(config, state.config), [config, state.config]);
  const shown = useMemo(() => new Set(kpis.map((k) => k.id)), [kpis]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("roster");
  const [ratingOnly, setRatingOnly] = useState<Rating | null>(null);
  // the cell clicked: a pop-up with the person's KPI breakdown or one KPI's entries
  const [drill, setDrill] = useState<Drill | null>(null);

  // Platform uptime and compliance: what is still missing, and the pop-up that fills it in
  const infra = hasInfraKpis(config);
  const checks = usePlatformChecks(state, period);
  const [platformsOpen, setPlatformsOpen] = useState(false);

  // AI first: TARA's brief for the team and each member; managers get it written by itself
  const brief = useBrief(config.id, state.period.start, state.period.end, canEdit && rows.length > 0);
  const steps = useMemo(() => new Map(rows.map((r) => [r.member.id, nextStep(config, state, r)])), [config, state, rows]);
  /** Advice is private like a review: managers see everyone's, others only their own. */
  const mayAdvise = (memberId: string) => canEdit || myMember?.id === memberId;
  const teamFallback = useMemo(() => {
    const names = (kind: string) => rows.filter((r) => steps.get(r.member.id)?.kind === kind).map((r) => r.member.name);
    const line = (list: string[], text: string) => (list.length ? [`${text}: ${list.join(", ")}.`] : []);
    const levers = new Map<string, number>();
    for (const st of steps.values()) if (st.kind === "improve" && st.kpiId) levers.set(st.kpiId, (levers.get(st.kpiId) ?? 0) + 1);
    const top = [...levers].sort((a, b) => b[1] - a[1])[0];
    return [
      ...(top ? [`${config.kpis.find((k) => k.id === top[0])?.shortName} is the biggest gap for ${top[1]} of ${rows.length} members.`] : []),
      ...line(names("review-target"), "Bugs resolved is below target with no open bugs assigned, so review the target for"),
      ...line(names("thin"), "Too little data to judge"),
      ...line(names("no-data"), "No data in this period"),
      ...line(names("on-track"), "On target on every KPI with data"),
    ];
  }, [config, rows, steps]);

  const weightWarnings = useMemo(() => {
    const bad: string[] = [];
    for (const rg of config.roleGroups) {
      let sum = 0;
      for (const kpi of config.kpis) sum += state.config.weights[kpi.id]?.byRole[rg] ?? 0;
      if (Math.round(sum * 10000) / 10000 !== 1) bad.push(rg);
    }
    return bad;
  }, [config, state.config.weights]);

  const summary = useMemo(() => {
    const scored = rows.filter((r) => r.score !== null);
    const avg = scored.length ? scored.reduce((s, r) => s + (r.score ?? 0), 0) / scored.length : null;
    let applicable = 0;
    let withData = 0;
    for (const r of rows)
      for (const c of r.cells) {
        if (c.status === "Not applicable") continue;
        applicable++;
        if (c.attainment !== null) withData++;
      }
    const byRating = Object.fromEntries(RATINGS.map((rt) => [rt, rows.filter((r) => r.rating === rt).length])) as Record<
      Rating,
      number
    >;
    return { avg, coverage: applicable ? withData / applicable : null, byRating };
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? rows.filter(
          (r) => r.member.name.toLowerCase().includes(q) || `${r.member.title ?? ""} ${r.member.roleGroup ?? ""}`.toLowerCase().includes(q),
        )
      : [...rows];
    if (ratingOnly) list.splice(0, list.length, ...list.filter((r) => r.rating === ratingOnly));
    if (sort === "roster") return list; // roster sequence (set on Team Roster)
    list.sort((a, b) => {
      if (sort === "name") return a.member.name.localeCompare(b.member.name);
      const sa = a.score ?? -1;
      const sb = b.score ?? -1;
      return sort === "score-desc" ? sb - sa : sa - sb;
    });
    return list;
  }, [rows, query, sort, ratingOnly]);

  // Export: the matrix as shown (the filtered list, in its order, and the KPIs on for individuals).
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const exportMatrix = async () => {
    setExporting(true);
    try {
      const { downloadMatrixExcel } = await import("@/lib/export/matrix");
      const filters = [query.trim() && `Search: ${query.trim()}`, ratingOnly && `Rating: ${ratingOnly}`].filter(Boolean).join(" · ");
      await downloadMatrixExcel({
        config,
        rows: visible,
        kpis,
        period,
        thresholds: st,
        filterNote: filters ? `Filtered (${filters}): ${visible.length} of ${rows.length} members` : undefined,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export the matrix.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Productivity Matrix"
        description="KPI attainment per member against their role targets (% of target, capped at 100%)."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <DateRangeControl start={state.period.start} end={state.period.end} onChange={setPeriod} compact />
            <Button
              variant="outline"
              onClick={() => void exportMatrix()}
              disabled={exporting || visible.length === 0}
              title="Download the matrix for this period as shown (Excel): attainment, and actual vs target"
            >
              <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export"}
            </Button>
          </div>
        }
      />

      {weightWarnings.length > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber/40 bg-amber-soft px-3 py-2 text-sm text-amber">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Weights do not total 100% for: <strong>{weightWarnings.join(", ")}</strong>. Fix on KPI Targets &amp; Settings.
          </span>
        </div>
      )}

      {infra && <PlatformChecksStrip config={config} checks={checks} canEdit={canEdit} onOpen={() => setPlatformsOpen(true)} />}

      {/* Summary tiles — a rating tile also filters the matrix */}
      <StatGrid count={7} className="mb-4">
        <StatTile icon={<Users />} label="Team members" value={String(rows.length)} color={TILE_ACCENTS[0]} on={!ratingOnly} onClick={() => setRatingOnly(null)} title="Show everyone" />
        <StatTile
          icon={<Gauge />}
          label="Average score"
          value={fmtPct(summary.avg, 0)}
          color={ATTAIN_COLOR[summary.avg === null ? "muted" : attainTone(summary.avg, st)]}
        />
        <StatTile icon={<Database />} label="Data coverage" sub="Applicable KPIs that have data" value={fmtPct(summary.coverage, 0)} color={TILE_ACCENTS[2]} />
        {RATINGS.map((rt) => (
          <StatTile
            key={rt}
            label={rt}
            value={String(summary.byRating[rt])}
            sub={rows.length ? `${Math.round((summary.byRating[rt] / rows.length) * 100)}% of the team` : ""}
            color={RATING_COLOR[rt]}
            on={ratingOnly === rt}
            onClick={() => setRatingOnly(ratingOnly === rt ? null : rt)}
            title={ratingOnly === rt ? "Clear this filter" : `Show only ${rt}`}
          />
        ))}
      </StatGrid>

      {rows.length === 0 ? null : canEdit ? (
        <TeamBriefCard state={brief} fallback={teamFallback} />
      ) : myMember && steps.has(myMember.id) ? (
        <MemberBriefCard name="you" state={brief} memberId={myMember.id} step={steps.get(myMember.id)!} canRefresh={!brief.view?.brief || brief.view.stale} />
      ) : null}

      <Card className="overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterBar className="flex-1">
            <SearchFilter value={query} onChange={setQuery} placeholder="Search member or role…" />
            <FilterSelect
              label="Sort"
              icon={<ArrowDownWideNarrow className="h-4 w-4" />}
              value={sort}
              onChange={(v) => setSort(v as SortKey)}
              options={[
                { value: "roster", label: "Roster sequence" },
                { value: "score-desc", label: "Score: high → low" },
                { value: "score-asc", label: "Score: low → high" },
                { value: "name", label: "Name A → Z" },
              ]}
            />
          </FilterBar>
          <Legend green={st.green} amber={st.amber} />
        </div>

        {rows.length === 0 ? (
          <EmptyState title="No team members" message="Add members on the Roster page." />
        ) : visible.length === 0 ? (
          <EmptyState title="No matches" message={ratingOnly && !query.trim() ? `Nobody is rated ${ratingOnly} this period.` : `Nobody matches “${query}”${ratingOnly ? ` with the rating ${ratingOnly}` : ""}.`} />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-30 min-w-[240px] border-b border-r border-border bg-surface-2 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                    Team member
                  </th>
                  {kpis.map((k) => (
                    <th
                      key={k.id}
                      title={k.name}
                      className="sticky top-0 z-20 w-[112px] min-w-[112px] border-b border-border bg-surface-2 px-2 py-3 text-center align-bottom text-[11px] font-semibold uppercase leading-snug tracking-wide text-muted"
                    >
                      <span className="line-clamp-3">{k.shortName}</span>
                    </th>
                  ))}
                  <th className="sticky top-0 z-20 min-w-[130px] border-b border-l border-border bg-surface-2 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                    Score
                  </th>
                  <th className="sticky top-0 z-20 min-w-[150px] border-b border-border bg-surface-2 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                    Rating
                  </th>
                  <th className="sticky top-0 z-20 min-w-[180px] border-b border-border bg-surface-2 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                    Weakest KPI
                  </th>
                  <th className="sticky top-0 z-20 min-w-[300px] border-b border-border bg-surface-2 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                    {AGENT_NAME}&apos;s next step
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const weakest = row.weakestKpiId
                    ? config.kpis.find((k) => k.id === row.weakestKpiId)?.shortName
                    : null;
                  const scoreTone = row.score === null ? "muted" : attainTone(row.score, st);
                  const who: DrillMember = { id: row.member.id, name: row.member.name, roleGroup: row.member.roleGroup };
                  const openScore = () => setDrill({ kind: "team", member: who });
                  return (
                    <tr key={row.member.id} className="group">
                      <td className="sticky left-0 z-10 border-b border-r border-border bg-surface px-4 py-2.5 group-hover:bg-surface-2">
                        <div className="flex items-center gap-3">
                          <span className={cn("inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white", colorFor(row.member.name).solid)}>
                            {initialsOf(row.member.name, null)}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate whitespace-nowrap font-medium text-foreground">{row.member.name}</div>
                            <div className="max-w-[180px] truncate text-xs text-muted" title={row.member.title || row.member.roleGroup || ""}>
                              {row.member.title || row.member.roleGroup || "—"}
                            </div>
                          </div>
                        </div>
                      </td>
                      {row.cells.filter((c) => shown.has(c.kpiId)).map((cell) => {
                        const kpi = config.kpis.find((k) => k.id === cell.kpiId);
                        const na = cell.status === "Not applicable";
                        const noData = !na && cell.attainment === null;
                        const tone = attainTone(cell.attainment, st);
                        const why = noData ? infraGap(state, period, cell.kpiId, row.member.name) : null;
                        return (
                          <td
                            key={cell.kpiId}
                            className="border-b border-border px-2 py-2.5 text-center group-hover:bg-surface-2/60"
                            title={`${kpi?.name ?? ""} — ${na ? "Not applicable" : noData ? (why ?? "No data") : fmtPct(cell.attainment, 0)}`}
                          >
                            {na ? (
                              <span className="text-[11px] font-medium uppercase tracking-wide text-muted/60">N/A</span>
                            ) : why && canEdit ? (
                              <button type="button" onClick={() => setPlatformsOpen(true)} className={cn("w-14 py-1 text-muted", CELL_BTN)} aria-label={`${kpi?.shortName}, ${row.member.name}: ${why}. Set up platforms`}>
                                ·
                              </button>
                            ) : noData ? (
                              <span className="text-muted/50">·</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDrill({ kind: "kpi", kpiId: cell.kpiId, member: who })}
                                className={cn(
                                  "inline-flex w-14 justify-center rounded-md py-1 text-xs font-semibold tabular-nums ring-1 ring-inset",
                                  cellTone[tone],
                                  CELL_BTN,
                                )}
                              >
                                {fmtPct(cell.attainment, 0)}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      <td className="border-b border-l border-border px-4 py-2.5 group-hover:bg-surface-2/60">
                        <button
                          type="button"
                          onClick={openScore}
                          className={cn("-mx-1.5 flex items-center gap-2.5 px-1.5 py-1", CELL_BTN)}
                          title={`See the KPIs behind ${row.member.name}'s score`}
                        >
                          <span className="w-10 text-left text-sm font-bold tabular-nums text-foreground">
                            {fmtPct(row.score, 0)}
                          </span>
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2">
                            <div
                              className={cn("h-full rounded-full", barTone[scoreTone])}
                              style={{ width: `${Math.min(1, Math.max(0, row.score ?? 0)) * 100}%` }}
                            />
                          </div>
                        </button>
                      </td>
                      <td className="border-b border-border px-4 py-2.5 group-hover:bg-surface-2/60">
                        {row.rating ? (
                          <button type="button" onClick={openScore} className={CELL_BTN} title={`See the KPIs behind ${row.member.name}'s score`}>
                            <RatingBadge rating={row.rating} />
                          </button>
                        ) : (
                          <RatingBadge rating={row.rating} />
                        )}
                        {row.score !== null && (dataConfidence(row.cells) ?? 1) < THIN_DATA && (
                          <div className="mt-1 text-[11px] text-muted" title="The score rests on less than half of the KPI weight that applies to this person">
                            Thin data: {fmtPct(dataConfidence(row.cells), 0)} of weight
                          </div>
                        )}
                      </td>
                      <td className="border-b border-border px-4 py-2.5 group-hover:bg-surface-2/60">
                        {weakest && row.weakestKpiId ? (
                          <button
                            type="button"
                            onClick={() => setDrill({ kind: "kpi", kpiId: row.weakestKpiId!, member: who })}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded text-xs text-muted hover:text-primary hover:underline"
                            title={`See the entries behind ${weakest}`}
                          >
                            <TrendingDown className="h-3.5 w-3.5 text-red/80" />
                            {weakest}
                          </button>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </td>
                      <td className="border-b border-border px-4 py-2.5 group-hover:bg-surface-2/60">
                        {mayAdvise(row.member.id) ? (
                          <button type="button" onClick={openScore} className={cn("line-clamp-3 text-left text-xs text-foreground", CELL_BTN)} title={`Open ${AGENT_NAME}'s advice for ${row.member.name}`}>
                            {brief.view?.brief?.members[row.member.id]?.nextStep || steps.get(row.member.id)?.text}
                          </button>
                        ) : (
                          <span className="text-xs text-muted">Private</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-2/40 px-4 py-2.5 text-xs text-muted">
          <span>
            Showing {visible.length} of {rows.length} members · <span className="text-muted/60">·</span> = no data ·{" "}
            N/A = KPI not applicable to role · click a value for what is behind it
          </span>
          <span>Weights differ by role — see KPI Targets &amp; Settings.</span>
        </div>
      </Card>

      <ScoreDrill drill={drill} onChange={setDrill} onClose={() => setDrill(null)} config={config} state={state} period={period}
        now={now}
        memberNote={(id) => {
          const step = steps.get(id);
          return step && mayAdvise(id) ? (
            <div className="mb-4 rounded-lg bg-surface-2 px-3.5 py-3 text-sm">
              <p className="mb-1.5 text-xs font-semibold text-muted">{AGENT_NAME}&apos;s advice</p>
              <MemberAdvice brief={brief.view?.brief?.members[id]} step={step} />
            </div>
          ) : null;
        }}
      />
      {platformsOpen && <PlatformChecksModal checks={checks} onClose={() => setPlatformsOpen(false)} />}
    </div>
  );
}

function Legend({ green, amber }: { green: number; amber: number }) {
  const item = (cls: string, text: string) => (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={cn("h-2.5 w-2.5 rounded-sm ring-1 ring-inset", cls)} />
      {text}
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {item("bg-green-soft ring-green/40", `On target ≥ ${fmtPct(green)}`)}
      {item("bg-amber-soft ring-amber/40", `Watch ≥ ${fmtPct(amber)}`)}
      {item("bg-red-soft ring-red/40", `Below ${fmtPct(amber)}`)}
    </div>
  );
}
