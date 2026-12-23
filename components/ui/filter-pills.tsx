"use client";

/**
 * Filter controls used across TechTrack: rounded "pill" buttons that open a
 * small panel. A filter that is narrowing the list turns green and gets an ×
 * to clear it. Panels open in a layer above the page (a portal), so a card
 * never clips them, and flip upward when there is no room below.
 *
 *   <FilterBar onClear={…} canClear={…}>
 *     <SearchFilter … />
 *     <DateRangeFilter … />
 *     <FilterSelect label="Portal" … />
 *   </FilterBar>
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { cn, istClock } from "@/lib/utils";
import { filterOptions, type ComboOption } from "@/lib/ui/combobox-filter";
import { DATE_PRESETS, MONTHS, monthLabel, presetOf, rangeLabel, type DateRange } from "@/lib/ui/date-presets";

export const pill =
  "inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-[13px] font-semibold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50";
export const pillIdle = "border-border bg-surface text-foreground hover:border-primary/40 hover:bg-surface-2";
export const pillOn = "border-primary/50 bg-accent text-primary";

/* ------------------------------------------------------------------ layout */

/** A row of filters that wraps, with a "Clear" link when any filter is narrowing. */
export function FilterBar({
  children,
  onClear,
  canClear,
  end,
  className,
}: {
  children: ReactNode;
  onClear?: () => void;
  /** Show the Clear link (some filter is set). */
  canClear?: boolean;
  /** Pushed to the right end of the row (e.g. buttons). */
  end?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2.5", className)}>
      {children}
      {onClear && canClear && (
        <button
          type="button"
          onClick={onClear}
          className="h-10 rounded-xl px-2.5 text-[13px] font-semibold text-primary hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          Clear
        </button>
      )}
      {end ? <div className="ml-auto flex flex-wrap items-center gap-2">{end}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ popover */

interface Pos {
  left: number;
  top?: number;
  bottom?: number;
  maxH: number;
}

export function usePopover(width: number) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const t = triggerRef.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    if (below < 260 && above > below) setPos({ left, bottom: window.innerHeight - r.top + 6, maxH: Math.min(440, above) });
    else setPos({ left, top: r.bottom + 6, maxH: Math.min(440, Math.max(below, 200)) });
  }, [width]);

  const close = useCallback((focus = true) => {
    setOpen(false);
    if (focus) triggerRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (panelRef.current?.contains(n) || triggerRef.current?.contains(n)) return;
      close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  const panel = (id: string, label: string, children: ReactNode) =>
    open && pos
      ? createPortal(
          <div
            ref={panelRef}
            id={id}
            role="dialog"
            aria-label={label}
            style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width, maxHeight: pos.maxH }}
            className="animate-in fixed z-[60] flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl ring-1 ring-black/5"
          >
            {children}
          </div>,
          document.body,
        )
      : null;

  return { open, setOpen, close, triggerRef, panel };
}

export function ClearX({ onClear, label }: { onClear: () => void; label: string }) {
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={`Clear ${label}`}
      title={`Clear ${label}`}
      onClick={(e) => {
        e.stopPropagation();
        onClear();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onClear();
        }
      }}
      className="-mr-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-primary/70 hover:bg-primary/15 hover:text-primary"
    >
      <X className="h-3.5 w-3.5" />
    </span>
  );
}

/* ------------------------------------------------------------------ select */

/**
 * One filter as a pill: "Portal ⌄". Picking a value turns it green and shows
 * the value ("Portal: CRM ×"). `allValue` is the "no filter" value ("all" or "").
 * Without `allValue` the pill always has a value (e.g. the person on a scorecard).
 */
