"use client";

import { useState } from "react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { trendSeries } from "@/lib/kpi/periods";
import { fmtPct, toDateInput } from "@/lib/utils";
import { periodFromState } from "@/lib/kpi/engine";
import { ScoreDrill, type Drill, type DrillMonth } from "@/components/kpi/score-drill";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FilterSelect } from "@/components/ui/filter-pills";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { MonthControl } from "@/components/kpi/controls";
import { ScoreTrendChart, ValueBarChart } from "@/components/charts/charts";
import { formatActual } from "@/components/kpi/format";
import { useAuth } from "@/components/providers/auth";
import { RATING_COLOR, Section, StatGrid, StatTile, TABLE_HEAD } from "@/components/ui/summary";
import { TILE_ACCENTS, TONES } from "@/lib/ui/tag-colors";
import { cn } from "@/lib/utils";
import { individualKpis, roleKpis, teamKpis } from "@/lib/kpi/settings";

type Tab = "team" | "individual";

/** A table value that opens its month (and KPI) in the drill-down. */
const CELL_BTN = "-mx-1 rounded px-1 underline-offset-2 hover:bg-primary/10 hover:text-primary hover:underline";

export default function TrendsPage() {
  const { config, state, now, setTrendFirstMonth } = useWorkspace();
  const [tab, setTab] = useState<Tab>("team");
  // the month clicked on a chart or tile: a pop-up with what is behind it
  const [drill, setDrill] = useState<Drill | null>(null);
  const member = state.roster.find((m) => m.id === state.scorecard.memberId) ?? null;
  // KPIs switched on for the tab: the whole team, or the member (their role, minus any set N/A for them).
  const na = new Set(member ? (state.config.memberNa?.[member.id] ?? []) : []);
  const kpis =
    tab === "team"
      ? teamKpis(config, state.config)
      : member
        ? roleKpis(config, state.config, member.roleGroup).filter((k) => !na.has(k.id))
        : individualKpis(config, state.config);
  const [picked, setKpiId] = useState(config.kpis[0]?.id ?? "");
  const kpiId = kpis.some((k) => k.id === picked) ? picked : (kpis[0]?.id ?? "");
  const subject =
    tab === "team"
      ? { roleGroup: null, memberName: null }
      : { roleGroup: member?.roleGroup ?? null, memberName: member?.name ?? null };

  const series = trendSeries(config, state, subject, state.trendFirstMonth, now);

  const scoreData = series.map((m) => ({ label: m.label, score: m.score }));
  const kpi = kpis.find((k) => k.id === kpiId) ?? null;
  const barData = series.map((m) => {
    const cell = m.cells.find((c) => c.kpiId === kpiId);
    return { label: m.label, value: cell?.actual ?? null };
  });

  const noIndividual = tab === "individual" && !member;
  const drillMember = tab === "individual" && member ? { id: member.id, name: member.name, roleGroup: member.roleGroup } : undefined;
  const monthOf = (m: (typeof series)[number]): DrillMonth => ({ start: toDateInput(m.monthStart), end: toDateInput(m.monthEnd), label: m.label });
  const openMonth = (m: (typeof series)[number] | null, kpiForMonth?: string) => {
    if (!m) return;
    setDrill(
      kpiForMonth
        ? { kind: "kpi", kpiId: kpiForMonth, month: monthOf(m), member: drillMember }
        : { kind: "team", month: monthOf(m), member: drillMember },
    );
  };
  const { user } = useAuth();
  const sec = (name: string) => `trends-${name}:${config.id}:${user?.id ?? "anon"}`;

  // the scored (complete) months, for the tiles
  const scored = series.filter((m) => m.score !== null) as ((typeof series)[number] & { score: number })[];
  const latest = scored.at(-1) ?? null;
  const previous = scored.at(-2) ?? null;
  const change = latest && previous ? Math.round((latest.score - previous.score) * 100) : null;
  const average = scored.length ? scored.reduce((a, m) => a + m.score, 0) / scored.length : null;
  const best = scored.reduce<(typeof scored)[number] | null>((b, m) => (!b || m.score > b.score ? m : b), null);
  const lowest = scored.reduce<(typeof scored)[number] | null>((b, m) => (!b || m.score < b.score ? m : b), null);

  return (
    <div>
      <PageHeader
        title="Trends"
        description="12-month view of KPIs and the productivity score. A month's score appears once it is complete."
        action={<MonthControl value={state.trendFirstMonth} onChange={setTrendFirstMonth} />}
      />

      <div className="mb-4 inline-flex rounded-lg border border-border bg-surface p-0.5">
        {(["team", "individual"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium capitalize transition-colors ${
              tab === t ? "bg-primary text-primary-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            {t === "team" ? "Team Trend" : "Individual Trend"}
          </button>
        ))}
      </div>

      {tab === "individual" && (
        <p className="mb-4 text-xs text-muted">
          Showing <strong className="text-foreground">{member?.name ?? "no member selected"}</strong>. Change the member
          on the Individual Scorecard page.
        </p>
      )}

      {noIndividual ? (
        <Card>
          <EmptyState title="No member selected" message="Pick a team member on the Individual Scorecard page first." />
        </Card>
      ) : (
        <div>
          <StatGrid count={6}>
            <StatTile
              value={latest ? fmtPct(latest.score, 0) : "—"}
              label="Latest score"
              sub={latest ? `${latest.label}${latest.rating ? ` · ${latest.rating}` : ""}` : "no complete month yet"}
              color={latest?.rating ? RATING_COLOR[latest.rating] : TONES.slate}
              onClick={latest ? () => openMonth(latest) : undefined}
              title={latest ? `See ${latest.label}'s breakdown` : undefined}
            />
            <StatTile
              value={change === null ? "—" : `${change > 0 ? "+" : ""}${change} pts`}
              label="Change on the month before"
              sub={previous ? `vs ${previous.label}` : ""}
              color={change === null || change === 0 ? TONES.slate : change > 0 ? TONES.green : TONES.red}
            />
            <StatTile value={average === null ? "—" : fmtPct(average, 0)} label="Average score" sub={`${scored.length} complete month${scored.length === 1 ? "" : "s"}`} color={TILE_ACCENTS[0]} />
            <StatTile value={best ? fmtPct(best.score, 0) : "—"} label="Best month" sub={best?.label ?? ""} color={TONES.green} onClick={best ? () => openMonth(best) : undefined} title={best ? `See ${best.label}'s breakdown` : undefined} />
            <StatTile value={lowest ? fmtPct(lowest.score, 0) : "—"} label="Lowest month" sub={lowest?.label ?? ""} color={TONES.amber} onClick={lowest ? () => openMonth(lowest) : undefined} title={lowest ? `See ${lowest.label}'s breakdown` : undefined} />
            <StatTile value={String(scored.length)} label="Months scored" sub={`of ${series.length} shown`} color={TILE_ACCENTS[2]} />
          </StatGrid>

          <Section id={sec("charts")} title="Charts" note="productivity score and one KPI by month">
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader title="Productivity score" subtitle="Complete months only · click a month for its breakdown" />
                <CardBody>
                  {scoreData.some((d) => d.score !== null) ? (
                    <ScoreTrendChart data={scoreData} onPointClick={(i) => openMonth(series[i])} />
                  ) : (
                    <EmptyState title="No completed months" message="Scores appear once a month is complete." />
                  )}
                </CardBody>
              </Card>
              <Card>
                <CardHeader
                  title="KPI by month"
                  subtitle="Click a month for its entries"
                  action={
                    <FilterSelect
                      label="KPI"
                      value={kpiId}
                      onChange={setKpiId}
                      options={kpis.map((k) => ({ value: k.id, label: k.shortName }))}
                    />
                  }
                />
                <CardBody>
                  <ValueBarChart data={barData} asPercent={kpi?.unit === "ratio"} onBarClick={kpi ? (i) => openMonth(series[i], kpi.id) : undefined} />
                </CardBody>
              </Card>
            </div>
          </Section>

          <Section id={sec("table")} title="Monthly table" note="actual KPI values, score and rating by month · click a value for what is behind it">
            <Card className="overflow-hidden">
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className={TABLE_HEAD}>
                      <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-left font-semibold">KPI</th>
                      {series.map((m) => (
                        <th key={m.label} className="min-w-[64px] px-2 py-2 text-center font-semibold">
                          {m.score === null ? (
                            m.label
                          ) : (
                            <button type="button" onClick={() => openMonth(m)} className={CELL_BTN} title={`See ${m.label}'s breakdown`}>
                              {m.label}
                            </button>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {kpis.map((k) => (
                      <tr key={k.id} className="border-b border-border last:border-0">
                        <td className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-xs font-medium text-foreground">
                          {k.shortName}
                        </td>
                        {series.map((m) => {
                          const cell = m.cells.find((c) => c.kpiId === k.id);
                          const shown = formatActual(k.unit, cell?.actual ?? null);
                          return (
                            <td key={m.label} className="px-2 py-1.5 text-center tabular-nums text-muted">
                              {cell?.actual == null ? (
                                shown
                              ) : (
                                <button type="button" onClick={() => openMonth(m, k.id)} className={CELL_BTN} title={`See the entries behind ${k.shortName}, ${m.label}`}>
                                  {shown}
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border bg-surface-2 font-semibold">
                      <td className="sticky left-0 z-10 bg-surface-2 px-3 py-1.5 text-foreground">Score</td>
                      {series.map((m) => (
                        <td key={m.label} className={cn("px-2 py-1.5 text-center tabular-nums", m.rating ? RATING_COLOR[m.rating].accent : "text-foreground")}>
                          {m.score === null ? (
                            "—"
                          ) : (
                            <button type="button" onClick={() => openMonth(m)} className={CELL_BTN} title={`See ${m.label}'s breakdown`}>
                              {fmtPct(m.score, 0)}
                            </button>
                          )}
                        </td>
                      ))}
                    </tr>
                    <tr className="bg-surface-2 text-[11px]">
                      <td className="sticky left-0 z-10 bg-surface-2 px-3 py-1.5 text-muted">Rating</td>
                      {series.map((m) => (
                        <td key={m.label} className={cn("px-2 py-1.5 text-center", m.rating ? RATING_COLOR[m.rating].accent : "text-muted")}>
                          {m.rating ? (
                            <button type="button" onClick={() => openMonth(m)} className={CELL_BTN} title={`See ${m.label}'s breakdown`}>
                              {m.rating}
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>
          </Section>
        </div>
      )}

      <ScoreDrill
        drill={drill}
        onChange={setDrill}
        onClose={() => setDrill(null)}
        config={config}
        state={state}
        period={periodFromState(state.period.start, state.period.end)}
        now={now}
      />
    </div>
  );
}
