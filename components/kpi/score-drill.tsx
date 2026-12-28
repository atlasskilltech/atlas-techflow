"use client";

/**
 * Drill-downs for the Dashboard and Trends: click a number and see what is
 * behind it — the people in a rating, the KPIs behind a score, the entries
 * that feed one KPI, or the red rows — with a link to the page that shows
 * them filtered (a log opened on the period, the Scorecard opened on a person).
 * A score is the whole team's, or one person's when the drill names a member.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowRight, ExternalLink } from "lucide-react";
import type { CellResult, LogRecord, LogValue, MemberScore, Rating, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { inPeriod, monthInPeriod, ownedBy } from "@/lib/kpi/calc";
import { deriveFields, storyPointDefaults, type DeriveEnv } from "@/lib/kpi/derive";
import { periodFromState, scoreSubject, type Period } from "@/lib/kpi/engine";
import { describeRecord } from "@/lib/log/describe";
import { logFilterQuery } from "@/lib/log/filter";
import { cn, fmtDate, fmtDateTime, fmtNum, fmtPct, toDate, today } from "@/lib/utils";
import { useWorkspace } from "@/components/providers/workspace-store";
import { Modal } from "@/components/ui/modal";
import { RatingBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { TABLE_HEAD } from "@/components/ui/summary";
import { attainBg, attainTone, formatActual, formatTarget } from "./format";

/** A month picked on the trend chart, instead of the Dashboard's period (YYYY-MM-DD). */
export interface DrillMonth {
  start: string;
  end: string;
  label: string;
}

/** One person, when the drill is about them rather than the whole team. */
export interface DrillMember {
  id: string;
  name: string;
  roleGroup: string;
}

export type Drill =
  | { kind: "team"; month?: DrillMonth; member?: DrillMember }
  /** "scored": everyone on the roster, with or without a score. */
  | { kind: "members"; rating: Rating | "scored" }
  | { kind: "red" }
  | { kind: "kpi"; kpiId: string; month?: DrillMonth; member?: DrillMember };

export interface RedRow {
  logKey: string;
  logLabel: string;
  id: string;
  title: string;
  who: string;
  date: string;
}

/** The most entries listed in one pop-up; the rest are a click away on the log page. */
const MAX_ROWS = 100;

const linkCls = "inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline";

