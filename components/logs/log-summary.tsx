"use client";

/**
 * The summary above a log table, laid out like the CRM's Live Application
 * Tracking page: status tiles, a people × status break-up, and timing /
 * quality tiles. Every count is a filter: click it to list those entries,
 * click it again to clear. The numbers come from lib/log/summary.ts.
 */
import { useState } from "react";
import { cn } from "@/lib/utils";
import { round } from "@/lib/utils";
import { BLANK } from "@/lib/log/filter";
import type { Breakup, Insight } from "@/lib/log/summary";
import { TILE_ACCENTS, TONES, type TagColor } from "@/lib/ui/tag-colors";
import { PersonTag, ValueTag } from "@/components/ui/tags";
import { StatGrid, StatTile, TABLE_HEAD } from "@/components/ui/summary";

export { SectionHead } from "@/components/ui/summary";

export interface SummaryTile {
  key: string;
  label: string;
  count: number;
  color: TagColor;
  on: boolean;
  onClick: () => void;
  title?: string;
}

export function SummaryTiles({ tiles }: { tiles: SummaryTile[] }) {
  return (
    <StatGrid count={tiles.length}>
      {tiles.map((t) => (
        <StatTile key={t.key} value={t.count.toLocaleString("en-IN")} label={t.label} color={t.color} on={t.on} onClick={t.onClick} title={t.title} />
      ))}
    </StatGrid>
  );
}

export interface BreakupCol {
  value: string;
  label: string;
  color: TagColor;
}

const pct = (n: number, of: number) => (of ? ` (${round((n / of) * 100)}%)` : "");

/**
 * Rows (people) × columns (status), plus Total and Needs attention. `isOn` / `onCell`
 * take the row value (null = every row) and the column (null = Total, "red").
 */
export function BreakupTable({
  rowLabel,
  colLabel,
  rowKind,
  cols,
  data,
  isOn,
  onCell,
  redLabel = "Needs attention",
  redTip = "Overdue, finished late, reworked or failed a check (the red rows)",
  allLabel = "All entries",
  countLabel = "Entries",
}: {
  countLabel?: string;
  redLabel?: string;
  redTip?: string;
  allLabel?: string;
  rowLabel: string;
  colLabel: string | null;
  rowKind: "person" | "value";
  cols: BreakupCol[];
  data: Breakup;
  isOn: (row: string | null, col: string | null | "red") => boolean;
  onCell: (row: string | null, col: string | null | "red") => void;
}) {
  const [all, setAll] = useState(false);
  const LIMIT = 10;
  const rows = all ? data.rows : data.rows.slice(0, LIMIT);

  const cell = (row: string | null, col: string | null | "red", n: number, of: number, tone: string, label: string) => {
    const on = isOn(row, col);
    if (!n && !on) return <span className="text-muted/50">0</span>;
    return (
      <button
        type="button"
        onClick={() => onCell(row, col)}
        title={on ? "Clear this filter" : `Show these ${n}: ${label}`}
        className={cn(
          "rounded-md px-1.5 py-0.5 font-semibold tabular-nums hover:bg-surface-2 hover:underline",
          tone,
          on && "bg-accent ring-1 ring-primary/50",
        )}
      >
        {n}
        <span className="font-normal opacity-70">{col === null ? "" : pct(n, of)}</span>
      </button>
    );
  };

  const line = (r: Breakup["totals"], value: string | null, total = false) => (
    <tr key={value ?? "__all"} className={cn("border-b border-border last:border-0", total ? "bg-surface-2/60 font-semibold" : "hover:bg-surface-2/40")}>
      <td className="max-w-[220px] truncate px-3 py-2">
        {total ? (
          <span className="inline-flex items-center gap-2 text-foreground">
            <span className={cn("h-2 w-2 rounded-full", TONES.green.solid)} /> {allLabel}
          </span>
        ) : value === BLANK ? (
          <span className="text-muted">(not set)</span>
        ) : rowKind === "person" ? (
          <PersonTag name={value!} />
        ) : (
          <ValueTag value={value!} />
        )}
      </td>
      <td className="px-3 py-2 text-center">{cell(value, null, r.total, r.total, "text-foreground", `${value ?? "everyone"} · all`)}</td>
      {cols.map((c) => (
        <td key={c.value} className="px-3 py-2 text-center">
          {cell(value, c.value, r.cells[c.value] ?? 0, r.total, c.color.accent, `${value ?? "everyone"} · ${c.label}`)}
        </td>
      ))}
      <td className="px-3 py-2 text-center">{cell(value, "red", r.red, r.total, TONES.red.accent, `${value ?? "everyone"} · ${redLabel.toLowerCase()}`)}</td>
    </tr>
  );

  return (
    <div className="scroll-thin overflow-x-auto rounded-xl border border-border bg-surface shadow-card">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className={TABLE_HEAD}>
            <th className="px-3 py-2 text-left font-semibold">{rowLabel}</th>
            <th className="px-3 py-2 text-center font-semibold">{countLabel}</th>
            {cols.map((c) => (
              <th key={c.value} className={cn("whitespace-nowrap px-3 py-2 text-center font-semibold", c.color.accent)} title={colLabel ? `${colLabel}: ${c.label}` : c.label}>
                {c.label}
              </th>
            ))}
            <th className={cn("whitespace-nowrap px-3 py-2 text-center font-semibold", TONES.red.accent)} title={redTip}>
              {redLabel}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => line(r, r.value))}
          {data.rows.length > LIMIT && (
            <tr className="border-b border-border">
              <td colSpan={cols.length + 3} className="px-3 py-1.5">
                <button type="button" onClick={() => setAll((v) => !v)} className="text-xs font-semibold text-primary hover:underline">
                  {all ? "Show fewer" : `Show all ${data.rows.length}`}
                </button>
              </td>
            </tr>
          )}
          {line(data.totals, null, true)}
        </tbody>
      </table>
    </div>
  );
}

const TONE_COLOR: Record<NonNullable<Insight["tone"]>, TagColor> = { good: TONES.green, watch: TONES.amber, bad: TONES.red };

export function InsightTiles({ items }: { items: Insight[] }) {
  if (!items.length) return null;
  return (
    <StatGrid count={items.length}>
      {items.map((it, i) => (
        <StatTile
          key={it.key}
          value={it.value}
          label={it.label}
          sub={it.sub}
          color={it.tone ? TONE_COLOR[it.tone] : TILE_ACCENTS[i % TILE_ACCENTS.length]}
          title={it.tip}
        />
      ))}
    </StatGrid>
  );
}
