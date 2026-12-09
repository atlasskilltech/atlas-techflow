"use client";

import { useMemo } from "react";
import { TriangleAlert } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { periodFromState, scoreAllMembers } from "@/lib/kpi/engine";
import { fmtPct } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { RatingBadge } from "@/components/ui/badge";
import { DateRangeControl } from "@/components/kpi/controls";
import { attainBg, attainTone } from "@/components/kpi/format";

export default function MatrixPage() {
  const { config, state, now, setPeriod } = useWorkspace();
  const st = state.config.statusThresholds;
  const period = useMemo(() => periodFromState(state.period.start, state.period.end), [state.period]);
  const rows = useMemo(() => scoreAllMembers(config, state, period, now), [config, state, period, now]);

  const weightWarnings = useMemo(() => {
    const bad: string[] = [];
    for (const rg of config.roleGroups) {
      let sum = 0;
      for (const kpi of config.kpis) sum += state.config.weights[kpi.id]?.byRole[rg] ?? 0;
      if (Math.round(sum * 10000) / 10000 !== 1) bad.push(rg);
    }
    return bad;
  }, [config, state.config.weights]);

  return (
    <div>
      <PageHeader
        title="Productivity Matrix"
        description="KPI attainment per member against their role targets (% of target, capped at 100%). Blank = not applicable or no data."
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

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState title="No team members" message="Add members on the Roster page." />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2">
                  <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2.5 text-left font-semibold text-foreground">
                    Team member
                  </th>
                  {config.kpis.map((k) => (
                    <th key={k.id} className="min-w-[72px] px-2 py-2.5 text-center font-medium text-muted" title={k.name}>
                      {k.shortName}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-center font-semibold text-foreground">Score</th>
                  <th className="px-3 py-2.5 text-center font-semibold text-foreground">Rating</th>
                  <th className="min-w-[140px] px-3 py-2.5 text-left font-semibold text-foreground">Weakest KPI</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const weakest = row.weakestKpiId
                    ? config.kpis.find((k) => k.id === row.weakestKpiId)?.shortName
                    : null;
                  return (
                    <tr key={row.member.id} className="border-b border-border last:border-0 hover:bg-surface-2/50">
                      <td className="sticky left-0 z-10 bg-surface px-3 py-2">
                        <div className="font-medium text-foreground">{row.member.name}</div>
                        <div className="text-[11px] text-muted">{row.member.roleGroup}</div>
                      </td>
                      {row.cells.map((cell) => {
                        const tone = attainTone(cell.attainment, st);
                        const label =
                          cell.status === "Not applicable"
                            ? "N/A"
                            : cell.attainment === null
                              ? "—"
                              : fmtPct(cell.attainment, 0);
                        return (
                          <td key={cell.kpiId} className="px-1.5 py-1.5 text-center">
                            <span
                              className={`inline-flex min-w-[46px] justify-center rounded-md px-1.5 py-1 text-xs font-semibold ${
                                cell.status === "Not applicable" ? "text-muted" : attainBg[tone]
                              }`}
                            >
                              {label}
                            </span>
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 text-center font-bold text-foreground">{fmtPct(row.score, 0)}</td>
                      <td className="px-3 py-2 text-center">
                        <RatingBadge rating={row.rating} />
                      </td>
                      <td className="px-3 py-2 text-left text-xs text-muted">{weakest ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted">
        Green ≥ {fmtPct(st.green)} attainment · Amber ≥ {fmtPct(st.amber)} · Red below. Weights differ by role — see KPI
        Targets &amp; Settings.
      </p>
    </div>
  );
}