export function ScoreDrill({
  drill,
  onChange,
  onClose,
  config,
  state,
  period: dashPeriod,
  team: dashTeam,
  members = [],
  redRows = [],
  memberNote,
  now,
}: {
  drill: Drill | null;
  onChange: (d: Drill) => void;
  onClose: () => void;
  config: WorkspaceConfig;
  state: WorkspaceState;
  /** The page's period (the Dashboard's), used when the drill names no month. */
  period: Period;
  /** The whole team's score for `period`, when the page has it already. */
  team?: { cells: CellResult[]; score: number | null; rating: Rating | null };
  members?: MemberScore[];
  redRows?: RedRow[];
  /** Shown above one person's KPI breakdown (TARA's advice on the matrix). */
  memberNote?: (memberId: string) => ReactNode;
  now: Date;
}) {
  const { setPeriod, setScorecard } = useWorkspace();
  const router = useRouter();
  if (!drill) return null;
  // a month from a trend chart is scored on its own; otherwise the page's period
  const month = drill.kind === "team" || drill.kind === "kpi" ? drill.month : undefined;
  const member = drill.kind === "team" || drill.kind === "kpi" ? drill.member : undefined;
  const period = month ? periodFromState(month.start, month.end) : dashPeriod;
  const team =
    month || member || !dashTeam
      ? scoreSubject(config, state, member?.roleGroup ?? null, member?.name ?? null, period, now)
      : dashTeam;
  const startIso = month ? month.start : state.period.start;
  const endIso = month ? month.end : state.period.end;
  const range = month ? month.label : `${fmtDate(period.start)} – ${fmtDate(period.end)}`;
  const showMonth = month ? (
    <button
      type="button"
      className={cn(linkCls, "mr-auto")}
      onClick={() => {
        setPeriod({ start: month.start, end: month.end });
        onClose();
        router.push(`/${config.id}/dashboard`);
      }}
    >
      Show {month.label} on the Dashboard
    </button>
  ) : null;
  const scoreName = member ? `${member.name}'s score` : "Team score";

  if (drill.kind === "team") {
    return (
      <Modal
        open
        onClose={onClose}
        size="xl"
        title={`${scoreName}${month ? `, ${month.label}` : ""} — ${team.score === null ? "no data" : fmtPct(team.score, 0)}`}
        subtitle={`${range} · each KPI's attainment, weighted. Click a KPI to see its entries.`}
        footer={
          member ? (
            <button
              type="button"
              className={linkCls}
              onClick={() => {
                setScorecard({ memberId: member.id, start: startIso, end: endIso });
                onClose();
                router.push(`/${config.id}/scorecard`);
              }}
            >
              Open {member.name}&apos;s Scorecard for {range} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <>
              {showMonth}
              <Link href={`/${config.id}/matrix`} className={linkCls} onClick={onClose}>
                Open the productivity matrix <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          )
        }
      >
        {member && memberNote ? memberNote(member.id) : null}
        <TeamBreakdown config={config} state={state} cells={team.cells} onPick={(kpiId) => onChange({ kind: "kpi", kpiId, month, member })} />
      </Modal>
    );
  }

  if (drill.kind === "members") {
    const list = drill.rating === "scored" ? members : members.filter((m) => m.rating === drill.rating);
    const title = drill.rating === "scored" ? "Members scored" : drill.rating;
    return (
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={`${title} — ${drill.rating === "scored" ? `${members.filter((m) => m.score !== null).length} of ${members.length}` : list.length}`}
        subtitle={`${range} · click a person to open their Individual Scorecard for this period.`}
        footer={
          <Link href={`/${config.id}/matrix`} className={linkCls} onClick={onClose}>
            Open the productivity matrix <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      >
        <MemberList config={config} list={list} period={state.period} onDone={onClose} />
      </Modal>
    );
  }

  if (drill.kind === "red") {
    return (
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={`Needs attention — ${redRows.length}`}
        subtitle="Entries in any log that are overdue, past SLA, late or reworked (the red rows). Click one to open it."
      >
        <RedList config={config} rows={redRows} onDone={onClose} />
      </Modal>
    );
  }

  const kpi = config.kpis.find((k) => k.id === drill.kpiId);
  const cell = team.cells.find((c) => c.kpiId === drill.kpiId);
  if (!kpi || !cell) return null;
  const src = kpi.source;
  const log = src ? config.logs.find((l) => l.key === src.log) : undefined;
  const st = state.config.statusThresholds;
  const tone = attainTone(cell.attainment, st);
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={[kpi.shortName, member?.name, month?.label].filter(Boolean).join(", ")}
      subtitle={`${kpi.measure} · ${range}`}
      footer={
        <>
          <button type="button" className={cn(linkCls, "mr-auto")} onClick={() => onChange({ kind: "team", month, member })}>
            ← All {member ? `of ${member.name}'s` : "team"} KPIs
          </button>
          {log && src ? (
            <Link
              href={`/${config.id}/logs/${log.key}${logFilterQuery({ date: src.date, from: src.monthly ? `${startIso.slice(0, 7)}-01` : startIso, to: endIso, by: member ? { field: src.credit, name: member.name } : undefined })}`}
              className={linkCls}
              onClick={onClose}
            >
              Open {log.label}, filtered to this period{member ? ` and ${member.name}` : ""} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        <Fact label="Actual" value={formatActual(kpi.unit, cell.actual)} />
        <Fact label="Target" value={formatTarget(kpi.unit, cell.target)} />
        <span className={cn("rounded-lg px-2.5 py-1.5 font-semibold", attainBg[tone])}>
          Attainment {cell.attainment === null ? "—" : fmtPct(cell.attainment, 0)}
        </span>
      </div>
      {log && src ? (
        <KpiEntries config={config} state={state} logKey={log.key} dateKey={src.date} creditKey={src.credit} uses={src.uses ?? []} monthly={!!src.monthly} memberName={member?.name ?? null} period={period} now={now} onDone={onClose} />
      ) : (
        <EmptyState title="No log behind this KPI" message="Its value is not built from log entries." />
      )}
    </Modal>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <span className="rounded-lg bg-surface-2 px-2.5 py-1.5 text-muted">
      {label} <span className="font-semibold text-foreground">{value}</span>
    </span>
  );
}

function TeamBreakdown({
  config,
  state,
  cells,
  onPick,
}: {
  config: WorkspaceConfig;
  state: WorkspaceState;
  cells: CellResult[];
  onPick: (kpiId: string) => void;
}) {
  const st = state.config.statusThresholds;
  const rows = cells.filter((c) => c.status !== "Not applicable");
  if (rows.length === 0) return <EmptyState title="No team KPIs" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className={TABLE_HEAD}>
            <th className="px-3 py-2 text-left">KPI</th>
            <th className="px-3 py-2 text-right">Actual</th>
            <th className="px-3 py-2 text-right">Target</th>
            <th className="px-3 py-2 text-right">Attainment</th>
            <th className="px-3 py-2 text-right">Weight</th>
            <th className="px-3 py-2 text-right">Share of score</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const kpi = config.kpis.find((k) => k.id === c.kpiId)!;
            const tone = attainTone(c.attainment, st);
            return (
              <tr key={c.kpiId} className="cursor-pointer border-b border-border/60 hover:bg-surface-2/60" onClick={() => onPick(c.kpiId)}>
                <td className="px-3 py-2">
                  <button type="button" className="text-left font-medium text-foreground hover:text-primary hover:underline">
                    {kpi.shortName}
                  </button>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatActual(kpi.unit, c.actual)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-muted">{formatTarget(kpi.unit, c.target)}</td>
                <td className="px-3 py-2 text-right">
                  <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-semibold", attainBg[tone])}>
                    {c.attainment === null ? "—" : fmtPct(c.attainment, 0)}
                  </span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-muted">{fmtPct(c.weight, 0)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.contribution === null ? "—" : fmtPct(c.contribution, 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MemberList({
  config,
  list,
  period,
  onDone,
}: {
  config: WorkspaceConfig;
  list: MemberScore[];
  period: { start: string; end: string };
  onDone: () => void;
}) {
  const router = useRouter();
  const { setScorecard } = useWorkspace();
  if (list.length === 0) return <EmptyState title="Nobody here" message="No one on the roster has this rating for the period." />;
  const open = (memberId: string) => {
    setScorecard({ memberId, start: period.start, end: period.end });
    onDone();
    router.push(`/${config.id}/scorecard`);
  };
  return (
    <div className="divide-y divide-border/60">
      {list.map((m) => {
        const weakest = m.weakestKpiId ? config.kpis.find((k) => k.id === m.weakestKpiId)?.shortName : null;
        return (
          <button
            key={m.member.id}
            type="button"
            onClick={() => open(m.member.id)}
            className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface-2/60"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{m.member.name}</p>
              <p className="truncate text-[11px] text-muted">
                {m.member.title || m.member.roleGroup}
                {weakest ? ` · weakest: ${weakest}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-sm font-semibold tabular-nums text-foreground">{m.score === null ? "No data" : fmtPct(m.score, 0)}</span>
              {m.rating ? <RatingBadge rating={m.rating} /> : null}
              <ArrowRight className="h-3.5 w-3.5 text-muted" />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function RedList({ config, rows, onDone }: { config: WorkspaceConfig; rows: RedRow[]; onDone: () => void }) {
  if (rows.length === 0) return <EmptyState title="All clear" message="Nothing across the logs needs attention." />;
  const groups = config.logs.map((l) => ({ log: l, rows: rows.filter((r) => r.logKey === l.key) })).filter((g) => g.rows.length);
  return (
    <div className="space-y-4">
      {groups.map(({ log, rows: list }) => (
        <div key={log.key}>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-wide text-foreground">
              {log.label} <span className="font-normal text-muted">· {list.length}</span>
            </p>
            <Link href={`/${config.id}/logs/${log.key}${logFilterQuery({ red: true })}`} className={linkCls} onClick={onDone}>
              Open red rows in {log.label} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-1.5">
            {list.slice(0, MAX_ROWS).map((r) => (
              <Link
                key={r.id}
                href={`/${config.id}/logs/${r.logKey}?open=${encodeURIComponent(r.id)}`}
                onClick={onDone}
                className="flex items-center justify-between gap-2 rounded-lg bg-red-row px-3 py-2 hover:brightness-95"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{r.title}</p>
                  <p className="text-[11px] text-muted">
                    {r.who || "Unassigned"}
                    {r.date ? ` · ${r.date}` : ""}
                  </p>
                </div>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted" />
              </Link>
            ))}
            {list.length > MAX_ROWS && <p className="text-xs text-muted">+ {list.length - MAX_ROWS} more on the log page</p>}
          </div>
        </div>
      ))}
    </div>
  );
}

interface Column {
  key: string;
  label: string;
  value: (rec: LogRecord, derived: Record<string, LogValue>) => string;
}

function KpiEntries({
  config,
  state,
  logKey,
  dateKey,
  creditKey,
  uses,
  monthly,
  memberName,
  period,
  now,
  onDone,
}: {
  config: WorkspaceConfig;
  state: WorkspaceState;
  logKey: string;
  dateKey: string;
  creditKey: string;
  uses: string[];
  /** the log has one row per month: counted when the month overlaps the period. */
  monthly: boolean;
  /** only the entries credited to this person; null for the whole team. */
  memberName: string | null;
  period: Period;
  now: Date;
  onDone: () => void;
}) {
  const log = config.logs.find((l) => l.key === logKey)!;
  const env: DeriveEnv = {
    slaHours: state.config.slaHours,
    now,
    today: today(),
    storyPointDefaults: storyPointDefaults(config, state.config),
  };
  const rows = (state.records[logKey] ?? [])
    .filter((r) => (monthly ? monthInPeriod : inPeriod)(r[dateKey], period.start, period.end) && ownedBy(r, creditKey, memberName))
    .sort((a, b) => (toDate(b[dateKey])?.getTime() ?? 0) - (toDate(a[dateKey])?.getTime() ?? 0));

  const fieldCol = (key: string): Column | null => {
    const f = log.fields.find((x) => x.key === key);
    if (f) return { key, label: f.label, value: (rec) => showValue(rec[key], f.type) };
    const d = log.derived.find((x) => x.key === key);
    if (d) return { key, label: d.label, value: (_rec, der) => showDerived(der[key], d.render) };
    return null;
  };
  const extra = [creditKey, dateKey, ...uses, ...log.derived.map((d) => d.key)].filter((k, i, all) => all.indexOf(k) === i);
  const columns = extra.map(fieldCol).filter((c): c is Column => !!c);

  if (rows.length === 0) return <EmptyState title="No entries in this period" message={`Nothing in ${log.label} is dated in the selected period${memberName ? ` for ${memberName}` : ""}.`} />;
  return (
    <div>
      <p className="mb-2 text-xs text-muted">
        {rows.length} {rows.length === 1 ? "entry" : "entries"} in {log.label} dated in the period{memberName ? ` credited to ${memberName}` : ""}. Click one to open it.
      </p>
      <div className="overflow-x-auto rounded-lg border border-border/70">
        <table className="w-full text-sm">
          <thead>
            <tr className={TABLE_HEAD}>
              <th className="px-3 py-2 text-left">Entry</th>
              {columns.map((c) => (
                <th key={c.key} className="whitespace-nowrap px-3 py-2 text-left">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, MAX_ROWS).map((rec) => {
              const der = deriveFields(logKey, rec, env);
              const href = `/${config.id}/logs/${logKey}?open=${encodeURIComponent(rec.id)}`;
              return (
                <tr key={rec.id} className="border-b border-border/60 last:border-0 hover:bg-surface-2/60">
                  <td className="max-w-[260px] px-3 py-2">
                    <Link href={href} onClick={onDone} className="block truncate font-medium text-foreground hover:text-primary hover:underline">
                      {describeRecord(logKey, rec).title}
                    </Link>
                  </td>
                  {columns.map((c) => (
                    <td key={c.key} className="whitespace-nowrap px-3 py-2 text-muted">
                      {c.value(rec, der) || "—"}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > MAX_ROWS && <p className="mt-2 text-xs text-muted">+ {rows.length - MAX_ROWS} more — open the log to see them all.</p>}
    </div>
  );
}

function showValue(v: LogValue | undefined, type: string): string {
  if (v === null || v === undefined || v === "") return "";
  if (type === "date") return fmtDate(v);
  if (type === "datetime") return fmtDateTime(v);
  return String(v);
}

function showDerived(v: LogValue | undefined, render: string): string {
  if (v === null || v === undefined || v === "") return "";
  if (render === "flag") return v === 1 ? "Yes" : v === 0 ? "No" : "";
  if (render === "date") return fmtDate(v);
  if (render === "hours") return `${fmtNum(Number(v), 1)} h`;
  return String(v);
}
