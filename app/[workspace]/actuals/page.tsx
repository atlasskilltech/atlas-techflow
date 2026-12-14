"use client";

import { useMemo } from "react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { periodFromState, scoreAllMembers, teamScore } from "@/lib/kpi/engine";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { DateRangeControl } from "@/components/kpi/controls";
import { formatActual, formatTarget } from "@/components/kpi/format";

export default function ActualsPage() {
  const { config, state, now, setPeriod } = useWorkspace();
  const period = useMemo(() => periodFromState(state.period.start, state.period.end), [state.period]);
  const rows = useMemo(() => scoreAllMembers(config, state, period, now), [config, state, period, now]);
  const team = useMemo(() => teamScore(config, state, period, now), [config, state, period, now]);

  return (
    <div>
      <PageHeader
        title="Team Actuals"
        description="Actual KPI values by member for the selected period, against whole-team targets. Read-only."
        action={<DateRangeControl start={state.period.start} end={state.period.end} onChange={setPeriod} compact />}
      />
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
                    <th key={k.id} className="min-w-[88px] px-2 py-2.5 text-center font-medium text-muted" title={k.name}>
                      {k.shortName}
                    </th>
                  ))}
                </tr>
                <tr className="border-b border-border bg-accent/40 text-[11px]">
                  <th className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-left font-medium text-muted">
                    Whole-team target
                  </th>
                  {config.kpis.map((k) => (
                    <th key={k.id} className="px-2 py-1.5 text-center font-medium text-primary">
                      {formatTarget(k.unit, state.config.targets[k.id].wholeTeam)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.member.id} className="border-b border-border last:border-0 hover:bg-surface-2/50">
                    <td className="sticky left-0 z-10 bg-surface px-3 py-2">
                      <div className="font-medium text-foreground">{row.member.name}</div>
                      <div className="text-[11px] text-muted">{row.member.title || row.member.roleGroup}</div>
                    </td>
                    {row.cells.map((cell) => {
                      const kpi = config.kpis.find((k) => k.id === cell.kpiId)!;
                      return (
                        <td key={cell.kpiId} className="px-2 py-2 text-center tabular-nums text-foreground">
                          {formatActual(kpi.unit, cell.actual)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-t-2 border-border bg-surface-2 font-semibold">
                  <td className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-foreground">Whole team</td>
                  {team.cells.map((cell) => {
                    const kpi = config.kpis.find((k) => k.id === cell.kpiId)!;
                    return (
                      <td key={cell.kpiId} className="px-2 py-2 text-center tabular-nums text-foreground">
                        {formatActual(kpi.unit, cell.actual)}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