export function FilterSelect({
  label,
  icon,
  value,
  onChange,
  options,
  allValue,
  allLabel,
  searchThreshold = 8,
  disabled,
  className,
}: {
  label: string;
  icon?: ReactNode;
  value: string;
  onChange: (v: string) => void;
  options: ComboOption[];
  /** The value meaning "no filter". Omit when the pill must always hold a value. */
  allValue?: string;
  /** Text of the "no filter" row in the list, e.g. "All portals". */
  allLabel?: string;
  searchThreshold?: number;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  const { open, setOpen, close, triggerRef, panel } = usePopover(280);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const optional = allValue !== undefined;
  const all: ComboOption[] = optional ? [{ value: allValue, label: allLabel ?? `All` }] : [];
  const rows = [...(query ? [] : all), ...filterOptions(options, query)];
  const selected = options.find((o) => o.value === value);
  const isOn = optional ? value !== allValue : false;
  const searchable = options.length > searchThreshold;

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (v: string) => {
    onChange(v);
    setQuery("");
    close();
  };
  const toggle = () => {
    if (disabled) return;
    if (!open) {
      const i = rows.findIndex((o) => o.value === value);
      setActive(i >= 0 ? i : 0);
    }
    setQuery("");
    setOpen(!open);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(rows.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && rows[active]) {
      e.preventDefault();
      pick(rows[active].value);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label}: ${selected?.label ?? allLabel ?? "All"}`}
        onClick={toggle}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            toggle();
          } else if (open) onKey(e);
        }}
        className={cn(pill, isOn || (open && !optional) ? pillOn : pillIdle, open && "ring-2 ring-ring/30", "max-w-full", className)}
      >
        {icon ? <span className={cn("shrink-0", isOn ? "text-primary" : "text-muted")}>{icon}</span> : null}
        {optional ? (
          isOn ? (
            <span className="min-w-0 truncate">
              <span className="font-medium text-primary/80">{label}:</span> {selected?.label ?? value}
            </span>
          ) : (
            <span className="truncate">{label}</span>
          )
        ) : (
          <span className="min-w-0 truncate">
            <span className="font-medium text-muted">{label}:</span> {selected?.label ?? "Choose…"}
          </span>
        )}
        {isOn ? <ClearX onClear={() => onChange(allValue!)} label={label} /> : null}
        <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      {panel(
        id,
        label,
        <>
          <div className="border-b border-border px-3 pb-2 pt-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</p>
            {searchable && (
              <div className="relative mt-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKey}
                  placeholder={`Search ${label.toLowerCase()}…`}
                  aria-label={`Search ${label}`}
                  className="h-9 w-full rounded-lg border border-border bg-surface-2/60 pl-8 pr-2 text-sm text-foreground placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
                />
              </div>
            )}
          </div>
          <ul ref={listRef} role="listbox" aria-label={label} className="scroll-thin flex-1 overflow-y-auto p-1.5">
            {rows.length === 0 && <li className="px-3 py-6 text-center text-xs text-muted">No matches</li>}
            {rows.map((o, i) => {
              const on = o.value === value;
              return (
                <li
                  key={`${o.value}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={on}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o.value)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm",
                    i === active ? "bg-surface-2" : "",
                    on ? "font-semibold text-primary" : "text-foreground",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{o.label}</span>
                    {o.hint ? <span className="block truncate text-[11px] font-normal text-muted">{o.hint}</span> : null}
                  </span>
                  {on ? <Check className="h-4 w-4 shrink-0" /> : null}
                </li>
              );
            })}
          </ul>
        </>,
      )}
    </>
  );
}

/**
 * A multi-select filter as a pill: "Status ⌄", and once values are picked
 * "Status (2) × ⌄". The panel lists every option with a tick box and, when
 * given, how many rows carry it.
 */
