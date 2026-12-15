"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowDownWideNarrow, Search, TriangleAlert, TrendingDown, Users, Gauge, Database } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { periodFromState, scoreAllMembers } from "@/lib/kpi/engine";
import { cn, fmtPct } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { RatingBadge } from "@/components/ui/badge";
import { initialsOf } from "@/components/ui/avatar";
import { DateRangeControl } from "@/components/kpi/controls";
import { attainTone, type AttainTone } from "@/components/kpi/format";
import type { Rating } from "@/lib/types";

type SortKey = "roster" | "score-desc" | "score-asc" | "name";

const RATINGS: Rating[] = ["Excellent", "Good", "Needs improvement", "Critical focus"];

const ratingDot: Record<Rating, string> = {
  Excellent: "bg-green",
  Good: "bg-primary",
  "Needs improvement": "bg-amber",
  "Critical focus": "bg-red",
};

const cellTone: Record<AttainTone, string> = {
  green: "bg-green-soft text-green ring-green/20",
  amber: "bg-amber-soft text-amber ring-amber/20",
  red: "bg-red-soft text-red ring-red/20",
  muted: "",
};

const barTone: Record<AttainTone, string> = {
  green: "bg-green",
  amber: "bg-amber",
  red: "bg-red",
  muted: "bg-muted",
};

