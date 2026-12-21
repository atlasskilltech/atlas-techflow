"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { periodFromState, scoreAllMembers, teamScore } from "@/lib/kpi/engine";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { DateRangeControl } from "@/components/kpi/controls";
import { attainTone, formatActual, formatTarget } from "@/components/kpi/format";
import { ATTAIN_COLOR, StatGrid, StatTile, TABLE_HEAD } from "@/components/ui/summary";
import { PersonTag } from "@/components/ui/tags";
import { TILE_ACCENTS, TONES } from "@/lib/ui/tag-colors";
import { cn } from "@/lib/utils";
import { kpiReach } from "@/lib/kpi/settings";

export default function ActualsPage() {
  const { config, state, now, setPeriod } = useWorkspace();
  const period = useMemo(() => periodFromState(state.period.start, state.period.end), [state.period]);
  const rows = useMemo(() => scoreAllMembers(config, state, period, now), [config, state, period, now]);
  const team = useMemo(() => teamScore(config, state, period, now), [config, state, period, now]);
  const st = state.config.statusThresholds;
  // KPIs switched on for the whole team or for at least one role (KPI Targets & Settings).
  const kpis = useMemo(
    () => config.kpis.map((k) => ({ k, reach: kpiReach(state.config, k.id, config.roleGroups) })).filter((x) => x.reach.team || x.reach.individual),
    [config, state.config],
  );
  const reachOf = useMemo(() => new Map(kpis.map((x) => [x.k.id, x.reach])), [kpis]);
  // whole-team KPIs against whole-team targets, by tone
  const tones = useMemo(() => {
    const n = { green: 0, amber: 0, red: 0, muted: 0 };
    for (const c of team.cells) if (c.status !== "Not applicable") n[attainTone(c.attainment, st)]++;
    return n;
  }, [team.cells, st]);

  // Export: the table below and the whole team's KPIs, for this period.
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const exportActuals = async () => {
    setExporting(true);
    try {
      const { downloadActualsExcel } = await import("@/lib/export/actuals");
      await downloadActualsExcel({
        config,
        rows,
        team,
        kpis,
        targets: Object.fromEntries(kpis.map(({ k }) => [k.id, state.config.targets[k.id]?.wholeTeam ?? 0])),
        period,
        thresholds: st,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export Team Actuals.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Team Actuals"
        description="Actual KPI values by member for the selected period, against whole-team targets. Read-only."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <DateRangeControl start={state.period.start} end={state.period.end} onChange={setPeriod} compact />
            <Button
              variant="outline"
              onClick={() => void exportActuals()}
              disabled={exporting || rows.length === 0}
              title="Download Team Actuals for this period (Excel): every member's actuals and the whole team's KPIs"
            >
              <Download className="h-4 w-4" /> {exporting ? "Exporting…" : "Export"}
            </Button>
          </div>
        }
      />
      <StatGrid count={5} className="mb-4">
        <StatTile value={String(rows.length)} label="Team members" sub={`${kpis.length} KPIs`} color={TILE_ACCENTS[0]} />
        <StatTile value={String(tones.green)} label="KPIs on target" sub={`whole team ≥ ${Math.round(st.green * 100)}% of target`} color={ATTAIN_COLOR.green} />
        <StatTile value={String(tones.amber)} label="KPIs to watch" sub={`≥ ${Math.round(st.amber * 100)}% of target`} color={ATTAIN_COLOR.amber} />
        <StatTile value={String(tones.red)} label="KPIs below target" sub={`under ${Math.round(st.amber * 100)}% of target`} color={ATTAIN_COLOR.red} />
        <StatTile value={String(tones.muted)} label="KPIs with no data" sub="nothing logged this period" color={TONES.slate} />
      </StatGrid>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState title="No team members" message="Add members on the Roster page." />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2.5 text-left font-semibold">
                    Team member
                  </th>
                  {kpis.map(({ k, reach }) => (
                    <th key={k.id} className="min-w-[88px] px-2 py-2.5 text-center font-semibold" title={k.name}>
                      {k.shortName}
                      <span className="block text-[9px] font-medium normal-case tracking-normal text-muted">
                        {reach.individual && reach.team ? "Individual · Team" : reach.team ? "Team" : "Individual"}
                      </span>
                    </th>
                  ))}
                </tr>
                <tr className="border-b border-border bg-accent/40 text-[11px]">
                  <th className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-left font-medium text-muted">
                    Whole-team target
                  </th>
                  {kpis.map(({ k, reach }) => (
                    <th key={k.id} className="px-2 py-1.5 text-center font-medium text-primary">
                      {reach.team ? formatTarget(k.unit, state.config.targets[k.id]?.wholeTeam ?? 0) : <span className="text-muted">—</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.member.id} className="border-b border-border last:border-0 hover:bg-surface-2/50">
                    <td className="sticky left-0 z-10 bg-surface px-3 py-2">
                      <PersonTag name={row.member.name} className="font-medium" />
                      <div className="pl-[26px] text-[11px] text-muted">{row.member.title || row.member.roleGroup}</div>
                    </td>
                    {row.cells.filter((c) => reachOf.has(c.kpiId)).map((cell) => {
                      const kpi = config.kpis.find((k) => k.id === cell.kpiId)!;
                      return cell.status === "Not applicable" ? (
                        <td key={cell.kpiId} className="px-2 py-2 text-center text-[11px] font-medium uppercase tracking-wide text-muted/60" title="Not switched on for this person's role">
                          N/A
                        </td>
                      ) : (
                        <td key={cell.kpiId} className="px-2 py-2 text-center tabular-nums text-foreground">
                          {formatActual(kpi.unit, cell.actual)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-t-2 border-border bg-surface-2 font-semibold">
                  <td className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-foreground">
                    <span className="inline-flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full", TONES.green.solid)} /> Whole team
                    </span>
                  </td>
                  {team.cells.filter((c) => reachOf.has(c.kpiId)).map((cell) => {
                    const kpi = config.kpis.find((k) => k.id === cell.kpiId)!;
                    const tone = cell.status === "Not applicable" ? "muted" : attainTone(cell.attainment, st);
                    return (
                      <td key={cell.kpiId} className={cn("px-2 py-2 text-center tabular-nums", tone === "muted" ? "text-foreground" : ATTAIN_COLOR[tone].accent)}>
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
