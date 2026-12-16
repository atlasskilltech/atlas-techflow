"use client";

/**
 * Building blocks for a list's filter bar: a labelled multi-select, a
 * segmented "view" switch, a date-range control and the row of active-filter
 * chips with "Clear all". Shared by Portal Tickets and the logs.
 */
import { useId, type ReactNode } from "react";
import { Calendar, Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ClearX, MultiSelectPill, pill, pillIdle, pillOn, usePopover } from "./filter-pills";

export function FilterField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">{label}</span>
      {children}
    </div>
  );
}

/** A multi-select filter as a pill ("Status ⌄", "Status (2) ×"). Options show how many rows carry them. */
export function MultiFilter({
  label,
  values,
  onChange,
  options,
  placeholder,
  icon,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: { value: string; label?: string; count?: number }[];
  placeholder?: string;
  icon?: ReactNode;
  className?: string;
}) {
  return <MultiSelectPill label={label} values={values} onChange={onChange} options={options} allLabel={placeholder ?? "All"} icon={icon} />;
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
    <div role="tablist" aria-label={ariaLabel} className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-surface-2 p-1 shadow-sm">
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
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition-colors",
              on ? "bg-primary text-primary-foreground shadow-sm" : "text-muted hover:bg-surface hover:text-foreground",
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums",
                  on ? "bg-white/25 text-primary-foreground" : "bg-surface text-muted",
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

/** "📅 Raised on: Last 30 days ⌄" as a pill. The panel picks which date, a quick range, or a custom From / To. */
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
  const id = useId();
  const { open, setOpen, close, triggerRef, panel } = usePopover(400);
  const isOn = preset !== "any";
  const which = fields && fields.length > 1 ? (fields.find((x) => x.value === field)?.label ?? label) : label;
  const fmt = (iso: string) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "…");
  const shown =
    preset === "custom" ? `${fmt(from)} – ${fmt(to)}` : (RANGE_PRESETS.find((p) => p.value === preset)?.label ?? "Any time");
  const box =
    "h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30";
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${which}: ${shown}`}
        onClick={() => setOpen(!open)}
        className={cn(pill, isOn ? pillOn : pillIdle, open && "ring-2 ring-ring/30")}
      >
        <Calendar className={cn("h-4 w-4 shrink-0", isOn ? "text-primary" : "text-muted")} />
        <span className="whitespace-nowrap">
          {which}
          {isOn ? <span className="font-medium">: {shown}</span> : null}
        </span>
        {isOn ? <ClearX onClear={() => onChange({ preset: "any", from: "", to: "" })} label={which} /> : null}
        <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      {panel(
        id,
        label,
        <div className="flex min-h-0 flex-1 flex-col">
          {fields && fields.length > 1 && (
            <div className="border-b border-border p-3">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Filter on</p>
              <Segmented value={field ?? fields[0].value} onChange={(v) => onFieldChange?.(v)} options={fields} aria-label="Date to filter on" />
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
            <ul className="flex gap-1 overflow-x-auto border-b border-border p-1.5 sm:w-44 sm:flex-col sm:border-b-0 sm:border-r">
              {RANGE_PRESETS.map((p) => {
                const on = p.value === preset;
                return (
                  <li key={p.value} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onChange({ preset: p.value, from, to });
                        if (p.value !== "custom") close();
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-[13px]",
                        on ? "bg-accent font-semibold text-primary" : "text-foreground hover:bg-surface-2",
                      )}
                    >
                      {p.label}
                      {on ? <Check className="h-3.5 w-3.5" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-1 flex-col gap-3 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Custom range</p>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted">From</span>
                <input type="date" aria-label="From" className={box} value={from} max={to || undefined} onChange={(e) => onChange({ preset: "custom", from: e.target.value, to })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted">To</span>
                <input type="date" aria-label="To" className={box} value={to} min={from || undefined} onChange={(e) => onChange({ preset: "custom", from, to: e.target.value })} />
              </label>
              <button
                type="button"
                onClick={() => close()}
                className="mt-auto h-9 rounded-lg bg-primary text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                Done
              </button>
            </div>
          </div>
        </div>,
      )}
    </>
  );
}

/** An on/off quick filter as a pill with a switch ("● Overdue only"). */
export function ToggleChip({ on, onChange, children, tone = "primary" }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; tone?: "primary" | "red" | "amber" }) {
  const onCls = tone === "red" ? "border-red/40 bg-red-soft text-red" : tone === "amber" ? "border-amber/40 bg-amber-soft text-amber" : pillOn;
  const knob = tone === "red" ? "bg-red" : tone === "amber" ? "bg-amber" : "bg-primary";
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className={cn(pill, on ? onCls : pillIdle)}>
      <span className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors", on ? knob : "bg-border")} aria-hidden>
        <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} />
      </span>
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
