"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Users } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-store";
import { periodFromState, scoreAllMembers, teamScore } from "@/lib/kpi/engine";
import { trendSeries } from "@/lib/kpi/periods";
import { isRedRow } from "@/lib/kpi/derive";
import { describeRecord } from "@/lib/log/describe";
import { today, fmtDate, fmtPct, toDateInput } from "@/lib/utils";
import type { Rating } from "@/lib/types";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { RatingBadge, SourceBadge, ratingTone } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { ScoreRing } from "@/components/kpi/score-ring";
import { useAuth } from "@/components/providers/auth";
import { PersonTag } from "@/components/ui/tags";
import { RATING_COLOR, Section, StatGrid, StatTile } from "@/components/ui/summary";
import { TILE_ACCENTS, TONES } from "@/lib/ui/tag-colors";
import { DateRangeControl } from "@/components/kpi/controls";
import { ScoreTrendChart } from "@/components/charts/charts";
import { attainBg, attainTone, formatActual, formatTarget } from "@/components/kpi/format";
import { DashboardDrill, type Drill, type RedRow } from "@/components/kpi/dashboard-drill";

const RATINGS: Rating[] = ["Excellent", "Good", "Needs improvement", "Critical focus"];

/** The colour behind each attainment tone, for the KPI tiles' accent line and bar. */
const TONE_VAR: Record<string, string> = {
  green: "var(--green)",
  amber: "var(--amber)",
  red: "var(--red)",
  muted: "var(--border)",
};