export function MultiSelectPill({
  label,
  values,
  onChange,
  options,
  allLabel = "All",
  icon,
  searchThreshold = 7,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: { value: string; label?: string; count?: number }[];
  /** Text shown when nothing is picked, in the panel. */
  allLabel?: string;
  icon?: ReactNode;
  searchThreshold?: number;
}) {
  const id = useId();
  const { open, setOpen, triggerRef, panel } = usePopover(300);
  const [query, setQuery] = useState("");
  const isOn = values.length > 0;
  const shown = filterOptions(
    options.map((o) => ({ value: o.value, label: o.label ?? o.value })),
    query,
  );
  const countOf = new Map(options.map((o) => [o.value, o.count]));
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const toggleValue = (v: string) => onChange(values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label}: ${isOn ? values.map(labelOf).join(", ") : allLabel}`}
        title={isOn ? values.map(labelOf).join(", ") : undefined}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
        className={cn(pill, isOn ? pillOn : pillIdle, open && "ring-2 ring-ring/30", "max-w-full")}
      >
        {icon ? <span className={cn("shrink-0", isOn ? "text-primary" : "text-muted")}>{icon}</span> : null}
        <span className="truncate">
          {label}
          {values.length === 1 ? <span className="font-medium">: {labelOf(values[0])}</span> : null}
        </span>
        {values.length > 1 ? (
          <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold tabular-nums text-primary-foreground">{values.length}</span>
        ) : null}
        {isOn ? <ClearX onClear={() => onChange([])} label={label} /> : null}
        <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      {panel(
        id,
        label,
        <>
          <div className="border-b border-border px-3 pb-2 pt-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</p>
              {isOn ? (
                <button type="button" onClick={() => onChange([])} className="text-xs font-semibold text-primary hover:underline">
                  Clear
                </button>
              ) : (
                <span className="text-xs text-muted">{allLabel}</span>
              )}
            </div>
            {options.length > searchThreshold && (
              <div className="relative mt-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${label.toLowerCase()}…`}
                  aria-label={`Search ${label}`}
                  className="h-9 w-full rounded-lg border border-border bg-surface-2/60 pl-8 pr-2 text-sm text-foreground placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
                />
              </div>
            )}
          </div>
          <ul role="listbox" aria-multiselectable="true" aria-label={label} className="scroll-thin flex-1 overflow-y-auto p-1.5">
            {shown.length === 0 && <li className="px-3 py-6 text-center text-xs text-muted">No matches</li>}
            {shown.map((o) => {
              const on = values.includes(o.value);
              const n = countOf.get(o.value);
              return (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={on}
                  tabIndex={0}
                  onClick={() => toggleValue(o.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleValue(o.value);
                    }
                  }}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground hover:bg-surface-2 focus:bg-surface-2 focus:outline-none"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface",
                    )}
                  >
                    {on ? <Check className="h-3 w-3" /> : null}
                  </span>
                  <span className={cn("min-w-0 flex-1 truncate", on && "font-semibold")}>{o.label}</span>
                  {n !== undefined ? <span className="text-[11px] tabular-nums text-muted">{n}</span> : null}
                </li>
              );
            })}
          </ul>
        </>,
      )}
    </>
  );
}

/* ------------------------------------------------------------------ dates */