export default function MatrixPage() {
  const { config, state, now, setPeriod } = useWorkspace();
  const st = state.config.statusThresholds;
  const period = useMemo(() => periodFromState(state.period.start, state.period.end), [state.period]);
  const rows = useMemo(() => scoreAllMembers(config, state, period, now), [config, state, period, now]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("roster");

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
    if (sort === "roster") return list; // roster sequence (set on Team Roster)
    list.sort((a, b) => {
      if (sort === "name") return a.member.name.localeCompare(b.member.name);
      const sa = a.score ?? -1;
      const sb = b.score ?? -1;
      return sort === "score-desc" ? sb - sa : sa - sb;
    });
    return list;
  }, [rows, query, sort]);

  return (
    <div>
      <PageHeader
        title="Productivity Matrix"
        description="KPI attainment per member against their role targets (% of target, capped at 100%)."
        action={<DateRangeControl start={state.period.start} end={state.period.end} onChange={setPeriod} compact />}
      />

      {weightWarnings.length > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber/40 bg-amber-soft px-3 py-2 text-sm text-amber">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Weights do not total 100% for: <strong>{weightWarnings.join(", ")}</strong>. Fix on KPI Targets &amp; Settings.
          </span>
        </div>
      )}

      {/* Summary tiles */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={<Users className="h-4 w-4" />} label="Team members" value={String(rows.length)} />
        <StatTile
          icon={<Gauge className="h-4 w-4" />}
          label="Average score"
          value={fmtPct(summary.avg, 0)}
          tone={summary.avg === null ? "muted" : attainTone(summary.avg, st)}
        />
        <StatTile
          icon={<Database className="h-4 w-4" />}
          label="Data coverage"
          value={fmtPct(summary.coverage, 0)}
          hint="Applicable KPIs that have data"
        />
        <Card className="px-4 py-3">
          <div className="text-xs font-medium text-muted">Rating mix</div>
          <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-surface-2">
            {RATINGS.map((rt) =>
              summary.byRating[rt] ? (
                <div
                  key={rt}
                  className={ratingDot[rt]}
                  style={{ width: `${(summary.byRating[rt] / Math.max(rows.length, 1)) * 100}%` }}
                  title={`${rt}: ${summary.byRating[rt]}`}
                />
              ) : null,
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-muted">
            {RATINGS.map((rt) => (
              <span key={rt} className="flex items-center gap-1.5 truncate">
                <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", ratingDot[rt])} />
                <span className="truncate" title={rt}>{rt}</span>
                <span className="ml-auto font-semibold text-foreground">{summary.byRating[rt]}</span>
              </span>
            ))}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 items-center gap-2">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search member or role…"
                className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-sm text-foreground placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
              />
            </div>
            <label className="relative flex items-center">
              <ArrowDownWideNarrow className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="h-9 rounded-lg border border-border bg-background pl-8 pr-3 text-sm text-foreground focus:border-primary focus:outline-none"
                aria-label="Sort"
              >
                <option value="roster">Roster sequence</option>
                <option value="score-desc">Score: high → low</option>
                <option value="score-asc">Score: low → high</option>
                <option value="name">Name A → Z</option>
              </select>
            </label>
          </div>
          <Legend green={st.green} amber={st.amber} />
        </div>

        {rows.length === 0 ? (
          <EmptyState title="No team members" message="Add members on the Roster page." />
        ) : visible.length === 0 ? (
          <EmptyState title="No matches" message={`Nobody matches “${query}”.`} />
        ) : (
          <div className="scroll-thin max-h-[calc(100vh-260px)] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-30 min-w-[240px] border-b border-r border-border bg-surface-2 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted">
                    Team member
                  </th>
                  {config.kpis.map((k) => (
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
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const weakest = row.weakestKpiId
                    ? config.kpis.find((k) => k.id === row.weakestKpiId)?.shortName
                    : null;
                  const scoreTone = row.score === null ? "muted" : attainTone(row.score, st);
                  return (
                    <tr key={row.member.id} className="group">
                      <td className="sticky left-0 z-10 border-b border-r border-border bg-surface px-4 py-2.5 group-hover:bg-surface-2">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-primary">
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
                      {row.cells.map((cell) => {
                        const kpi = config.kpis.find((k) => k.id === cell.kpiId);
                        const na = cell.status === "Not applicable";
                        const noData = !na && cell.attainment === null;
                        const tone = attainTone(cell.attainment, st);
                        return (
                          <td
                            key={cell.kpiId}
                            className="border-b border-border px-2 py-2.5 text-center group-hover:bg-surface-2/60"
                            title={`${kpi?.name ?? ""} — ${na ? "Not applicable" : noData ? "No data" : fmtPct(cell.attainment, 0)}`}
                          >
                            {na ? (
                              <span className="text-[11px] font-medium uppercase tracking-wide text-muted/60">N/A</span>
                            ) : noData ? (
                              <span className="text-muted/50">·</span>
                            ) : (
                              <span
                                className={cn(
                                  "inline-flex w-14 justify-center rounded-md py-1 text-xs font-semibold tabular-nums ring-1 ring-inset",
                                  cellTone[tone],
                                )}
                              >
                                {fmtPct(cell.attainment, 0)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="border-b border-l border-border px-4 py-2.5 group-hover:bg-surface-2/60">
                        <div className="flex items-center gap-2.5">
                          <span className="w-10 text-sm font-bold tabular-nums text-foreground">
                            {fmtPct(row.score, 0)}
                          </span>
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2">
                            <div
                              className={cn("h-full rounded-full", barTone[scoreTone])}
                              style={{ width: `${Math.min(1, Math.max(0, row.score ?? 0)) * 100}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="border-b border-border px-4 py-2.5 group-hover:bg-surface-2/60">
                        <RatingBadge rating={row.rating} />
                      </td>
                      <td className="border-b border-border px-4 py-2.5 group-hover:bg-surface-2/60">
                        {weakest ? (
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
                            <TrendingDown className="h-3.5 w-3.5 text-red/80" />
                            {weakest}
                          </span>
                        ) : (
                          <span className="text-xs text-muted">—</span>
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
            N/A = KPI not applicable to role
          </span>
          <span>Weights differ by role — see KPI Targets &amp; Settings.</span>
        </div>
      </Card>
    </div>
  );
}

function StatTile({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: AttainTone;
}) {
  const valueTone =
    tone === "green" ? "text-green" : tone === "amber" ? "text-amber" : tone === "red" ? "text-red" : "text-foreground";
  return (
    <Card className="px-4 py-3">
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-surface-2 text-muted">{icon}</span>
        {label}
      </div>
      <div className={cn("mt-1.5 text-2xl font-semibold tabular-nums tracking-tight", valueTone)}>{value}</div>
      {hint ? <div className="text-[11px] text-muted">{hint}</div> : null}
    </Card>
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