export default function DashboardPage() {
  const { config, state, now, setPeriod } = useWorkspace();
  const { user } = useAuth();
  const sec = (name: string) => `dash-${name}:${config.id}:${user?.id ?? "anon"}`;
  const st = state.config.statusThresholds;
  // the number clicked: a pop-up with what is behind it
  const [drill, setDrill] = useState<Drill | null>(null);

  const period = useMemo(() => periodFromState(state.period.start, state.period.end), [state.period]);
  const team = useMemo(() => teamScore(config, state, period, now), [config, state, period, now]);
  const members = useMemo(
    () => scoreAllMembers(config, state, period, now).slice().sort((a, b) => (b.score ?? -1) - (a.score ?? -1)),
    [config, state, period, now],
  );
  const trend = useMemo(
    () =>
      trendSeries(config, state, { roleGroup: null, memberName: null }, state.trendFirstMonth, now).map((m) => ({
        label: m.label,
        score: m.score,
        start: toDateInput(m.monthStart),
        end: toDateInput(m.monthEnd),
      })),
    [config, state, now],
  );

  const ratingCounts = useMemo(() => {
    const counts: Record<Rating, number> = { Excellent: 0, Good: 0, "Needs improvement": 0, "Critical focus": 0 };
    for (const m of members) if (m.rating) counts[m.rating]++;
    return counts;
  }, [members]);

  const env = useMemo(() => ({ slaHours: state.config.slaHours, now, today: today() }), [state.config.slaHours, now]);
  const redRows = useMemo(() => {
    const out: RedRow[] = [];
    for (const log of config.logs) {
      for (const rec of state.records[log.key] ?? []) {
        if (isRedRow(log.key, rec, env)) {
          const d = describeRecord(log.key, rec);
          out.push({ logKey: log.key, logLabel: log.label, id: rec.id, title: d.title, who: d.who, date: fmtDate(rec[d.dateKey]) });
        }
      }
    }
    return out;
  }, [config.logs, state.records, env]);

  const recent = useMemo(() => {
    const items = config.logs.flatMap((log) =>
      (state.records[log.key] ?? []).map((rec) => {
        const d = describeRecord(log.key, rec);
        const raw = rec[d.dateKey];
        return { logLabel: log.label, title: d.title, who: d.who, source: rec.source, ts: raw ? new Date(String(raw)).getTime() : 0, date: fmtDate(raw) };
      }),
    );
    return items.filter((i) => i.ts > 0).sort((a, b) => b.ts - a.ts).slice(0, 7);
  }, [config.logs, state.records]);

  const withData = members.filter((m) => m.score !== null);
  const topPerformers = withData.slice(0, 3);
  const bottomPerformers = withData.slice(-3).reverse();

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={`${config.name} — team productivity for the selected period.`}
        action={<DateRangeControl start={state.period.start} end={state.period.end} onChange={setPeriod} compact />}
      />

      {/* Summary tiles: the period at a glance */}
      <StatGrid count={7}>
        <StatTile
          value={team.score === null ? "—" : fmtPct(team.score, 0)}
          label="Team score"
          sub={team.rating ?? "No data yet"}
          color={team.rating ? RATING_COLOR[team.rating] : TONES.slate}
          onClick={() => setDrill({ kind: "team" })}
          title="See the KPIs behind the team score"
        />
        <StatTile
          value={String(withData.length)}
          label="Members scored"
          sub={`of ${members.length} on the roster`}
          color={TILE_ACCENTS[0]}
          onClick={() => setDrill({ kind: "members", rating: "scored" })}
          title="See everyone's score"
        />
        {RATINGS.map((r) => (
          <StatTile
            key={r}
            value={String(ratingCounts[r])}
            label={r}
            sub={withData.length ? `${Math.round((ratingCounts[r] / withData.length) * 100)}% of the team` : ""}
            color={RATING_COLOR[r]}
            onClick={() => setDrill({ kind: "members", rating: r })}
            title={`See who is rated ${r}`}
          />
        ))}
        <StatTile
          value={String(redRows.length)}
          label="Needs attention"
          sub="open past SLA / overdue"
          color={TONES.red}
          onClick={() => setDrill({ kind: "red" })}
          title="Entries in any log that are overdue, past SLA, late or reworked (the red rows) — click to list them"
        />
      </StatGrid>

      <Section id={sec("score")} title="Team score" note={`${fmtDate(period.start)} – ${fmtDate(period.end)} · and the last 12 months`}>
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Team score */}
          <Card className="lg:col-span-1">
            <CardHeader title="Team productivity score" subtitle={`${fmtDate(period.start)} – ${fmtDate(period.end)}`} />
            <CardBody className="flex flex-col items-center gap-4">
              <button type="button" onClick={() => setDrill({ kind: "team" })} className="rounded-full transition-opacity hover:opacity-80" title="See the KPIs behind the team score">
                <ScoreRing score={team.score} rating={team.rating} />
              </button>
              <div className="w-full space-y-1.5">
                {RATINGS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setDrill({ kind: "members", rating: r })}
                    className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 py-0.5 text-left hover:bg-surface-2/60"
                    title={`See who is rated ${r}`}
                  >
                    <span className="w-32 shrink-0 text-xs text-muted">{r}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${withData.length ? (ratingCounts[r] / withData.length) * 100 : 0}%`,
                          background: `var(--${ratingTone(r) === "primary" ? "primary" : ratingTone(r)})`,
                        }}
                      />
                    </div>
                    <span className="w-5 text-right text-xs font-medium text-foreground">{ratingCounts[r]}</span>
                  </button>
                ))}
              </div>
            </CardBody>
          </Card>

          {/* Trend */}
          <Card className="lg:col-span-2">
            <CardHeader title="Team score — 12 months" subtitle="Whole-team KPIs vs whole-team targets; complete months only · click a month for its breakdown" />
            <CardBody>
              {trend.some((t) => t.score !== null) ? (
                <ScoreTrendChart
                  data={trend}
                  onPointClick={(i) => {
                    const m = trend[i];
                    setDrill({ kind: "team", month: { start: m.start, end: m.end, label: m.label } });
                  }}
                />
              ) : (
                <EmptyState title="No completed months yet" message="Scores appear once a month is complete." />
              )}
            </CardBody>
          </Card>
        </div>
      </Section>

      {/* KPI attainment cards */}
      <Section id={sec("kpis")} title="KPI attainment" note="whole team against whole-team targets">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {team.cells.filter((c) => c.status !== "Not applicable").map((cell) => {
            const kpi = config.kpis.find((k) => k.id === cell.kpiId)!;
            const tone = attainTone(cell.attainment, st);
            return (
              <Card key={cell.kpiId} className="relative overflow-hidden hover:shadow-card-hover">
                <button
                  type="button"
                  onClick={() => setDrill({ kind: "kpi", kpiId: cell.kpiId })}
                  className="block w-full text-left"
                  title={`See the entries behind ${kpi.shortName}`}
                >
                  <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: TONE_VAR[tone] }} aria-hidden />
                  <CardBody className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-medium leading-snug text-muted">{kpi.shortName}</p>
                      <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${attainBg[tone]}`}>
                        {cell.attainment === null ? "—" : fmtPct(cell.attainment, 0)}
                      </span>
                    </div>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-foreground">{formatActual(kpi.unit, cell.actual)}</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full transition-[width] duration-500"
                        style={{
                          width: `${Math.max(0, Math.min(1, cell.attainment ?? 0)) * 100}%`,
                          background: TONE_VAR[tone],
                        }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted">Target {formatTarget(kpi.unit, cell.target)}</p>
                  </CardBody>
                </button>
              </Card>
            );
          })}
        </div>
      </Section>

      <Section id={sec("people")} title="People & activity" note="top and bottom performers, what needs attention, latest entries">
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Performers */}
          <Card>
            <CardHeader title="Top & bottom performers" subtitle="By productivity score this period" />
            <CardBody className="space-y-4">
              <Performers title="Top" icon={<ArrowUpRight className="h-3.5 w-3.5 text-green" />} list={topPerformers} />
              <Performers title="Needs support" icon={<ArrowDownRight className="h-3.5 w-3.5 text-red" />} list={bottomPerformers} />
              {withData.length === 0 && <EmptyState title="No scored members" message="Add data in the logs to see scores." />}
            </CardBody>
          </Card>

          {/* Red rows */}
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-red" /> Open past SLA / overdue
                </span>
              }
              subtitle={`${redRows.length} item${redRows.length === 1 ? "" : "s"} need attention now`}
              action={
                redRows.length ? (
                  <button type="button" onClick={() => setDrill({ kind: "red" })} className="text-xs font-medium text-primary hover:underline">
                    View all
                  </button>
                ) : undefined
              }
            />
            <CardBody className="space-y-2">
              {redRows.length === 0 ? (
                <EmptyState title="All clear" message="Nothing across the logs needs attention." />
              ) : (
                redRows.slice(0, 6).map((r) => (
                  <Link
                    key={`${r.logKey}:${r.id}`}
                    href={`/${config.id}/logs/${r.logKey}?open=${encodeURIComponent(r.id)}`}
                    className="flex items-start justify-between gap-2 rounded-lg bg-red-row px-3 py-2 hover:brightness-95"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{r.title}</p>
                      <p className="text-[11px] text-muted">
                        {r.logLabel}
                        {r.who ? ` · ${r.who}` : ""}
                        {r.date ? ` · ${r.date}` : ""}
                      </p>
                    </div>
                  </Link>
                ))
              )}
              {redRows.length > 6 && (
                <button type="button" onClick={() => setDrill({ kind: "red" })} className="text-xs font-medium text-primary hover:underline">
                  + {redRows.length - 6} more…
                </button>
              )}
            </CardBody>
          </Card>

          {/* Recent activity */}
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-primary" /> Recent activity
                </span>
              }
              subtitle="Latest entries across the logs"
            />
            <CardBody className="space-y-2">
              {recent.length === 0 ? (
                <EmptyState title="No activity yet" />
              ) : (
                recent.map((r, i) => (
                  <div key={i} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-foreground">{r.title}</p>
                      <p className="text-[11px] text-muted">
                        {r.logLabel}
                        {r.who ? ` · ${r.who}` : ""} · {r.date}
                      </p>
                    </div>
                    <SourceBadge source={r.source} />
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      </Section>

      <DashboardDrill
        drill={drill}
        onChange={setDrill}
        onClose={() => setDrill(null)}
        config={config}
        state={state}
        period={period}
        team={team}
        members={members}
        redRows={redRows}
        now={now}
      />

      <div className="mt-6 flex items-center gap-2 text-xs text-muted">
        <Users className="h-3.5 w-3.5" />
        {state.roster.length} team members · {team.cells.filter((c) => c.status !== "Not applicable").length} team KPIs ·{" "}
        <Link href={`/${config.id}/matrix`} className="text-primary hover:underline">
          Open the productivity matrix
        </Link>
      </div>
    </div>
  );
}

function Performers({
  title,
  icon,
  list,
}: {
  title: string;
  icon: React.ReactNode;
  list: { member: { id: string; name: string; roleGroup: string; title?: string }; score: number | null; rating: Rating | null }[];
}) {
  if (list.length === 0) return null;
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
        {icon} {title}
      </p>
      <div className="space-y-1.5">
        {list.map((m) => (
          <div key={m.member.id} className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <PersonTag name={m.member.name} className="text-sm font-medium" />
              <p className="truncate pl-[26px] text-[11px] text-muted">{m.member.title || m.member.roleGroup}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-sm font-semibold text-foreground">{fmtPct(m.score, 0)}</span>
              <RatingBadge rating={m.rating} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
