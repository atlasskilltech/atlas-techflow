"use client";

/**
 * Building blocks for a list's filter bar: a labelled multi-select, a
 * segmented "view" switch, a date-range control and the row of active-filter
 * chips with "Clear all". Shared by Portal Tickets and the logs.
 */
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Combobox } from "./combobox";

export function FilterField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">{label}</span>
      {children}
    </div>
  );
}

/** A multi-select filter. Options show how many rows carry them. */
export function MultiFilter({
  label,
  values,
  onChange,
  options,
  placeholder,
  className,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: { value: string; label?: string; count?: number }[];
  placeholder?: string;
  className?: string;
}) {
  return (
    <FilterField label={label} className={className}>
      <Combobox
        multiple
        size="sm"
        values={values}
        onChangeMulti={onChange}
        placeholder={placeholder ?? `All`}
        aria-label={`Filter by ${label}`}
        searchThreshold={7}
        options={options.map((o) => ({
          value: o.value,
          label: o.label ?? o.value,
          hint: o.count === undefined ? undefined : `${o.count} ${o.count === 1 ? "entry" : "entries"}`,
        }))}
      />
    </FilterField>
  );
}

/** A row of mutually exclusive tabs, each with an optional count. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number; hint?: string }[];
  "aria-label"?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-surface-2 p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            title={o.hint}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
              on ? "bg-surface text-foreground shadow-sm ring-1 ring-border" : "text-muted hover:text-foreground",
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums",
                  on ? "bg-accent text-primary" : "bg-surface text-muted",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export type RangePreset = "any" | "7" | "30" | "90" | "custom";

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "any", label: "Any time" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "custom", label: "Custom range…" },
];

/** "Raised on: Last 30 days", with From / To boxes for a custom range. */
export function DateRangeFilter({
  label,
  preset,
  from,
  to,
  onChange,
  fields,
  field,
  onFieldChange,
}: {
  label: string;
  preset: RangePreset;
  from: string;
  to: string;
  onChange: (next: { preset: RangePreset; from: string; to: string }) => void;
  /** Which date the range applies to, when there is a choice. */
  fields?: { value: string; label: string }[];
  field?: string;
  onFieldChange?: (v: string) => void;
}) {
  const box =
    "h-9 rounded-lg border border-border bg-surface px-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/40";
  return (
    <FilterField label={label}>
      <div className="flex flex-wrap items-center gap-1.5">
        {fields && fields.length > 1 && (
          <select aria-label="Date to filter on" className={box} value={field} onChange={(e) => onFieldChange?.(e.target.value)}>
            {fields.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label={label}
          className={box}
          value={preset}
          onChange={(e) => onChange({ preset: e.target.value as RangePreset, from, to })}
        >
          {RANGE_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        {preset === "custom" && (
          <>
            <input type="date" aria-label="From" className={box} value={from} onChange={(e) => onChange({ preset, from: e.target.value, to })} />
            <span className="text-xs text-muted">to</span>
            <input type="date" aria-label="To" className={box} value={to} onChange={(e) => onChange({ preset, from, to: e.target.value })} />
          </>
        )}
      </div>
    </FilterField>
  );
}

/** A tick-box chip ("Overdue only"). */
export function ToggleChip({ on, onChange, children, tone = "primary" }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; tone?: "primary" | "red" | "amber" }) {
  const onCls = tone === "red" ? "border-red/40 bg-red-soft text-red" : tone === "amber" ? "border-amber/40 bg-amber-soft text-amber" : "border-primary/40 bg-accent text-primary";
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors",
        on ? onCls : "border-border bg-surface text-muted hover:text-foreground",
      )}
    >
      <span className={cn("h-3.5 w-3.5 rounded border", on ? "border-current bg-current" : "border-border")} aria-hidden />
      {children}
    </button>
  );
}

export interface ActiveChip {
  key: string;
  label: string;
  onRemove: () => void;
}

/** "Showing 24 of 310 · [Status: Open ×] [Portal: CRM ×] · Clear all". */
export function ActiveFilters({ chips, onClearAll, summary }: { chips: ActiveChip[]; onClearAll: () => void; summary: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="mr-1 text-muted">{summary}</span>
      {chips.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-accent py-0.5 pr-1 pl-2.5 font-medium text-primary">
          {c.label}
          <button type="button" onClick={c.onRemove} aria-label={`Remove filter ${c.label}`} className="rounded-full p-0.5 hover:bg-primary/15">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {chips.length > 0 && (
        <button type="button" onClick={onClearAll} className="ml-1 font-medium text-muted underline-offset-2 hover:text-foreground hover:underline">
          Clear all
        </button>
      )}
    </div>
  );
}
