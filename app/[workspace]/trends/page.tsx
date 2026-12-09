"use client";

import { useState } from "react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { trendSeries } from "@/lib/kpi/periods";
import { fmtPct } from "@/lib/utils";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { MonthControl } from "@/components/kpi/controls";
import { ScoreTrendChart, ValueBarChart } from "@/components/charts/charts";
import { formatActual } from "@/components/kpi/format";

type Tab = "team" | "individual";

export default function TrendsPage() {
  const { config, state, now, setTrendFirstMonth } = useWorkspace();
  const [tab, setTab] = useState<Tab>("team");
  const [kpiId, setKpiId] = useState(config.kpis[0].id);

  const member = state.roster.find((m) => m.id === state.scorecard.memberId) ?? null;
  const subject =
    tab === "team"
      ? { roleGroup: null, memberName: null }
      : { roleGroup: member?.roleGroup ?? null, memberName: member?.name ?? null };

  const series = trendSeries(config, state, subject, state.trendFirstMonth, now);

  const scoreData = series.map((m) => ({ label: m.label, score: m.score }));
  const kpi = config.kpis.find((k) => k.id === kpiId)!;
  const barData = series.map((m) => {
    const cell = m.cells.find((c) => c.kpiId === kpiId);
    return { label: m.label, value: cell?.actual ?? null };
  });

  const noIndividual = tab === "individual" && !member;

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
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Productivity score" subtitle="Complete months only" />
              <CardBody>
                {scoreData.some((d) => d.score !== null) ? (
                  <ScoreTrendChart data={scoreData} />
                ) : (
                  <EmptyState title="No completed months" message="Scores appear once a month is complete." />
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title="KPI by month"
                action={
                  <Select value={kpiId} onChange={(e) => setKpiId(e.target.value)} className="h-9 w-48">
                    {config.kpis.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.shortName}
                      </option>
                    ))}
                  </Select>
                }
              />
              <CardBody>
                <ValueBarChart data={barData} asPercent={kpi.unit === "ratio"} />
              </CardBody>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader title="Monthly table" subtitle="Actual KPI values, score and rating by month" />
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-surface-2">
                    <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-left font-semibold">KPI</th>
                    {series.map((m) => (
                      <th key={m.label} className="min-w-[64px] px-2 py-2 text-center font-medium text-muted">
                        {m.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {config.kpis.map((k) => (
                    <tr key={k.id} className="border-b border-border last:border-0">
                      <td className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-xs font-medium text-foreground">
                        {k.shortName}
                      </td>
                      {series.map((m) => {
                        const cell = m.cells.find((c) => c.kpiId === k.id);
                        return (
                          <td key={m.label} className="px-2 py-1.5 text-center tabular-nums text-muted">
                            {formatActual(k.unit, cell?.actual ?? null)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr className="border-t-2 border-border bg-surface-2 font-semibold">
                    <td className="sticky left-0 z-10 bg-surface-2 px-3 py-1.5 text-foreground">Score</td>
                    {series.map((m) => (
                      <td key={m.label} className="px-2 py-1.5 text-center tabular-nums text-foreground">
                        {m.score === null ? "—" : fmtPct(m.score, 0)}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-surface-2 text-[11px]">
                    <td className="sticky left-0 z-10 bg-surface-2 px-3 py-1.5 text-muted">Rating</td>
                    {series.map((m) => (
                      <td key={m.label} className="px-2 py-1.5 text-center text-muted">
                        {m.rating ?? "—"}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