/** A date range as a pill ("📅 1 – 30 Nov 2026"), with quick ranges and exact dates in the panel. */
export function DateRangeFilter({
  start,
  end,
  onChange,
  label = "Period",
  clearable = false,
  className,
}: {
  start: string;
  end: string;
  onChange: (next: DateRange) => void;
  label?: string;
  /** Allow an empty range (no date filter); shows an × when set. */
  clearable?: boolean;
  className?: string;
}) {
  const id = useId();
  const { open, setOpen, close, triggerRef, panel } = usePopover(380);
  const [today] = useState(() => istClock());
  const preset = presetOf({ start, end }, today);
  const isSet = Boolean(start || end);
  const isOn = clearable && isSet;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label}: ${rangeLabel({ start, end })}`}
        onClick={() => setOpen(!open)}
        className={cn(pill, isOn || open ? pillOn : pillIdle, open && "ring-2 ring-ring/30", className)}
      >
        <Calendar className="h-4 w-4 shrink-0 text-primary" />
        <span className="whitespace-nowrap">
          {isSet || !clearable ? (
            <>
              {preset ? <span className="font-medium text-muted">{preset.label} · </span> : null}
              {rangeLabel({ start, end })}
            </>
          ) : (
            label
          )}
        </span>
        {isOn ? <ClearX onClear={() => onChange({ start: "", end: "" })} label={label} /> : null}
        <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      {panel(
        id,
        label,
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <ul className="scroll-thin flex gap-1 overflow-x-auto border-b border-border p-1.5 sm:w-44 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r">
            {DATE_PRESETS.map((p) => {
              const on = preset?.id === p.id;
              return (
                <li key={p.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onChange(p.range(today));
                      close();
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
            <DateBox label="From" value={start} max={end || undefined} onChange={(v) => onChange({ start: v, end })} />
            <DateBox label="To" value={end} min={start || undefined} onChange={(v) => onChange({ start, end: v })} />
            <button
              type="button"
              onClick={() => close()}
              className="mt-auto h-9 rounded-lg bg-primary text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Done
            </button>
          </div>
        </div>,
      )}
    </>
  );
}

function DateBox({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30"
      />
    </label>
  );
}

/** A month as a pill ("📅 From: Jul 2026"), picked from a year grid. `value` is YYYY-MM-01. */
export function MonthFilter({
  value,
  onChange,
  label = "From",
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  className?: string;
}) {
  const id = useId();
  const { open, setOpen, close, triggerRef, panel } = usePopover(280);
  const cur = /^(\d{4})-(\d{2})/.exec(value);
  const [year, setYear] = useState(() => (cur ? Number(cur[1]) : istClock().getFullYear()));
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          if (!open && cur) setYear(Number(cur[1]));
          setOpen(!open);
        }}
        className={cn(pill, open ? pillOn : pillIdle, open && "ring-2 ring-ring/30", className)}
      >
        <Calendar className="h-4 w-4 shrink-0 text-primary" />
        <span className="whitespace-nowrap">
          <span className="font-medium text-muted">{label}:</span> {monthLabel(value)}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform", open && "rotate-180")} />
      </button>
      {panel(
        id,
        label,
        <div className="p-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous year"
              onClick={() => setYear((y) => y - 1)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold text-foreground">{year}</span>
            <button
              type="button"
              aria-label="Next year"
              onClick={() => setYear((y) => y + 1)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MONTHS.map((m, i) => {
              const v = `${year}-${String(i + 1).padStart(2, "0")}-01`;
              const on = value.slice(0, 7) === v.slice(0, 7);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onChange(v);
                    close();
                  }}
                  className={cn(
                    "h-9 rounded-lg text-[13px]",
                    on ? "bg-primary font-semibold text-primary-foreground" : "text-foreground hover:bg-surface-2",
                  )}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </div>,
      )}
    </>
  );
}

/* ------------------------------------------------------------------ inputs */

/** "Filters (3) ⌄": opens and closes a panel of more filters, with how many are set. */
export function FiltersButton({ open, onToggle, count }: { open: boolean; onToggle: () => void; count: number }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={cn(pill, open || count > 0 ? pillOn : pillIdle, "shrink-0")}
    >
      <SlidersHorizontal className="h-4 w-4" />
      {open ? "Hide filters" : "Filters"}
      {count > 0 ? (
        <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold tabular-nums text-primary-foreground">{count}</span>
      ) : null}
      <ChevronDown className={cn("h-4 w-4 opacity-60 transition-transform", open && "rotate-180")} />
    </button>
  );
}

/** A search box styled as a filter pill. */
export function SearchFilter({
  value,
  onChange,
  placeholder = "Search…",
  className,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <div className={cn("relative min-w-[260px] flex-1 sm:max-w-sm", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className={cn(
          "h-10 w-full rounded-xl border bg-surface pl-10 pr-9 text-[13px] text-foreground shadow-sm placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 [&::-webkit-search-cancel-button]:hidden",
          value ? "border-primary/50" : "border-border",
        )}
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="absolute right-2.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

/** A free-text value as a pill-shaped box with a label inside ("Reviewer  Name"). */
export function TextFilter({
  label,
  icon,
  value,
  onChange,
  placeholder,
  className,
}: {
  label: string;
  icon?: ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-xl border bg-surface px-3.5 text-[13px] shadow-sm focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30",
        value ? "border-primary/50" : "border-border",
        className,
      )}
    >
      {icon ? <span className="shrink-0 text-muted">{icon}</span> : null}
      <span className="shrink-0 font-medium text-muted">{label}:</span>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent font-semibold text-foreground placeholder:font-normal placeholder:text-muted focus:outline-none"
      />
    </label>
  );
}

/** An on/off filter as a pill with a switch ("● Red rows only"). */
export function ToggleFilter({
  label,
  checked,
  onChange,
  className,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(pill, checked ? pillOn : pillIdle, className)}
    >
      <span
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-primary" : "bg-border",
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-[18px]" : "translate-x-0.5",
          )}
        />
      </span>
      {label}
    </button>
  );
}
